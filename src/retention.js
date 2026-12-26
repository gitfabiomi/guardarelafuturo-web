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

    // Pulizia post Telegram (alertparghelia) scaduti + relative locandine R2
    // Rispetta expires_at (estratto da Vision o fallback +48h); mai tocca le notizie manuali.
    const tgScaduti = await env.DB.prepare(
      `SELECT id, immagine_url FROM notizie
       WHERE source_tg_id IS NOT NULL
         AND (
           (expires_at IS NOT NULL AND datetime(expires_at) <= datetime('now'))
           OR (expires_at IS NULL AND datetime(creato_il, '+48 hours') <= datetime('now'))
         )
       LIMIT 50`
    ).all();

    for (const row of tgScaduti?.results || []) {
      const rawUrl = String(row.immagine_url || "").trim();
      if (rawUrl && env.FOTO_BUCKET) {
        const filename = rawUrl.startsWith("/api/tg-img/")
          ? rawUrl.replace(/^\/api\/tg-img\//, "")
          : rawUrl.replace(/^tg\/alertparghelia\//, "");
        if (/^[a-zA-Z0-9._-]+$/.test(filename)) {
          await env.FOTO_BUCKET.delete(`tg/alertparghelia/${filename}`).catch(() => {});
        }
      }
    }

    await env.DB.prepare(
      `DELETE FROM notizie
       WHERE source_tg_id IS NOT NULL
         AND (
           (expires_at IS NOT NULL AND datetime(expires_at) <= datetime('now'))
           OR (expires_at IS NULL AND datetime(creato_il, '+48 hours') <= datetime('now'))
         )`
    ).run();

    // Pulizia contatori giornalieri Chat AI più vecchi di 90 giorni (allineato alla retention R2).
    try {
      await env.DB.prepare("DELETE FROM chat_daily_ip_usage WHERE day < date('now', '-90 days')").run();
      await env.DB.prepare("DELETE FROM chat_daily_usage WHERE day < date('now', '-90 days')").run();
    } catch (err) {
      console.error("[retention] Errore pulizia contatori chat:", err?.message || "errore sconosciuto");
    }
  } catch (err) {
    console.error("[retention] Errore pulizia periodica:", err.message);
  }
}
