import {
  MAX_JSON_BODY_BYTES,
  leggiJsonEntroLimite,
  verificaStessaOrigine
} from "./http-utils.js";
import { verificaAdmin } from "./auth.js";
import {
  LUOGHI_INIZIALI,
  sanitizzaFotoUrlLuogo,
  normalizzaLivelloNotizia,
  assicuraColonnaLivelloNotizie
} from "./contenuti.js";

const STATI_AMMESSI = new Set([
  "in_attesa",
  "approvato",
  "nascosto",
  "scartato",
  "esaminata",
  "archiviata"
]);

function validaUrlFonteKb(rawUrl) {
  const val = String(rawUrl || "").trim();
  if (!val) return { ok: true, value: null };
  if (val.length > 500) {
    return { ok: false, errore: "URL fonte troppo lungo (max 500 caratteri)." };
  }
  try {
    const parsed = new URL(val);
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.username || parsed.password) {
      return { ok: false, errore: "URL fonte non valido: usa solo http:// o https://." };
    }
    return { ok: true, value: parsed.toString() };
  } catch {
    return { ok: false, errore: "URL fonte non valido: usa solo http:// o https://." };
  }
}

export async function handleAdminKbGet(request, url, env) {
  const sessione = await verificaAdmin(request, env);
  if (!sessione) return Response.json({ ok: false, errore: "Non autorizzato" }, { status: 401 });

  const q = String(url.searchParams.get("q") || "").trim().slice(0, 120);
  const categoria = String(url.searchParams.get("categoria") || "").trim().slice(0, 80);
  const visibile = String(url.searchParams.get("visibile") || "").trim();
  const pageRaw = Number(url.searchParams.get("page") || 1);
  const limitRaw = Number(url.searchParams.get("limit") || 20);
  const pageReq = Number.isInteger(pageRaw) && pageRaw >= 1 ? pageRaw : 1;
  const limit = Number.isInteger(limitRaw) && limitRaw >= 1 ? Math.min(limitRaw, 50) : 20;

  const condizioni = [];
  const params = [];

  if (q) {
    const like = `%${q}%`;
    condizioni.push(
      "(titolo LIKE ? OR doc_slug LIKE ? OR IFNULL(parole_chiave, '') LIKE ? OR contenuto LIKE ? OR IFNULL(fonte, '') LIKE ?)"
    );
    params.push(like, like, like, like, like);
  }
  if (categoria && categoria !== "tutte") {
    condizioni.push("categoria = ?");
    params.push(categoria);
  }
  if (visibile === "0" || visibile === "1") {
    condizioni.push("IFNULL(visibile, 1) = ?");
    params.push(Number(visibile));
  }

  const whereSql = condizioni.length ? `WHERE ${condizioni.join(" AND ")}` : "";

  try {
    const countRow = await env.DB.prepare(`SELECT COUNT(*) AS totale FROM kb_chunks ${whereSql}`)
      .bind(...params)
      .first();
    const totale = Number(countRow?.totale || 0);
    const totalPages = Math.max(1, Math.ceil(totale / limit));
    const page = Math.min(pageReq, totalPages);
    const offset = (page - 1) * limit;

    const rowsRes = await env.DB.prepare(
      `SELECT id, doc_slug, categoria, titolo, fonte, url_fonte, parole_chiave, contenuto, IFNULL(visibile, 1) AS visibile, aggiornato_il
       FROM kb_chunks ${whereSql}
       ORDER BY id DESC
       LIMIT ? OFFSET ?`
    )
      .bind(...params, limit, offset)
      .all();

    const catRes = await env.DB.prepare(
      "SELECT DISTINCT categoria FROM kb_chunks WHERE categoria IS NOT NULL AND TRIM(categoria) != '' ORDER BY categoria ASC"
    ).all();

    return Response.json({
      ok: true,
      chunks: rowsRes.results || [],
      totale,
      page,
      limit,
      totalPages,
      categorie: (catRes.results || []).map((r) => r.categoria)
    });
  } catch (err) {
    console.error("[admin/kb] Errore lettura kb_chunks:", err?.message || "errore sconosciuto");
    return Response.json({ ok: false, errore: "Errore lettura archivio documentazione." }, { status: 500 });
  }
}

