import {
  MAX_JSON_BODY_BYTES,
  MAX_MULTIPART_BODY_BYTES,
  leggiBufferEntroLimite,
  verificaStessaOrigine
} from "./http-utils.js";
import { rilevaTipoImmagineReale, pulisciImmagine } from "./immagini.js";
import { verificaRateLimitInvio } from "./auth.js";
import { inviaNotificaTelegram } from "./telegram.js";

const TIPI_IMMAGINE_AMMESSI = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp"
};
const MAX_FOTO_BYTES = 4 * 1024 * 1024; // 4 MB
const UFFICI_AMMESSI = new Set([
  "Area Tecnica",
  "Polizia Locale",
  "Area Finanziaria / Tributi",
  "Servizi Sociali",
  "Altro"
]);
const URGENZE_AMMESSE = new Set(["bassa", "media", "alta"]);

async function verificaTargetCommento(env, targetTipo, targetIdRaw) {
  const tipo = String(targetTipo || "").trim();
  const id = Number(targetIdRaw);
  if (!["notizia", "post"].includes(tipo) || !Number.isInteger(id) || id <= 0) {
    return { ok: false, errore: "Riferimento commento non valido." };
  }

  if (tipo === "notizia") {
    const notizia = await env.DB.prepare(
      "SELECT id, IFNULL(commenti_abilitati, 1) AS commenti_abilitati FROM notizie WHERE id = ? AND IFNULL(visibile, 1) = 1"
    )
      .bind(id)
      .first();
    if (!notizia) {
      return { ok: false, errore: "Notizia di riferimento non trovata." };
    }
    if (Number(notizia.commenti_abilitati) !== 1) {
      return { ok: false, errore: "I commenti sono disabilitati per questa notizia." };
    }
    return { ok: true, tipo, id };
  }

  const post = await env.DB.prepare(
    "SELECT id FROM post WHERE id = ? AND stato = 'approvato' AND solo_privato = 0"
  )
    .bind(id)
    .first();
  if (!post) {
    return { ok: false, errore: "Contenuto di riferimento non trovato." };
  }
  return { ok: true, tipo, id };
}

