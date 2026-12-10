function escapeHtmlTelegram(testo) {
  return String(testo || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export async function inviaNotificaTelegram(env, { categoria, titolo, esitoAi, haFoto, originUrl }) {
  const token = String(env.TELEGRAM_BOT_TOKEN || "").trim();
  const chatId = String(env.TELEGRAM_CHAT_ID || "").trim();

  if (!token || !chatId) {
    console.error("[telegram] Notifica non inviata: configurazione incompleta.");
    return;
  }

  const bloccato = String(esitoAi || "").includes("[BLOCCATO AI]");
  const intestazione = bloccato
    ? "⚠️ <b>Segnalazione riservata (bloccata da filtro AI)</b>"
    : "📩 <b>Nuova segnalazione riservata – Parghelia</b>";

  const righe = [
    intestazione,
    "",
    `<b>Categoria:</b> ${escapeHtmlTelegram(categoria || "Segnalazione generica")}`,
    `<b>Titolo:</b> ${escapeHtmlTelegram(titolo)}`,
    `<b>Allegato foto:</b> ${haFoto ? "Sì (visibile in dashboard)" : "No"}`,
    `<b>Esito AI:</b> ${escapeHtmlTelegram(String(esitoAi || "").slice(0, 180))}`,
    "",
    `👉 <a href="${escapeHtmlTelegram(originUrl)}/areariservata/segnalazioni.html#nuove">Apri Area riservata</a>`
  ];

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: righe.join("\n"),
        parse_mode: "HTML",
        disable_web_page_preview: true
      })
    });

    let risultato = null;
    try {
      risultato = await res.json();
    } catch {
      console.error("[telegram] Risposta non leggibile da Telegram. HTTP:", res.status);
      return;
    }

    if (!res.ok || !risultato || risultato.ok !== true) {
      console.error("[telegram] Invio rifiutato da Telegram:", {
        httpStatus: res.status,
        errore: risultato && risultato.description ? risultato.description : "Risposta Telegram non valida"
      });
    }
  } catch (err) {
    console.error("[telegram] Eccezione durante l'invio:", err && err.message ? err.message : "errore sconosciuto");
  }
}
