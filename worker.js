// ==========================================
// 1. HELPER AUTENTICAZIONE, TOTP, RATE LIMIT, CSRF & COOKIE FIRMATI
// ==========================================
const MAX_JSON_BODY_BYTES = 64 * 1024; // 64 KB per richieste JSON
const MAX_MULTIPART_BODY_BYTES = 5 * 1024 * 1024 + 32 * 1024; // ~5 MB per segnalazioni con foto

function validaSegretoSessione(env) {
  const segreto = String(env.SESSION_SECRET || "");
  if (segreto.length < 32) {
    throw new Error("Configurazione sicurezza incompleta: SESSION_SECRET mancante o troppo corto.");
  }
  return segreto;
}

function headerContentLengthEntroLimite(request, maxBytes) {
  const lenHeader = request.headers.get("Content-Length");
  if (!lenHeader) return true;
  const len = Number(lenHeader);
  if (!Number.isFinite(len) || len < 0) return false;
  return len <= maxBytes;
}

async function leggiBufferEntroLimite(request, maxBytes) {
  if (!headerContentLengthEntroLimite(request, maxBytes)) {
    return { ok: false, status: 413, errore: "Richiesta troppo grande." };
  }

  if (!request.body) {
    return { ok: true, buffer: new ArrayBuffer(0) };
  }

  const reader = request.body.getReader();
  const chunks = [];
  let totale = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        totale += value.byteLength;
        if (totale > maxBytes) {
          await reader.cancel("Limite dimensione superato").catch(() => {});
          return { ok: false, status: 413, errore: "Richiesta troppo grande." };
        }
        chunks.push(value);
      }
    }
  } catch {
    return { ok: false, status: 400, errore: "Errore lettura corpo richiesta." };
  }

  const out = new Uint8Array(totale);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return { ok: true, buffer: out.buffer };
}

async function leggiJsonEntroLimite(request, maxBytes = MAX_JSON_BODY_BYTES) {
  const res = await leggiBufferEntroLimite(request, maxBytes);
  if (!res.ok) return res;
  try {
    const testo = new TextDecoder().decode(res.buffer);
    return { ok: true, data: JSON.parse(testo) };
  } catch {
    return { ok: false, status: 400, errore: "Richiesta JSON non valida." };
  }
}

async function firma(testo, segreto) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(segreto),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(testo));
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}

function confrontaUguale(a, b) {
  const sa = String(a || "");
  const sb = String(b || "");
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

async function creaCookieSessione(username, ruolo, env) {
  const segreto = validaSegretoSessione(env);
  const scadenza = Date.now() + 7 * 24 * 60 * 60 * 1000; // 7 giorni
  const ruoloPulito = ruolo === "superadmin" ? "superadmin" : "admin";
  const payload = `${username}|${ruoloPulito}|${scadenza}`;
  const sig = await firma(payload, segreto);
  const token = btoa(`${payload}|${sig}`);
  return `admin_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800`;
}

function creaCookieLogoutSessione() {
  return "admin_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0";
}

async function creaCookieOauthState(env) {
  const segreto = validaSegretoSessione(env);
  const nonce = crypto.randomUUID();
  const scadenza = Date.now() + 5 * 60 * 1000; // 5 minuti
  const payload = `${nonce}|${scadenza}`;
  const sig = await firma(payload, segreto);
  const stateToken = btoa(`${payload}|${sig}`);
  const cookie = `oauth_state=${stateToken}; Path=/api/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=300`;
  return { stateToken, cookie };
}

async function verificaCookieOauthState(request, stateRicevuto, env) {
  if (!stateRicevuto) return false;
  const cookieHeader = request.headers.get("Cookie") || "";
  const match = cookieHeader.match(/(?:^|;\s*)oauth_state=([^;]+)/);
  if (!match) return false;

  const cookieState = match[1];
  if (!confrontaUguale(cookieState, stateRicevuto)) return false;

  try {
    const segreto = validaSegretoSessione(env);
    const decoded = atob(cookieState);
    const [nonce, scadenza, sig] = decoded.split("|");
    if (!nonce || !scadenza || !sig) return false;
    if (Date.now() > Number(scadenza)) return false;

    const expectedSig = await firma(`${nonce}|${scadenza}`, segreto);
    return confrontaUguale(sig, expectedSig);
  } catch {
    return false;
  }
}

function caricaUtentiLocali(env) {
  const utenti = [];
  const chiaviSecret = ["ADMIN_DANIELE", "ADMIN_PASQUALE", "ADMIN_FABIO", "ADMIN_TMP"];

  for (const chiave of chiaviSecret) {
    try {
      const raw = env[chiave];
      if (!raw) continue;
      const u = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (u && typeof u.username === "string" && typeof u.password === "string") {
        const username = u.username.trim();
        const password = u.password;
        const totp_secret = typeof u.totp_secret === "string"
          ? u.totp_secret.replace(/\s+/g, "").toUpperCase()
          : "";
        if (username.length > 0 && password.length >= 8) {
          utenti.push({ username, password, totp_secret });
        }
      }
    } catch {
      // Ignora eventuali secret vuoti o non validi
    }
  }

  return utenti;
}

function base32ToBytes(base32) {
  const alfabeto = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const pulito = String(base32 || "").replace(/=+$/, "").replace(/\s+/g, "").toUpperCase();
  if (pulito.length < 16) {
    throw new Error("Chiave TOTP Base32 mancante o troppo corta");
  }
  let bits = "";
  for (const ch of pulito) {
    const val = alfabeto.indexOf(ch);
    if (val === -1) throw new Error("Chiave TOTP Base32 non valida");
    bits += val.toString(2).padStart(5, "0");
  }
  const bytes = new Uint8Array(Math.floor(bits.length / 8));
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  }
  return bytes;
}