export async function handleInviaPost(request, env, ctx) {
  try {
    if (!verificaStessaOrigine(request)) {
      return Response.json({ ok: false, errore: "Origine richiesta non autorizzata." }, { status: 403 });
    }

    const consentito = await verificaRateLimitInvio(request, env);
    if (!consentito) {
      return Response.json(
        { ok: false, errore: "Hai inviato troppe richieste in poco tempo. Attendi un minuto e riprova." },
        { status: 429 }
      );
    }

    const contentType = request.headers.get("Content-Type") || "";
    const isMultipart = contentType.includes("multipart/form-data");
    const limiteBytes = isMultipart ? MAX_MULTIPART_BODY_BYTES : MAX_JSON_BODY_BYTES;

    const rawReq = await leggiBufferEntroLimite(request, limiteBytes);
    if (!rawReq.ok) {
      return Response.json({ ok: false, errore: rawReq.errore }, { status: rawReq.status });
    }

    let body = {};
    let fileFoto = null;
    let bufferFoto = null;
    let mimeRealeFoto = null;

    if (isMultipart) {
      const wrappedReq = new Request(request.url, {
        method: request.method,
        headers: request.headers,
        body: rawReq.buffer
      });
      const form = await wrappedReq.formData();
      body = {
        tipo: form.get("tipo"),
        token_turnstile: form.get("token_turnstile"),
        categoria: form.get("categoria"),
        titolo: form.get("titolo"),
        contenuto: form.get("contenuto"),
        target_tipo: form.get("target_tipo"),
        target_id: form.get("target_id")
      };
      const candidato = form.get("foto");
      if (candidato && typeof candidato === "object" && candidato.size > 0) {
        fileFoto = candidato;
      }
    } else {
      try {
        body = JSON.parse(new TextDecoder().decode(rawReq.buffer));
      } catch {
        return Response.json({ ok: false, errore: "Richiesta JSON non valida." }, { status: 400 });
      }
    }

    const { tipo, token_turnstile, categoria, titolo, contenuto, target_tipo, target_id } = body;
    const soloPrivatoForzato = true;

    if (tipo !== "post" && tipo !== "commento") {
      return Response.json({ ok: false, errore: "Tipo di richiesta non valido." }, { status: 400 });
    }

    if (!contenuto || String(contenuto).trim().length < 5) {
      return Response.json({ ok: false, errore: "Il testo è troppo corto." }, { status: 400 });
    }
    if (String(contenuto).trim().length > 3000) {
      return Response.json({ ok: false, errore: "Il testo supera il limite massimo di 3000 caratteri." }, { status: 400 });
    }
    if (titolo && String(titolo).trim().length > 150) {
      return Response.json({ ok: false, errore: "Il titolo supera il limite massimo di 150 caratteri." }, { status: 400 });
    }

    let targetCommentoValidato = null;
    if (tipo === "commento") {
      targetCommentoValidato = await verificaTargetCommento(env, target_tipo, target_id);
      if (!targetCommentoValidato.ok) {
        return Response.json({ ok: false, errore: targetCommentoValidato.errore }, { status: 400 });
      }
    }

    if (fileFoto) {
      if (tipo !== "post") {
        return Response.json({ ok: false, errore: "Puoi allegare una foto solo alle segnalazioni." }, { status: 400 });
      }
      if (fileFoto.size > MAX_FOTO_BYTES) {
        return Response.json({ ok: false, errore: "La foto supera il limite massimo di 4 MB." }, { status: 400 });
      }
      if (!env.FOTO_BUCKET) {
        return Response.json({ ok: false, errore: "Bucket foto R2 non collegato al Worker." }, { status: 500 });
      }

      const rawBuffer = await fileFoto.arrayBuffer();
      const headerBytes = new Uint8Array(rawBuffer.slice(0, 12));
      mimeRealeFoto = rilevaTipoImmagineReale(headerBytes);

      if (!mimeRealeFoto || !TIPI_IMMAGINE_AMMESSI[mimeRealeFoto]) {
        return Response.json(
          { ok: false, errore: "File immagine non valido o corrotto. Usa solo JPG, PNG o WebP reali." },
          { status: 400 }
        );
      }

      bufferFoto = pulisciImmagine(rawBuffer, mimeRealeFoto);
      if (!bufferFoto) {
        return Response.json(
          { ok: false, errore: "Non riesco a elaborare la foto. Prova con un'altra immagine o invia senza foto." },
          { status: 400 }
        );
      }
    }

    const tokenPulito = String(token_turnstile || "").trim();
    if (!tokenPulito || tokenPulito.length > 2048) {
      return Response.json(
        { ok: false, errore: "Token antispam mancante o non valido. Ricarica la pagina e riprova." },
        { status: 403 }
      );
    }

    const formData = new FormData();
    formData.append("secret", env.TURNSTILE_SECRET_KEY || "");
    formData.append("response", tokenPulito);
    const clientIp = request.headers.get("CF-Connecting-IP");
    if (clientIp) {
      formData.append("remoteip", clientIp);
    }

    const tsRes = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: formData
    });
    const tsData = await tsRes.json();
    const expectedHostname = new URL(request.url).hostname;
    const hostnameValido = !tsData.hostname || tsData.hostname === expectedHostname;

    if (!tsData.success || !hostnameValido) {
      const codici = (tsData["error-codes"] || []).join(", ") || (!hostnameValido ? "hostname-mismatch" : "sconosciuto");
      return Response.json(
        { ok: false, errore: `Verifica antispam non superata (${codici}). Ricarica la pagina e riprova.` },
        { status: 403 }
      );
    }

    const promptSistema = `Sei il moderatore civico del Comune di Parghelia. Analizza titolo e messaggio inviati da un cittadino.
Rispondi SOLO con un JSON valido con queste 7 chiavi:
- "blocca": booleano (true se contiene insulti gravi, minacce, turpiloquio o spam commerciale)
- "dati_personali": booleano (true se titolo o testo contengono nomi e cognomi di privati cittadini non pubblici, targhe, telefoni o indirizzi privati)
- "titolo_pulito": stringa (il titolo originale, sostituendo eventuali nomi di privati/targhe/telefoni con "[dato oscurato]")
- "testo_pulito": stringa (il testo originale, sostituendo eventuali nomi di privati/targhe/telefoni con "[dato oscurato]")
- "sintesi": stringa (breve nota di max 15 parole per l'amministratore)
- "ufficio_competente": stringa (scegli SOLO uno tra: "Area Tecnica", "Polizia Locale", "Area Finanziaria / Tributi", "Servizi Sociali", "Altro")
- "urgenza": stringa (scegli SOLO uno tra: "bassa", "media", "alta")`;

    let statoIniziale = "in_attesa";
    let esitoAi = "Da verificare manualmente";
    let titoloFinale = titolo ? String(titolo).trim() : "";
    let testoFinale = String(contenuto).trim();
    let ufficioCompetente = "Altro";
    let urgenzaFinale = "media";

    try {
      if (!env.AI) {
        esitoAi = "[ERRORE AI] Binding 'AI' non configurato";
      } else {
        const aiResp = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
          messages: [
            { role: "system", content: promptSistema },
            { role: "user", content: `Titolo: ${titoloFinale || "-"}\nTesto: ${testoFinale}` }
          ],
          max_tokens: 400
        });

        const rawText = typeof aiResp?.response === "string"
          ? aiResp.response
          : JSON.stringify(aiResp?.response || aiResp || "");

        const matchJson = rawText.match(/\{[\s\S]*\}/);
        if (matchJson) {
          const analisi = JSON.parse(matchJson[0]);
          if (analisi.dati_personali) {
            if (analisi.titolo_pulito && titoloFinale) {
              titoloFinale = String(analisi.titolo_pulito).trim().slice(0, 150);
            }
            if (analisi.testo_pulito) {
              testoFinale = String(analisi.testo_pulito).trim().slice(0, 3000);
            }
          }
          const uffCand = String(analisi.ufficio_competente || "").trim();
          if (UFFICI_AMMESSI.has(uffCand)) {
            ufficioCompetente = uffCand;
          }
          const urgCand = String(analisi.urgenza || "").trim().toLowerCase();
          if (URGENZE_AMMESSE.has(urgCand)) {
            urgenzaFinale = urgCand;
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
      if (!titoloFinale || titoloFinale.length < 3) {
        return Response.json({ ok: false, errore: "Inserisci un titolo valido." }, { status: 400 });
      }

      let fotoKey = null;
      if (bufferFoto && mimeRealeFoto) {
        const ext = TIPI_IMMAGINE_AMMESSI[mimeRealeFoto];
        const randomId = crypto.randomUUID().slice(0, 8);
        fotoKey = `post-${Date.now()}-${randomId}.${ext}`;
        await env.FOTO_BUCKET.put(fotoKey, bufferFoto, {
          httpMetadata: { contentType: mimeRealeFoto }
        });
      }

      const catFinale = categoria || "Segnalazione generica";
      await env.DB.prepare(
        "INSERT INTO post (categoria, titolo, contenuto, foto_key, solo_privato, stato, esito_ai, ufficio_competente, urgenza, creato_il) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      )
        .bind(
          catFinale,
          titoloFinale,
          testoFinale,
          fotoKey,
          soloPrivatoForzato ? 1 : 0,
          statoIniziale,
          esitoAi,
          ufficioCompetente,
          urgenzaFinale,
          adesso
        )
        .run();

      const originUrl = new URL(request.url).origin;
      const notificaPromise = inviaNotificaTelegram(env, {
        categoria: catFinale,
        titolo: titoloFinale,
        esitoAi,
        ufficioCompetente,
        urgenza: urgenzaFinale,
        haFoto: Boolean(fotoKey),
        originUrl
      });
      if (ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil(notificaPromise);
      } else {
        await notificaPromise;
      }

      return Response.json({
        ok: true,
        messaggio: "Segnalazione riservata inviata correttamente ai consiglieri."
      });
    }

    await env.DB.prepare(
      "INSERT INTO commenti (target_tipo, target_id, contenuto, stato, esito_ai, creato_il) VALUES (?, ?, ?, ?, ?, ?)"
    )
      .bind(
        targetCommentoValidato.tipo,
        targetCommentoValidato.id,
        testoFinale,
        statoIniziale,
        esitoAi,
        adesso
      )
      .run();

    return Response.json({
      ok: true,
      messaggio: "Commento inviato! Sarà pubblicato dopo la verifica di moderazione."
    });
  } catch (err) {
    return Response.json({ ok: false, errore: "Errore server: " + err.message }, { status: 500 });
  }
}
