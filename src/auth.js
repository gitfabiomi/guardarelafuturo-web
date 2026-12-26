import {
  MAX_JSON_BODY_BYTES,
  leggiJsonEntroLimite,
  verificaStessaOrigine
} from "./http-utils.js";
import { inviaNotificaAuditRbac } from "./telegram.js";

const PBKDF2_MAX_ITERAZIONI = 600000;
const PBKDF2_DEFAULT_ITERAZIONI = 100000;

export const PERMESSI_CATALOGO = [
  "dashboard.view",
  "segnalazioni.read",
  "segnalazioni.write",
  "albo.read",
  "albo.sync",
  "pec.read",
  "kb.manage",
  "chat.logs",
  "admins.manage"
];

export const PERMESSI_ASSEGNABILI = PERMESSI_CATALOGO.filter((p) => p !== "admins.manage");

export const PRESET_PERMESSI = {
  solo_segnalazioni: ["dashboard.view", "segnalazioni.read", "segnalazioni.write"],
  operatore_archivio: ["dashboard.view", "albo.read", "pec.read", "kb.manage"],
  admin_completo: ["dashboard.view", "segnalazioni.read", "segnalazioni.write", "albo.read", "albo.sync", "pec.read", "kb.manage", "chat.logs"]
};

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function generaTotpSecretBase32(byteLen = 20) {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  let bits = "";
  for (const b of bytes) bits += b.toString(2).padStart(8, "0");
  let out = "";
  for (let i = 0; i + 5 <= bits.length; i += 5) {
    out += BASE32_ALPHABET[parseInt(bits.slice(i, i + 5), 2)];
  }
  return out;
}

