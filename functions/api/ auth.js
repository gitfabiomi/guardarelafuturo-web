// Helper per firmare e verificare un cookie di sessione HMAC senza librerie esterne
async function firmaSessione(username, secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(username));
  const hex = Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, "0")).join("");
  return `${username}.${hex}`;
}

export async function verificaAdmin(request, env) {
  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.match(/gf_admin=([^;]+)/);
  if (!match) return null;
  const [username, hex] = match[1].split(".");
  if (!username || !hex) return null;
  const atteso = await firmaSessione(username, env.SESSION_SECRET);
  if (match[1] !== atteso) return null;
  const autorizzati = (env.ADMIN_USERS || "").split(",").map(u => u.trim().toLowerCase());
  return autorizzati.includes(username.toLowerCase()) ? username : null;
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");

  // Se non c'è "code", reindirizza a GitHub OAuth
  if (!code) {
    const redirectUri = `${url.origin}/api/auth`;
    const ghUrl = `https://github.com/login/oauth/authorize?client_id=${env.GITHUB_CLIENT_ID}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=read:user`;
    return Response.redirect(ghUrl, 302);
  }

  // Scambia il code con l'access_token GitHub
  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Accept": "application/json" },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code
    })
  });
  const tokenData = await tokenRes.json();
  if (!tokenData.access_token) {
    return new Response("Autenticazione GitHub fallita.", { status: 401 });
  }

  // Legge lo username GitHub
  const userRes = await fetch("https://api.github.com/user", {
    headers: {
      "Authorization": `Bearer ${tokenData.access_token}`,
      "User-Agent": "GuardareAlFuturo-Parghelia"
    }
  });
  const userData = await userRes.json();
  const username = userData.login || "";

  const autorizzati = (env.ADMIN_USERS || "").split(",").map(u => u.trim().toLowerCase());
  if (!autorizzati.includes(username.toLowerCase())) {
    return new Response(`Accesso negato per l'utente GitHub: ${username}`, { status: 403 });
  }

  const tokenSessione = await firmaSessione(username, env.SESSION_SECRET);
  return new Response(null, {
    status: 302,
    headers: {
      "Location": "/admin.html",
      "Set-Cookie": `gf_admin=${tokenSessione}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=86400`
    }
  });
}