function isCartellaTecnicaDrive(path, folder) {
  const s = `${path || ""} ${folder || ""}`.toLowerCase();
  return (
    s.includes("kb_chatbot") ||
    s.includes("albo_parghelia_archivio/_indice") ||
    s.includes("/_indice/") ||
    s.includes("da_sistemare")
  );
}

function classificaMacroDrive(name, path, folder) {
  if (isCartellaTecnicaDrive(path, folder)) return "kb_servizio";
  const p = String(path || "").toLowerCase();
  const n = String(name || "").toLowerCase();
  if (p.includes("10_pec_legalmail") || p.includes("pec") || p.includes("legalmail")) {
    return "pec";
  }
  if (p.includes("consiglio") || n.includes("c.c") || n.includes("c.cnr") || n.includes("deliberadic.c") || n.includes("delibera_cc")) {
    return "delibere_cc";
  }
  if (p.includes("giunta") || n.includes("g.c") || n.includes("g.m") || n.includes("deliberadig.") || n.includes("delibera_gc") || n.includes("delibera_gm")) {
    return "delibere_gc";
  }
  if (p.includes("determin") || n.includes("determin")) {
    return "determine";
  }
  return "fascicoli";
}

function estraiUfficioDrive(name, path) {
  const s = `${path || ""} ${name || ""}`.toLowerCase();
  const sSenzaPecConvoc = `${String(path || "").replace(/01_convocazioni_consiglio_commissioni/gi, "")} ${name || ""}`.toLowerCase();
  if (/polizia\s*locale|vigilanz|comandante|cerbero|sanzion/.test(s)) return "Polizia Locale";
  if (/finanziar|tribut|bilanci|ragioneri|economat|tari\b|imu\b|rendicont|revisor|movimentazion|capitolo\s+(entrata|spesa)|fcde|preconsuntiv/.test(s)) return "Area Finanziaria";
  if (/tecnic|ll\.?\s*pp|lavori\s*pubblic|urbanist|edilizi|manutenz|idric|fognar|ambiente|rifiut|demani|scia\b|pdc\b/.test(s)) return "Area Tecnica";
  if (/amministrativ|anagraf|stato\s*civile|elettoral|protocoll|affari\s*generali|personale|concors/.test(s)) return "Area Amministrativa";
  if (/sindac|segretari|consiglio|giunta/.test(sSenzaPecConvoc)) return "Sindaco / Segreteria";
  return "Non indicato";
}

function estraiDataIsoDrive(name, path, modTime) {
  const testo = `${name || ""} ${path || ""}`;
  // Formato YYYY-MM-DD / YYYY_MM_DD (usa confini non-digit per gestire '_' es. 2026-12-22_Prot6522)
  const mIso = testo.match(/(?:^|\D)(20[12]\d)[-_/](0[1-9]|1[0-2])[-_/](0[1-9]|[12]\d|3[01])(?:\D|$)/);
  if (mIso) return `${mIso[1]}-${mIso[2]}-${mIso[3]}`;
  // Formato DD-MM-YYYY / DD_MM_YYYY
  const mIt = testo.match(/(?:^|\D)(0[1-9]|[12]\d|3[01])[-_/](0[1-9]|1[0-2])[-_/](20[12]\d)(?:\D|$)/);
  if (mIt) return `${mIt[3]}-${mIt[2]}-${mIt[1]}`;
  // Formato compatto DDMMYYYY (es. CC23_04122026)
  const mComp = testo.match(/(?:^|\D)(0[1-9]|[12]\d|3[01])(0[1-9]|1[0-2])(20[12]\d)(?:\D|$)/);
  if (mComp) return `${mComp[3]}-${mComp[2]}-${mComp[1]}`;
  // Fallback su mod_time
  if (modTime) {
    const mMod = String(modTime).match(/^(20\d{2}-\d{2}-\d{2})/);
    if (mMod) return mMod[1];
  }
  return "";
}