async function generaCodiceTotp(secretBase32, counter) {
  const keyBytes = base32ToBytes(secretBase32);
  const msg = new Uint8Array(8);
  let c = BigInt(counter);
  for (let i = 7; i >= 0; i--) {
    msg[i] = Number(c & 0xffn);
    c >>= 8n;
  }
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"]
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, msg));
  const offset = sig[sig.length - 1] & 0x0f;
  const bin =
    ((sig[offset] & 0x7f) << 24) |
    ((sig[offset + 1] & 0xff) << 16) |
    ((sig[offset + 2] & 0xff) << 8) |
    (sig[offset + 3] & 0xff);
  return String(bin % 1000000).padStart(6, "0");
}

async function verificaTotp(secretBase32, codiceUtente) {
  try {
    if (!secretBase32) return false;
    const codicePulito = String(codiceUtente || "").replace(/\s+/g, "");
    if (!/^\d{6}$/.test(codicePulito)) return false;
    const stepCorrente = Math.floor(Date.now() / 30000);
    for (const delta of [-1, 0, 1]) {
      const atteso = await generaCodiceTotp(secretBase32, stepCorrente + delta);
      if (confrontaUguale(atteso, codicePulito)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function verificaRateLimitFinestra(request, bucket, maxRichieste) {
  try {
    const ip = request.headers.get("CF-Connecting-IP") || "anon";
    const finestraMinuto = Math.floor(Date.now() / 60000);
    const cacheKey = new Request(
      `https://rate-limit.internal/${encodeURIComponent(bucket)}/${encodeURIComponent(ip)}/${finestraMinuto}`
    );
    const cache = caches.default;

    const cached = await cache.match(cacheKey);
    const conteggio = cached ? Number(await cached.text()) : 0;

    if (conteggio >= maxRichieste) {
      return false;
    }

    await cache.put(
      cacheKey,
      new Response(String(conteggio + 1), {
        headers: { "Cache-Control": "public, max-age=65" }
      })
    );
    return true;
  } catch {
    return false;
  }
}

async function verificaRateLimitLogin(request) {
  return verificaRateLimitFinestra(request, "login", 6);
}

async function verificaRateLimitInvio(request) {
  return verificaRateLimitFinestra(request, "invia", 10);
}

async function verificaAdmin(request, env) {
  const cookieHeader = request.headers.get("Cookie") || "";
  const match = cookieHeader.match(/(?:^|;\s*)admin_session=([^;]+)/);
  if (!match) return null;

  try {
    const segreto = validaSegretoSessione(env);
    const decoded = atob(match[1]);
    const [username, ruolo, scadenza, sig] = decoded.split("|");
    if (!username || !ruolo || !scadenza || !sig) return null;
    if (Date.now() > Number(scadenza)) return null;

    const expectedSig = await firma(`${username}|${ruolo}|${scadenza}`, segreto);
    if (!confrontaUguale(sig, expectedSig)) return null;

    if (ruolo === "superadmin") {
      const allowed = (env.ADMIN_USERS || "")
        .split(",")
        .map(u => u.trim().toLowerCase())
        .filter(Boolean);
      if (!allowed.includes(username.toLowerCase())) return null;
      return { username, ruolo: "superadmin" };
    }

    if (ruolo === "admin") {
      const locali = caricaUtentiLocali(env);
      const trovato = locali.find(u => u.username.toLowerCase() === username.toLowerCase());
      if (!trovato || !trovato.totp_secret || trovato.totp_secret.length < 16) return null;
      return { username: trovato.username, ruolo: "admin" };
    }

    return null;
  } catch {
    return null;
  }
}

function verificaStessaOrigine(request) {
  const expectedOrigin = new URL(request.url).origin;
  const origin = request.headers.get("Origin");
  if (origin) {
    return origin === expectedOrigin;
  }
  const referer = request.headers.get("Referer");
  if (referer) {
    try {
      return new URL(referer).origin === expectedOrigin;
    } catch {
      return false;
    }
  }
  return false;
}

// ==========================================
// 2. API PUBBLICA: GET /api/contenuti & API RISERVATA: GET /api/foto/:key
// ==========================================
async function handleContenutiGet(env) {
  try {
    const notizie = await env.DB.prepare(
      "SELECT id, titolo, contenuto, categoria, commenti_abilitati, creato_il FROM notizie WHERE IFNULL(visibile, 1) = 1 ORDER BY creato_il DESC LIMIT 30"
    ).all();

    const post = await env.DB.prepare(
      "SELECT id, categoria, titolo, contenuto, foto_key, creato_il FROM post WHERE stato = 'approvato' AND solo_privato = 0 ORDER BY creato_il DESC LIMIT 50"
    ).all();

    const commenti = await env.DB.prepare(
      "SELECT id, target_tipo, target_id, contenuto, creato_il FROM commenti WHERE stato = 'approvato' ORDER BY creato_il ASC LIMIT 200"
    ).all();

    return Response.json({
      ok: true,
      notizie: notizie.results || [],
      post: post.results || [],
      commenti: commenti.results || []
    });
  } catch (err) {
    return Response.json({ ok: false, errore: "Errore lettura database: " + err.message }, { status: 500 });
  }
}

async function handleFotoGet(request, url, env) {
  try {
    const sessione = await verificaAdmin(request, env);
    if (!sessione) {
      return new Response("Non autorizzato", { status: 401 });
    }

    if (!env.FOTO_BUCKET) {
      return new Response("Storage foto non configurato", { status: 503 });
    }
    const key = decodeURIComponent(url.pathname.replace(/^\/api\/foto\//, ""));
    if (!key || !/^[a-zA-Z0-9._-]+$/.test(key)) {
      return new Response("Chiave foto non valida", { status: 400 });
    }

    const obj = await env.FOTO_BUCKET.get(key);
    if (!obj) {
      return new Response("Foto non trovata", { status: 404 });
    }

    const headers = new Headers();
    headers.set("Content-Type", obj.httpMetadata?.contentType || "image/jpeg");
    headers.set("Content-Disposition", "inline");
    headers.set("Cache-Control", "no-store");
    return new Response(obj.body, { headers });
  } catch (err) {
    return new Response("Errore recupero foto: " + err.message, { status: 500 });
  }
}

// ==========================================
// 3. API PUBBLICA: POST /api/invia (MAGIC BYTES, STRIP EXIF JPEG & SOLO_PRIVATO FORZATO)
// ==========================================
const TIPI_IMMAGINE_AMMESSI = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp"
};
const MAX_FOTO_BYTES = 4 * 1024 * 1024; // 4 MB

function rilevaTipoImmagineReale(bytes) {
  if (!bytes || bytes.length < 12) return null;

  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  return null;
}

function rimuoviExifJpeg(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return arrayBuffer;
  }

  const chunks = [bytes.slice(0, 2)];
  let pos = 2;

  while (pos + 3 < bytes.length) {
    if (bytes[pos] !== 0xff) break;
    const marker = bytes[pos + 1];

    if (marker === 0xda || marker === 0xd9) {
      chunks.push(bytes.slice(pos));
      pos = bytes.length;
      break;
    }

    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      chunks.push(bytes.slice(pos, pos + 2));
      pos += 2;
      continue;
    }

    const segLen = (bytes[pos + 2] << 8) | bytes[pos + 3];
    if (segLen < 2 || pos + 2 + segLen > bytes.length) break;

    if (marker !== 0xe1 && marker !== 0xfe) {
      chunks.push(bytes.slice(pos, pos + 2 + segLen));
    }

    pos += 2 + segLen;
  }

  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out.buffer;
}

async function verificaTargetCommento(env, targetTipo, targetIdRaw) {
  const tipo = String(targetTipo || "").trim();
  const id = Number(targetIdRaw);
  if (!["notizia", "post"].includes(tipo) || !Number.isInteger(id) || id <= 0) {
    return { ok: false, errore: "Riferimento commento non valido." };
  }

  if (tipo === "notizia") {
    const notizia = await env.DB.prepare(
      "SELECT id, IFNULL(commenti_abilitati, 1) AS commenti_abilitati FROM notizie WHERE id = ? AND IFNULL(visibile, 1) = 1"
    )
      .bind(id)
      .first();
    if (!notizia) {
      return { ok: false, errore: "Notizia di riferimento non trovata." };
    }
    if (Number(notizia.commenti_abilitati) !== 1) {
      return { ok: false, errore: "I commenti sono disabilitati per questa notizia." };
    }
    return { ok: true, tipo, id };
  }

  const post = await env.DB.prepare(
    "SELECT id FROM post WHERE id = ? AND stato = 'approvato' AND solo_privato = 0"
  )
    .bind(id)
    .first();
  if (!post) {
    return { ok: false, errore: "Contenuto di riferimento non trovato." };
  }
  return { ok: true, tipo, id };
}

async function handleInviaPost(request, env) {
  try {
    const consentito = await verificaRateLimitInvio(request);
    if (!consentito) {
      return Response.json(
        { ok: false, errore: "Hai inviato troppe richieste in poco tempo. Attendi un minuto e riprova." },
        { status: 429 }
      );
    }

    const contentType = request.headers.get("Content-Type") || "";
    const isMultipart = contentType.includes("multipart/form-data");
    const limiteBytes = isMultipart ? MAX_MULTIPART_BODY_BYTES : MAX_JSON_BODY_BYTES;

    const rawReq = await leggiBufferEntroLimite(request, limiteBytes);
    if (!rawReq.ok) {
      return Response.json({ ok: false, errore: rawReq.errore }, { status: rawReq.status });
    }

    let body = {};
    let fileFoto = null;
    let bufferFoto = null;
    let mimeRealeFoto = null;

    if (isMultipart) {
      const wrappedReq = new Request(request.url, {
        method: request.method,
        headers: request.headers,
        body: rawReq.buffer
      });
      const form = await wrappedReq.formData();
      body = {
        tipo: form.get("tipo"),
        token_turnstile: form.get("token_turnstile"),
        categoria: form.get("categoria"),
        titolo: form.get("titolo"),
        contenuto: form.get("contenuto"),
        target_tipo: form.get("target_tipo"),
        target_id: form.get("target_id")
      };
      const candidato = form.get("foto");
      if (candidato && typeof candidato === "object" && candidato.size > 0) {
        fileFoto = candidato;
      }
    } else {
      try {
        body = JSON.parse(new TextDecoder().decode(rawReq.buffer));
      } catch {
        return Response.json({ ok: false, errore: "Richiesta JSON non valida." }, { status: 400 });
      }
    }

    const { tipo, token_turnstile, categoria, titolo, contenuto, target_tipo, target_id } = body;
    const soloPrivatoForzato = true;

    if (tipo !== "post" && tipo !== "commento") {
      return Response.json({ ok: false, errore: "Tipo di richiesta non valido." }, { status: 400 });
    }

    if (!contenuto || String(contenuto).trim().length < 5) {
      return Response.json({ ok: false, errore: "Il testo è troppo corto." }, { status: 400 });
    }
    if (String(contenuto).trim().length > 3000) {
      return Response.json({ ok: false, errore: "Il testo supera il limite massimo di 3000 caratteri." }, { status: 400 });
    }
    if (titolo && String(titolo).trim().length > 150) {
      return Response.json({ ok: false, errore: "Il titolo supera il limite massimo di 150 caratteri." }, { status: 400 });
    }

    let targetCommentoValidato = null;
    if (tipo === "commento") {
      targetCommentoValidato = await verificaTargetCommento(env, target_tipo, target_id);
      if (!targetCommentoValidato.ok) {
        return Response.json({ ok: false, errore: targetCommentoValidato.errore }, { status: 400 });
      }
    }

    if (fileFoto) {
      if (tipo !== "post") {
        return Response.json({ ok: false, errore: "Puoi allegare una foto solo alle segnalazioni." }, { status: 400 });
      }
      if (fileFoto.size > MAX_FOTO_BYTES) {
        return Response.json({ ok: false, errore: "La foto supera il limite massimo di 4 MB." }, { status: 400 });
      }
      if (!env.FOTO_BUCKET) {
        return Response.json({ ok: false, errore: "Bucket foto R2 non collegato al Worker." }, { status: 500 });
      }

      const rawBuffer = await fileFoto.arrayBuffer();
      const headerBytes = new Uint8Array(rawBuffer.slice(0, 12));
      mimeRealeFoto = rilevaTipoImmagineReale(headerBytes);

      if (!mimeRealeFoto || !TIPI_IMMAGINE_AMMESSI[mimeRealeFoto]) {
        return Response.json(
          { ok: false, errore: "File immagine non valido o corrotto. Usa solo JPG, PNG o WebP reali." },
          { status: 400 }
        );
      }

      bufferFoto = mimeRealeFoto === "image/jpeg" ? rimuoviExifJpeg(rawBuffer) : rawBuffer;
    }

    const formData = new FormData();
    formData.append("secret", env.TURNSTILE_SECRET_KEY || "");
    formData.append("response", token_turnstile || "");

    const tsRes = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: formData
    });
    const tsData = await tsRes.json();
    if (!tsData.success) {
      const codici = (tsData["error-codes"] || []).join(", ") || "sconosciuto";
      return Response.json(
        { ok: false, errore: `Verifica antispam non superata (${codici}). Ricarica la pagina e riprova.` },
        { status: 403 }
      );
    }

    const promptSistema = `Sei il moderatore civico del Comune di Parghelia. Analizza titolo e messaggio inviati da un cittadino.
Rispondi SOLO con un JSON valido con queste 5 chiavi:
- "blocca": booleano (true se contiene insulti gravi, minacce, turpiloquio o spam commerciale)
- "dati_personali": booleano (true se titolo o testo contengono nomi e cognomi di privati cittadini non pubblici, targhe, telefoni o indirizzi privati)
- "titolo_pulito": stringa (il titolo originale, sostituendo eventuali nomi di privati/targhe/telefoni con "[dato oscurato]")
- "testo_pulito": stringa (il testo originale, sostituendo eventuali nomi di privati/targhe/telefoni con "[dato oscurato]")
- "sintesi": stringa (breve nota di max 15 parole per l'amministratore)`;

    // Mantiene "in_attesa" anche quando blocca=true così la segnalazione resta visibile e recuperabile in dashboard
    let statoIniziale = "in_attesa";
    let esitoAi = "Da verificare manualmente";
    let titoloFinale = titolo ? String(titolo).trim() : "";
    let testoFinale = String(contenuto).trim();

    try {
      if (!env.AI) {
        esitoAi = "[ERRORE AI] Binding 'AI' non configurato";
      } else {
        const aiResp = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
          messages: [
            { role: "system", content: promptSistema },
            { role: "user", content: `Titolo: ${titoloFinale || "-"}\nTesto: ${testoFinale}` }
          ],
          max_tokens: 350
        });

        const rawText = typeof aiResp?.response === "string"
          ? aiResp.response
          : JSON.stringify(aiResp?.response || aiResp || "");

        const matchJson = rawText.match(/\{[\s\S]*\}/);
        if (matchJson) {
          const analisi = JSON.parse(matchJson[0]);
          if (analisi.dati_personali) {
            if (analisi.titolo_pulito && titoloFinale) {
              titoloFinale = String(analisi.titolo_pulito).trim().slice(0, 150);
            }
            if (analisi.testo_pulito) {
              testoFinale = String(analisi.testo_pulito).trim();
            }
          }
          esitoAi = `${analisi.blocca ? "[BLOCCATO AI]" : "[OK AI]"} ${analisi.dati_personali ? "(Dati oscurati) " : ""}${analisi.sintesi || ""}`;
        } else {
          esitoAi = `[ERRORE AI] Risposta non JSON: ${rawText.slice(0, 120)}`;
        }
      }
    } catch (aiErr) {
      esitoAi = `[ERRORE AI] ${aiErr.message}`;
    }

    const adesso = new Date().toISOString();

    if (tipo === "post") {
      if (!titoloFinale || titoloFinale.length < 3) {
        return Response.json({ ok: false, errore: "Inserisci un titolo valido." }, { status: 400 });
      }

      let fotoKey = null;
      if (bufferFoto && mimeRealeFoto) {
        const ext = TIPI_IMMAGINE_AMMESSI[mimeRealeFoto];
        const randomId = crypto.randomUUID().slice(0, 8);
        fotoKey = `post-${Date.now()}-${randomId}.${ext}`;
        await env.FOTO_BUCKET.put(fotoKey, bufferFoto, {
          httpMetadata: { contentType: mimeRealeFoto }
        });
      }

      await env.DB.prepare(
        "INSERT INTO post (categoria, titolo, contenuto, foto_key, solo_privato, stato, esito_ai, creato_il) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
      )
        .bind(
          categoria || "Segnalazione generica",
          titoloFinale,
          testoFinale,
          fotoKey,
          soloPrivatoForzato ? 1 : 0,
          statoIniziale,
          esitoAi,
          adesso
        )
        .run();

      return Response.json({
        ok: true,
        messaggio: "Segnalazione riservata inviata correttamente ai consiglieri."
      });
    }

    await env.DB.prepare(
      "INSERT INTO commenti (target_tipo, target_id, contenuto, stato, esito_ai, creato_il) VALUES (?, ?, ?, ?, ?, ?)"
    )
      .bind(
        targetCommentoValidato.tipo,
        targetCommentoValidato.id,
        testoFinale,
        statoIniziale,
        esitoAi,
        adesso
      )
      .run();

    return Response.json({
      ok: true,
      messaggio: "Commento inviato! Sarà pubblicato dopo la verifica di moderazione."
    });
  } catch (err) {
    return Response.json({ ok: false, errore: "Errore server: " + err.message }, { status: 500 });
  }
}

