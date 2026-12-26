import {
  handleContenutiGet,
  handleLuoghiGet,
  handleFotoGet,
  handleTgImgGet
} from "./src/contenuti.js";
import { handleInviaPost } from "./src/invia.js";
import { handleChatPost } from "./src/chat.js";
import {
  handleAuthGet,
  handleLoginPost,
  handleLogoutPost,
  handleChangePasswordPost,
  handleForgotPasswordPost,
  handleResetPasswordPost
} from "./src/auth.js";
import {
  handleAdminGet,
  handleAdminPost,
  handleAdminKbGet,
  handleAdminDriveGet,
  handleAdminUsersGet,
  handleAdminUsersPost,
  handleAdminUsersPatch,
  handleAdminUsersDelete,
  handleAdminAuditGet,
  handleAdminAiSintesiPost,
  handleAdminChatLogsGet
} from "./src/admin.js";
import { eseguiPulizia } from "./src/retention.js";
import { sincronizzaAlertParghelia } from "./src/telegram-sync.js";

// ==========================================
// ROUTER PRINCIPALE DEL WORKER + HEADER SICUREZZA
// ==========================================
function isPercorsoRiservato(pathname) {
  return (
    pathname === "/areariservata" ||
    pathname.startsWith("/areariservata/") ||
    pathname === "/admin.html" ||
    pathname === "/admin.js" ||
    pathname === "/api/admin" ||
    pathname.startsWith("/api/admin/") ||
    pathname === "/api/login" ||
    pathname === "/api/logout" ||
    pathname === "/api/auth" ||
    pathname.startsWith("/api/auth/") ||
    pathname.startsWith("/api/foto/")
  );
}

function aggiungiHeaderSicurezza(response, pathname, requestUrl) {
  const res = new Response(response.body, response);
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("X-Frame-Options", "SAMEORIGIN");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(self)");
  if (requestUrl && requestUrl.startsWith("https://")) {
    res.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  if (isPercorsoRiservato(pathname)) {
    res.headers.set("Cache-Control", "no-store, private");
  } else if (pathname === "/service-worker.js") {
    res.headers.set("Content-Type", "application/javascript; charset=utf-8");
    res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
    res.headers.set("Service-Worker-Allowed", "/");
  } else if (pathname === "/manifest.webmanifest") {
    res.headers.set("Content-Type", "application/manifest+json; charset=utf-8");
    res.headers.set("Cache-Control", "public, max-age=3600");
  }
  res.headers.set(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self' https://challenges.cloudflare.com https://connect.facebook.net https://unpkg.com",
      "style-src 'self' 'unsafe-inline' https://unpkg.com",
      "img-src 'self' data: blob: https://*.fbcdn.net https://*.facebook.com https://*.tile.openstreetmap.org https://unpkg.com",
      "frame-src 'self' https://challenges.cloudflare.com https://www.facebook.com https://web.facebook.com",
      "connect-src 'self' https://challenges.cloudflare.com https://www.facebook.com https://connect.facebook.net https://*.tile.openstreetmap.org",
      "manifest-src 'self'",
      "worker-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'self'"
    ].join("; ")
  );
  return res;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    let response;

    if (url.pathname === "/admin.html" || url.pathname === "/admin") {
      response = Response.redirect(`${url.origin}/areariservata/`, 301);
    } else if (url.pathname === "/api/contenuti" && request.method === "GET") {
      response = await handleContenutiGet(env);
    } else if (url.pathname === "/api/luoghi" && request.method === "GET") {
      response = await handleLuoghiGet(env);
    } else if (url.pathname.startsWith("/api/foto/") && request.method === "GET") {
      response = await handleFotoGet(request, url, env);
    } else if (url.pathname.startsWith("/api/tg-img/") && request.method === "GET") {
      response = await handleTgImgGet(url, env);
    } else if (url.pathname === "/api/invia" && request.method === "POST") {
      response = await handleInviaPost(request, env, ctx);
    } else if (url.pathname === "/api/chat" && request.method === "POST") {
      response = await handleChatPost(request, env, ctx);
    } else if (url.pathname === "/api/login" && request.method === "POST") {
      response = await handleLoginPost(request, env);
    } else if (url.pathname === "/api/logout" && request.method === "POST") {
      response = handleLogoutPost(request);
    } else if (url.pathname === "/api/auth" && request.method === "GET") {
      response = await handleAuthGet(request, env);
    } else if (url.pathname === "/api/auth/forgot-password" && request.method === "POST") {
      response = await handleForgotPasswordPost(request, env);
    } else if (url.pathname === "/api/auth/reset-password" && request.method === "POST") {
      response = await handleResetPasswordPost(request, env);
    } else if (url.pathname === "/api/admin/change-password" && request.method === "POST") {
      response = await handleChangePasswordPost(request, env);
    } else if (url.pathname === "/api/admin") {
      if (request.method === "GET") response = await handleAdminGet(request, env);
      else if (request.method === "POST") response = await handleAdminPost(request, env);
      else response = new Response("Method Not Allowed", { status: 405 });
    } else if (url.pathname === "/api/admin/kb" && request.method === "GET") {
      response = await handleAdminKbGet(request, url, env);
    } else if (url.pathname === "/api/admin/drive" && request.method === "GET") {
      response = await handleAdminDriveGet(request, url, env);
    } else if (url.pathname === "/api/admin/users" && request.method === "GET") {
      response = await handleAdminUsersGet(request, env);
    } else if (url.pathname === "/api/admin/users" && request.method === "POST") {
      response = await handleAdminUsersPost(request, env);
    } else if (url.pathname.startsWith("/api/admin/users/") && request.method === "PATCH") {
      response = await handleAdminUsersPatch(request, url, env);
    } else if (url.pathname.startsWith("/api/admin/users/") && request.method === "DELETE") {
      response = await handleAdminUsersDelete(request, url, env);
    } else if (url.pathname === "/api/admin/audit" && request.method === "GET") {
      response = await handleAdminAuditGet(request, env);
    } else if (url.pathname === "/api/admin/ai-sintesi" && request.method === "POST") {
      response = await handleAdminAiSintesiPost(request, env);
    } else if (url.pathname === "/api/admin/chat-logs" && request.method === "GET") {
      response = await handleAdminChatLogsGet(request, url, env);
    } else {
      response = await env.ASSETS.fetch(request);
    }

    return aggiungiHeaderSicurezza(response, url.pathname, request.url);
  },

  async scheduled(event, env, ctx) {
    if (event?.cron === "*/30 * * * *") {
      ctx.waitUntil(sincronizzaAlertParghelia(env));
    } else {
      ctx.waitUntil(eseguiPulizia(env));
    }
  }
};
