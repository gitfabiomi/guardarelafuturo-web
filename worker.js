import { onRequestGet as contenutiGet } from "./functions/api/contenuti.js";
import { onRequestPost as inviaPost } from "./functions/api/invia.js";
import { onRequestGet as authGet } from "./functions/api/auth.js";
import { onRequestGet as adminGet, onRequestPost as adminPost } from "./functions/api/admin.js";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const context = { request, env, ctx };

    if (url.pathname === "/api/contenuti" && request.method === "GET") {
      return contenutiGet(context);
    }
    if (url.pathname === "/api/invia" && request.method === "POST") {
      return inviaPost(context);
    }
    if (url.pathname === "/api/auth" && request.method === "GET") {
      return authGet(context);
    }
    if (url.pathname === "/api/admin") {
      if (request.method === "GET") return adminGet(context);
      if (request.method === "POST") return adminPost(context);
    }

    // Serve i file statici da public/ (index.html, admin.html, app.js)
    return env.ASSETS.fetch(request);
  }
};