export function costruisciOtpauthUri(username, secretBase32, issuer = "Guardare al Futuro Parghelia") {
  const label = encodeURIComponent(`${issuer}:${username}`);
  const iss = encodeURIComponent(issuer);
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secretBase32)}&issuer=${iss}&algorithm=SHA1&digits=6&period=30`;
}

export function generaPasswordTemporanea(len = 16) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*";
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < len; i++) out += chars[bytes[i] % chars.length];
  return out;
}

export async function generaPasswordHash(password, iterations = PBKDF2_DEFAULT_ITERAZIONI) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey("raw", enc.encode(String(password)), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    baseKey,
    256
  );
  return `pbkdf2$${iterations}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(bits))}`;
}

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
  if (!archiviata.startsWith("pbkdf2$")) return false;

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

export async function creaCookieSessione(username, ruolo, env, isHttps = true, sessionVersion = 1) {
  const segreto = validaSegretoSessione(env);
  const scadenza = Date.now() + 7 * 24 * 60 * 60 * 1000;
  const ruoloPulito = ruolo === "superadmin" ? "superadmin" : "admin";
  const sv = Number.isInteger(Number(sessionVersion)) && Number(sessionVersion) >= 1 ? Number(sessionVersion) : 1;
  const payload = `${username}|${ruoloPulito}|${scadenza}|${sv}`;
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

export function caricaUtentiLocali() {
  // Account statici legacy rimossi: la sorgente di verità è D1 (admin_users).
  return [];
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
    const parti = decoded.split("|");
    if (parti.length !== 5) return null;
    const [username, ruolo, scadenza, svStr, sig] = parti;
    const cookieSessionVersion = Number(svStr);
    if (!username || !ruolo || !scadenza || !Number.isInteger(cookieSessionVersion) || cookieSessionVersion < 1 || !sig) {
      return null;
    }
    if (Date.now() > Number(scadenza)) return null;

    const expectedSig = await firma(`${username}|${ruolo}|${scadenza}|${cookieSessionVersion}`, segreto);
    if (!confrontaUguale(sig, expectedSig)) return null;

    if (ruolo === "superadmin") {
      return {
        username,
        displayName: username,
        ruolo: "superadmin",
        role: "super_admin",
        isSuperAdmin: true,
        provider: "github",
        permissions: [...PERMESSI_CATALOGO]
      };
    }

    if (ruolo === "admin") {
      if (!env.DB) return null;
      const userRow = await env.DB.prepare(
        "SELECT id, username, display_name, role, totp_secret, totp_enabled, is_active, must_change_password, IFNULL(session_version, 1) AS session_version FROM admin_users WHERE LOWER(username) = LOWER(?) LIMIT 1"
      )
        .bind(username)
        .first();
      if (!userRow || Number(userRow.is_active) !== 1) return null;
      if (Number(userRow.session_version || 1) !== cookieSessionVersion) return null;
      if (!userRow.totp_secret || String(userRow.totp_secret).length < 16 || Number(userRow.totp_enabled) !== 1) {
        return null;
      }

      const isSuper = userRow.role === "super_admin";
      let permissions = [];
      if (isSuper) {
        permissions = [...PERMESSI_CATALOGO];
      } else {
        const permRes = await env.DB.prepare(
          "SELECT perm_key FROM admin_permissions WHERE user_id = ?"
        )
          .bind(userRow.id)
          .all();
        permissions = (permRes?.results || [])
          .map((r) => String(r.perm_key || ""))
          .filter((p) => PERMESSI_ASSEGNABILI.includes(p));
      }

      return {
        id: Number(userRow.id),
        username: userRow.username,
        displayName: userRow.display_name || userRow.username,
        ruolo: isSuper ? "superadmin" : "admin",
        role: isSuper ? "super_admin" : "admin",
        isSuperAdmin: isSuper,
        provider: "local",
        mustChangePassword: Number(userRow.must_change_password) === 1,
        permissions
      };
    }

    return null;
  } catch {
    return null;
  }
}

export async function requirePermission(request, env, permKey) {
  const sessione = await verificaAdmin(request, env);
  if (!sessione) {
    return {
      ok: false,
      response: Response.json({ ok: false, errore: "Non autorizzato" }, { status: 401 })
    };
  }
  if (sessione.isSuperAdmin && sessione.role === "super_admin") {
    return { ok: true, sessione };
  }
  if (permKey === "admins.manage") {
    return {
      ok: false,
      response: Response.json({ ok: false, errore: "Accesso riservato al Super Admin." }, { status: 403 })
    };
  }
  if (!Array.isArray(sessione.permissions) || !sessione.permissions.includes(permKey)) {
    return {
      ok: false,
      response: Response.json({ ok: false, errore: `Permesso mancante: ${permKey}` }, { status: 403 })
    };
  }
  return { ok: true, sessione };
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

  const sessionCookie = await creaCookieSessione(username, "superadmin", env, isHttps, 1);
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

    if (!env.DB) {
      return Response.json({ ok: false, errore: "Database non configurato." }, { status: 503 });
    }

    const utente = await env.DB.prepare(
      "SELECT id, username, display_name, role, password_hash, totp_secret, totp_enabled, is_active, must_change_password, IFNULL(session_version, 1) AS session_version FROM admin_users WHERE LOWER(username) = LOWER(?) LIMIT 1"
    )
      .bind(username)
      .first();

    const passwordValida = utente ? await verificaPasswordLocale(utente.password_hash, password) : false;
    if (!utente || !passwordValida) {
      return Response.json({ ok: false, errore: "Credenziali non valide." }, { status: 401 });
    }

    if (Number(utente.is_active) !== 1) {
      return Response.json({ ok: false, errore: "Account sospeso. Contatta il Super Admin." }, { status: 403 });
    }

    if (!utente.totp_secret || String(utente.totp_secret).length < 16 || Number(utente.totp_enabled) !== 1) {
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

    const adesso = new Date().toISOString();
    await env.DB.prepare("UPDATE admin_users SET last_login_at = ? WHERE id = ?")
      .bind(adesso, utente.id)
      .run();

    const isSuper = utente.role === "super_admin";
    const cookie = await creaCookieSessione(
      utente.username,
      isSuper ? "superadmin" : "admin",
      env,
      isRichiestaHttps(request),
      Number(utente.session_version || 1)
    );
    return new Response(
      JSON.stringify({
        ok: true,
        admin: utente.username,
        displayName: utente.display_name,
        ruolo: isSuper ? "superadmin" : "admin",
        role: isSuper ? "super_admin" : "admin",
        mustChangePassword: Number(utente.must_change_password) === 1
      }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Set-Cookie": cookie
        }
      }
    );
  } catch (err) {
    console.error("[auth] Errore login:", err?.message || "errore sconosciuto");
    return Response.json({ ok: false, errore: "Errore interno durante l'accesso." }, { status: 500 });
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

// ==========================================
// CAMBIO PASSWORD SELF-SERVICE & RESET VIA EMAIL (RESEND)
// ==========================================
export function validaEmailAdmin(raw) {
  const val = String(raw || "").trim().toLowerCase();
  if (!val) return { ok: true, value: null };
  if (val.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
    return { ok: false, errore: "Indirizzo email non valido." };
  }
  return { ok: true, value: val };
}

async function hashSha256Hex(testo) {
  const enc = new TextEncoder();
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(String(testo)));
  return bytesToHex(new Uint8Array(digest));
}

function generaTokenResetSicuro() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

function escapeHtmlEmail(testo) {
  return String(testo || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function inviaEmailResend(env, { to, subject, html }) {
  const dest = String(to || "").trim();
  if (!dest) {
    return { ok: false, error: "Indirizzo email destinatario mancante." };
  }

  const webhookUrl = String(env.GMAIL_WEBHOOK_URL || "").trim();
  const webhookToken = String(env.GMAIL_WEBHOOK_TOKEN || "").trim();
  if (webhookUrl && webhookToken) {
    try {
      const res = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        redirect: "follow",
        body: JSON.stringify({
          token: webhookToken,
          to: dest,
          subject,
          html
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.ok !== true) {
        console.error("[admin-email] Gmail webhook error:", res.status, data?.error || "risposta non valida");
        return { ok: false, error: data?.error || `Errore invio Gmail webhook (HTTP ${res.status}).` };
      }
      return { ok: true, error: null };
    } catch (err) {
      const msg = err?.message || "errore sconosciuto";
      console.error("[admin-email] Errore invio Gmail webhook:", msg);
      return { ok: false, error: "Errore di rete durante l'invio email." };
    }
  }

  const apiKey = String(env.RESEND_API_KEY || "").trim();
  const mailFrom = String(env.MAIL_FROM || "").trim();
  if (!apiKey || !mailFrom) {
    return { ok: false, error: "GMAIL_WEBHOOK_URL/TOKEN o RESEND_API_KEY/MAIL_FROM non configurati." };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from: mailFrom,
        to: [dest],
        subject,
        html
      })
    });
    if (!res.ok) {
      console.error("[admin-email] Resend HTTP error:", res.status);
      return { ok: false, error: `Errore invio email (HTTP ${res.status}).` };
    }
    return { ok: true, error: null };
  } catch (err) {
    const msg = err?.message || "errore sconosciuto";
    console.error("[admin-email] Errore invio Resend:", msg);
    return { ok: false, error: "Errore di rete durante l'invio email." };
  }
}

export async function inviaEmailPasswordProvvisoria(env, { email, username, displayName, tempPassword }) {
  const nome = escapeHtmlEmail(displayName || username);
  const user = escapeHtmlEmail(username);
  const pass = escapeHtmlEmail(tempPassword);
  const html = `<p>Ciao <strong>${nome}</strong> (<code>${user}</code>),</p>
