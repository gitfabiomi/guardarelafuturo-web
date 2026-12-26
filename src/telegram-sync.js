import { AI_MODELS, eseguiModelloAi, estraiJsonDaRispostaAi } from "./ai-models.js";

const TELEGRAM_CHANNEL_URL = "https://t.me/s/alertparghelia";
const TTL_ORE_TELEGRAM = 48;
const MAX_POST_TELEGRAM = 5;

function arrayBufferToBase64(buf) {
  const bytes = new Uint8Array(buf);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function isTestoPovero(testo) {
  const s = String(testo || "").trim();
  if (!s) return true;
  if (s.length < 30 && /^(avviso|comunicato|info|locandina|aggiornamento|attenzione|nota|vedi\s+allegato|in\s+allegato)\b[.!:\s]*$/i.test(s)) {
    return true;
  }
  return s.length < 18;
}

async function analizzaLocandinaVision(env, buf, contentType, testoEsistente, dataPostIso) {
  if (!env?.AI || !buf || buf.byteLength === 0) return null;
  try {
    const b64 = arrayBufferToBase64(buf);
    const dataUrl = `data:${contentType || "image/jpeg"};base64,${b64}`;
    const prompt = [
      "Analizza questa locandina o immagine pubblicata sul canale istituzionale del Comune di Parghelia (alertparghelia).",
      `Data di pubblicazione del post: ${dataPostIso}.`,
      testoEsistente ? `Didascalia del post: "${testoEsistente.slice(0, 200)}".` : "",
      "Restituisci SOLO un oggetto JSON valido con esattamente queste 3 chiavi:",
      '- "titolo": titolo breve e chiaro in italiano ricavato dalla locandina (max 80 caratteri).',
      '- "riassunto": sintesi concisa in italiano delle informazioni principali visibili nella locandina (max 300 caratteri).',
      '- "data_scadenza_iso": l\'ultima data di validità o dell\'evento visibile nell\'immagine, impostata alle 23:59:59 ora italiana (es. in inverno UTC+1: se cita 25, 26 e 28 dicembre 2026 -> "2026-12-28T22:59:59.000Z"; in estate UTC+2 -> "T21:59:59.000Z"). Se non ci sono date chiare, restituisci null.'
    ].filter(Boolean).join("\n");

    const aiResp = await eseguiModelloAi(env, AI_MODELS.general, {
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: prompt },
            { type: "image_url", image_url: { url: dataUrl } }
          ]
        }
      ],
      max_tokens: 350,
      temperature: 0.1
    });

    const parsed = estraiJsonDaRispostaAi(aiResp);
    if (!parsed.ok || !parsed.data) {
      console.error("[telegram-sync/vision] Risposta non JSON:", parsed.raw.slice(0, 200));
      return null;
    }

    const rawTitolo = String(parsed.data.titolo || "").trim();
    const rawRiassunto = String(parsed.data.riassunto || "").trim();
    const titolo = rawTitolo ? (rawTitolo.length > 80 ? `${rawTitolo.slice(0, 79).trimEnd()}…` : rawTitolo) : null;
    const riassunto = rawRiassunto ? (rawRiassunto.length > 300 ? `${rawRiassunto.slice(0, 299).trimEnd()}…` : rawRiassunto) : null;

    let dataScadenzaIso = null;
    if (typeof parsed.data.data_scadenza_iso === "string" && parsed.data.data_scadenza_iso.trim()) {
      const dt = new Date(parsed.data.data_scadenza_iso.trim());
      if (!Number.isNaN(dt.getTime())) {
        dataScadenzaIso = dt.toISOString();
      }
    }

    return { titolo, riassunto, dataScadenzaIso };
  } catch (err) {
    console.error("[telegram-sync/vision] Errore analisi immagine:", err?.message || "errore sconosciuto");
    return null;
  }
}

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

function isMessaggioAlboGrezzo(testo) {
  const s = String(testo || "").trim();
  if (!s) return true;
  const lower = s.toLowerCase();
  if (lower.includes("albopretorio") || /\b\d{2}_albopretorio_\d+/.test(lower)) {
    return true;
  }
  const senzaUrl = s.replace(/https?:\/\/\S+/gi, "").trim();
  if (/^[a-z0-9_.-]+\.pdf$/i.test(senzaUrl)) {
    return true;
  }
  return false;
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
    const photoMatch = blocco.match(
      /tgme_widget_message_photo_wrap[^>]*style="[^"]*background-image:\s*url\(['"]?(https:\/\/[^'")\s]+)['"]?\)/i
    );
    const photoUrl = photoMatch?.[1] || null;
    const testoGrezzo = textMatch ? pulisciTestoHtmlTelegram(textMatch[1]) : "";
    if (!testoGrezzo && !photoUrl) continue;
    if (testoGrezzo && isMessaggioAlboGrezzo(testoGrezzo)) continue;
    const testo = testoGrezzo || "Avviso con locandina";

    const timeMatch = blocco.match(/<time[^>]+datetime="([^"]+)"/i);
    if (!timeMatch?.[1]) continue;
    const parsedDate = new Date(timeMatch[1]);
    if (Number.isNaN(parsedDate.getTime())) continue;
    if (Date.now() - parsedDate.getTime() > TTL_ORE_TELEGRAM * 3600 * 1000) continue;

    const creatoIl = parsedDate.toISOString();
    const expiresAt = new Date(parsedDate.getTime() + TTL_ORE_TELEGRAM * 3600 * 1000).toISOString();

    messaggi.push({
      msgId: posizioni[i].msgId,
      creatoIl,
      expiresAt,
      testo,
      photoUrl
    });
  }

  return messaggi;
}