// ==========================================
// 3B. API PUBBLICA: POST /api/chat (RATE LIMIT + PERIMETRO BLINDATO)
// ==========================================
const STOPWORDS_CHAT = new Set([
  "il", "lo", "la", "i", "gli", "le", "un", "uno", "una", "di", "a", "da", "in",
  "con", "su", "per", "tra", "fra", "che", "chi", "cui", "come", "dove", "quando",
  "quale", "quali", "quanto", "quanta", "quanti", "quante", "sono", "era", "erano",
  "stato", "stata", "stati", "state", "essere", "avere", "ha", "hanno", "ho",
  "ma", "ed", "e", "o", "oppure", "anche", "non", "piu", "più", "sul", "sulla",
  "sulle", "sugli", "sui", "nel", "nella", "nelle", "negli", "nei", "del", "della",
  "delle", "degli", "dei", "al", "alla", "alle", "agli", "ai", "dal", "dalla",
  "cosa", "cos", "parla", "dimmi", "racconta", "spiega", "sai", "info", "informazioni"
]);

const SIGLE_AMMESSE = new Set([
  "cis", "psc", "pnr", "tar", "pm", "re", "sp", "1905", "1926", "1783", "1799", "2025", "2026"
]);

const ESPANSIONI_SINONIMI = {
  acqua: ["idrica", "idrico", "potabile", "pozzi"],
  idrica: ["acqua", "idrico", "potabile"],
  fogne: ["fognaria", "fognario", "depurazione", "sversamento"],
  fognaria: ["fogne", "fognario", "monaci"],
  muro: ["soprintendenza", "porto salvo", "pigna", "demolizione"],
  terremoto: ["1905", "sisma", "baracche", "ricostruzione"],
  ricostruzione: ["1926", "bedarida", "meligrana", "piano regolatore"],
  velieri: ["tonnaroti", "marinai", "armatori", "parghialia"],
  bilancio: ["assestamento", "avanzo", "investimenti", "revisori", "rendiconto", "variazione"],
  cimitero: ["cimiteriale", "regolamento"],
  bardano: ["torrente", "passerella", "contenimento"],
  scittareo: ["scittarei", "catuseu", "cuntura", "palombaro"],
  tari: ["rifiuti", "tassa", "tributi", "ruolo"],
  statuto: ["regolamento", "consiglio", "gruppi", "albo"],
  regolamento: ["statuto", "norme", "monetizzazione", "polizia", "videosorveglianza"],
  delibera: ["delibere", "giunta", "consiglio", "determina"],
  consiglio: ["consiglieri", "maggioranza", "opposizione", "minoranza", "gruppo", "sindaco"],
  giunta: ["assessori", "assessore", "vicesindaco", "deleghe", "sindaco"],
  uffici: ["orari", "pec", "telefono", "protocollo", "contatti", "municipio", "responsabile", "anagrafe"],
  sindaco: ["landro", "giunta", "assessori", "vicesindaco", "belvedere"]
};