<p>Ecco la tua <strong>password provvisoria</strong> per accedere all'Area Riservata di <strong>Guardare al Futuro – Parghelia</strong>:</p>
<p style="font-size:1.1rem; padding:10px 12px; background:#f3f5f9; border-radius:6px; display:inline-block;"><code>${pass}</code></p>
<p>Al primo accesso ti verrà chiesto obbligatoriamente di cambiarla con una password personale (almeno 10 caratteri).</p>
<p>Per motivi di sicurezza, il codice 2FA (TOTP) e le istruzioni di accesso sono inviati in email separate.</p>`;

  const r = await inviaEmailResend(env, {
    to: email,
    subject: "Guardare al Futuro — Password provvisoria",
    html
  });
  return { emailSent: r.ok, emailError: r.error };
}

export async function inviaEmailConfigurazioneTotp(env, { email, username, displayName, totpSecret }) {
  const nome = escapeHtmlEmail(displayName || username);
  const user = escapeHtmlEmail(username);
  const secret = escapeHtmlEmail(totpSecret);
  const html = `<p>Ciao <strong>${nome}</strong> (<code>${user}</code>),</p>
<p>Ecco la tua <strong>chiave segreta 2FA (TOTP)</strong> per configurare l'autenticazione a due fattori dell'Area Riservata di <strong>Guardare al Futuro – Parghelia</strong>:</p>
<p style="font-size:1.05rem; padding:10px 12px; background:#f3f5f9; border-radius:6px; display:inline-block;"><code>${secret}</code></p>
<p><strong>Come configurarla in Google Authenticator (o altra app 2FA):</strong></p>
<ol>
  <li>Apri l'app di autenticazione e premi <strong>+</strong> (Aggiungi account).</li>
  <li>Scegli <strong>Inserisci una chiave di configurazione</strong>.</li>
  <li>Inserisci un nome (es. <em>Guardare al Futuro</em>), la chiave sopra indicata e tipo <strong>Basato sul tempo</strong>.</li>
