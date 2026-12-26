import {
  MAX_JSON_BODY_BYTES,
  leggiJsonEntroLimite,
  verificaStessaOrigine
} from "./http-utils.js";
import {
  requirePermission,
  PERMESSI_CATALOGO,
  PERMESSI_ASSEGNABILI,
  PRESET_PERMESSI,
  generaPasswordHash,
  generaPasswordTemporanea,
  generaTotpSecretBase32,
  costruisciOtpauthUri,
  validaEmailAdmin,
  inviaEmailCredenzialiNuovoAdmin,
  inviaEmailPasswordProvvisoria,
  inviaEmailConfigurazioneTotp
} from "./auth.js";
import {
  LUOGHI_INIZIALI,
  sanitizzaFotoUrlLuogo,
  normalizzaLivelloNotizia,
  assicuraColonnaLivelloNotizie
} from "./contenuti.js";
import { inviaNotificaAuditRbac } from "./telegram.js";
import { AI_MODELS, eseguiModelloAi, estraiTestoRispostaAi } from "./ai-models.js";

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
  const auth = await requirePermission(request, env, "kb.manage");
  if (!auth.ok) return auth.response;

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
  const macroRichiesta = String(url.searchParams.get("macro") || "tutte").trim().toLowerCase();
  const permRichiesto = macroRichiesta === "pec" ? "pec.read" : "albo.read";
  const auth = await requirePermission(request, env, permRichiesto);
  if (!auth.ok) return auth.response;
  const haPecRead =
    auth.sessione.isSuperAdmin ||
    (Array.isArray(auth.sessione.permissions) && auth.sessione.permissions.includes("pec.read"));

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

    const arricchiti = [];
    for (const f of tutti) {
      const m = classificaMacroDrive(f.name, f.path, f.folder);
      if (m === "pec" && !haPecRead) continue;
      if (f.updated_at && (!ultimoAggiornamento || f.updated_at > ultimoAggiornamento)) {
        ultimoAggiornamento = f.updated_at;
      }
      const u = estraiUfficioDrive(f.name, f.path);
      const dataRif = estraiDataIsoDrive(f.name, f.path, f.mod_time);
      macroCounts[m] += 1;
      if (m !== "kb_servizio") {
        macroCounts.tutte += 1;
        if (macro !== "kb_servizio" && f.folder) foldersSet.add(f.folder);
      } else if (macro === "kb_servizio" && f.folder) {
        foldersSet.add(f.folder);
      }
      arricchiti.push({ ...f, macro: m, ufficio: u, data_rif: dataRif });
    }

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
  const auth = await requirePermission(request, env, "dashboard.view");
  if (!auth.ok) return auth.response;
  const sessione = auth.sessione;
  const haSegnalazioni = sessione.isSuperAdmin || sessione.permissions.includes("segnalazioni.read");

  await assicuraColonnaLivelloNotizie(env.DB);

  const notizie = await env.DB.prepare(
    "SELECT id, categoria, titolo, contenuto, IFNULL(livello, 'normale') AS livello, IFNULL(commenti_abilitati, 1) AS commenti_abilitati, IFNULL(visibile, 1) AS visibile, creato_il FROM notizie ORDER BY creato_il DESC LIMIT 50"
  ).all();

  let postInAttesa = { results: [] };
  let postGestiti = { results: [] };
  let commentiInAttesa = { results: [] };
  let segnalazioniPrivate = { results: [] };
  if (haSegnalazioni) {
    postInAttesa = await env.DB.prepare(
      "SELECT id, categoria, titolo, contenuto, foto_key, solo_privato, stato, esito_ai, IFNULL(ufficio_competente, 'Altro') AS ufficio_competente, IFNULL(urgenza, 'media') AS urgenza, creato_il FROM post WHERE stato = 'in_attesa' ORDER BY creato_il ASC"
    ).all();

    postGestiti = await env.DB.prepare(
      "SELECT id, categoria, titolo, contenuto, foto_key, solo_privato, stato, esito_ai, IFNULL(ufficio_competente, 'Altro') AS ufficio_competente, IFNULL(urgenza, 'media') AS urgenza, creato_il FROM post WHERE solo_privato = 0 AND stato IN ('approvato', 'nascosto') ORDER BY creato_il DESC LIMIT 50"
    ).all();

    commentiInAttesa = await env.DB.prepare(
      "SELECT id, target_tipo, target_id, contenuto, esito_ai, creato_il FROM commenti WHERE stato = 'in_attesa' ORDER BY creato_il ASC"
    ).all();

    segnalazioniPrivate = await env.DB.prepare(
      "SELECT id, categoria, titolo, contenuto, foto_key, solo_privato, stato, esito_ai, IFNULL(ufficio_competente, 'Altro') AS ufficio_competente, IFNULL(urgenza, 'media') AS urgenza, creato_il FROM post WHERE solo_privato = 1 AND stato != 'scartato' ORDER BY creato_il DESC LIMIT 50"
    ).all();
  }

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
    displayName: sessione.displayName || sessione.username,
    ruolo: sessione.ruolo,
    role: sessione.role,
    isSuperAdmin: Boolean(sessione.isSuperAdmin),
    provider: sessione.provider || "local",
    mustChangePassword: Boolean(sessione.mustChangePassword),
    permissions: sessione.permissions || [],
    permessiCatalogo: PERMESSI_CATALOGO,
    notizie: notizie.results || [],
    postInAttesa: postInAttesa.results || [],
    postGestiti: postGestiti.results || [],
    commentiInAttesa: commentiInAttesa.results || [],
    segnalazioniPrivate: segnalazioniPrivate.results || [],
    luoghi
  });
}

