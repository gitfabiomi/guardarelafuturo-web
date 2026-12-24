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

const SQL_IS_TECNICA =
  "(LOWER(path) LIKE '%kb_chatbot%' OR LOWER(path) LIKE '%albo_parghelia_archivio/_indice%' OR LOWER(path) LIKE '%/_indice/%' OR LOWER(path) LIKE '%da_sistemare%')";

const SQL_IS_CC =
  "(LOWER(path) LIKE '%consiglio%' OR LOWER(name) LIKE '%c.c%' OR LOWER(name) LIKE '%c.cnr%' OR LOWER(name) LIKE '%deliberadic.c%' OR LOWER(name) LIKE '%delibera_cc%')";

const SQL_IS_GC =
  "(LOWER(path) LIKE '%giunta%' OR LOWER(name) LIKE '%g.c%' OR LOWER(name) LIKE '%g.m%' OR LOWER(name) LIKE '%deliberadig.%' OR LOWER(name) LIKE '%delibera_gc%' OR LOWER(name) LIKE '%delibera_gm%')";

const SQL_IS_PEC =
  "(LOWER(path) LIKE '%pec%' OR LOWER(path) LIKE '%legalmail%')";

function sqlCondizioneMacro(macro) {
  switch (macro) {
    case "kb_servizio":
      return SQL_IS_TECNICA;
    case "delibere_cc":
      return `(NOT ${SQL_IS_TECNICA} AND ${SQL_IS_CC})`;
    case "delibere_gc":
      return `(NOT ${SQL_IS_TECNICA} AND NOT ${SQL_IS_CC} AND ${SQL_IS_GC})`;
    case "pec":
      return `(NOT ${SQL_IS_TECNICA} AND NOT ${SQL_IS_CC} AND NOT ${SQL_IS_GC} AND ${SQL_IS_PEC})`;
    case "fascicoli":
      return `(NOT ${SQL_IS_TECNICA} AND NOT ${SQL_IS_CC} AND NOT ${SQL_IS_GC} AND NOT ${SQL_IS_PEC})`;
    default:
      // Vista pubblica/predefinita: esclude sempre le cartelle tecniche
      return `NOT ${SQL_IS_TECNICA}`;
  }
}

export async function handleAdminDriveGet(request, url, env) {
  const sessione = await verificaAdmin(request, env);
  if (!sessione) return Response.json({ ok: false, errore: "Non autorizzato" }, { status: 401 });

  const q = String(url.searchParams.get("q") || "").trim().slice(0, 120);
  const folder = String(url.searchParams.get("folder") || "").trim().slice(0, 200);
  const macro = String(url.searchParams.get("macro") || "tutte").trim().toLowerCase();
  const includeJson = url.searchParams.get("includeJson") === "1";
  const pageRaw = Number(url.searchParams.get("page") || 1);
  const limitRaw = Number(url.searchParams.get("limit") || 50);
  const pageReq = Number.isInteger(pageRaw) && pageRaw >= 1 ? pageRaw : 1;
  const limit = Number.isInteger(limitRaw) && limitRaw >= 1 ? Math.min(limitRaw, 100) : 50;

  const condizioni = [];
  const params = [];

  if (!includeJson) {
    condizioni.push("name NOT LIKE '%_metadati.json'");
  }
  condizioni.push(sqlCondizioneMacro(macro));

  if (q) {
    const like = `%${q}%`;
    condizioni.push("(name LIKE ? OR path LIKE ?)");
    params.push(like, like);
  }
  if (folder && folder !== "tutte") {
    condizioni.push("folder = ?");
    params.push(folder);
  }

  const whereSql = condizioni.length ? `WHERE ${condizioni.join(" AND ")}` : "";
  const whereBaseJson = includeJson ? "1=1" : "name NOT LIKE '%_metadati.json'";

  try {
    const countRow = await env.DB.prepare(`SELECT COUNT(*) AS totale FROM drive_files ${whereSql}`)
      .bind(...params)
      .first();
    const totale = Number(countRow?.totale || 0);
    const totalPages = Math.max(1, Math.ceil(totale / limit));
    const page = Math.min(pageReq, totalPages);
    const offset = (page - 1) * limit;

    const rowsRes = await env.DB.prepare(
      `SELECT id, name, path, folder, mime_type, size, mod_time, drive_url, updated_at
       FROM drive_files ${whereSql}
       ORDER BY mod_time DESC, name ASC
       LIMIT ? OFFSET ?`
    )
      .bind(...params, limit, offset)
      .all();

    const foldersWhere = macro === "kb_servizio"
      ? `WHERE ${whereBaseJson} AND ${SQL_IS_TECNICA}`
      : `WHERE ${whereBaseJson} AND NOT ${SQL_IS_TECNICA}`;
    const foldersRes = await env.DB.prepare(
      `SELECT DISTINCT folder FROM drive_files ${foldersWhere} AND folder IS NOT NULL AND TRIM(folder) != '' ORDER BY folder ASC`
    ).all();

    const countsRow = await env.DB.prepare(
      `SELECT
         SUM(CASE WHEN NOT ${SQL_IS_TECNICA} THEN 1 ELSE 0 END) AS tutte,
         SUM(CASE WHEN NOT ${SQL_IS_TECNICA} AND ${SQL_IS_CC} THEN 1 ELSE 0 END) AS delibere_cc,
         SUM(CASE WHEN NOT ${SQL_IS_TECNICA} AND NOT ${SQL_IS_CC} AND ${SQL_IS_GC} THEN 1 ELSE 0 END) AS delibere_gc,
         SUM(CASE WHEN NOT ${SQL_IS_TECNICA} AND NOT ${SQL_IS_CC} AND NOT ${SQL_IS_GC} AND ${SQL_IS_PEC} THEN 1 ELSE 0 END) AS pec,
         SUM(CASE WHEN NOT ${SQL_IS_TECNICA} AND NOT ${SQL_IS_CC} AND NOT ${SQL_IS_GC} AND NOT ${SQL_IS_PEC} THEN 1 ELSE 0 END) AS fascicoli,
         SUM(CASE WHEN ${SQL_IS_TECNICA} THEN 1 ELSE 0 END) AS kb_servizio
       FROM drive_files
       WHERE ${whereBaseJson}`
    ).first();

    const lastRow = await env.DB.prepare("SELECT MAX(updated_at) AS ultimo FROM drive_files").first();

    return Response.json({
      ok: true,
      files: rowsRes.results || [],
      totale,
      page,
      limit,
      totalPages,
      macro,
      macroCounts: {
        tutte: Number(countsRow?.tutte || 0),
        delibere_cc: Number(countsRow?.delibere_cc || 0),
        delibere_gc: Number(countsRow?.delibere_gc || 0),
        pec: Number(countsRow?.pec || 0),
        fascicoli: Number(countsRow?.fascicoli || 0),
        kb_servizio: Number(countsRow?.kb_servizio || 0)
      },
      folders: (foldersRes.results || []).map((r) => r.folder),
      ultimoAggiornamento: lastRow?.ultimo || null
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
        macroCounts: { tutte: 0, delibere_cc: 0, delibere_gc: 0, pec: 0, fascicoli: 0, kb_servizio: 0 },
        folders: [],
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