</ol>
<p>Dopo il salvataggio, usa il codice a 6 cifre generato dall'app insieme alla tua password.</p>`;

  const r = await inviaEmailResend(env, {
    to: email,
    subject: "Guardare al Futuro — Configurazione codice 2FA (TOTP)",
    html
  });
  return { emailSent: r.ok, emailError: r.error };
}

export async function inviaEmailCredenzialiNuovoAdmin(env, { email, username, displayName, tempPassword, totpSecret, areaUrl }) {
  const dest = String(email || "").trim();
  if (!dest) {
    return { emailSent: false, emailError: "Email destinatario mancante." };
  }
  const haGmail = Boolean(String(env.GMAIL_WEBHOOK_URL || "").trim() && String(env.GMAIL_WEBHOOK_TOKEN || "").trim());
  const haResend = Boolean(String(env.RESEND_API_KEY || "").trim() && String(env.MAIL_FROM || "").trim());
  if (!haGmail && !haResend) {
    console.error("[admin-email] Né Gmail webhook né Resend configurati.");
    return { emailSent: false, emailError: "GMAIL_WEBHOOK_URL/TOKEN o RESEND_API_KEY/MAIL_FROM non configurati." };
  }

  const nome = escapeHtmlEmail(displayName || username);
  const user = escapeHtmlEmail(username);
  const urlSicuro = escapeHtmlEmail(areaUrl);

  const htmlIstruzioni = `<p>Ciao <strong>${nome}</strong>,</p>
<p>È stato creato il tuo account per l'Area Riservata di <strong>Guardare al Futuro – Parghelia</strong>.</p>
<p><strong>Indirizzo Area Riservata:</strong> <a href="${urlSicuro}">${urlSicuro}</a><br>
<strong>Username:</strong> <code>${user}</code></p>
<p><strong>Guida rapida in 3 passi:</strong></p>
<ol>
  <li>Recupera la <strong>chiave segreta 2FA (TOTP)</strong> nell'email separata e aggiungila a Google Authenticator (o app equivalente).</li>
  <li>Recupera la <strong>password provvisoria</strong> nell'altra email separata.</li>
  <li>Accedi all'Area Riservata con username, password provvisoria e codice 6 cifre, poi imposta subito la tua password personale.</li>
</ol>`;

  const r1 = await inviaEmailResend(env, {
    to: dest,
    subject: "Guardare al Futuro — Istruzioni accesso Area Riservata",
    html: htmlIstruzioni
  });
  const r2 = await inviaEmailPasswordProvvisoria(env, { email: dest, username, displayName, tempPassword });
  const r3 = await inviaEmailConfigurazioneTotp(env, { email: dest, username, displayName, totpSecret });

  const errori = [];
  if (!r1.ok) errori.push(`Istruzioni: ${r1.error}`);
  if (!r2.emailSent) errori.push(`Password: ${r2.emailError}`);
  if (!r3.emailSent) errori.push(`2FA: ${r3.emailError}`);

  if (errori.length > 0) {
    return { emailSent: false, emailError: errori.join(" | ") };
  }
  return { emailSent: true, emailError: null };
}

