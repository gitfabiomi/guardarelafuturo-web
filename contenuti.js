export async function onRequestGet({ env }) {
  try {
    const { results: notizie } = await env.DB.prepare(
      "SELECT id, titolo, contenuto, categoria, commenti_abilitati, creato_il FROM notizie ORDER BY id DESC LIMIT 30"
    ).all();

    const { results: post } = await env.DB.prepare(
      "SELECT id, categoria, titolo, contenuto, creato_il FROM post WHERE stato = 'approvato' AND solo_privato = 0 ORDER BY id DESC LIMIT 50"
    ).all();

    const { results: commenti } = await env.DB.prepare(
      "SELECT id, target_tipo, target_id, contenuto, creato_il FROM commenti WHERE stato = 'approvato' ORDER BY id ASC"
    ).all();

    return Response.json({ ok: true, notizie, post, commenti });
  } catch (err) {
    return Response.json({ ok: false, errore: err.message }, { status: 500 });
  }
}
