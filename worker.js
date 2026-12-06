// ==========================================
// 1. HELPER AUTENTICAZIONE & COOKIE FIRMATI
// ==========================================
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

async function creaCookieSessione(username, segreto) {
  const scadenza = Date.now() + 7 * 24 * 60 * 60 * 1000; // 7 giorni
  const payload = `${username}|${scadenza}`;
  const sig = await firma(payload, segreto);
  const token = btoa(`${payload}|${sig}`);
  return `admin_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800`;
}

async function verificaAdmin(request, env) {
  const cookieHeader = request.headers.get("Cookie") || "";
  const match = cookieHeader.match(/admin_session=([^;]+)/);
  if (!match) return null;

  try {
    const decoded = atob(match[1]);
    const [username, scadenza, sig] = decoded.split("|");
    if (!username || !scadenza || !sig) return null;
    if (Date.now() > Number(scadenza)) return null;

    const expectedSig = await firma(`${username}|${scadenza}`, env.SESSION_SECRET);
    if (sig !== expectedSig) return null;

    const allowed = (env.ADMIN_USERS || "")
      .split(",")
      .map(u => u.trim().toLowerCase())
      .filter(Boolean);

    if (!allowed.includes(username.toLowerCase())) return null;
    return username;
  } catch {
    return null;
  }
}