function permessoPerAzioneAdmin(azione) {
  if (["modera_post", "cambia_stato_post", "elimina_post", "modera_commento"].includes(azione)) {
    return "segnalazioni.write";
  }
  if ([
    "nuovo_kb_chunk",
    "modifica_kb_chunk",
    "toggle_kb_chunk",
    "elimina_kb_chunk",
    "nuova_notizia",
    "modifica_notizia",
    "toggle_notizia",
    "cambia_livello_notizia",
    "elimina_notizia",
    "nuovo_luogo",
    "modifica_luogo",
    "toggle_luogo",
    "elimina_luogo"
  ].includes(azione)) {
    return "kb.manage";
  }
  return null;
}

export async function handleAdminPost(request, env) {
  if (!verificaStessaOrigine(request)) {
    return Response.json({ ok: false, errore: "Origine richiesta non autorizzata (CSRF)." }, { status: 403 });
  }

  const parsedJson = await leggiJsonEntroLimite(request, MAX_JSON_BODY_BYTES);
  if (!parsedJson.ok) {
    return Response.json({ ok: false, errore: parsedJson.errore }, { status: parsedJson.status });
  }

  const body = parsedJson.data;
  const { azione } = body;
  const permRichiesto = permessoPerAzioneAdmin(azione);
  if (!permRichiesto) {
    const authBase = await requirePermission(request, env, "dashboard.view");
    if (!authBase.ok) return authBase.response;
    return Response.json({ ok: false, errore: "Azione non valida" }, { status: 400 });
  }

  const auth = await requirePermission(request, env, permRichiesto);
  if (!auth.ok) return auth.response;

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

  if (azione === "modifica_notizia") {
    await assicuraColonnaLivelloNotizie(env.DB);
    const id = Number(body.id);
    if (!Number.isInteger(id) || id <= 0) {
      return Response.json({ ok: false, errore: "ID notizia non valido" }, { status: 400 });
    }
    const titolo = String(body.titolo || "").trim().slice(0, 150);
    const contenuto = String(body.contenuto || "").trim().slice(0, 8000);
    if (!titolo || !contenuto) {
      return Response.json({ ok: false, errore: "Titolo e testo obbligatori" }, { status: 400 });
    }
    const categoria = String(body.categoria || "").trim().slice(0, 80) || "Comunicato";
    const livelloPulito = normalizzaLivelloNotizia(body.livello);
    const commentiAbilitati = body.commenti_abilitati ? 1 : 0;

    await env.DB.prepare(
      "UPDATE notizie SET titolo = ?, contenuto = ?, categoria = ?, livello = ?, commenti_abilitati = ? WHERE id = ?"
    )
      .bind(titolo, contenuto, categoria, livelloPulito, commentiAbilitati, id)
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

// ==========================================
// RBAC & GESTIONE AMMINISTRATORI (SOLO SUPER ADMIN)
// ==========================================
async function registraAuditAdmin(env, actor, action, targetUsername, details = {}) {
  try {
    await env.DB.prepare(
      "INSERT INTO admin_audit_log (actor, action, target_username, details_json, created_at) VALUES (?, ?, ?, ?, ?)"
    )
      .bind(
        String(actor || "unknown"),
        String(action || "unknown"),
        targetUsername ? String(targetUsername) : null,
        JSON.stringify(details || {}),
        new Date().toISOString()
      )
      .run();
  } catch (err) {
    console.error("[audit] Errore scrittura admin_audit_log:", err?.message || "errore sconosciuto");
  }
  await inviaNotificaAuditRbac(env, { actor, action, targetUsername, details }).catch(() => {});
}

function filtraPermessiAssegnabili(input) {
  if (!Array.isArray(input)) return [];
  const puliti = new Set();
  for (const p of input) {
    const key = String(p || "").trim();
    if (PERMESSI_ASSEGNABILI.includes(key)) {
      puliti.add(key);
    }
  }
  return Array.from(puliti);
}

export async function handleAdminUsersGet(request, env) {
  const auth = await requirePermission(request, env, "admins.manage");
  if (!auth.ok) return auth.response;

  try {
    const usersRes = await env.DB.prepare(
      `SELECT id, username, display_name, email, role, totp_enabled, is_active, must_change_password, created_at, last_login_at
       FROM admin_users
       ORDER BY id ASC`
    ).all();

    const permsRes = await env.DB.prepare(
      "SELECT user_id, perm_key FROM admin_permissions ORDER BY perm_key ASC"
    ).all();

    const permMap = new Map();
    for (const r of permsRes?.results || []) {
      const uid = Number(r.user_id);
      if (!permMap.has(uid)) permMap.set(uid, []);
      permMap.get(uid).push(String(r.perm_key));
    }

    const users = (usersRes?.results || []).map((u) => ({
      id: Number(u.id),
      username: u.username,
      display_name: u.display_name,
      email: u.email || "",
      role: u.role,
      totp_enabled: Number(u.totp_enabled) === 1,
      is_active: Number(u.is_active) === 1,
      must_change_password: Number(u.must_change_password) === 1,
      created_at: u.created_at,
      last_login_at: u.last_login_at || null,
      permissions: u.role === "super_admin" ? [...PERMESSI_CATALOGO] : (permMap.get(Number(u.id)) || [])
    }));

    return Response.json({
      ok: true,
      currentSuperAdmin: {
        username: auth.sessione.username,
        provider: auth.sessione.provider || "github",
        role: auth.sessione.role
      },
      users,
      assignablePermissions: PERMESSI_ASSEGNABILI,
      presets: PRESET_PERMESSI
    });
  } catch (err) {
    console.error("[admin/users] Errore lettura:", err?.message || "errore sconosciuto");
    return Response.json({ ok: false, errore: "Errore lettura amministratori." }, { status: 500 });
  }
}

export async function handleAdminUsersPost(request, env) {
  if (!verificaStessaOrigine(request)) {
    return Response.json({ ok: false, errore: "Origine richiesta non autorizzata (CSRF)." }, { status: 403 });
  }

  const auth = await requirePermission(request, env, "admins.manage");
  if (!auth.ok) return auth.response;

  const parsedJson = await leggiJsonEntroLimite(request, MAX_JSON_BODY_BYTES);
  if (!parsedJson.ok) {
    return Response.json({ ok: false, errore: parsedJson.errore }, { status: parsedJson.status });
  }

  const body = parsedJson.data || {};
  const username = String(body.username || "").trim().toLowerCase();
  const displayName = String(body.display_name || "").trim().slice(0, 80);
  const emailCheck = validaEmailAdmin(body.email);
  if (!emailCheck.ok) {
    return Response.json({ ok: false, errore: emailCheck.errore }, { status: 400 });
  }

  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    return Response.json(
      { ok: false, errore: "Username non valido (3-32 caratteri: lettere minuscole, numeri, ., _, -)." },
      { status: 400 }
    );
  }
  if (!displayName) {
    return Response.json({ ok: false, errore: "Nome visualizzato obbligatorio." }, { status: 400 });
  }

  let permissions = [];
  if (body.preset && PRESET_PERMESSI[body.preset]) {
    permissions = [...PRESET_PERMESSI[body.preset]];
  } else {
    permissions = filtraPermessiAssegnabili(body.permissions);
  }
  if (permissions.length === 0) {
    permissions = ["dashboard.view"];
  }

  try {
    const existing = await env.DB.prepare("SELECT id FROM admin_users WHERE LOWER(username) = LOWER(?) LIMIT 1")
      .bind(username)
      .first();
    if (existing) {
      return Response.json({ ok: false, errore: "Esiste già un amministratore con questo username." }, { status: 409 });
    }

    const tempPassword = generaPasswordTemporanea(16);
    const passwordHash = await generaPasswordHash(tempPassword);
    const totpSecret = generaTotpSecretBase32(20);
    const otpauthUri = costruisciOtpauthUri(username, totpSecret);
    const adesso = new Date().toISOString();

    const ins = await env.DB.prepare(
      `INSERT INTO admin_users (username, display_name, email, role, password_hash, totp_secret, totp_enabled, is_active, must_change_password, created_at)
       VALUES (?, ?, ?, 'admin', ?, ?, 1, 1, 1, ?)`
    )
      .bind(username, displayName, emailCheck.value, passwordHash, totpSecret, adesso)
      .run();

    const userId = Number(ins?.meta?.last_row_id);
    if (!Number.isInteger(userId) || userId <= 0) {
      return Response.json({ ok: false, errore: "Impossibile creare l'account." }, { status: 500 });
    }

    for (const perm of permissions) {
      await env.DB.prepare(
        "INSERT OR IGNORE INTO admin_permissions (user_id, perm_key, granted_at) VALUES (?, ?, ?)"
      )
        .bind(userId, perm, adesso)
        .run();
    }

    await registraAuditAdmin(env, auth.sessione.username, "user.create", username, {
      display_name: displayName,
      preset: body.preset || null,
      permissions
    });

    let emailSent = false;
    let emailError = "Nessuna email associata.";
    if (emailCheck.value) {
      const areaUrl = `${new URL(request.url).origin}/areariservata/`;
      const emailRes = await inviaEmailCredenzialiNuovoAdmin(env, {
        email: emailCheck.value,
        username,
        displayName,
        tempPassword,
        totpSecret,
        areaUrl
      });
      emailSent = emailRes.emailSent;
      emailError = emailRes.emailError;
      await registraAuditAdmin(
        env,
        auth.sessione.username,
        emailSent ? "user.email_sent" : "user.email_failed",
        username,
        { tipo: "credenziali_3_email", ...(emailError ? { error: emailError } : {}) }
      );
    }

    return Response.json({
      ok: true,
      user: {
        id: userId,
        username,
        display_name: displayName,
        email: emailCheck.value || "",
        role: "admin",
        totp_enabled: true,
        is_active: true,
        must_change_password: true,
        created_at: adesso,
        last_login_at: null,
        permissions
      },
      tempPassword,
      totpSecret,
      otpauthUri,
      emailSent,
      emailError
    }, { status: 201 });
  } catch (err) {
    console.error("[admin/users] Errore creazione:", err?.message || "errore sconosciuto");
    return Response.json({ ok: false, errore: "Errore creazione amministratore." }, { status: 500 });
  }
}

export async function handleAdminUsersPatch(request, url, env) {
  if (!verificaStessaOrigine(request)) {
    return Response.json({ ok: false, errore: "Origine richiesta non autorizzata (CSRF)." }, { status: 403 });
  }

  const auth = await requirePermission(request, env, "admins.manage");
  if (!auth.ok) return auth.response;

  const idStr = url.pathname.replace(/^\/api\/admin\/users\//, "").trim();
  const userId = Number(idStr);
  if (!Number.isInteger(userId) || userId <= 0) {
    return Response.json({ ok: false, errore: "ID amministratore non valido." }, { status: 400 });
  }

  const parsedJson = await leggiJsonEntroLimite(request, MAX_JSON_BODY_BYTES);
  if (!parsedJson.ok) {
    return Response.json({ ok: false, errore: parsedJson.errore }, { status: parsedJson.status });
  }

  const body = parsedJson.data || {};
  const adesso = new Date().toISOString();

  try {
    const target = await env.DB.prepare(
      "SELECT id, username, display_name, email, role, is_active FROM admin_users WHERE id = ? LIMIT 1"
    )
      .bind(userId)
      .first();
    if (!target) {
      return Response.json({ ok: false, errore: "Amministratore non trovato." }, { status: 404 });
    }

    // Guardrail anti-lockout: non è consentito sospendere, degradare o modificare i permessi di un super_admin
    if (target.role === "super_admin") {
      return Response.json(
        { ok: false, errore: "L'account super_admin non può essere sospeso né degradato." },
        { status: 403 }
      );
    }

    const risposta = { ok: true };
    let emailCorrente = target.email || "";

    if (typeof body.display_name === "string" && body.display_name.trim()) {
      const nuovoNome = body.display_name.trim().slice(0, 80);
      await env.DB.prepare("UPDATE admin_users SET display_name = ? WHERE id = ?")
        .bind(nuovoNome, userId)
        .run();
    }

    if (body.email !== undefined) {
      const emailCheck = validaEmailAdmin(body.email);
      if (!emailCheck.ok) {
        return Response.json({ ok: false, errore: emailCheck.errore }, { status: 400 });
      }
      await env.DB.prepare("UPDATE admin_users SET email = ? WHERE id = ?")
        .bind(emailCheck.value, userId)
        .run();
      emailCorrente = emailCheck.value || "";
      await registraAuditAdmin(env, auth.sessione.username, "user.update_email", target.username, {
        email: emailCheck.value || ""
      });
    }

    if (Array.isArray(body.permissions)) {
      const permissions = filtraPermessiAssegnabili(body.permissions);
      await env.DB.prepare("DELETE FROM admin_permissions WHERE user_id = ?").bind(userId).run();
      for (const perm of permissions) {
        await env.DB.prepare(
          "INSERT OR IGNORE INTO admin_permissions (user_id, perm_key, granted_at) VALUES (?, ?, ?)"
        )
          .bind(userId, perm, adesso)
          .run();
      }
      await registraAuditAdmin(env, auth.sessione.username, "user.update_perms", target.username, { permissions });
    }

    if (typeof body.is_active === "boolean" || body.is_active === 0 || body.is_active === 1) {
      const attivo = body.is_active === true || body.is_active === 1 ? 1 : 0;
      await env.DB.prepare(
        attivo
          ? "UPDATE admin_users SET is_active = 1 WHERE id = ?"
          : "UPDATE admin_users SET is_active = 0, session_version = COALESCE(session_version, 1) + 1 WHERE id = ?"
      )
        .bind(userId)
        .run();
      await registraAuditAdmin(
        env,
        auth.sessione.username,
        attivo ? "user.activate" : "user.suspend",
        target.username,
        {}
      );
    }

    if (body.reset_password === true) {
      const tempPassword = generaPasswordTemporanea(16);
      const passwordHash = await generaPasswordHash(tempPassword);
      await env.DB.prepare(
        "UPDATE admin_users SET password_hash = ?, must_change_password = 1, session_version = COALESCE(session_version, 1) + 1 WHERE id = ?"
      )
        .bind(passwordHash, userId)
        .run();
      risposta.tempPassword = tempPassword;
      if (emailCorrente) {
        const emailRes = await inviaEmailPasswordProvvisoria(env, {
          email: emailCorrente,
          username: target.username,
          displayName: target.display_name,
          tempPassword
        });
        risposta.emailSent = emailRes.emailSent;
        risposta.emailError = emailRes.emailError;
        await registraAuditAdmin(
          env,
          auth.sessione.username,
          emailRes.emailSent ? "user.email_sent" : "user.email_failed",
          target.username,
          { tipo: "reset_password", ...(emailRes.emailError ? { error: emailRes.emailError } : {}) }
        );
      } else {
        risposta.emailSent = false;
        risposta.emailError = "Nessuna email associata.";
      }
      await registraAuditAdmin(env, auth.sessione.username, "user.reset_password", target.username, {});
    }

    if (body.reset_totp === true) {
      const totpSecret = generaTotpSecretBase32(20);
      const otpauthUri = costruisciOtpauthUri(target.username, totpSecret);
      await env.DB.prepare(
        "UPDATE admin_users SET totp_secret = ?, totp_enabled = 1, session_version = COALESCE(session_version, 1) + 1 WHERE id = ?"
      )
        .bind(totpSecret, userId)
        .run();
      risposta.totpSecret = totpSecret;
      risposta.otpauthUri = otpauthUri;
      if (emailCorrente) {
        const emailRes = await inviaEmailConfigurazioneTotp(env, {
          email: emailCorrente,
          username: target.username,
          displayName: target.display_name,
          totpSecret
        });
        risposta.emailSent = emailRes.emailSent;
        risposta.emailError = emailRes.emailError;
        await registraAuditAdmin(
          env,
          auth.sessione.username,
          emailRes.emailSent ? "user.email_sent" : "user.email_failed",
          target.username,
          { tipo: "reset_totp", ...(emailRes.emailError ? { error: emailRes.emailError } : {}) }
        );
      } else {
        risposta.emailSent = false;
        risposta.emailError = "Nessuna email associata.";
      }
      await registraAuditAdmin(env, auth.sessione.username, "user.reset_totp", target.username, {});
    }

    return Response.json(risposta);
  } catch (err) {
    console.error("[admin/users] Errore aggiornamento:", err?.message || "errore sconosciuto");
    return Response.json({ ok: false, errore: "Errore aggiornamento amministratore." }, { status: 500 });
  }
}

export async function handleAdminUsersDelete(request, url, env) {
  if (!verificaStessaOrigine(request)) {
    return Response.json({ ok: false, errore: "Origine richiesta non autorizzata (CSRF)." }, { status: 403 });
  }

  const auth = await requirePermission(request, env, "admins.manage");
  if (!auth.ok) return auth.response;

  const idStr = url.pathname.replace(/^\/api\/admin\/users\//, "").trim();
  const userId = Number(idStr);
  if (!Number.isInteger(userId) || userId <= 0) {
    return Response.json({ ok: false, errore: "ID amministratore non valido." }, { status: 400 });
  }

  try {
    const target = await env.DB.prepare(
      "SELECT id, username, display_name, email, role, is_active FROM admin_users WHERE id = ? LIMIT 1"
    )
      .bind(userId)
      .first();
    if (!target) {
      return Response.json({ ok: false, errore: "Amministratore non trovato." }, { status: 404 });
    }

    if (target.role === "super_admin") {
      return Response.json(
        { ok: false, errore: "Impossibile eliminare un account super_admin." },
        { status: 403 }
      );
    }

    if (
      (auth.sessione.id && Number(auth.sessione.id) === userId) ||
      String(target.username || "").toLowerCase() === String(auth.sessione.username || "").toLowerCase()
    ) {
      return Response.json(
        { ok: false, errore: "Non puoi eliminare il tuo stesso account corrente." },
        { status: 400 }
      );
    }

    if (auth.sessione.provider !== "github" && Number(target.is_active) === 1) {
      const cnt = await env.DB.prepare("SELECT COUNT(*) AS n FROM admin_users WHERE is_active = 1").first();
      if (Number(cnt?.n || 0) <= 1) {
        return Response.json(
          { ok: false, errore: "Impossibile eliminare l'ultimo amministratore attivo." },
          { status: 400 }
        );
      }
    }

    await env.DB.prepare("DELETE FROM password_reset_tokens WHERE user_id = ?").bind(userId).run();
    await env.DB.prepare("DELETE FROM admin_permissions WHERE user_id = ?").bind(userId).run();
    await env.DB.prepare("DELETE FROM admin_users WHERE id = ?").bind(userId).run();

    await registraAuditAdmin(env, auth.sessione.username, "user.delete", target.username, {
      display_name: target.display_name || "",
      role: target.role
    });

    return Response.json({ ok: true, deletedUsername: target.username });
  } catch (err) {
    console.error("[admin/users] Errore eliminazione:", err?.message || "errore sconosciuto");
    return Response.json({ ok: false, errore: "Errore eliminazione amministratore." }, { status: 500 });
  }
}

export async function handleAdminAuditGet(request, env) {
  const auth = await requirePermission(request, env, "admins.manage");
  if (!auth.ok) return auth.response;

  try {
    const res = await env.DB.prepare(
      "SELECT id, actor, action, target_username, details_json, created_at FROM admin_audit_log ORDER BY id DESC LIMIT 50"
    ).all();
    return Response.json({ ok: true, logs: res?.results || [] });
  } catch (err) {
    console.error("[admin/audit] Errore lettura:", err?.message || "errore sconosciuto");
    return Response.json({ ok: false, errore: "Errore lettura log di audit." }, { status: 500 });
  }
}

export async function handleAdminAiSintesiPost(request, env) {
  if (!verificaStessaOrigine(request)) {
    return Response.json({ ok: false, errore: "Origine richiesta non autorizzata (CSRF)." }, { status: 403 });
  }

  const auth = await requirePermission(request, env, "kb.manage");
  if (!auth.ok) return auth.response;

  const parsedJson = await leggiJsonEntroLimite(request, 20480);
  if (!parsedJson.ok) {
    return Response.json({ ok: false, errore: parsedJson.errore }, { status: parsedJson.status });
  }

  const titolo = String(parsedJson.data?.titolo || "").trim().slice(0, 150);
  const testo = String(parsedJson.data?.testo || "").trim();
  if (testo.length < 20) {
    return Response.json({ ok: false, errore: "Inserisci almeno 20 caratteri di testo da sintetizzare." }, { status: 400 });
  }
  if (testo.length > 8000) {
    return Response.json({ ok: false, errore: "Il testo supera il limite di 8.000 caratteri." }, { status: 400 });
  }
  if (!env.AI) {
    return Response.json({ ok: false, errore: "Servizio AI non configurato." }, { status: 503 });
  }

  const promptSistema = `Sei il redattore civico del portale "Guardare al Futuro – Parghelia".
Riscrivi il testo amministrativo o informativo fornito in una sintesi neutra e chiara di 3-4 righe in italiano semplice, comprensibile a tutti i cittadini.
Regole obbligatorie:
- Evita il burocratese e spiegazioni inutili.
- Usa SOLO i fatti, le date, gli importi e i soggetti presenti nel testo fornito: non inventare nulla.
- Non aggiungere link esterni né formule introduttive ("Ecco il riassunto:"). Restituisci direttamente il testo pronto.`;

  try {
    const aiResp = await eseguiModelloAi(env, AI_MODELS.general, {
      messages: [
        { role: "system", content: promptSistema },
        { role: "user", content: `${titolo ? `Titolo: ${titolo}\n\n` : ""}${testo}` }
      ],
      max_tokens: 280,
      temperature: 0.2
    });
    const sintesi = estraiTestoRispostaAi(aiResp);
    if (!sintesi) {
      return Response.json({ ok: false, errore: "Il modello non ha restituito alcuna sintesi." }, { status: 502 });
    }
    return Response.json({ ok: true, sintesi });
  } catch (err) {
    console.error("[admin/ai-sintesi] Errore AI:", err?.message || "errore sconosciuto");
    return Response.json({ ok: false, errore: "Errore durante la generazione della sintesi AI." }, { status: 500 });
  }
}

export async function handleAdminChatLogsGet(request, url, env) {
  const auth = await requirePermission(request, env, "chat.logs");
  if (!auth.ok) return auth.response;

  const defaultDay = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Rome"
  }).format(new Date());
  const rawDay = String(url.searchParams.get("day") || "").trim();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(rawDay) ? rawDay : defaultDay;

  if (!env?.CHAT_LOGS_BUCKET) {
    return Response.json({ ok: false, errore: "Bucket log chat non configurato." }, { status: 503 });
  }

  try {
    const listed = await env.CHAT_LOGS_BUCKET.list({
      prefix: `logs/chat/${day}/`,
      limit: 1000
    });

    const objects = Array.isArray(listed?.objects) ? listed.objects : [];
    const sorted = [...objects]
      .sort((a, b) => String(b.key || "").localeCompare(String(a.key || "")))
      .slice(0, 200);

    const BATCH_SIZE = 20;
    const rawItems = [];
    for (let i = 0; i < sorted.length; i += BATCH_SIZE) {
      const batch = sorted.slice(i, i + BATCH_SIZE);
      const batchRes = await Promise.all(
        batch.map(async (obj) => {
          try {
            const file = await env.CHAT_LOGS_BUCKET.get(obj.key);
            if (!file) return null;
            const parsed = await file.json();
            return parsed && typeof parsed === "object" ? parsed : null;
          } catch {
            return null;
          }
        })
      );
      rawItems.push(...batchRes);
    }

    const allItems = rawItems
      .filter(Boolean)
      .sort((a, b) => String(b.ts || "").localeCompare(String(a.ts || "")));

    let okCount = 0;
    let offTopic = 0;
    let promptInjection = 0;
    let tettoRaggiunto = 0;
    let msSum = 0;

    for (const item of allItems) {
      if (item.promptInjection) promptInjection += 1;
      else if (item.tettoRaggiunto) tettoRaggiunto += 1;
      else if (item.offTopic) offTopic += 1;
      else okCount += 1;
      msSum += Math.max(0, Number(item.ms) || 0);
    }

    const total = allItems.length;
    const avgMs = total > 0 ? Math.round(msSum / total) : 0;
    const items = allItems.slice(0, 100);

    return Response.json({
      ok: true,
      day,
      stats: { total, ok: okCount, offTopic, promptInjection, tettoRaggiunto, avgMs },
      items
    });
  } catch (err) {
    console.error("[admin/chat-logs] Errore lettura R2:", err?.message || "errore sconosciuto");
    return Response.json({ ok: false, errore: "Errore lettura log chat AI." }, { status: 500 });
  }
}
