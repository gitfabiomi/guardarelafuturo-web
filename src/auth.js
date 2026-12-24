import {
  MAX_JSON_BODY_BYTES,
  leggiJsonEntroLimite,
  verificaStessaOrigine
} from "./http-utils.js";

const PBKDF2_MAX_ITERAZIONI = 600000;

export function validaSegretoSessione(env) {
  const segreto = String(env.SESSION_SECRET || "");
  if (segreto.length < 32) {
    throw new Error("Configurazione sicurezza incompleta: SESSION_SECRET mancante o troppo corto.");
  }
  return segreto;
}

export async function firma(testo, segreto) {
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

export function confrontaUguale(a, b) {
  const sa = String(a || "");
  const sb = String(b || "");
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

function hexToBytes(hex) {
  const pulito = String(hex || "").trim();
  if (!/^[0-9a-fA-F]+$/.test(pulito) || pulito.length % 2 !== 0 || pulito.length < 16) {
    return null;
  }
  const bytes = new Uint8Array(pulito.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(pulito.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function verificaPasswordLocale(passwordArchiviata, passwordRicevuta) {
  const archiviata = String(passwordArchiviata || "");
  const ricevuta = String(passwordRicevuta || "");
  if (!archiviata || !ricevuta) return false;

  if (!archiviata.startsWith("pbkdf2$")) {
    return confrontaUguale(archiviata, ricevuta);
  }

  const parti = archiviata.split("$");
  if (parti.length !== 4) return false;
  const iterazioni = Number(parti[1]);
  if (!Number.isInteger(iterazioni) || iterazioni < 10000 || iterazioni > PBKDF2_MAX_ITERAZIONI) {
    return false;
  }
  const saltBytes = hexToBytes(parti[2]);
  const hashAttesoHex = parti[3].toLowerCase();
  if (!saltBytes || !/^[0-9a-f]{32,}$/.test(hashAttesoHex)) return false;

  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(ricevuta),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: saltBytes,
      iterations: iterazioni,
      hash: "SHA-256"
    },
    baseKey,
    hashAttesoHex.length * 4
  );
  const calcolatoHex = bytesToHex(new Uint8Array(bits));
  return confrontaUguale(calcolatoHex, hashAttesoHex);
}

function isRichiestaHttps(request) {
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return true;
  }
}

function isDevLocaleSenzaTotp(request, env) {
  if (env?.DEV_BYPASS_TOTP !== "1") return false;
  try {
    const host = new URL(request.url).hostname;
    return host === "localhost" || host === "127.0.0.1";
  } catch {
    return false;
  }
}

export async function creaCookieSessione(username, ruolo, env, isHttps = true) {
  const segreto = validaSegretoSessione(env);
  const scadenza = Date.now() + 7 * 24 * 60 * 60 * 1000;
  const ruoloPulito = ruolo === "superadmin" ? "superadmin" : "admin";
  const payload = `${username}|${ruoloPulito}|${scadenza}`;
  const sig = await firma(payload, segreto);
  const token = btoa(`${payload}|${sig}`);
  const secureFlag = isHttps ? " Secure;" : "";
  return `admin_session=${token}; Path=/; HttpOnly;${secureFlag} SameSite=Lax; Max-Age=604800`;
}

export function creaCookieLogoutSessione(isHttps = true) {
  const secureFlag = isHttps ? " Secure;" : "";
  return `admin_session=; Path=/; HttpOnly;${secureFlag} SameSite=Lax; Max-Age=0`;
}

export async function creaCookieOauthState(env, isHttps = true) {
  const segreto = validaSegretoSessione(env);
  const nonce = crypto.randomUUID();
  const scadenza = Date.now() + 5 * 60 * 1000;
  const payload = `${nonce}|${scadenza}`;
  const sig = await firma(payload, segreto);
  const stateToken = btoa(`${payload}|${sig}`);
  const secureFlag = isHttps ? " Secure;" : "";
  const cookie = `oauth_state=${stateToken}; Path=/api/auth; HttpOnly;${secureFlag} SameSite=Lax; Max-Age=300`;
  return { stateToken, cookie };
}

export async function verificaCookieOauthState(request, stateRicevuto, env) {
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

export function caricaUtentiLocali(env) {
  const utenti = [];
  const chiaviSecret = ["ADMIN_DANIELE", "ADMIN_PASQUALE", "ADMIN_FABIO", "ADMIN_TMP"];

  for (const chiave of chiaviSecret) {
    try {
      const raw = env[chiave];
      if (raw === undefined || raw === null || raw === "") continue;

      const u = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (!u || typeof u.username !== "string" || typeof u.password !== "string") continue;

      const username = u.username.trim();
      const password = u.password;
      const totp_secret = typeof u.totp_secret === "string"
        ? u.totp_secret.replace(/\s+/g, "").toUpperCase()
        : "";

      if (username.length > 0 && password.length > 0 && password.length <= 256) {
        utenti.push({ username, password, totp_secret });
      }
    } catch {
      // Ignora eventuali secret non validi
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

export async function verificaTotp(secretBase32, codiceUtente) {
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

export async function verificaRateLimitFinestra(request, bucket, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "anon";
  const nomeBinding = `RL_${bucket.toUpperCase()}`;
  const perIp = env?.[nomeBinding];

  if (!perIp || typeof perIp.limit !== "function") {
    console.error(`[ratelimit] Binding ${nomeBinding} non configurato.`);
    return false;
  }

  try {
    const { success } = await perIp.limit({ key: `${bucket}:${ip}` });
    if (!success) return false;

    const globale = env[`${nomeBinding}_GLOBALE`];
    if (globale && typeof globale.limit === "function") {
      const { success: okGlobale } = await globale.limit({ key: `${bucket}:tutti` });
      if (!okGlobale) return false;
    }

    return true;
  } catch (err) {
    console.error(`[ratelimit] Errore esecuzione ${nomeBinding}:`, err?.message || "errore sconosciuto");
    return false;
  }
}

export async function verificaRateLimitLogin(request, env) {
  return verificaRateLimitFinestra(request, "login", env);
}

export async function verificaRateLimitInvio(request, env) {
  return verificaRateLimitFinestra(request, "invia", env);
}

export async function verificaRateLimitChat(request, env) {
  return verificaRateLimitFinestra(request, "chat", env);
}

export async function verificaAdmin(request, env) {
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
      if (!trovato) return null;
      if (!isDevLocaleSenzaTotp(request, env) && (!trovato.totp_secret || trovato.totp_secret.length < 16)) {
        return null;
      }
      return { username: trovato.username, ruolo: "admin" };
    }

    return null;
  } catch {
    return null;
  }
}

export async function handleAuthGet(request, env) {
  const url = new URL(request.url);
  const isHttps = isRichiestaHttps(request);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const redirectUri = `${url.origin}/api/auth`;

  if (!code) {
    if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) {
      return new Response("Configurazione locale incompleta: GITHUB_CLIENT_ID o GITHUB_CLIENT_SECRET mancante in .dev.vars.", { status: 503 });
    }
    const { stateToken, cookie } = await creaCookieOauthState(env, isHttps);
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
    console.error("OAuth GitHub: token non ottenuto", tokenData.error || "sconosciuto");
    return new Response("Errore autenticazione GitHub. Riprova l'accesso.", { status: 401 });
  }

  const userRes = await fetch("https://api.github.com/user", {
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
      "User-Agent": "Parghelia-Civica-App"
    }
  });
  if (!userRes.ok) {
    return new Response("Impossibile leggere il profilo GitHub. Riprova l'accesso.", { status: 502 });
  }
  const userData = await userRes.json();
  const username = userData.login || "";
  const idGithub = Number.isInteger(userData.id) ? String(userData.id) : "";

  const idAmmessi = (env.ADMIN_GITHUB_IDS || "")
    .split(",")
    .map(v => v.trim())
    .filter(Boolean);
  if (idAmmessi.length === 0) {
    return new Response("Configurazione incompleta: ADMIN_GITHUB_IDS mancante.", { status: 503 });
  }
  if (!idGithub || !idAmmessi.includes(idGithub)) {
    return new Response("Accesso negato.", { status: 403 });
  }

  const allowed = (env.ADMIN_USERS || "")
    .split(",")
    .map(u => u.trim().toLowerCase())
    .filter(Boolean);

  if (!allowed.includes(username.toLowerCase())) {
    return new Response("Accesso negato.", { status: 403 });
  }

  const sessionCookie = await creaCookieSessione(username, "superadmin", env, isHttps);
  const secureFlag = isHttps ? " Secure;" : "";
  const clearStateCookie = `oauth_state=; Path=/api/auth; HttpOnly;${secureFlag} SameSite=Lax; Max-Age=0`;
  const headers = new Headers({ Location: `${url.origin}/areariservata/` });
  headers.append("Set-Cookie", sessionCookie);
  headers.append("Set-Cookie", clearStateCookie);

  return new Response(null, { status: 302, headers });
}

export async function handleLoginPost(request, env) {
  try {
    if (!verificaStessaOrigine(request)) {
      return Response.json({ ok: false, errore: "Origine richiesta non autorizzata." }, { status: 403 });
    }

    const parsedJson = await leggiJsonEntroLimite(request, MAX_JSON_BODY_BYTES);
    if (!parsedJson.ok) {
      return Response.json({ ok: false, errore: parsedJson.errore }, { status: parsedJson.status });
    }

    const consentito = await verificaRateLimitLogin(request, env);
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

    const passwordValida = utente ? await verificaPasswordLocale(utente.password, password) : false;
    if (!utente || !passwordValida) {
      return Response.json({ ok: false, errore: "Credenziali non valide." }, { status: 401 });
    }

    if (!isDevLocaleSenzaTotp(request, env)) {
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
    }

    const cookie = await creaCookieSessione(utente.username, "admin", env, isRichiestaHttps(request));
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

export function handleLogoutPost(request) {
  if (!verificaStessaOrigine(request)) {
    return Response.json({ ok: false, errore: "Origine richiesta non autorizzata." }, { status: 403 });
  }

  return new Response(JSON.stringify({ ok: true, messaggio: "Sessione chiusa." }), {
    status: 200,
      headers: {
        "Content-Type": "application/json",
        "Set-Cookie": creaCookieLogoutSessione(isRichiestaHttps(request))
      }
  });
}