const PAROLE_INTENTO_SEGNALAZIONE = [
  "segnal", "reclam", "denunci", "disserviz", "guast", "buche", "buca",
  "allagat", "rifiut", "spazzatur", "illuminazion", "lampad", "perdita", "perde",
  "pericol", "abus", "rumor", "schiamazz", "vorrei che", "dovreste",
  "interven", "risolver", "sistemar", "pulir", "controllar", "propost",
  "ai consiglieri", "ai consigliere", "voglio segnalar"
];

const PATTERNS_ROMANZATURA = [
  "storia d'avventura", "storia d avventura", "scrivi una storia", "raccontami una storia",
  "scrivi un racconto", "immagina che", "pensieri delle persone", "vento ulul", "pioggia"
];

function normalizzaTestoChat(testo) {
  return String(testo || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function haIntentoSegnalazione(testo) {
  const norm = normalizzaTestoChat(testo);
  return PAROLE_INTENTO_SEGNALAZIONE.some((p) => norm.includes(p));
}

function chiedeRomanzatura(testo) {
  const norm = normalizzaTestoChat(testo);
  return PATTERNS_ROMANZATURA.some((p) => norm.includes(p));
}

function estraiParoleChiaveChat(testo) {
  const tokens = normalizzaTestoChat(testo)
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((p) => (p.length >= 3 || SIGLE_AMMESSE.has(p)) && !STOPWORDS_CHAT.has(p));

  const arricchite = new Set(tokens);
  for (const tk of tokens) {
    const extra = ESPANSIONI_SINONIMI[tk];
    if (extra) {
      for (const sin of extra) arricchite.add(sin);
    }
  }

  return Array.from(arricchite);
}

function selezionaDocumentiRilevanti(docs, domanda, maxCaratteri = 24000) {
  const paroleChiave = estraiParoleChiaveChat(domanda);

  const classificati = (docs || []).map((doc) => {
    const titoloNorm = normalizzaTestoChat(doc.titolo);
    const corpoNorm = normalizzaTestoChat(doc.contenuto_md);
    let punteggio = 0;

    for (const kw of paroleChiave) {
      if (titoloNorm.includes(kw)) punteggio += 5;
      const escapedKw = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const occorrenze = corpoNorm.match(new RegExp(`\\b${escapedKw}`, "g"));
      if (occorrenze) punteggio += Math.min(occorrenze.length, 8);
    }

    return { doc, punteggio };
  });

  const punteggioMassimo = classificati.reduce((max, item) => Math.max(max, item.punteggio), 0);

  if (punteggioMassimo > 0) {
    classificati.sort((a, b) => b.punteggio - a.punteggio || a.doc.id - b.doc.id);
  }

  const partiSelezionate = [];
  let caratteriTotali = 0;

  for (const { doc } of classificati) {
    const blocco = `### ${doc.titolo}\n${doc.contenuto_md}`;
    const spazioResiduo = maxCaratteri - caratteriTotali;
    if (spazioResiduo <= 400) break;

    if (blocco.length <= spazioResiduo) {
      partiSelezionate.push(blocco);
      caratteriTotali += blocco.length + 10;
    } else {
      partiSelezionate.push(`${blocco.slice(0, spazioResiduo)}\n...[contenuto troncato per limite contesto]`);
      break;
    }
  }

  return {
    testo: partiSelezionate.join("\n\n---\n\n"),
    punteggioMassimo
  };
}

async function verificaRateLimitChat(request) {
  return verificaRateLimitFinestra(request, "chat", 12);
}

async function handleChatPost(request, env) {
  try {
    if (!verificaStessaOrigine(request)) {
      return Response.json({ ok: false, errore: "Origine richiesta non autorizzata." }, { status: 403 });
    }

    const parsedJson = await leggiJsonEntroLimite(request, MAX_JSON_BODY_BYTES);
    if (!parsedJson.ok) {
      return Response.json({ ok: false, errore: parsedJson.errore }, { status: parsedJson.status });
    }

    const consentito = await verificaRateLimitChat(request);
    if (!consentito) {
      return Response.json(
        { ok: false, errore: "Hai inviato troppe domande in poco tempo. Attendi un minuto e riprova." },
        { status: 429 }
      );
    }

    if (!env.AI) {
      return Response.json({ ok: false, errore: "Servizio AI non configurato." }, { status: 503 });
    }

    if (!env.DB) {
      return Response.json({ ok: false, errore: "Database D1 non configurato." }, { status: 503 });
    }

    const body = parsedJson.data;
    const messaggio = String(body.message || "").trim().slice(0, 600);
    if (!messaggio) {
      return Response.json({ ok: false, errore: "Inserisci una domanda." }, { status: 400 });
    }

    if (haIntentoSegnalazione(messaggio)) {
      return Response.json({
        ok: true,
        reply:
          "Per sottoporre un problema locale, un disservizio o una richiesta ai consiglieri, utilizza la scheda Segnalazioni riservate del portale: il messaggio non viene pubblicato ed è esaminato direttamente dal gruppo."
      });
    }

    if (chiedeRomanzatura(messaggio)) {
      return Response.json({
        ok: true,
        reply:
          "Non posso scrivere racconti o storie inventate né aggiungere dettagli non presenti nell'archivio (come meteo o pensieri). Posso indicare solo i fatti storici o documentati presenti nei testi caricati."
      });
    }

    const cronologia = Array.isArray(body.history)
      ? body.history.slice(-4).map((m) => ({
          role: m.role === "assistant" ? "assistant" : "user",
          content: String(m.content || "").slice(0, 500)
        }))
      : [];

    const { results } = await env.DB.prepare(
      "SELECT id, slug, titolo, contenuto_md FROM kb_docs ORDER BY id ASC"
    ).all();

    const { testo: contestoSelezionato, punteggioMassimo } = selezionaDocumentiRilevanti(
      results,
      messaggio,
      24000
    );

    if (punteggioMassimo === 0 && cronologia.length === 0) {
      return Response.json({
        ok: true,
        reply:
          "Posso rispondere esclusivamente su informazioni presenti nell'archivio caricato su Parghelia (storia, ricostruzione 1905–1926, rassegna stampa 2025–2026, bilanci, delibere, Statuto, regolamenti e organizzazione comunale). Se desideri inviare una segnalazione o una richiesta ai consiglieri, usa la scheda Segnalazioni riservate."
      });
    }

    const promptSistema = [
      "Sei l'assistente informativo civico del portale del gruppo consiliare 'Guardare al Futuro' di Parghelia.",
      "GLOSSARIO ACROSTICI LOCALI: CIS = Contratto Istituzionale di Sviluppo; PSC = Piano Strutturale Comunale; SABAP = Soprintendenza Archeologia, Belle Arti e Paesaggio.",
      "REGOLE OBBLIGATORIE:",
      "1. Usa ESCLUSIVAMENTE i fatti esplicitamente presenti nel CONTESTO DI RIFERIMENTO e nel glossario qui sopra.",
      "2. VIETATO scrivere storie, racconti, scene immaginarie o aggiungere dettagli (meteo, stati d'animo, orari o contatti non nel testo), anche se richiesto nella conversazione.",
      "3. VIETATO dare pareri legali, consigli generici o esprimere giudizi/colpe su persone, amministrazione o opposizione. Se richiesto, rifiuta in una frase secca senza aggiungere consigli esterni.",
      "4. Se l'utente chiede interventi o segnalazioni, rimanda alla scheda 'Segnalazioni riservate' del portale.",
      "5. Rispondi in modo breve (massimo 4-5 righe o elenco puntato sintetico), neutro e fattuale. Includi eventuali link in formato Markdown [titolo](url) solo se presenti nel contesto.",
      "",
      "CONTESTO DI RIFERIMENTO:",
      contestoSelezionato || "(Nessun documento disponibile al momento.)"
    ].join("\n");

    const aiResp = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
      messages: [
        { role: "system", content: promptSistema },
        ...cronologia,
        { role: "user", content: messaggio }
      ],
      max_tokens: 320,
      temperature: 0.0
    });

    const reply =
      typeof aiResp?.response === "string" && aiResp.response.trim()
        ? aiResp.response.trim()
        : "Non sono riuscito a elaborare una risposta al momento. Riprova tra poco.";

    return Response.json({ ok: true, reply });
  } catch (err) {
    return Response.json({ ok: false, errore: "Errore chat: " + err.message }, { status: 500 });
  }
}

