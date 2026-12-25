import { requirePermission } from "./auth.js";

export const LIVELLI_NOTIZIA_AMMESSI = new Set(["breaking", "warning", "normale"]);

export function normalizzaLivelloNotizia(val) {
  const v = String(val || "").trim().toLowerCase();
  return LIVELLI_NOTIZIA_AMMESSI.has(v) ? v : "normale";
}

let colonnaLivelloVerificata = false;

export async function assicuraColonnaLivelloNotizie(db) {
  if (colonnaLivelloVerificata || !db) return;
  try {
    const info = await db.prepare("PRAGMA table_info(notizie)").all();
    const esiste = (info.results || []).some((col) => col.name === "livello");
    if (!esiste) {
      await db.prepare("ALTER TABLE notizie ADD COLUMN livello TEXT DEFAULT 'normale'").run();
    }
    colonnaLivelloVerificata = true;
  } catch {
    // Se la tabella non esiste ancora, evita di bloccare la richiesta
  }
}

export const LUOGHI_INIZIALI = [
  {
    id: 1,
    titolo: "Spiaggia Michelino",
    categoria: "Spiagge",
    latitudine: 38.68482,
    longitudine: 15.91985,
    descrizione: "Caletta sabbiosa incastonata sotto il costone roccioso di Parghelia, raggiungibile tramite scalinata e sentiero.",
    info_utili: "Accesso a piedi con scalinata; verificare condizioni del mare e segnaletica locale.",
    foto_url: "/segnalazioni.webp",
    visibile: 1
  },
  {
    id: 2,
    titolo: "Corso Vittorio Emanuele III e Centro Storico",
    categoria: "Luoghi storici",
    latitudine: 38.682,
    longitudine: 15.9236,
    descrizione: "Asse principale nato con la ricostruzione post-1905 e il piano del 1926, con pavimentazioni in granito e affacci sul borgo.",
    info_utili: "Passeggiata centrale; area soggetta a tutele storico-paesaggistiche e ordinanze viarie.",
    foto_url: "/scopri.webp",
    visibile: 1
  },
  {
    id: 3,
    titolo: "Piazza Europa e Municipio",
    categoria: "Servizi",
    latitudine: 38.682,
    longitudine: 15.9241,
    descrizione: "Spazio civico centrale di Parghelia dove ha sede il Comune.",
    info_utili: "Piazza Europa 1, 89861 Parghelia (VV). Riferimento istituzionale e incontri pubblici.",
    foto_url: "/sfondo.png",
    visibile: 1
  },
  {
    id: 4,
    titolo: "Accesso al Mare Scittareu / Portosalvo",
    categoria: "Accessi al mare",
    latitudine: 38.682469,
    longitudine: 15.926181,
    descrizione: "Antico percorso murato che collega l'area del Santuario di Portosalvo verso il tratto costiero.",
    info_utili: "Percorso storico pedonale/murato; verificare accessibilità e varchi sul posto.",
    foto_url: "/segnalazioni.webp",
    visibile: 1
  },
  {
    id: 5,
    titolo: "Stazione ferroviaria",
    categoria: "Servizi",
    latitudine: 38.68332,
    longitudine: 15.92503,
    descrizione: "Punto di riferimento per i collegamenti ferroviari e la sosta in prossimità del centro urbano.",
    info_utili: "Verificare segnaletica oraria e ordinanze stagionali.",
    foto_url: "/sfondo.png",
    visibile: 1
  },
  {
    id: 8,
    titolo: "Farmacia Taccone Vincenzo",
    categoria: "Servizi",
    latitudine: 38.681894,
    longitudine: 15.922961,
    descrizione: "Farmacia su Corso Vittorio Emanuele III, 8–10 nel centro di Parghelia.",
    info_utili: "Corso Vittorio Emanuele III, 8–10, 89861 Parghelia (VV).",
    foto_url: "/scopri.webp",
    visibile: 1
  }
];

export function sanitizzaFotoUrlLuogo(rawUrl) {
  const val = String(rawUrl || "").trim();
  if (!val) return "";
  if (val.startsWith("/") && !val.startsWith("//")) return val.slice(0, 300);
  try {
    const parsed = new URL(val);
    if (parsed.protocol === "https:") return parsed.toString().slice(0, 400);
  } catch {
    return "";
  }
  return "";
}

export async function handleLuoghiGet(env) {
  try {
    if (!env.DB) {
      return Response.json({ ok: true, luoghi: LUOGHI_INIZIALI });
    }
    const res = await env.DB.prepare(
      "SELECT id, titolo, categoria, latitudine, longitudine, descrizione, info_utili, foto_url, visibile, creato_il FROM luoghi WHERE IFNULL(visibile, 1) = 1 ORDER BY id ASC"
    ).all();
    return Response.json({
      ok: true,
      luoghi: (res.results && res.results.length) ? res.results : LUOGHI_INIZIALI
    });
  } catch {
    return Response.json({ ok: true, luoghi: LUOGHI_INIZIALI });
  }
}

