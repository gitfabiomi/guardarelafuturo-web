// ==========================================
// 3. API PUBBLICA: POST /api/invia
// ==========================================
async function handleInviaPost(request, env) {
  try {
    const body = await request.json();
    const { tipo, token_turnstile, categoria, titolo, contenuto, solo_privato, target_tipo, target_id } = body;

    if (!contenuto || contenuto.trim().length < 5) {
      return Response.json({ ok: false, errore: "Il testo è troppo corto." }, { status: 400 });
    }

    // 1. Verifica Turnstile
    const formData = new FormData();
    formData.append("secret", env.TURNSTILE_SECRET_KEY || "");
    formData.append("response", token_turnstile || "");

    const tsRes = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: formData
    });
    const tsData = await tsRes.json();
    if (!tsData.success) {
      const codici = (tsData["error-codes"] || []).join(", ") || "sconosciuto";
      return Response.json(
        { ok: false, errore: `Verifica antispam non superata (${codici}). Ricarica la pagina e riprova.` },
        { status: 403 }
      );
    }

    // 2. Moderazione preventiva con Workers AI (Llama)
    const promptSistema = `Sei il moderatore civico del Comune di Parghelia. Analizza il messaggio inviato da un cittadino.
Rispondi SOLO con un JSON valido con queste 4 chiavi:
- "blocca": booleano (true se contiene insulti gravi, minacce, turpiloquio o spam commerciale)
- "dati_personali": booleano (true se contiene nomi e cognomi di privati cittadini non pubblici, targhe, telefoni o indirizzi privati)
- "testo_pulito": stringa (il testo originale, sostituendo eventuali nomi di privati/targhe/telefoni con "[dato oscurato]")
- "sintesi": stringa (breve nota di max 15 parole per l'amministratore)`;

    let statoIniziale = "in_attesa";
    let esitoAi = "Da verificare manualmente";
    let testoFinale = contenuto.trim();

    try {
      if (!env.AI) {
        esitoAi = "[ERRORE AI] Binding 'AI' non configurato";
      } else {
        const aiResp = await env.AI.run("@cf/meta/llama-3.1-8b-instruct", {
          messages: [
            { role: "system", content: promptSistema },
            { role: "user", content: `Titolo: ${titolo || "-"}\nTesto: ${testoFinale}` }
          ],
          max_tokens: 300
        });

        const rawText = typeof aiResp?.response === "string"
          ? aiResp.response
          : JSON.stringify(aiResp?.response || aiResp || "");

        const matchJson = rawText.match(/\{[\s\S]*\}/);
        if (matchJson) {
          const analisi = JSON.parse(matchJson[0]);
          if (analisi.blocca) statoIniziale = "scartato";
          if (analisi.dati_personali && analisi.testo_pulito) {
            testoFinale = analisi.testo_pulito;
          }
          esitoAi = `${analisi.blocca ? "[BLOCCATO AI]" : "[OK AI]"} ${analisi.dati_personali ? "(Dati oscurati) " : ""}${analisi.sintesi || ""}`;
        } else {
          esitoAi = `[ERRORE AI] Risposta non JSON: ${rawText.slice(0, 120)}`;
        }
      }
    } catch (aiErr) {
      esitoAi = `[ERRORE AI] ${aiErr.message}`;
    }

    const adesso = new Date().toISOString();

    if (tipo === "post") {
      if (!titolo || titolo.trim().length < 3) {
        return Response.json({ ok: false, errore: "Inserisci un titolo valido." }, { status: 400 });
      }
      await env.DB.prepare(
        "INSERT INTO post (categoria, titolo, contenuto, solo_privato, stato, esito_ai, creato_il) VALUES (?, ?, ?, ?, ?, ?, ?)"
      )
        .bind(categoria || "Segnalazione generica", titolo.trim(), testoFinale, solo_privato ? 1 : 0, statoIniziale, esitoAi, adesso)
        .run();

      return Response.json({
        ok: true,
        messaggio: solo_privato
          ? "Segnalazione riservata inviata correttamente ai consiglieri."
          : "Messaggio inviato! Sarà visibile pubblicamente dopo la verifica di moderazione."
      });
    }

    if (tipo === "commento") {
      if (!target_tipo || !target_id) {
        return Response.json({ ok: false, errore: "Riferimento commento mancante." }, { status: 400 });
      }
      await env.DB.prepare(
        "INSERT INTO commenti (target_tipo, target_id, contenuto, stato, esito_ai, creato_il) VALUES (?, ?, ?, ?, ?, ?)"
      )
        .bind(target_tipo, Number(target_id), testoFinale, statoIniziale, esitoAi, adesso)
        .run();

      return Response.json({
        ok: true,
        messaggio: "Commento inviato! Sarà pubblicato dopo la verifica di moderazione."
      });
    }

    return Response.json({ ok: false, errore: "Tipo di richiesta non valido." }, { status: 400 });
  } catch (err) {
    return Response.json({ ok: false, errore: "Errore server: " + err.message }, { status: 500 });
  }
}