// ==========================================
// 4. API LOGIN OAUTH (SUPERADMIN + STATE) & LOGIN LOCALE (4 ADMIN + TOTP OBBLIGATORIO)
// ==========================================
async function handleAuthGet(request, env) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const redirectUri = `${url.origin}/api/auth`;

  if (!code) {
    const { stateToken, cookie } = await creaCookieOauthState(env);
    const githubAuthUrl = `https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(env.GITHUB_CLIENT_ID)}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=read:user&state=${encodeURIComponent(stateToken)}`;
    return new Response(null, {
      status: 302,
      headers: {
        Location: githubAuthUrl,
        "Set-Cookie": cookie
      }
    });
  }

  const stateValido = await verificaCookieOauthState(request, state, env);
  if (!stateValido) {
    return new Response("Parametro OAuth state non valido o scaduto. Riprova l'accesso.", { status: 403 });
  }

  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json"
    },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: redirectUri
    })
  });

  const tokenData = await tokenRes.json();
  if (!tokenData.access_token) {
    return new Response("Errore autenticazione GitHub: " + JSON.stringify(tokenData), { status: 401 });
  }

  const userRes = await fetch("https://api.github.com/user", {
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
      "User-Agent": "Parghelia-Civica-App"
    }
  });
  const userData = await userRes.json();
  const username = userData.login || "";

  const allowed = (env.ADMIN_USERS || "")
    .split(",")
    .map(u => u.trim().toLowerCase())
    .filter(Boolean);

  if (!allowed.includes(username.toLowerCase())) {
    return new Response(`Accesso negato per l'utente GitHub @${username}.`, { status: 403 });
  }

  const sessionCookie = await creaCookieSessione(username, "superadmin", env);
  const clearStateCookie = "oauth_state=; Path=/api/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=0";
  const headers = new Headers({ Location: `${url.origin}/admin.html` });
  headers.append("Set-Cookie", sessionCookie);
  headers.append("Set-Cookie", clearStateCookie);

  return new Response(null, { status: 302, headers });
}

