const TELEGRAM_CHANNEL_URL = "https://t.me/s/alertparghelia";

function decodificaEntitaHtml(str) {
  return String(str || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    });
}

function pulisciTestoHtmlTelegram(html) {
  const conACapo = String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p[^>]*>/gi, "\n\n");
  const senzaTag = conACapo.replace(/<[^>]+>/g, "");
  return decodificaEntitaHtml(senzaTag)
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function calcolaLivelloAlert(testo) {
  const s = String(testo || "");
  if (/\b(allerta|emergenza|pericolo|evacuazione)\b|ordinanza\s+urgente/i.test(s)) {
    return "breaking";
  }
  if (/\b(sospensione|interruzione|chiusura|lavori|acqua|idrica|viabilit[àa])\b/i.test(s)) {
    return "warning";
  }
  return "normale";
}

function estraiTitolo(testo) {
  const primaRiga = String(testo || "")
    .split("\n")
    .map((r) => r.trim())
    .find(Boolean) || "Avviso alertparghelia";
  return primaRiga.length > 90 ? `${primaRiga.slice(0, 89).trimEnd()}…` : primaRiga;
}

function parsaMessaggiTelegramHtml(html) {
  const sorgente = String(html || "");
  const markerRx = /data-post="alertparghelia\/(\d+)"/g;
  const posizioni = [];
  let m;
  while ((m = markerRx.exec(sorgente)) !== null) {
    posizioni.push({ msgId: m[1], index: m.index });
  }

  const messaggi = [];
  for (let i = 0; i < posizioni.length; i++) {
    const start = posizioni[i].index;
    const end = i + 1 < posizioni.length ? posizioni[i + 1].index : sorgente.length;
    const blocco = sorgente.slice(start, end);

    const textMatch = blocco.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    if (!textMatch) continue;

    const testo = pulisciTestoHtmlTelegram(textMatch[1]);
    if (!testo) continue;

    const timeMatch = blocco.match(/<time[^>]+datetime="([^"]+)"/i);
    let creatoIl = new Date().toISOString();
    if (timeMatch?.[1]) {
      const parsedDate = new Date(timeMatch[1]);
      if (!Number.isNaN(parsedDate.getTime())) {
        creatoIl = parsedDate.toISOString();
      }
    }

    messaggi.push({
      msgId: posizioni[i].msgId,
      creatoIl,
      testo
    });
  }

  return messaggi;
}

export async function sincronizzaAlertParghelia(env) {
  if (!env?.DB) {
    console.error("[telegram-sync] Database D1 non configurato.");
    return { ok: false, letti: 0, inseriti: 0 };
  }

  let html = "";
  try {
    const res = await fetch(TELEGRAM_CHANNEL_URL, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) {
      console.error("[telegram-sync] Errore HTTP fetch Telegram:", res.status);
      return { ok: false, letti: 0, inseriti: 0 };
    }
    html = await res.text();
  } catch (err) {
    console.error("[telegram-sync] Errore fetch Telegram:", err?.message || "errore sconosciuto");
    return { ok: false, letti: 0, inseriti: 0 };
  }

  const messaggi = parsaMessaggiTelegramHtml(html);
  let inseriti = 0;

  for (const item of messaggi) {
    const sourceTgId = `alertparghelia:${item.msgId}`;
    const titolo = estraiTitolo(item.testo);
    const contenuto = `${item.testo}\n\nFonte Telegram: https://t.me/alertparghelia/${item.msgId}`;
    const livello = calcolaLivelloAlert(item.testo);

    try {
      const ins = await env.DB.prepare(
        `INSERT OR IGNORE INTO notizie (titolo, contenuto, categoria, livello, commenti_abilitati, visibile, creato_il, expires_at, source_tg_id)
         VALUES (?, ?, 'Comunicato Ufficiale', ?, 0, 1, ?, datetime('now', '+48 hours'), ?)`
      )
        .bind(titolo, contenuto, livello, item.creatoIl, sourceTgId)
        .run();

      if ((ins?.meta?.changes || 0) > 0) {
        inseriti += 1;
      }
    } catch (err) {
      console.error(`[telegram-sync] Errore inserimento ${sourceTgId}:`, err?.message || "errore sconosciuto");
    }
  }

  console.log(`[telegram-sync] Post letti: ${messaggi.length}, nuovi inseriti: ${inseriti}`);
  return { ok: true, letti: messaggi.length, inseriti };
}
