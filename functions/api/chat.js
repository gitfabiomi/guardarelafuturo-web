// functions/api/chat.js

const STOPWORDS_CHAT = new Set([
  "il", "lo", "la", "i", "gli", "le", "un", "uno", "una", "di", "a", "da", "in",
  "con", "su", "per", "tra", "fra", "che", "chi", "cui", "come", "dove", "quando",
  "quale", "quali", "quanto", "quanta", "quanti", "quante", "sono", "era", "erano",
  "stato", "stata", "stati", "state", "essere", "avere", "ha", "hanno", "ho",
  "ma", "ed", "e", "o", "oppure", "anche", "non", "piu", "più", "sul", "sulla",
  "sulle", "sugli", "sui", "nel", "nella", "nelle", "negli", "nei", "del", "della",
  "delle", "degli", "dei", "al", "alla", "alle", "agli", "ai", "dal", "dalla",
  "cosa", "cos", "parla", "dimmi", "racconta", "spiega", "sai", "info", "informazioni"
]);

const SIGLE_AMMESSE = new Set([
  "cis", "psc", "pnr", "tar", "pm", "re", "sp", "1905", "1926", "1783", "1799", "2025", "2026"
]);

const ESPANSIONI_SINONIMI = {
  acqua: ["idrica", "idrico", "potabile", "pozzi"],
  idrica: ["acqua", "idrico", "potabile"],
  fogne: ["fognaria", "fognario", "depurazione", "sversamento"],
  fognaria: ["fogne", "fognario", "monaci"],
  muro: ["soprintendenza", "porto salvo", "pigna", "demolizione"],
  terremoto: ["1905", "sisma", "baracche", "ricostruzione"],
  ricostruzione: ["1926", "bedarida", "meligrana", "piano regolatore"],
  velieri: ["tonnaroti", "marinai", "armatori", "parghialia"],
  bilancio: ["assestamento", "avanzo", "investimenti", "revisori"],
  cimitero: ["cimiteriale", "regolamento"],
  bardano: ["torrente", "passerella", "contenimento"],
  scittareo: ["scittarei", "catuseu", "cuntura", "palombaro"]
};

const PAROLE_INTENTO_SEGNALAZIONE = [
  "segnal", "reclam", "denunci", "disserviz", "guast", "buche", "buca",
  "allagat", "rifiut", "spazzatur", "illuminazion", "lampad", "perdita", "perde",
  "pericol", "abus", "rumor", "schiamazz", "vorrei che", "dovreste",
  "interven", "risolver", "sistemar", "pulir", "controllar", "propost", "consiglier"
];

const PATTERNS_ROMANZATURA = [
  "storia d'avventura", "storia d avventura", "scrivi una storia", "raccontami una storia",
  "scrivi un racconto", "immagina che", "pensieri delle persone", "vento ulul", "pioggia"
];

