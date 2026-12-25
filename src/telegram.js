function escapeHtmlTelegram(testo) {
  return String(testo || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export async function inviaNotificaTelegram(env, { categoria, titolo, esitoAi, ufficioCompetente, urgenza, haFoto, originUrl }) {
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
    ufficioCompetente ? `<b>Ufficio suggerito:</b> ${escapeHtmlTelegram(ufficioCompetente)}` : null,
    urgenza ? `<b>Urgenza:</b> ${escapeHtmlTelegram(String(urgenza).toUpperCase())}` : null,
    `<b>Allegato foto:</b> ${haFoto ? "Sì (visibile in dashboard)" : "No"}`,
    `<b>Esito AI:</b> ${escapeHtmlTelegram(String(esitoAi || "").slice(0, 180))}`,
    "",
    `👉 <a href="${escapeHtmlTelegram(originUrl)}/areariservata/segnalazioni.html#nuove">Apri Area riservata</a>`
  ].filter((r) => r !== null);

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

const AZIONI_RBAC_CRITICHE = new Set([
  "user.create",
  "user.delete",
  "user.suspend",
  "user.activate",
  "user.update_perms",
  "user.reset_password",
  "user.reset_totp",
  "user.change_password",
  "user.reset_password_email"
]);

export async function inviaNotificaAuditRbac(env, { actor, action, targetUsername, details }) {
  if (!AZIONI_RBAC_CRITICHE.has(String(action || ""))) return;

  const token = String(env.TELEGRAM_BOT_TOKEN || "").trim();
  const chatId = String(env.TELEGRAM_CHAT_ID || "").trim();
  if (!token || !chatId) return;

  const righe = [
    "🛡️ <b>Evento sicurezza RBAC – Area riservata</b>",
    "",
    `<b>Azione:</b> <code>${escapeHtmlTelegram(action)}</code>`,
    `<b>Eseguita da:</b> ${escapeHtmlTelegram(actor || "sconosciuto")}`,
    targetUsername ? `<b>Account target:</b> <code>${escapeHtmlTelegram(targetUsername)}</code>` : null,
    details && Object.keys(details).length
      ? `<b>Dettagli:</b> <code>${escapeHtmlTelegram(JSON.stringify(details).slice(0, 200))}</code>`
      : null
  ].filter(Boolean);

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(3000),
      body: JSON.stringify({
        chat_id: chatId,
        text: righe.join("\n"),
        parse_mode: "HTML",
        disable_web_page_preview: true
      })
    });
    if (!res.ok) {
      console.error("[telegram/rbac] Invio rifiutato da Telegram. HTTP:", res.status);
    }
  } catch (err) {
    console.error("[telegram/rbac] Errore invio notifica:", err?.message || "errore sconosciuto");
  }
}

export async function inviaNotificaDigestAttiTelegram(env, { atti, originUrl }) {
  if (!Array.isArray(atti) || atti.length === 0) return;

  const token = String(env.TELEGRAM_BOT_TOKEN || "").trim();
  const chatId = String(env.TELEGRAM_CHAT_ID || "").trim();
  if (!token || !chatId) return;

  const righe = [
    `📰 <b>Pubblicati ${atti.length} nuovi atti comunali in Notizie</b>`,
    "",
    ...atti.slice(0, 10).map((a) => `• ${escapeHtmlTelegram(a.titolo)}`),
    "",
    `👉 <a href="${escapeHtmlTelegram(originUrl)}/">Apri il portale</a>`
  ];

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(3000),
      body: JSON.stringify({
        chat_id: chatId,
        text: righe.join("\n"),
        parse_mode: "HTML",
        disable_web_page_preview: true
      })
    });
    if (!res.ok) {
      console.error("[telegram/digest] Invio rifiutato da Telegram. HTTP:", res.status);
    }
  } catch (err) {
    console.error("[telegram/digest] Errore invio notifica:", err?.message || "errore sconosciuto");
  }
}