async function salvaLocandinaSuR2(env, msgId, photoUrl) {
  if (!env?.FOTO_BUCKET || !photoUrl) return null;
  try {
    const parsedUrl = new URL(photoUrl);
    const host = parsedUrl.hostname.toLowerCase();
    if (
      parsedUrl.protocol !== "https:" ||
      (!host.endsWith(".cdn-telegram.org") && !host.endsWith(".telesco.pe"))
    ) {
      return null;
    }

    const res = await fetch(parsedUrl.toString(), {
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
    return { url: `/api/tg-img/${msgId}.jpg`, buf, contentType };
  } catch (err) {
    console.error(`[telegram-sync] Errore salvataggio locandina ${msgId}:`, err?.message || "errore sconosciuto");
    return null;
  }
}

async function leggiLocandinaDaR2(env, immagineUrl) {
  if (!env?.FOTO_BUCKET || !immagineUrl) return null;
  try {
    const filename = String(immagineUrl).replace(/^\/api\/tg-img\//, "").replace(/^tg\/alertparghelia\//, "");
    if (!/^[a-zA-Z0-9._-]+$/.test(filename)) return null;
    const obj = await env.FOTO_BUCKET.get(`tg/alertparghelia/${filename}`);
    if (!obj) return null;
    const buf = await obj.arrayBuffer();
    const contentType = obj.httpMetadata?.contentType || "image/jpeg";
    return { buf, contentType };
  } catch {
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

  const messaggi = parsaMessaggiTelegramHtml(html).slice(-MAX_POST_TELEGRAM);
  let inseriti = 0;

  for (const item of messaggi) {
    const sourceTgId = `alertparghelia:${item.msgId}`;
    const titolo = estraiTitolo(item.testo);
    const contenuto = `${item.testo}\n\nFonte Telegram: https://t.me/alertparghelia/${item.msgId}`;
    const livello = calcolaLivelloAlert(item.testo);

    try {
      const esiste = await env.DB.prepare(
        "SELECT id, titolo, immagine_url, expires_at FROM notizie WHERE source_tg_id = ? LIMIT 1"
      )
        .bind(sourceTgId)
        .first();
      if (esiste) {
        let imgUrl = esiste.immagine_url || null;
        let imgData = null;
        if (!imgUrl && item.photoUrl) {
          const saved = await salvaLocandinaSuR2(env, item.msgId, item.photoUrl);
          if (saved) {
            imgUrl = saved.url;
            imgData = saved;
          }
        }
        // Arricchisci con Vision se il titolo salvato è generico ("Avviso") e c'è una locandina
        if (imgUrl && isTestoPovero(esiste.titolo)) {
          if (!imgData) imgData = await leggiLocandinaDaR2(env, imgUrl);
          if (imgData?.buf) {
            const vision = await analizzaLocandinaVision(env, imgData.buf, imgData.contentType, item.testo, item.creatoIl);
            if (vision && (vision.titolo || vision.riassunto || vision.dataScadenzaIso)) {
              const nuovoTitolo = vision.titolo || esiste.titolo;
              const nuovoCorpo = vision.riassunto
                ? `${vision.riassunto}\n\nFonte Telegram: https://t.me/alertparghelia/${item.msgId}`
                : contenuto;
              const nuovoExp = vision.dataScadenzaIso || item.expiresAt;
              const nuovoLivello = calcolaLivelloAlert(`${nuovoTitolo} ${vision.riassunto || item.testo}`);
              await env.DB.prepare(
                "UPDATE notizie SET titolo = ?, contenuto = ?, livello = ?, immagine_url = ?, expires_at = ? WHERE id = ?"
              )
                .bind(nuovoTitolo, nuovoCorpo, nuovoLivello, imgUrl, nuovoExp, esiste.id)
                .run();
              console.log(`[telegram-sync] Aggiornato ${sourceTgId} via Vision: "${nuovoTitolo}" (scadenza: ${nuovoExp})`);
              continue;
            }
          }
        }
        if ((!esiste.immagine_url && imgUrl) || esiste.expires_at !== item.expiresAt) {
          await env.DB.prepare(
            "UPDATE notizie SET immagine_url = ?, expires_at = ? WHERE id = ?"
          )
            .bind(imgUrl, esiste.expires_at || item.expiresAt, esiste.id)
            .run();
        }
        continue;
      }

      const savedImg = item.photoUrl ? await salvaLocandinaSuR2(env, item.msgId, item.photoUrl) : null;
      const immagineUrl = savedImg?.url || null;
      let titoloFinale = titolo;
      let contenutoFinale = contenuto;
      let expiresAtFinale = item.expiresAt;
      let livelloFinale = livello;

      if (savedImg?.buf && isTestoPovero(item.testo)) {
        const vision = await analizzaLocandinaVision(env, savedImg.buf, savedImg.contentType, item.testo, item.creatoIl);
        if (vision) {
          if (vision.titolo) titoloFinale = vision.titolo;
          if (vision.riassunto) {
            contenutoFinale = `${vision.riassunto}\n\nFonte Telegram: https://t.me/alertparghelia/${item.msgId}`;
          }
          if (vision.dataScadenzaIso) expiresAtFinale = vision.dataScadenzaIso;
          livelloFinale = calcolaLivelloAlert(`${titoloFinale} ${vision.riassunto || item.testo}`);
        }
      }

      const ins = await env.DB.prepare(
        `INSERT OR IGNORE INTO notizie (titolo, contenuto, categoria, livello, commenti_abilitati, visibile, creato_il, expires_at, source_tg_id, immagine_url)
         VALUES (?, ?, 'Comunicato Ufficiale', ?, 0, 1, ?, ?, ?, ?)`
      )
        .bind(titoloFinale, contenutoFinale, livelloFinale, item.creatoIl, expiresAtFinale, sourceTgId, immagineUrl)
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