function normalizzaTestoChat(testo) {
  return String(testo || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function haIntentoSegnalazione(testo) {
  const norm = normalizzaTestoChat(testo);
  return PAROLE_INTENTO_SEGNALAZIONE.some((p) => norm.includes(p));
}

function chiedeRomanzatura(testo) {
  const norm = normalizzaTestoChat(testo);
  return PATTERNS_ROMANZATURA.some((p) => norm.includes(p));
}

function estraiParoleChiaveChat(testo) {
  const tokens = normalizzaTestoChat(testo)
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((p) => (p.length >= 3 || SIGLE_AMMESSE.has(p)) && !STOPWORDS_CHAT.has(p));

  const arricchite = new Set(tokens);
  for (const tk of tokens) {
    const extra = ESPANSIONI_SINONIMI[tk];
    if (extra) {
      for (const sin of extra) arricchite.add(sin);
    }
  }

  return Array.from(arricchite);
}

function selezionaDocumentiRilevanti(docs, domanda, maxCaratteri = 24000) {
  const paroleChiave = estraiParoleChiaveChat(domanda);

  const classificati = (docs || []).map((doc) => {
    const titoloNorm = normalizzaTestoChat(doc.titolo);
    const corpoNorm = normalizzaTestoChat(doc.contenuto_md);
    let punteggio = 0;

    for (const kw of paroleChiave) {
      if (titoloNorm.includes(kw)) punteggio += 5;
      const escapedKw = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const occorrenze = corpoNorm.match(new RegExp(`\\b${escapedKw}`, "g"));
      if (occorrenze) punteggio += Math.min(occorrenze.length, 8);
    }

    return { doc, punteggio };
  });

  const punteggioMassimo = classificati.reduce((max, item) => Math.max(max, item.punteggio), 0);

  if (punteggioMassimo > 0) {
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

  return {
    testo: partiSelezionate.join("\n\n---\n\n"),
    punteggioMassimo
  };
}

export async function onRequestGet() {
  return Response.json(
    {
      ok: false,
      errore: "Endpoint attivo. Usa una richiesta POST JSON con { message } dal widget chat del sito."
    },
    { status: 405, headers: { Allow: "POST" } }
  );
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

    // Blocco deterministico per richieste di segnalazione / disservizio operativo
    if (haIntentoSegnalazione(messaggio)) {
      return Response.json({
        ok: true,
        reply:
          "Per sottoporre un problema locale, un disservizio o una richiesta ai consiglieri, utilizza la scheda Segnalazioni riservate del portale: il messaggio non viene pubblicato ed è esaminato direttamente dal gruppo."
      });
    }

    // Blocco deterministico per richieste di racconti / romanzatura
    if (chiedeRomanzatura(messaggio)) {
      return Response.json({
        ok: true,
        reply:
          "Non posso scrivere racconti o storie inventate né aggiungere dettagli non presenti nell'archivio (come meteo o pensieri). Posso indicare solo i fatti storici o documentati presenti nei testi caricati."
      });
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

    const { testo: contestoSelezionato, punteggioMassimo } = selezionaDocumentiRilevanti(
      results,
      messaggio,
      24000
    );

    if (punteggioMassimo === 0 && cronologia.length === 0) {
      return Response.json({
        ok: true,
        reply:
          "Posso rispondere esclusivamente su informazioni presenti nell'archivio caricato su Parghelia (storia, ricostruzione 1905–1926 e rassegna stampa 2025–2026). Se desideri inviare una segnalazione o una richiesta ai consiglieri, usa la scheda Segnalazioni riservate."
      });
    }

    const promptSistema = [
      "Sei l'assistente informativo civico del portale del gruppo consiliare 'Guardare al Futuro' di Parghelia.",
      "GLOSSARIO ACROSTICI LOCALI: CIS = Contratto Istituzionale di Sviluppo; PSC = Piano Strutturale Comunale; SABAP = Soprintendenza Archeologia, Belle Arti e Paesaggio.",
      "REGOLE OBBLIGATORIE:",
      "1. Usa ESCLUSIVAMENTE i fatti esplicitamente presenti nel CONTESTO DI RIFERIMENTO e nel glossario qui sopra.",
      "2. VIETATO scrivere storie, racconti, scene immaginarie o aggiungere dettagli (meteo, stati d'animo, orari o contatti non nel testo), anche se richiesto nella conversazione.",
      "3. VIETATO dare pareri legali, consigli generici o esprimere giudizi/colpe su persone, amministrazione o opposizione. Se richiesto, rifiuta in una frase secca senza aggiungere consigli esterni.",
      "4. Se l'utente chiede interventi o segnalazioni, rimanda alla scheda 'Segnalazioni riservate' del portale.",
      "5. Rispondi in modo breve (massimo 4-5 righe o elenco puntato sintetico), neutro e fattuale. Includi eventuali link in formato Markdown [titolo](url) solo se presenti nel contesto.",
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
      max_tokens: 320,
      temperature: 0.0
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
