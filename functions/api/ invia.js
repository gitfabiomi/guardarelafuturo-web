export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json();
    const { tipo, token_turnstile, categoria, titolo, contenuto, target_tipo, target_id } = body;

    if (!contenuto || contenuto.trim().length < 5) {
      return Response.json({ ok: false, errore: "Testo troppo breve." }, { status: 400 });
    }

    // 1. Verifica antispam Turnstile (senza salvare IP nel DB)
    const formData = new FormData();
    formData.append("secret", env.TURNSTILE_SECRET_KEY);
    formData.append("response", token_turnstile || "");
    const tsRes = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: formData,
    });
    const tsData = await tsRes.json();
    if (!tsData.success) {
      return Response.json({ ok: false, errore: "Verifica antispam fallita. Riprova." }, { status: 403 });
    }

    // 2. Moderazione automatica con Cloudflare Workers AI
    const promptSistema = `Sei il moderatore civico del Comune di Parghelia. Analizza il messaggio inviato da un cittadino.
Rispondi SOLO con un JSON valido con queste 4 chiavi:
- "blocca": booleano (true se contiene insulti gravi, minacce, turpiloquio o spam commerciale)
- "dati_personali": booleano (true se contiene nomi e cognomi di privati cittadini non pubblici, targhe, telefoni o indirizzi privati)
- "testo_pulito": stringa (il testo originale, sostituendo eventuali nomi di privati/targhe/telefoni con "[dato oscurato]")
- "sintesi": stringa (breve nota di max 15 parole per l'amministratore)`;

    let statoIniziale = "in_attesa";
    let esitoAi = "In attesa di revisione manuale";
    let testoFinale = contenuto.trim();

    try {
      if (!env.AI) {
        esitoAi = "[ERRORE AI] Binding 'AI' non configurato su Cloudflare";
      } else {
        const aiResponse = await env.AI.run("@cf/meta/llama-3.1-8b-instruct", {
          messages: [
            { role: "system", content: promptSistema },
            { role: "user", content: `Titolo: ${titolo || "-"}\nTesto: ${testoFinale}` }
          ]
        });

        const rawText = typeof aiResponse?.response === "string"
          ? aiResponse.response
          : JSON.stringify(aiResponse?.response || aiResponse || "");

        const matchJson = rawText.match(/\{[\s\S]*\}/);
        if (matchJson) {
          const analisi = JSON.parse(matchJson[0]);
          if (analisi.blocca) {
            statoIniziale = "scartato";
          }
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

    // 3. Salvataggio anonimo in D1 (segnalazioni sempre riservate ai consiglieri)
    if (tipo === "post") {
      await env.DB.prepare(
        "INSERT INTO post (categoria, titolo, contenuto, solo_privato, stato, esito_ai) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(
        (categoria || "Segnalazione").trim(),
        (titolo || "Segnalazione cittadino").trim(),
        testoFinale,
        1,
        statoIniziale,
        esitoAi
      ).run();

      return Response.json({
        ok: true,
        messaggio: "Segnalazione inviata in modo riservato ai consiglieri."
      });
    } else if (tipo === "commento") {
      await env.DB.prepare(
        "INSERT INTO commenti (target_tipo, target_id, contenuto, stato, esito_ai) VALUES (?, ?, ?, ?, ?)"
      ).bind(
        target_tipo === "notizia" ? "notizia" : "post",
        Number(target_id),
        testoFinale,
        statoIniziale,
        esitoAi
      ).run();

      return Response.json({
        ok: true,
        messaggio: "Commento inviato! Sarà visibile dopo la verifica di moderazione."
      });
    } else {
      return Response.json({ ok: false, errore: "Tipo contributo non valido." }, { status: 400 });
    }
  } catch (err) {
    return Response.json({ ok: false, errore: err.message }, { status: 500 });
  }
}