async function inviaEmailResetResend(env, { to, username, resetLink }) {
  const apiKey = String(env.RESEND_API_KEY || "").trim();
  const mailFrom = String(env.MAIL_FROM || "").trim();
  if (!apiKey || !mailFrom) {
    console.error("[reset-email] RESEND_API_KEY o MAIL_FROM non configurati.");
    return false;
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from: mailFrom,
        to: [to],
        subject: "Reimposta password – Area riservata Guardare al Futuro",
        html: `<p>Ciao <strong>${String(username || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")}</strong>,</p>
<p>Hai richiesto di reimpostare la password per l'Area riservata di <strong>Guardare al Futuro – Parghelia</strong>.</p>
<p><a href="${resetLink}">Clicca qui per impostare una nuova password</a> (link monouso valido per 30 minuti).</p>
<p>Se non hai richiesto il reset, ignora questa email.</p>`
      })
    });
    if (!res.ok) {
      console.error("[reset-email] Resend HTTP error:", res.status);
      return false;
    }
    return true;
  } catch (err) {
    console.error("[reset-email] Errore invio Resend:", err?.message || "errore sconosciuto");
    return false;
  }
}

export async function handleChangePasswordPost(request, env) {
  try {
    if (!verificaStessaOrigine(request)) {
      return Response.json({ ok: false, errore: "Origine richiesta non autorizzata." }, { status: 403 });
    }

    const sessione = await verificaAdmin(request, env);
    if (!sessione) {
      return Response.json({ ok: false, errore: "Non autorizzato" }, { status: 401 });
    }
    if (sessione.provider === "github") {
      return Response.json(
        { ok: false, errore: "La password dell'account GitHub va gestita direttamente su GitHub." },
        { status: 403 }
      );
    }

    const parsedJson = await leggiJsonEntroLimite(request, MAX_JSON_BODY_BYTES);
    if (!parsedJson.ok) {
      return Response.json({ ok: false, errore: parsedJson.errore }, { status: parsedJson.status });
    }

    const currentPassword = String(parsedJson.data?.current_password || "");
    const newPassword = String(parsedJson.data?.new_password || "");
    const totp = String(parsedJson.data?.totp || "").trim();

    if (!currentPassword || !newPassword) {
      return Response.json({ ok: false, errore: "Inserisci password attuale e nuova password." }, { status: 400 });
    }
    if (newPassword.length < 10 || newPassword.length > 256) {
      return Response.json({ ok: false, errore: "La nuova password deve avere almeno 10 caratteri." }, { status: 400 });
    }

    const utente = await env.DB.prepare(
      "SELECT id, username, role, password_hash, totp_secret, totp_enabled, is_active, IFNULL(session_version, 1) AS session_version FROM admin_users WHERE id = ? LIMIT 1"
    )
      .bind(sessione.id)
      .first();
    if (!utente || Number(utente.is_active) !== 1) {
      return Response.json({ ok: false, errore: "Account non attivo." }, { status: 403 });
    }

    const okPass = await verificaPasswordLocale(utente.password_hash, currentPassword);
    if (!okPass) {
      return Response.json({ ok: false, errore: "Password attuale non corretta." }, { status: 401 });
    }

    if (Number(utente.totp_enabled) === 1) {
      const okTotp = await verificaTotp(utente.totp_secret, totp);
      if (!okTotp) {
        return Response.json({ ok: false, errore: "Codice Authenticator non valido o mancante." }, { status: 401 });
      }
    }

    const newHash = await generaPasswordHash(newPassword);
    const newSessionVersion = Number(utente.session_version || 1) + 1;
    const adesso = new Date().toISOString();
    await env.DB.prepare(
      "UPDATE admin_users SET password_hash = ?, must_change_password = 0, session_version = ? WHERE id = ?"
    )
      .bind(newHash, newSessionVersion, utente.id)
      .run();

    await env.DB.prepare(
      "INSERT INTO admin_audit_log (actor, action, target_username, details_json, created_at) VALUES (?, 'user.change_password', ?, '{}', ?)"
    )
      .bind(utente.username, utente.username, adesso)
      .run()
      .catch(() => {});

    await inviaNotificaAuditRbac(env, {
      actor: utente.username,
      action: "user.change_password",
      targetUsername: utente.username
    }).catch(() => {});

    const refreshedCookie = await creaCookieSessione(
      utente.username,
      utente.role === "super_admin" ? "superadmin" : "admin",
      env,
      isRichiestaHttps(request),
      newSessionVersion
    );

    return new Response(
      JSON.stringify({ ok: true, messaggio: "Password aggiornata con successo." }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Set-Cookie": refreshedCookie
        }
      }
    );
  } catch (err) {
    console.error("[auth/change-password] Errore:", err?.message || "errore sconosciuto");
    return Response.json({ ok: false, errore: "Errore interno durante il cambio password." }, { status: 500 });
  }
}