async function handleLoginPost(request, env) {
  try {
    if (!verificaStessaOrigine(request)) {
      return Response.json({ ok: false, errore: "Origine richiesta non autorizzata." }, { status: 403 });
    }

    const parsedJson = await leggiJsonEntroLimite(request, MAX_JSON_BODY_BYTES);
    if (!parsedJson.ok) {
      return Response.json({ ok: false, errore: parsedJson.errore }, { status: parsedJson.status });
    }

    const consentito = await verificaRateLimitLogin(request);
    if (!consentito) {
      return Response.json(
        { ok: false, errore: "Troppi tentativi di accesso. Attendi un minuto e riprova." },
        { status: 429 }
      );
    }

    const body = parsedJson.data;
    const username = String(body?.username || "").trim();
    const password = String(body?.password || "");
    const totp = String(body?.totp || "").trim();

    if (!username || !password) {
      return Response.json({ ok: false, errore: "Inserisci nome utente e password." }, { status: 400 });
    }

    const locali = caricaUtentiLocali(env);
    const utente = locali.find(u => confrontaUguale(u.username.toLowerCase(), username.toLowerCase()));

    if (!utente || !confrontaUguale(utente.password, password)) {
      return Response.json({ ok: false, errore: "Credenziali non valide." }, { status: 401 });
    }

    if (!utente.totp_secret || utente.totp_secret.length < 16) {
      return Response.json(
        { ok: false, errore: "Account non abilitato: configurazione TOTP mancante o non valida." },
        { status: 403 }
      );
    }

    if (!totp) {
      return Response.json({ ok: false, errore: "Inserisci il codice a 6 cifre di Google Authenticator." }, { status: 401 });
    }

    const valido = await verificaTotp(utente.totp_secret, totp);
    if (!valido) {
      return Response.json({ ok: false, errore: "Codice Authenticator non valido o scaduto." }, { status: 401 });
    }

    const cookie = await creaCookieSessione(utente.username, "admin", env);
    return new Response(JSON.stringify({ ok: true, admin: utente.username, ruolo: "admin" }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Set-Cookie": cookie
      }
    });
  } catch (err) {
    return Response.json({ ok: false, errore: "Errore login: " + err.message }, { status: 500 });
  }
}

