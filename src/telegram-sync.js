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
    if (!timeMatch?.[1]) continue;
    const parsedDate = new Date(timeMatch[1]);
    if (Number.isNaN(parsedDate.getTime())) continue;
    if (Date.now() - parsedDate.getTime() > 48 * 3600 * 1000) continue;

    const creatoIl = parsedDate.toISOString();
    const expiresAt = new Date(parsedDate.getTime() + 48 * 3600 * 1000).toISOString();

    const photoMatch = blocco.match(
      /tgme_widget_message_photo_wrap[^>]*style="[^"]*background-image:\s*url\(['"]?(https:\/\/[^'")\s]+)['"]?\)/i
    );

    messaggi.push({
      msgId: posizioni[i].msgId,
      creatoIl,
      expiresAt,
      testo,
      photoUrl: photoMatch?.[1] || null
    });
  }

  return messaggi;
}

async function salvaLocandinaSuR2(env, msgId, photoUrl) {
  if (!env?.FOTO_BUCKET || !photoUrl) return null;
  try {
    const res = await fetch(photoUrl, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) return null;
    const contentType = String(res.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    if (!contentType.startsWith("image/")) return null;
    const buf = await res.arrayBuffer();
    if (!buf || buf.byteLength === 0 || buf.byteLength > 5 * 1024 * 1024) return null;

    const key = `tg/alertparghelia/${msgId}.jpg`;
    await env.FOTO_BUCKET.put(key, buf, {
      httpMetadata: { contentType }
    });
    return `/api/tg-img/${msgId}.jpg`;
  } catch (err) {
    console.error(`[telegram-sync] Errore salvataggio locandina ${msgId}:`, err?.message || "errore sconosciuto");
    return null;
  }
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
      const esiste = await env.DB.prepare(
        "SELECT id FROM notizie WHERE source_tg_id = ? LIMIT 1"
      )
        .bind(sourceTgId)
        .first();
      if (esiste) continue;

      const immagineUrl = item.photoUrl ? await salvaLocandinaSuR2(env, item.msgId, item.photoUrl) : null;

      const ins = await env.DB.prepare(
        `INSERT OR IGNORE INTO notizie (titolo, contenuto, categoria, livello, commenti_abilitati, visibile, creato_il, expires_at, source_tg_id, immagine_url)
         VALUES (?, ?, 'Comunicato Ufficiale', ?, 0, 1, ?, ?, ?, ?)`
      )
        .bind(titolo, contenuto, livello, item.creatoIl, item.expiresAt, sourceTgId, immagineUrl)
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
