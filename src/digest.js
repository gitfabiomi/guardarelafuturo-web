import { inviaNotificaDigestAttiTelegram } from "./telegram.js";

const MAX_ATTI_GIORNO = 10;

const ROUTINE_DETERMINE_ESCLUSE = [
  "liquidazione fattura",
  "energia elettrica",
  "enel",
  "utenze",
  "bolletta",
  "telefonia",
  "tim",
  "vodafone",
  "gas",
  "canone utenza",
  "rimborso economale"
];

function isCartellaTecnica(path, folder) {
  const s = `${path || ""} ${folder || ""}`.toLowerCase();
  return (
    s.includes("kb_chatbot") ||
    s.includes("albo_parghelia_archivio/_indice") ||
    s.includes("/_indice/") ||
    s.includes("da_sistemare")
  );
}

function isPecFile(name, path, folder) {
  const s = `${path || ""} ${folder || ""} ${name || ""}`.toLowerCase();
  return (
    s.includes("10_pec_legalmail") ||
    s.includes("legalmail") ||
    /\bpec\b/.test(s) ||
    s.endsWith(".eml") ||
    s.endsWith("daticert.xml")
  );
}

function classificaAttoRilevante(file) {
  const name = String(file.name || "");
  const path = String(file.path || "");
  const folder = String(file.folder || "");
  const lower = `${path} ${name}`.toLowerCase();

  if (name.toLowerCase().endsWith("_metadati.json")) return null;
  if (isCartellaTecnica(path, folder)) return null;
  if (isPecFile(name, path, folder)) return null;

  if (
    lower.includes("consiglio") ||
    lower.includes("deliberadic.c") ||
    lower.includes("delibera_cc") ||
    /\bc\.?\s*c\.?\b/.test(lower)
  ) {
    return { tipo: "Delibera di Consiglio", categoria: "Consiglio Comunale" };
  }

  if (
    lower.includes("giunta") ||
    lower.includes("deliberadig.") ||
    lower.includes("delibera_gc") ||
    lower.includes("delibera_gm") ||
    /\bg\.?\s*[cm]\.?\b/.test(lower)
  ) {
    return { tipo: "Delibera di Giunta", categoria: "Comunicato" };
  }

  if (lower.includes("ordinanz") || /(?:^|[_/\s-])ord(?:inanza)?[_.\s-]?\d*/.test(lower)) {
    return { tipo: "Ordinanza", categoria: "Servizi e Avvisi" };
  }

  if (lower.includes("determin")) {
    const isRoutine = ROUTINE_DETERMINE_ESCLUSE.some((kw) => lower.includes(kw));
    if (isRoutine) return null;
    return { tipo: "Determina", categoria: "Servizi e Avvisi" };
  }

  return null;
}

function estraiNumeroAnno(name) {
  const lower = String(name || "").toLowerCase();
  const m = lower.match(/(?:nr|n|cc|gc|gm|ord|delib|determ)[^0-9]{0,5}(\d{1,4})[-_/\.](20\d{2})/);
  if (m) return `n. ${Number(m[1])}/${m[2]}`;
  const mNum = lower.match(/(?:nr|n\.?)[^0-9]{0,3}(\d{1,4})\b/);
  return mNum ? `n. ${Number(mNum[1])}` : "";
}

function pulisciNomeAtto(name) {
  return String(name || "")
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/[_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function cercaEstrattoKb(db, file) {
  if (!db) return null;
  try {
    if (file.drive_url) {
      const byUrl = await db.prepare(
        "SELECT titolo, contenuto FROM kb_chunks WHERE url_fonte = ? AND IFNULL(visibile, 1) = 1 LIMIT 1"
      )
        .bind(file.drive_url)
        .first();
      if (byUrl?.contenuto) return byUrl;
    }
    const numMatch = String(file.name || "").match(/(\d{7,9})/);
    if (numMatch) {
      const like = `%${numMatch[1]}%`;
      const byProt = await db.prepare(
        "SELECT titolo, contenuto FROM kb_chunks WHERE (doc_slug LIKE ? OR titolo LIKE ? OR contenuto LIKE ?) AND IFNULL(visibile, 1) = 1 LIMIT 1"
      )
        .bind(like, like, like)
        .first();
      if (byProt?.contenuto) return byProt;
    }
  } catch {
    // Se kb_chunks non è disponibile o non ha la colonna, prosegui con fallback fattuale
  }
  return null;
}

async function generaTitoloDescrizioneAtto(env, file, info, kbRow) {
  const numAnno = estraiNumeroAnno(file.name);
  const prefisso = `${info.tipo}${numAnno ? ` ${numAnno}` : ""}`;
  const link = String(file.drive_url || "").trim();
  const nomePulito = pulisciNomeAtto(file.name);

  if (kbRow?.contenuto && env.AI) {
    const promptSistema = `Sei il redattore istituzionale del Comune di Parghelia.
Genera un titolo semplice e una descrizione secca e puramente fattuale (2-3 righe) basandoti SOLO sull'estratto fornito.
Regole obbligatorie:
- Nessun giudizio, nessuna opinione, nessun aggettivo enfatico.
- Non inventare date, importi o soggetti assenti nel testo.
- Rispondi SOLO in JSON valido con 2 chiavi:
  - "titolo": stringa max 130 caratteri (es. "${prefisso}: [tema sintetico]")
  - "descrizione": stringa di 2-3 righe puramente fattuali.`;

    try {
      const aiResp = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
        messages: [
          { role: "system", content: promptSistema },
          {
            role: "user",
            content: `Atto: ${prefisso}\nFile: ${nomePulito}\nEstratto:\n${String(kbRow.contenuto).slice(0, 2200)}`
          }
        ],
        max_tokens: 220,
        temperature: 0.1
      });
      const raw = typeof aiResp?.response === "string"
        ? aiResp.response
        : JSON.stringify(aiResp?.response || aiResp || "");
      const m = raw.match(/\{[\s\S]*\}/);
      if (m) {
        const parsed = JSON.parse(m[0]);
        const titolo = String(parsed.titolo || "").trim().slice(0, 150);
        const desc = String(parsed.descrizione || "").trim().slice(0, 1200);
        if (titolo && desc) {
          return {
            titolo,
            contenuto: link ? `${desc}\n\nDocumento originale: ${link}` : desc
          };
        }
      }
    } catch (err) {
      console.error("[digest] Errore AI su atto:", err?.message || "errore sconosciuto");
    }
  }

  const titoloFallback = `${prefisso}: ${nomePulito}`.slice(0, 150);
  const descFallback = `Pubblicato nell'archivio comunale l'atto "${nomePulito}" (${info.tipo}).${link ? `\n\nDocumento originale: ${link}` : ""}`;
  return { titolo: titoloFallback, contenuto: descFallback };
}