export async function handleAdminDriveGet(request, url, env) {
  const sessione = await verificaAdmin(request, env);
  if (!sessione) return Response.json({ ok: false, errore: "Non autorizzato" }, { status: 401 });

  const q = String(url.searchParams.get("q") || "").trim().toLowerCase().slice(0, 120);
  const folder = String(url.searchParams.get("folder") || "").trim().slice(0, 200);
  const macro = String(url.searchParams.get("macro") || "tutte").trim().toLowerCase();
  const ufficio = String(url.searchParams.get("ufficio") || "").trim();
  const dal = String(url.searchParams.get("dal") || "").trim();
  const al = String(url.searchParams.get("al") || "").trim();
  const dalValido = /^\d{4}-\d{2}-\d{2}$/.test(dal) ? dal : "";
  const alValido = /^\d{4}-\d{2}-\d{2}$/.test(al) ? al : "";
  const includeJson = url.searchParams.get("includeJson") === "1";
  const pageRaw = Number(url.searchParams.get("page") || 1);
  const limitRaw = Number(url.searchParams.get("limit") || 50);
  const pageReq = Number.isInteger(pageRaw) && pageRaw >= 1 ? pageRaw : 1;
  const limit = Number.isInteger(limitRaw) && limitRaw >= 1 ? Math.min(limitRaw, 100) : 50;

  const whereBaseJson = includeJson ? "" : "WHERE name NOT LIKE '%_metadati.json'";

  try {
    const allRes = await env.DB.prepare(
      `SELECT id, name, path, folder, mime_type, size, mod_time, drive_url, updated_at
       FROM drive_files ${whereBaseJson}`
    ).all();

    const tutti = Array.isArray(allRes?.results) ? allRes.results : [];
    const macroCounts = {
      tutte: 0,
      delibere_cc: 0,
      delibere_gc: 0,
      determine: 0,
      pec: 0,
      fascicoli: 0,
      kb_servizio: 0
    };
    const foldersSet = new Set();
    const ufficiSet = new Set();
    let ultimoAggiornamento = null;

    const arricchiti = tutti.map((f) => {
      if (f.updated_at && (!ultimoAggiornamento || f.updated_at > ultimoAggiornamento)) {
        ultimoAggiornamento = f.updated_at;
      }
      const m = classificaMacroDrive(f.name, f.path, f.folder);
      const u = estraiUfficioDrive(f.name, f.path);
      const dataRif = estraiDataIsoDrive(f.name, f.path, f.mod_time);
      macroCounts[m] += 1;
      if (m !== "kb_servizio") {
        macroCounts.tutte += 1;
        if (macro !== "kb_servizio" && f.folder) foldersSet.add(f.folder);
      } else if (macro === "kb_servizio" && f.folder) {
        foldersSet.add(f.folder);
      }
      return { ...f, macro: m, ufficio: u, data_rif: dataRif };
    });

    // Propaga l'ufficio rilevato all'interno dello stesso pacchetto PEC:
    // se almeno un file è Area Finanziaria (o un'altra area specifica),
    // lo assegna anche agli allegati/ricevute generici ("Non indicato") della stessa cartella PEC.
    const ufficiPecPerFolder = new Map();
    for (const f of arricchiti) {
      if (f.macro !== "pec" || !f.folder || f.ufficio === "Non indicato") continue;
      if (!ufficiPecPerFolder.has(f.folder)) ufficiPecPerFolder.set(f.folder, new Set());
      ufficiPecPerFolder.get(f.folder).add(f.ufficio);
    }
    for (const f of arricchiti) {
      if (f.macro === "pec" && f.folder && f.ufficio === "Non indicato") {
        const setU = ufficiPecPerFolder.get(f.folder);
        if (setU && setU.size > 0) {
          f.ufficio = setU.has("Area Finanziaria") ? "Area Finanziaria" : Array.from(setU)[0];
        }
      }
      ufficiSet.add(f.ufficio);
    }

    const filtrati = arricchiti.filter((f) => {
      if (macro === "kb_servizio") {
        if (f.macro !== "kb_servizio") return false;
      } else if (macro && macro !== "tutte") {
        if (f.macro !== macro) return false;
      } else {
        if (f.macro === "kb_servizio") return false;
      }
      if (q) {
        const hay = `${f.name || ""} ${f.path || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (folder && folder !== "tutte" && f.folder !== folder) return false;
      if (ufficio && ufficio !== "tutti" && f.ufficio !== ufficio) return false;
      if (dalValido || alValido) {
        if (!f.data_rif) return false;
        if (dalValido && f.data_rif < dalValido) return false;
        if (alValido && f.data_rif > alValido) return false;
      }
      return true;
    });

    filtrati.sort((a, b) => {
      const da = a.data_rif || "";
      const db = b.data_rif || "";
      if (da !== db) return db.localeCompare(da);
      return String(a.name || "").localeCompare(String(b.name || ""));
    });

    const totale = filtrati.length;
    const totalPages = Math.max(1, Math.ceil(totale / limit));
    const page = Math.min(pageReq, totalPages);
    const offset = (page - 1) * limit;
    const files = filtrati.slice(offset, offset + limit);

    return Response.json({
      ok: true,
      files,
      totale,
      page,
      limit,
      totalPages,
      macro,
      macroCounts,
      folders: Array.from(foldersSet).sort((a, b) => a.localeCompare(b)),
      uffici: Array.from(ufficiSet).sort((a, b) => {
        if (a === "Non indicato") return 1;
        if (b === "Non indicato") return -1;
        return a.localeCompare(b);
      }),
      ultimoAggiornamento
    });
  } catch (err) {
    if (String(err?.message || "").includes("no such table")) {
      return Response.json({
        ok: true,
        files: [],
        totale: 0,
        page: 1,
        limit,
        totalPages: 1,
        macro,
        macroCounts: { tutte: 0, delibere_cc: 0, delibere_gc: 0, determine: 0, pec: 0, fascicoli: 0, kb_servizio: 0 },
        folders: [],
        uffici: [],
        ultimoAggiornamento: null
      });
    }
    console.error("[admin/drive] Errore lettura drive_files:", err?.message || "errore sconosciuto");
    return Response.json({ ok: false, errore: "Errore lettura indice Google Drive." }, { status: 500 });
  }
}

export async function handleAdminGet(request, env) {
  const sessione = await verificaAdmin(request, env);
  if (!sessione) return Response.json({ ok: false, errore: "Non autorizzato" }, { status: 401 });

  await assicuraColonnaLivelloNotizie(env.DB);

  const notizie = await env.DB.prepare(
    "SELECT id, categoria, titolo, IFNULL(livello, 'normale') AS livello, IFNULL(visibile, 1) AS visibile, creato_il FROM notizie ORDER BY creato_il DESC LIMIT 50"
  ).all();

  const postInAttesa = await env.DB.prepare(
    "SELECT id, categoria, titolo, contenuto, foto_key, solo_privato, stato, esito_ai, creato_il FROM post WHERE stato = 'in_attesa' ORDER BY creato_il ASC"
  ).all();

  const postGestiti = await env.DB.prepare(
    "SELECT id, categoria, titolo, contenuto, foto_key, solo_privato, stato, esito_ai, creato_il FROM post WHERE solo_privato = 0 AND stato IN ('approvato', 'nascosto') ORDER BY creato_il DESC LIMIT 50"
  ).all();

  const commentiInAttesa = await env.DB.prepare(
    "SELECT id, target_tipo, target_id, contenuto, esito_ai, creato_il FROM commenti WHERE stato = 'in_attesa' ORDER BY creato_il ASC"
  ).all();

  const segnalazioniPrivate = await env.DB.prepare(
    "SELECT id, categoria, titolo, contenuto, foto_key, solo_privato, stato, esito_ai, creato_il FROM post WHERE solo_privato = 1 AND stato != 'scartato' ORDER BY creato_il DESC LIMIT 50"
  ).all();

  let luoghi = LUOGHI_INIZIALI;
  try {
    const luoghiRes = await env.DB.prepare(
      "SELECT id, titolo, categoria, latitudine, longitudine, descrizione, info_utili, foto_url, IFNULL(visibile, 1) AS visibile, creato_il FROM luoghi ORDER BY id ASC LIMIT 100"
    ).all();
    if (luoghiRes.results && luoghiRes.results.length) {
      luoghi = luoghiRes.results;
    }
  } catch {
    luoghi = LUOGHI_INIZIALI;
  }

  return Response.json({
    ok: true,
    admin: sessione.username,
    ruolo: sessione.ruolo,
    notizie: notizie.results || [],
    postInAttesa: postInAttesa.results || [],
    postGestiti: postGestiti.results || [],
    commentiInAttesa: commentiInAttesa.results || [],
    segnalazioniPrivate: segnalazioniPrivate.results || [],
    luoghi
  });
}

export async function handleAdminPost(request, env) {
  if (!verificaStessaOrigine(request)) {
    return Response.json({ ok: false, errore: "Origine richiesta non autorizzata (CSRF)." }, { status: 403 });
  }

  const parsedJson = await leggiJsonEntroLimite(request, MAX_JSON_BODY_BYTES);
  if (!parsedJson.ok) {
    return Response.json({ ok: false, errore: parsedJson.errore }, { status: parsedJson.status });
  }

  const sessione = await verificaAdmin(request, env);
  if (!sessione) return Response.json({ ok: false, errore: "Non autorizzato" }, { status: 401 });

  const body = parsedJson.data;
  const { azione } = body;

  if (azione === "nuova_notizia") {
    await assicuraColonnaLivelloNotizie(env.DB);
    const { categoria, titolo, contenuto, commenti_abilitati, livello } = body;
    if (!titolo || !contenuto) {
      return Response.json({ ok: false, errore: "Titolo e testo obbligatori" }, { status: 400 });
    }
    const livelloPulito = normalizzaLivelloNotizia(livello);
    await env.DB.prepare(
      "INSERT INTO notizie (titolo, contenuto, categoria, livello, commenti_abilitati, visibile, creato_il) VALUES (?, ?, ?, ?, ?, 1, ?)"
    )
      .bind(titolo.trim(), contenuto.trim(), categoria || "Comunicato", livelloPulito, commenti_abilitati ? 1 : 0, new Date().toISOString())
      .run();
    return Response.json({ ok: true });
  }

  if (azione === "cambia_livello_notizia") {
    await assicuraColonnaLivelloNotizie(env.DB);
    const id = Number(body.id);
    if (!Number.isInteger(id) || id <= 0) {
      return Response.json({ ok: false, errore: "ID notizia non valido" }, { status: 400 });
    }
    const livelloPulito = normalizzaLivelloNotizia(body.livello);
    await env.DB.prepare("UPDATE notizie SET livello = ? WHERE id = ?")
      .bind(livelloPulito, id)
      .run();
    return Response.json({ ok: true });
  }

  if (azione === "elimina_notizia") {
    const id = Number(body.id);
    if (!Number.isInteger(id) || id <= 0) {
      return Response.json({ ok: false, errore: "ID notizia non valido" }, { status: 400 });
    }
    await env.DB.prepare("DELETE FROM commenti WHERE target_tipo = 'notizia' AND target_id = ?")
      .bind(id)
      .run();
    await env.DB.prepare("DELETE FROM notizie WHERE id = ?")
      .bind(id)
      .run();
    return Response.json({ ok: true });
  }

  if (azione === "toggle_notizia") {
    const { id, visibile } = body;
    await env.DB.prepare("UPDATE notizie SET visibile = ? WHERE id = ?")
      .bind(visibile ? 1 : 0, Number(id))
      .run();
    return Response.json({ ok: true });
  }

  if (azione === "modera_post") {
    const { id, stato, contenuto } = body;
    if (!STATI_AMMESSI.has(stato)) {
      return Response.json({ ok: false, errore: "Stato non valido" }, { status: 400 });
    }
    await env.DB.prepare("UPDATE post SET stato = ?, contenuto = ? WHERE id = ?")
      .bind(stato, String(contenuto || "").trim(), Number(id))
      .run();
    return Response.json({ ok: true });
  }

  if (azione === "cambia_stato_post") {
    const { id, stato } = body;
    if (!STATI_AMMESSI.has(stato)) {
      return Response.json({ ok: false, errore: "Stato non valido" }, { status: 400 });
    }
    await env.DB.prepare("UPDATE post SET stato = ? WHERE id = ?")
      .bind(stato, Number(id))
      .run();
    return Response.json({ ok: true });
  }

  if (azione === "elimina_post") {
    const { id } = body;
    const postId = Number(id);
    const record = await env.DB.prepare("SELECT foto_key FROM post WHERE id = ?").bind(postId).first();
    if (record?.foto_key && env.FOTO_BUCKET) {
      await env.FOTO_BUCKET.delete(record.foto_key);
    }
    await env.DB.prepare("DELETE FROM commenti WHERE target_tipo = 'post' AND target_id = ?")
      .bind(postId)
      .run();
    await env.DB.prepare("DELETE FROM post WHERE id = ?")
      .bind(postId)
      .run();
    return Response.json({ ok: true });
  }

  if (azione === "modera_commento") {
    const { id, stato, contenuto } = body;
    if (!STATI_AMMESSI.has(stato)) {
      return Response.json({ ok: false, errore: "Stato non valido" }, { status: 400 });
    }
    await env.DB.prepare("UPDATE commenti SET stato = ?, contenuto = ? WHERE id = ?")
      .bind(stato, String(contenuto || "").trim(), Number(id))
      .run();
    return Response.json({ ok: true });
  }

  if (azione === "nuovo_luogo" || azione === "modifica_luogo") {
    const id = Number(body.id);
    const titolo = String(body.titolo || "").trim().slice(0, 140);
    const categoria = String(body.categoria || "Servizi").trim().slice(0, 60);
    const lat = Number(body.latitudine);
    const lng = Number(body.longitudine);
    const descrizione = String(body.descrizione || "").trim().slice(0, 2000);
    const infoUtili = String(body.info_utili || "").trim().slice(0, 1000);
    const fotoUrl = sanitizzaFotoUrlLuogo(body.foto_url);
    const visibile = body.visibile === false || Number(body.visibile) === 0 ? 0 : 1;

    if (!titolo || !descrizione || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return Response.json({ ok: false, errore: "Dati luogo o coordinate non validi" }, { status: 400 });
    }

    if (azione === "nuovo_luogo") {
      await env.DB.prepare(
        "INSERT INTO luoghi (titolo, categoria, latitudine, longitudine, descrizione, info_utili, foto_url, visibile, creato_il) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(titolo, categoria, lat, lng, descrizione, infoUtili, fotoUrl, visibile, new Date().toISOString()).run();
    } else {
      if (!Number.isInteger(id) || id <= 0) {
        return Response.json({ ok: false, errore: "ID luogo non valido" }, { status: 400 });
      }
      await env.DB.prepare(
        "UPDATE luoghi SET titolo = ?, categoria = ?, latitudine = ?, longitudine = ?, descrizione = ?, info_utili = ?, foto_url = ?, visibile = ? WHERE id = ?"
      ).bind(titolo, categoria, lat, lng, descrizione, infoUtili, fotoUrl, visibile, id).run();
    }
    return Response.json({ ok: true });
  }

  if (azione === "toggle_luogo") {
    await env.DB.prepare("UPDATE luoghi SET visibile = ? WHERE id = ?")
      .bind(body.visibile ? 1 : 0, Number(body.id))
      .run();
    return Response.json({ ok: true });
  }

  if (azione === "elimina_luogo") {
    await env.DB.prepare("DELETE FROM luoghi WHERE id = ?")
      .bind(Number(body.id))
      .run();
    return Response.json({ ok: true });
  }

  if (azione === "nuovo_kb_chunk" || azione === "modifica_kb_chunk") {
    const id = Number(body.id);
    const docSlug = String(body.doc_slug || "").trim().slice(0, 120);
    const categoria = String(body.categoria || "").trim().slice(0, 80);
    const titolo = String(body.titolo || "").trim().slice(0, 200);
    const fonte = String(body.fonte || "").trim().slice(0, 150);
    const paroleChiave = String(body.parole_chiave || "").trim().slice(0, 300);
    const contenuto = String(body.contenuto || "").trim().slice(0, 12000);
    const visibile = body.visibile === false || Number(body.visibile) === 0 ? 0 : 1;

    if (!docSlug || !categoria || !titolo || !contenuto) {
      return Response.json(
        { ok: false, errore: "Compila doc_slug, categoria, titolo e contenuto." },
        { status: 400 }
      );
    }

    const urlCheck = validaUrlFonteKb(body.url_fonte);
    if (!urlCheck.ok) {
      return Response.json({ ok: false, errore: urlCheck.errore }, { status: 400 });
    }

    const adesso = new Date().toISOString();
    if (azione === "nuovo_kb_chunk") {
      await env.DB.prepare(
        `INSERT INTO kb_chunks (doc_slug, categoria, titolo, fonte, url_fonte, parole_chiave, contenuto, visibile, aggiornato_il)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(docSlug, categoria, titolo, fonte, urlCheck.value, paroleChiave, contenuto, visibile, adesso)
        .run();
    } else {
      if (!Number.isInteger(id) || id <= 0) {
        return Response.json({ ok: false, errore: "ID chunk non valido." }, { status: 400 });
      }
      await env.DB.prepare(
        `UPDATE kb_chunks
         SET doc_slug = ?, categoria = ?, titolo = ?, fonte = ?, url_fonte = ?, parole_chiave = ?, contenuto = ?, visibile = ?, aggiornato_il = ?
         WHERE id = ?`
      )
        .bind(docSlug, categoria, titolo, fonte, urlCheck.value, paroleChiave, contenuto, visibile, adesso, id)
        .run();
    }
    return Response.json({ ok: true });
  }

  if (azione === "toggle_kb_chunk") {
    const id = Number(body.id);
    if (!Number.isInteger(id) || id <= 0) {
      return Response.json({ ok: false, errore: "ID chunk non valido." }, { status: 400 });
    }
    const visibile = body.visibile === false || Number(body.visibile) === 0 ? 0 : 1;
    await env.DB.prepare("UPDATE kb_chunks SET visibile = ?, aggiornato_il = ? WHERE id = ?")
      .bind(visibile, new Date().toISOString(), id)
      .run();
    return Response.json({ ok: true });
  }

  if (azione === "elimina_kb_chunk") {
    const id = Number(body.id);
    if (!Number.isInteger(id) || id <= 0) {
      return Response.json({ ok: false, errore: "ID chunk non valido." }, { status: 400 });
    }
    await env.DB.prepare("DELETE FROM kb_chunks WHERE id = ?")
      .bind(id)
      .run();
    return Response.json({ ok: true });
  }

  return Response.json({ ok: false, errore: "Azione non valida" }, { status: 400 });
}