function handleLogoutPost(request) {
  if (!verificaStessaOrigine(request)) {
    return Response.json({ ok: false, errore: "Origine richiesta non autorizzata." }, { status: 403 });
  }

  return new Response(JSON.stringify({ ok: true, messaggio: "Sessione chiusa." }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Set-Cookie": creaCookieLogoutSessione()
    }
  });
}

// ==========================================
// 5. API ADMIN PROTETTA: GET & POST /api/admin
// ==========================================
const STATI_AMMESSI = new Set([
  "in_attesa",
  "approvato",
  "nascosto",
  "scartato",
  "esaminata",
  "archiviata"
]);

async function handleAdminGet(request, env) {
  const sessione = await verificaAdmin(request, env);
  if (!sessione) return Response.json({ ok: false, errore: "Non autorizzato" }, { status: 401 });

  const notizie = await env.DB.prepare(
    "SELECT id, categoria, titolo, IFNULL(visibile, 1) AS visibile, creato_il FROM notizie ORDER BY creato_il DESC LIMIT 50"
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

  return Response.json({
    ok: true,
    admin: sessione.username,
    ruolo: sessione.ruolo,
    notizie: notizie.results || [],
    postInAttesa: postInAttesa.results || [],
    postGestiti: postGestiti.results || [],
    commentiInAttesa: commentiInAttesa.results || [],
    segnalazioniPrivate: segnalazioniPrivate.results || []
  });
}

async function handleAdminPost(request, env) {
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
    const { categoria, titolo, contenuto, commenti_abilitati } = body;
    if (!titolo || !contenuto) {
      return Response.json({ ok: false, errore: "Titolo e testo obbligatori" }, { status: 400 });
    }
    await env.DB.prepare(
      "INSERT INTO notizie (titolo, contenuto, categoria, commenti_abilitati, visibile, creato_il) VALUES (?, ?, ?, ?, 1, ?)"
    )
      .bind(titolo.trim(), contenuto.trim(), categoria || "Comunicato", commenti_abilitati ? 1 : 0, new Date().toISOString())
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

  return Response.json({ ok: false, errore: "Azione non valida" }, { status: 400 });
}

// ==========================================
// 6. ROUTER PRINCIPALE DEL WORKER + HEADER SICUREZZA
// ==========================================
function aggiungiHeaderSicurezza(response) {
  const res = new Response(response.body, response);
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("X-Frame-Options", "SAMEORIGIN");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.headers.set(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com https://connect.facebook.net",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://*.fbcdn.net https://*.facebook.com",
      "frame-src 'self' https://challenges.cloudflare.com https://www.facebook.com https://web.facebook.com",
      "connect-src 'self' https://challenges.cloudflare.com https://www.facebook.com https://connect.facebook.net",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'"
    ].join("; ")
  );
  return res;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    let response;

    if (url.pathname === "/api/contenuti" && request.method === "GET") {
      response = await handleContenutiGet(env);
    } else if (url.pathname.startsWith("/api/foto/") && request.method === "GET") {
      response = await handleFotoGet(request, url, env);
    } else if (url.pathname === "/api/invia" && request.method === "POST") {
      response = await handleInviaPost(request, env);
    } else if (url.pathname === "/api/chat" && request.method === "POST") {
      response = await handleChatPost(request, env);
    } else if (url.pathname === "/api/login" && request.method === "POST") {
      response = await handleLoginPost(request, env);
    } else if (url.pathname === "/api/logout" && request.method === "POST") {
      response = handleLogoutPost(request);
    } else if (url.pathname === "/api/auth" && request.method === "GET") {
      response = await handleAuthGet(request, env);
    } else if (url.pathname === "/api/admin") {
      if (request.method === "GET") response = await handleAdminGet(request, env);
      else if (request.method === "POST") response = await handleAdminPost(request, env);
      else response = new Response("Method Not Allowed", { status: 405 });
    } else {
      response = await env.ASSETS.fetch(request);
    }

    return aggiungiHeaderSicurezza(response);
  }
};
