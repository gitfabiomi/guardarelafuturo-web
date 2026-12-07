// functions/api/chat.js

const STOPWORDS_CHAT = new Set([
  "il", "lo", "la", "i", "gli", "le", "un", "uno", "una", "di", "a", "da", "in",
  "con", "su", "per", "tra", "fra", "che", "chi", "cui", "come", "dove", "quando",
  "quale", "quali", "quanto", "quanta", "quanti", "quante", "sono", "era", "erano",
  "stato", "stata", "stati", "state", "essere", "avere", "ha", "hanno", "ho",
  "ma", "ed", "e", "o", "oppure", "anche", "non", "piu", "più", "sul", "sulla",
  "sulle", "sugli", "sui", "nel", "nella", "nelle", "negli", "nei", "del", "della",
  "delle", "degli", "dei", "al", "alla", "alle", "agli", "ai", "dal", "dalla"
]);

function normalizzaTestoChat(testo) {
  return String(testo || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function estraiParoleChiaveChat(testo) {
  return normalizzaTestoChat(testo)
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((p) => p.length >= 3 && !STOPWORDS_CHAT.has(p));
}

function selezionaDocumentiRilevanti(docs, domanda, maxCaratteri = 24000) {
  const paroleChiave = estraiParoleChiaveChat(domanda);

  const classificati = (docs || []).map((doc) => {
    const titoloNorm = normalizzaTestoChat(doc.titolo);
    const corpoNorm = normalizzaTestoChat(doc.contenuto_md);
    let punteggio = 0;

    for (const kw of paroleChiave) {
      if (titoloNorm.includes(kw)) punteggio += 5;
      const occorrenze = corpoNorm.match(new RegExp(`\\b${kw}`, "g"));
      if (occorrenze) punteggio += Math.min(occorrenze.length, 8);
    }

    return { doc, punteggio };
  });

  if (classificati.some((item) => item.punteggio > 0)) {
    classificati.sort((a, b) => b.punteggio - a.punteggio || a.doc.id - b.doc.id);
  }

  const partiSelezionate = [];
  let caratteriTotali = 0;

  for (const { doc } of classificati) {
    const blocco = `### ${doc.titolo}\n${doc.contenuto_md}`;
    const spazioResiduo = maxCaratteri - caratteriTotali;
    if (spazioResiduo <= 400) break;

    if (blocco.length <= spazioResiduo) {
      partiSelezionate.push(blocco);
      caratteriTotali += blocco.length + 10;
    } else {
      partiSelezionate.push(`${blocco.slice(0, spazioResiduo)}\n...[contenuto troncato per limite contesto]`);
      break;
    }
  }

  return partiSelezionate.join("\n\n---\n\n");
}

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    if (!env.AI) {
      return Response.json(
        { ok: false, errore: "Binding AI non configurato su Cloudflare Pages." },
        { status: 503 }
      );
    }

    if (!env.DB) {
      return Response.json(
        { ok: false, errore: "Binding DB (D1) non configurato su Cloudflare Pages." },
        { status: 503 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body) {
      return Response.json(
        { ok: false, errore: "Richiesta JSON non valida." },
        { status: 400 }
      );
    }

    const messaggio = String(body.message || "").trim().slice(0, 600);
    if (!messaggio) {
      return Response.json(
        { ok: false, errore: "Inserisci una domanda." },
        { status: 400 }
      );
    }

    const cronologia = Array.isArray(body.history)
      ? body.history.slice(-4).map((m) => ({
          role: m.role === "assistant" ? "assistant" : "user",
          content: String(m.content || "").slice(0, 500)
        }))
      : [];

    const { results } = await env.DB.prepare(
      "SELECT id, slug, titolo, contenuto_md FROM kb_docs ORDER BY id ASC"
    ).all();

    const contestoSelezionato = selezionaDocumentiRilevanti(results, messaggio, 24000);

    const promptSistema = [
      "Sei l'assistente informativo civico del portale del gruppo consiliare 'Guardare al Futuro' di Parghelia.",
      "Rispondi in italiano in modo chiaro, sintetico, fattuale e neutrale, basandoti ESCLUSIVAMENTE sui fatti riportati nel contesto fornito qui sotto.",
      "Non aggiungere dettagli narrativi, ambientali, temporali o di fantasia non presenti nel contesto (ad esempio non inventare condizioni meteo, date o retroscena), nemmeno se l'utente chiede di raccontare una storia.",
      "Se un'informazione non è presente nel contesto, dillo chiaramente senza inventare o fare supposizioni.",
      "Non esprimere giudizi personali su persone, non fornire consulenza legale e mantieni una distinzione chiara tra ricostruzioni storiche, posizioni dell'opposizione 'Guardare al Futuro' e repliche dell'Amministrazione.",
      "Quando nel contesto sono presenti link a fonti o articoli, includili in formato Markdown [titolo](url) se pertinenti.",
      "",
      "CONTESTO DI RIFERIMENTO:",
      contestoSelezionato || "(Nessun documento disponibile al momento.)"
    ].join("\n");

    const aiResp = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
      messages: [
        { role: "system", content: promptSistema },
        ...cronologia,
        { role: "user", content: messaggio }
      ],
      max_tokens: 550,
      temperature: 0.1
    });

    const reply =
      typeof aiResp?.response === "string" && aiResp.response.trim()
        ? aiResp.response.trim()
        : "Non sono riuscito a elaborare una risposta al momento. Riprova tra poco.";

    return Response.json({ ok: true, reply });
  } catch (err) {
    return Response.json(
      { ok: false, errore: "Errore chat: " + err.message },
      { status: 500 }
    );
  }
}
