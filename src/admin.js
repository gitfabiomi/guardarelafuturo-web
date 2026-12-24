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

  return Response.json({ ok: false, errore: "Azione non valida" }, { status: 400 });
}