export async function sincronizzaAttiNotizie(env, originUrl = "https://guardarelafuturo-web.parghelia.workers.dev") {
  if (!env?.DB) {
    return { ok: false, errore: "Database D1 non configurato." };
  }

  const cutoffIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  let candidati = [];
  try {
    const res = await env.DB.prepare(
      `SELECT id, name, path, folder, mod_time, drive_url, updated_at
       FROM drive_files
       WHERE name NOT LIKE '%_metadati.json'
         AND (updated_at >= ? OR mod_time >= ?)
       ORDER BY updated_at DESC, id ASC
       LIMIT 120`
    )
      .bind(cutoffIso, cutoffIso)
      .all();
    candidati = Array.isArray(res?.results) ? res.results : [];
  } catch (err) {
    console.error("[digest] Errore lettura drive_files:", err?.message || "errore sconosciuto");
    return { ok: false, errore: "Errore lettura drive_files." };
  }

  const rilevanti = [];
  for (const f of candidati) {
    const info = classificaAttoRilevante(f);
    if (info) rilevanti.push({ file: f, info });
  }

  if (rilevanti.length === 0) {
    return { ok: true, pubblicate: 0, atti: [], messaggio: "Nessun nuovo atto rilevante nelle ultime 24 ore." };
  }

  const esistentiSet = new Set();
  const urlEsistentiSet = new Set();
  try {
    const ex = await env.DB.prepare(
      "SELECT source_drive_id, contenuto FROM notizie WHERE source_drive_id IS NOT NULL OR contenuto LIKE '%drive.google.com%'"
    ).all();
    for (const r of ex?.results || []) {
      if (r.source_drive_id) esistentiSet.add(String(r.source_drive_id));
      const m = String(r.contenuto || "").match(/https:\/\/drive\.google\.com\/\S+/g);
      if (m) m.forEach((u) => urlEsistentiSet.add(u));
    }
  } catch {
    // Se source_drive_id non esiste ancora, fallback su check successivo
  }

  const nuovi = rilevanti
    .filter(({ file }) => {
      if (esistentiSet.has(String(file.id))) return false;
      if (file.drive_url && urlEsistentiSet.has(String(file.drive_url))) return false;
      return true;
    })
    .slice(0, MAX_ATTI_GIORNO);

  if (nuovi.length === 0) {
    return { ok: true, pubblicate: 0, atti: [], messaggio: "Atti già pubblicati in precedenza (nessun duplicato inserito)." };
  }

  const pubblicati = [];
  for (const { file, info } of nuovi) {
    const kbRow = await cercaEstrattoKb(env.DB, file);
    const { titolo, contenuto } = await generaTitoloDescrizioneAtto(env, file, info, kbRow);
    const adesso = new Date().toISOString();

    const ins = await env.DB.prepare(
      `INSERT OR IGNORE INTO notizie (titolo, contenuto, categoria, livello, commenti_abilitati, visibile, creato_il, expires_at, source_drive_id)
       VALUES (?, ?, ?, 'normale', 0, 1, ?, datetime('now', '+15 days'), ?)`
    )
      .bind(titolo, contenuto, info.categoria, adesso, String(file.id))
      .run();

    if ((ins?.meta?.changes || 0) > 0) {
      pubblicati.push({ id: file.id, titolo, tipo: info.tipo, drive_url: file.drive_url || "" });
    }
  }

  if (pubblicati.length > 0) {
    await inviaNotificaDigestAttiTelegram(env, { atti: pubblicati, originUrl }).catch(() => {});
  }

  return {
    ok: true,
    pubblicate: pubblicati.length,
    atti: pubblicati,
    messaggio: `Pubblicate ${pubblicati.length} notizie da atti comunali.`
  };
}