export async function leggiNotizieAttive(env) {
  await assicuraColonnaLivelloNotizie(env.DB);
  const notizieManuali = await env.DB.prepare(
    `SELECT id, titolo, contenuto, categoria, IFNULL(livello, 'normale') AS livello, commenti_abilitati, creato_il, source_tg_id, immagine_url
     FROM notizie
     WHERE IFNULL(visibile, 1) = 1
       AND source_tg_id IS NULL
       AND source_drive_id IS NULL
       AND (expires_at IS NULL OR datetime(expires_at) > datetime('now'))
     ORDER BY CASE IFNULL(livello, 'normale') WHEN 'breaking' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END ASC, creato_il DESC
     LIMIT 30`
  ).all();

  const notizieTelegram = await env.DB.prepare(
    `SELECT id, titolo, contenuto, categoria, IFNULL(livello, 'normale') AS livello, commenti_abilitati, creato_il, source_tg_id, immagine_url
     FROM notizie
     WHERE IFNULL(visibile, 1) = 1
       AND source_tg_id IS NOT NULL
       AND (
         (expires_at IS NOT NULL AND datetime(expires_at) > datetime('now'))
         OR (expires_at IS NULL AND datetime(creato_il, '+48 hours') > datetime('now'))
       )
     ORDER BY creato_il DESC
     LIMIT 5`
  ).all();

  const ordineLivello = { breaking: 0, warning: 1, normale: 2 };
  return [
    ...(notizieManuali.results || []),
    ...(notizieTelegram.results || [])
  ].sort((a, b) => {
    const la = ordineLivello[a.livello] ?? 2;
    const lb = ordineLivello[b.livello] ?? 2;
    if (la !== lb) return la - lb;
    return String(b.creato_il || "").localeCompare(String(a.creato_il || ""));
  });
}

export async function handleContenutiGet(env) {
  try {
    const notizie = { results: await leggiNotizieAttive(env) };

    const post = await env.DB.prepare(
      "SELECT id, categoria, titolo, contenuto, foto_key, creato_il FROM post WHERE stato = 'approvato' AND solo_privato = 0 ORDER BY creato_il DESC LIMIT 50"
    ).all();

    const commenti = await env.DB.prepare(
      "SELECT id, target_tipo, target_id, contenuto, creato_il FROM commenti WHERE stato = 'approvato' ORDER BY creato_il ASC LIMIT 200"
    ).all();

    return Response.json({
      ok: true,
      notizie: notizie.results || [],
      post: post.results || [],
      commenti: commenti.results || []
    });
  } catch (err) {
    console.error("[contenuti] Errore lettura database:", err?.message || "errore sconosciuto");
    return Response.json({ ok: false, errore: "Errore interno durante il caricamento dei contenuti." }, { status: 500 });
  }
}

export async function handleFotoGet(request, url, env) {
  try {
    const auth = await requirePermission(request, env, "segnalazioni.read");
    if (!auth.ok) {
      return auth.response;
    }

    if (!env.FOTO_BUCKET) {
      return new Response("Storage foto non configurato", { status: 503 });
    }
    const key = decodeURIComponent(url.pathname.replace(/^\/api\/foto\//, ""));
    if (!key || !/^[a-zA-Z0-9._-]+$/.test(key)) {
      return new Response("Chiave foto non valida", { status: 400 });
    }

    const obj = await env.FOTO_BUCKET.get(key);
    if (!obj) {
      return new Response("Foto non trovata", { status: 404 });
    }

    const headers = new Headers();
    headers.set("Content-Type", obj.httpMetadata?.contentType || "image/jpeg");
    headers.set("Content-Disposition", "inline");
    headers.set("Cache-Control", "no-store, private");
    return new Response(obj.body, { headers });
  } catch (err) {
    console.error("[foto] Errore recupero foto:", err?.message || "errore sconosciuto");
    return new Response("Errore interno durante il recupero della foto.", { status: 500 });
  }
}

export async function handleTgImgGet(url, env) {
  try {
    if (!env.FOTO_BUCKET) {
      return new Response("Storage foto non configurato", { status: 503 });
    }
    const filename = decodeURIComponent(url.pathname.replace(/^\/api\/tg-img\//, ""));
    if (!filename || !/^[a-zA-Z0-9._-]+$/.test(filename)) {
      return new Response("Nome immagine non valido", { status: 400 });
    }

    const obj = await env.FOTO_BUCKET.get(`tg/alertparghelia/${filename}`);
    if (!obj) {
      return new Response("Immagine non trovata", { status: 404 });
    }

    const headers = new Headers();
    headers.set("Content-Type", obj.httpMetadata?.contentType || "image/jpeg");
    headers.set("Content-Disposition", "inline");
    headers.set("Cache-Control", "public, max-age=86400");
    return new Response(obj.body, { headers });
  } catch (err) {
    console.error("[tg-img] Errore recupero immagine:", err?.message || "errore sconosciuto");
    return new Response("Errore interno durante il recupero dell'immagine.", { status: 500 });
  }
}