export async function handleForgotPasswordPost(request, env) {
  const rispostaGenerica = {
    ok: true,
    messaggio: "Se l'account esiste ed è attivo con un'email associata, riceverai un link per reimpostare la password."
  };

  try {
    if (!verificaStessaOrigine(request)) {
      return Response.json({ ok: false, errore: "Origine richiesta non autorizzata." }, { status: 403 });
    }

    const consentito = await verificaRateLimitLogin(request, env);
    if (!consentito) {
      return Response.json(
        { ok: false, errore: "Troppe richieste ravvicinate. Attendi e riprova." },
        { status: 429 }
      );
    }

    const parsedJson = await leggiJsonEntroLimite(request, MAX_JSON_BODY_BYTES);
    if (!parsedJson.ok) {
      return Response.json({ ok: false, errore: parsedJson.errore }, { status: parsedJson.status });
    }

    const emailRaw = String(parsedJson.data?.email || parsedJson.data?.username || "").trim().toLowerCase();
    if (!emailRaw || !env.DB) {
      return Response.json(rispostaGenerica);
    }

    const utente = await env.DB.prepare(
      "SELECT id, username, email, is_active FROM admin_users WHERE LOWER(email) = ? OR LOWER(username) = ? LIMIT 1"
    )
      .bind(emailRaw, emailRaw)
      .first();

    if (!utente || Number(utente.is_active) !== 1 || !utente.email) {
      return Response.json(rispostaGenerica);
    }

    // Limite anti-abuso: max 3 token nell'ultima ora per utente
    const unaOraFa = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const recentRow = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM password_reset_tokens WHERE user_id = ? AND created_at >= ?"
    )
      .bind(utente.id, unaOraFa)
      .first();
    if (Number(recentRow?.n || 0) >= 3) {
      return Response.json(rispostaGenerica);
    }

    const rawToken = generaTokenResetSicuro();
    const tokenHash = await hashSha256Hex(rawToken);
    const adesso = new Date().toISOString();
    const scadenza = new Date(Date.now() + 30 * 60 * 1000).toISOString();

    await env.DB.prepare(
      "INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)"
    )
      .bind(utente.id, tokenHash, scadenza, adesso)
      .run();

    const origin = new URL(request.url).origin;
    const resetLink = `${origin}/areariservata/reset-password.html?token=${encodeURIComponent(rawToken)}`;
    await inviaEmailResetResend(env, {
      to: utente.email,
      username: utente.username,
      resetLink
    });

    return Response.json(rispostaGenerica);
  } catch (err) {
    console.error("[auth/forgot-password] Errore:", err?.message || "errore sconosciuto");
    return Response.json(rispostaGenerica);
  }
}

