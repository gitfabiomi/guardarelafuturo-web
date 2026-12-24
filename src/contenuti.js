import { verificaAdmin } from "./auth.js";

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
    latitudine: 38.6746,
    longitudine: 15.9268,
    descrizione: "Caletta sabbiosa incastonata sotto il costone roccioso di Parghelia, raggiungibile tramite scalinata e sentiero.",
    info_utili: "Accesso a piedi con scalinata; verificare condizioni del mare e segnaletica locale.",
    foto_url: "/segnalazioni.webp",
    visibile: 1
  },
  {
    id: 2,
    titolo: "Corso Vittorio Emanuele III e Centro Storico",
    categoria: "Luoghi storici",
    latitudine: 38.6786,
    longitudine: 15.9219,
    descrizione: "Asse principale nato con la ricostruzione post-1905 e il piano del 1926, con pavimentazioni in granito e affacci sul borgo.",
    info_utili: "Passeggiata centrale; area soggetta a tutele storico-paesaggistiche e ordinanze viarie.",
    foto_url: "/scopri.webp",
    visibile: 1
  },
  {
    id: 3,
    titolo: "Piazza Europa e Municipio",
    categoria: "Servizi",
    latitudine: 38.6793,
    longitudine: 15.9225,
    descrizione: "Spazio civico centrale di Parghelia dove ha sede il Comune.",
    info_utili: "Piazza Europa 1, 89861 Parghelia (VV). Riferimento istituzionale e incontri pubblici.",
    foto_url: "/sfondo.png",
    visibile: 1
  },
  {
    id: 4,
    titolo: "Accesso al Mare Scittareu / Portosalvo",
    categoria: "Accessi al mare",
    latitudine: 38.6774,
    longitudine: 15.9196,
    descrizione: "Antico percorso murato che collega l'area del Santuario di Portosalvo verso il tratto costiero.",
    info_utili: "Percorso storico pedonale/murato; verificare accessibilità e varchi sul posto.",
    foto_url: "/segnalazioni.webp",
    visibile: 1
  },
  {
    id: 5,
    titolo: "Area Sosta Centro / Via stazione",
    categoria: "Parcheggi",
    latitudine: 38.6789,
    longitudine: 15.9204,
    descrizione: "Punto di riferimento per la sosta veicolare in prossimità del centro urbano.",
    info_utili: "Verificare segnaletica oraria, eventuali strisce blu e ordinanze stagionali.",
    foto_url: "/sfondo.png",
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

export async function handleContenutiGet(env) {
  try {
    await assicuraColonnaLivelloNotizie(env.DB);
    const notizie = await env.DB.prepare(
      "SELECT id, titolo, contenuto, categoria, IFNULL(livello, 'normale') AS livello, commenti_abilitati, creato_il FROM notizie WHERE IFNULL(visibile, 1) = 1 ORDER BY CASE IFNULL(livello, 'normale') WHEN 'breaking' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END ASC, creato_il DESC LIMIT 30"
    ).all();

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
    return Response.json({ ok: false, errore: "Errore lettura database: " + err.message }, { status: 500 });
  }
}

export async function handleFotoGet(request, url, env) {
  try {
    const sessione = await verificaAdmin(request, env);
    if (!sessione) {
      return new Response("Non autorizzato", { status: 401 });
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
    return new Response("Errore recupero foto: " + err.message, { status: 500 });
  }
}
