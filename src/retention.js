export async function eseguiPulizia(env) {
  try {
    if (!env.DB) return;
    const limiteIso = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();

    const vecchiPost = await env.DB.prepare(
      "SELECT id, foto_key FROM post WHERE stato IN ('scartato', 'archiviata') AND creato_il < ? LIMIT 50"
    )
      .bind(limiteIso)
      .all();

    for (const row of vecchiPost.results || []) {
      if (row.foto_key && env.FOTO_BUCKET) {
        await env.FOTO_BUCKET.delete(row.foto_key).catch(() => {});
      }
      await env.DB.prepare("DELETE FROM commenti WHERE target_tipo = 'post' AND target_id = ?")
        .bind(row.id)
        .run();
      await env.DB.prepare("DELETE FROM post WHERE id = ?")
        .bind(row.id)
        .run();
    }

    await env.DB.prepare("DELETE FROM commenti WHERE stato = 'scartato' AND creato_il < ?")
      .bind(limiteIso)
      .run();
  } catch (err) {
    console.error("[retention] Errore pulizia periodica:", err.message);
  }
}