export async function handleResetPasswordPost(request, env) {
  try {
    if (!verificaStessaOrigine(request)) {
      return Response.json({ ok: false, errore: "Origine richiesta non autorizzata." }, { status: 403 });
    }

    const consentito = await verificaRateLimitLogin(request, env);
    if (!consentito) {
      return Response.json(
        { ok: false, errore: "Troppi tentativi ravvicinati. Attendi un minuto." },
        { status: 429 }
      );
    }

    const parsedJson = await leggiJsonEntroLimite(request, MAX_JSON_BODY_BYTES);
    if (!parsedJson.ok) {
      return Response.json({ ok: false, errore: parsedJson.errore }, { status: parsedJson.status });
    }

    const token = String(parsedJson.data?.token || "").trim();
    const newPassword = String(parsedJson.data?.new_password || "");
    const totpCode = String(parsedJson.data?.totp_code || "").trim();

    if (!token || token.length < 32) {
      return Response.json({ ok: false, errore: "Token di reset mancante o non valido." }, { status: 400 });
    }
    if (newPassword.length < 10 || newPassword.length > 256) {
      return Response.json({ ok: false, errore: "La nuova password deve avere almeno 10 caratteri." }, { status: 400 });
    }

    const tokenHash = await hashSha256Hex(token);
    const row = await env.DB.prepare(
      `SELECT t.id AS token_id, t.user_id, t.expires_at, t.used_at,
              u.username, u.is_active, u.totp_secret, u.totp_enabled
       FROM password_reset_tokens t
       JOIN admin_users u ON u.id = t.user_id
       WHERE t.token_hash = ?
       LIMIT 1`
    )
      .bind(tokenHash)
      .first();

    if (!row || row.used_at || Number(row.is_active) !== 1) {
      return Response.json({ ok: false, errore: "Link non valido o già utilizzato." }, { status: 400 });
    }
    if (Date.now() > new Date(row.expires_at).getTime()) {
      return Response.json({ ok: false, errore: "Il link di reset è scaduto. Richiedine uno nuovo." }, { status: 400 });
    }

    if (totpCode && Number(row.totp_enabled) === 1) {
      const okTotp = await verificaTotp(row.totp_secret, totpCode);
      if (!okTotp) {
        return Response.json({ ok: false, errore: "Codice Authenticator non valido." }, { status: 401 });
      }
    }

    const newHash = await generaPasswordHash(newPassword);
    const adesso = new Date().toISOString();

    await env.DB.prepare(
      "UPDATE admin_users SET password_hash = ?, must_change_password = 0, session_version = COALESCE(session_version, 1) + 1 WHERE id = ?"
    )
      .bind(newHash, row.user_id)
      .run();
    await env.DB.prepare("UPDATE password_reset_tokens SET used_at = ? WHERE id = ?")
      .bind(adesso, row.token_id)
      .run();

    await env.DB.prepare(
      "INSERT INTO admin_audit_log (actor, action, target_username, details_json, created_at) VALUES (?, 'user.reset_password_email', ?, '{}', ?)"
    )
      .bind(row.username, row.username, adesso)
      .run()
      .catch(() => {});

    await inviaNotificaAuditRbac(env, {
      actor: row.username,
      action: "user.reset_password_email",
      targetUsername: row.username
    }).catch(() => {});

    return Response.json({ ok: true, messaggio: "Password reimpostata con successo. Ora puoi accedere." });
  } catch (err) {
    console.error("[auth/reset-password] Errore:", err?.message || "errore sconosciuto");
    return Response.json({ ok: false, errore: "Errore interno durante il reset della password." }, { status: 500 });
  }
}
