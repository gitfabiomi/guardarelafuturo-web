import { verificaAdmin } from "./auth.js";

export async function onRequestGet({ request, env }) {
  const admin = await verificaAdmin(request, env);
  if (!admin) return Response.json({ ok: false, errore: "Non autorizzato" }, { status: 401 });

  const { results: postInAttesa } = await env.DB.prepare(
    "SELECT * FROM post WHERE stato = 'in_attesa' ORDER BY id DESC"
  ).all();

  const { results: commentiInAttesa } = await env.DB.prepare(
    "SELECT * FROM commenti WHERE stato = 'in_attesa' ORDER BY id DESC"
  ).all();

  const { results: segnalazioniPrivate } = await env.DB.prepare(
    "SELECT * FROM post WHERE solo_privato = 1 AND stato != 'scartato' ORDER BY id DESC LIMIT 30"
  ).all();

  return Response.json({ ok: true, admin, postInAttesa, commentiInAttesa, segnalazioniPrivate });
}

export async function onRequestPost({ request, env }) {
  const admin = await verificaAdmin(request, env);
  if (!admin) return Response.json({ ok: false, errore: "Non autorizzato" }, { status: 401 });

  const body = await request.json();
  const { azione } = body;

  if (azione === "nuova_notizia") {
    await env.DB.prepare(
      "INSERT INTO notizie (titolo, contenuto, categoria, commenti_abilitati) VALUES (?, ?, ?, ?)"
    ).bind(body.titolo, body.contenuto, body.categoria || "Comunicato", body.commenti_abilitati ? 1 : 0).run();
    return Response.json({ ok: true });
  }

  if (azione === "modera_post") {
    await env.DB.prepare(
      "UPDATE post SET stato = ?, contenuto = COALESCE(?, contenuto) WHERE id = ?"
    ).bind(body.stato, body.contenuto || null, Number(body.id)).run();
    return Response.json({ ok: true });
  }

  if (azione === "modera_commento") {
    await env.DB.prepare(
      "UPDATE commenti SET stato = ?, contenuto = COALESCE(?, contenuto) WHERE id = ?"
    ).bind(body.stato, body.contenuto || null, Number(body.id)).run();
    return Response.json({ ok: true });
  }

  return Response.json({ ok: false, errore: "Azione non riconosciuta" }, { status: 400 });
}