// ==========================================
// 2. API PUBBLICA: GET /api/contenuti
// ==========================================
async function handleContenutiGet(env) {
  try {
    const notizie = await env.DB.prepare(
      "SELECT id, titolo, contenuto, categoria, commenti_abilitati, creato_il FROM notizie ORDER BY creato_il DESC LIMIT 30"
    ).all();

    const post = await env.DB.prepare(
      "SELECT id, categoria, titolo, contenuto, creato_il FROM post WHERE stato = 'approvato' AND solo_privato = 0 ORDER BY creato_il DESC LIMIT 50"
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

// ==========================================
// 3. API PUBBLICA: POST /api/invia
// ==========================================
async function handleInviaPost(request, env) {
  try {
    const body = await request.json();
    const { tipo, token_turnstile, categoria, titolo, contenuto, solo_privato, target_tipo, target_id } = body;

    if (!contenuto || contenuto.trim().length < 5) {
      return Response.json({ ok: false, errore: "Il testo è troppo corto." }, { status: 400 });
    }

    // Verifica Turnstile
    const formData = new FormData();
    formData.append("secret", env.TURNSTILE_SECRET_KEY);
    formData.append("response", token_turnstile || "");

    const tsRes = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: formData
    });
    const tsData = await tsRes.json();
    if (!tsData.success) {
      return Response.json({ ok: false, errore: "Verifica antispam non superata. Ricarica la pagina e riprova." }, { status: 403 });
    }

    // Moderazione preventiva con Workers AI
    let esitoAi = "Da verificare manualmente";
    try {
      const prompt = `Sei un moderatore civico per un piccolo comune italiano (Parghelia). Analizza il seguente messaggio inviato da un cittadino.
Segnala in massimo 2 righe in italiano se contiene: insulti, diffamazione, nomi e cognomi di privati cittadini non pubblici, targhe, numeri di telefono o spam. Se il tono è civile e costruttivo scrivi "OK - Contenuto civile".
Messaggio: "${titolo ? titolo + " - " : ""}${contenuto}"`;

      const aiResp = await env.AI.run("@cf/meta/llama-3.1-8b-instruct", {
        messages: [{ role: "user", content: prompt }],
        max_tokens: 120
      });
      if (aiResp && aiResp.response) {
        esitoAi = aiResp.response.trim();
      }
    } catch (aiErr) {
      esitoAi = "AI non disponibile: verifica manuale";
    }

    const adesso = new Date().toISOString();

    if (tipo === "post") {
      if (!titolo || titolo.trim().length < 3) {
        return Response.json({ ok: false, errore: "Inserisci un titolo valido." }, { status: 400 });
      }
      await env.DB.prepare(
        "INSERT INTO post (categoria, titolo, contenuto, solo_privato, stato, esito_ai, creato_il) VALUES (?, ?, ?, ?, 'in_attesa', ?, ?)"
      )
        .bind(categoria || "Segnalazione generica", titolo.trim(), contenuto.trim(), solo_privato ? 1 : 0, esitoAi, adesso)
        .run();

      return Response.json({
        ok: true,
        messaggio: solo_privato
          ? "Segnalazione riservata inviata correttamente ai consiglieri."
          : "Messaggio inviato! Sarà visibile pubblicamente dopo la verifica di moderazione."
      });
    }

    if (tipo === "commento") {
      if (!target_tipo || !target_id) {
        return Response.json({ ok: false, errore: "Riferimento commento mancante." }, { status: 400 });
      }
      await env.DB.prepare(
        "INSERT INTO commenti (target_tipo, target_id, contenuto, stato, esito_ai, creato_il) VALUES (?, ?, ?, 'in_attesa', ?, ?)"
      )
        .bind(target_tipo, Number(target_id), contenuto.trim(), esitoAi, adesso)
        .run();

      return Response.json({
        ok: true,
        messaggio: "Commento inviato! Sarà pubblicato dopo la verifica di moderazione."
      });
    }

    return Response.json({ ok: false, errore: "Tipo di richiesta non valido." }, { status: 400 });
  } catch (err) {
    return Response.json({ ok: false, errore: "Errore server: " + err.message }, { status: 500 });
  }
}

// ==========================================
// 4. API LOGIN OAUTH: GET /api/auth
// ==========================================
async function handleAuthGet(request, env) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const redirectUri = `${url.origin}/api/auth`;

  if (!code) {
    const githubAuthUrl = `https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(env.GITHUB_CLIENT_ID)}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=read:user`;
    return Response.redirect(githubAuthUrl, 302);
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

  const cookie = await creaCookieSessione(username, env.SESSION_SECRET);
  return new Response(null, {
    status: 302,
    headers: {
      Location: `${url.origin}/admin.html`,
      "Set-Cookie": cookie
    }
  });
}

// ==========================================
// 5. API ADMIN PROTETTA: GET & POST /api/admin
// ==========================================
async function handleAdminGet(request, env) {
  const admin = await verificaAdmin(request, env);
  if (!admin) return Response.json({ ok: false, errore: "Non autorizzato" }, { status: 401 });

  const postInAttesa = await env.DB.prepare(
    "SELECT id, categoria, titolo, contenuto, solo_privato, esito_ai, creato_il FROM post WHERE stato = 'in_attesa' ORDER BY creato_il ASC"
  ).all();

  const commentiInAttesa = await env.DB.prepare(
    "SELECT id, target_tipo, target_id, contenuto, esito_ai, creato_il FROM commenti WHERE stato = 'in_attesa' ORDER BY creato_il ASC"
  ).all();

  const segnalazioniPrivate = await env.DB.prepare(
    "SELECT id, categoria, titolo, contenuto, creato_il FROM post WHERE solo_privato = 1 AND stato != 'scartato' ORDER BY creato_il DESC LIMIT 50"
  ).all();

  return Response.json({
    ok: true,
    admin,
    postInAttesa: postInAttesa.results || [],
    commentiInAttesa: commentiInAttesa.results || [],
    segnalazioniPrivate: segnalazioniPrivate.results || []
  });
}

async function handleAdminPost(request, env) {
  const admin = await verificaAdmin(request, env);
  if (!admin) return Response.json({ ok: false, errore: "Non autorizzato" }, { status: 401 });

  const body = await request.json();
  const { azione } = body;

  if (azione === "nuova_notizia") {
    const { categoria, titolo, contenuto, commenti_abilitati } = body;
    if (!titolo || !contenuto) {
      return Response.json({ ok: false, errore: "Titolo e testo obbligatori" }, { status: 400 });
    }
    await env.DB.prepare(
      "INSERT INTO notizie (titolo, contenuto, categoria, commenti_abilitati, creato_il) VALUES (?, ?, ?, ?, ?)"
    )
      .bind(titolo.trim(), contenuto.trim(), categoria || "Comunicato", commenti_abilitati ? 1 : 0, new Date().toISOString())
      .run();
    return Response.json({ ok: true });
  }

  if (azione === "modera_post") {
    const { id, stato, contenuto } = body;
    await env.DB.prepare("UPDATE post SET stato = ?, contenuto = ? WHERE id = ?")
      .bind(stato, contenuto.trim(), Number(id))
      .run();
    return Response.json({ ok: true });
  }

  if (azione === "modera_commento") {
    const { id, stato, contenuto } = body;
    await env.DB.prepare("UPDATE commenti SET stato = ?, contenuto = ? WHERE id = ?")
      .bind(stato, contenuto.trim(), Number(id))
      .run();
    return Response.json({ ok: true });
  }

  return Response.json({ ok: false, errore: "Azione non valida" }, { status: 400 });
}

// ==========================================
// 6. ROUTER PRINCIPALE DEL WORKER
// ==========================================
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/contenuti" && request.method === "GET") {
      return handleContenutiGet(env);
    }
    if (url.pathname === "/api/invia" && request.method === "POST") {
      return handleInviaPost(request, env);
    }
    if (url.pathname === "/api/auth" && request.method === "GET") {
      return handleAuthGet(request, env);
    }
    if (url.pathname === "/api/admin") {
      if (request.method === "GET") return handleAdminGet(request, env);
      if (request.method === "POST") return handleAdminPost(request, env);
    }

    return env.ASSETS.fetch(request);
  }
};
