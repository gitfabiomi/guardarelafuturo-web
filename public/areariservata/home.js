"use strict";
(() => {
  const el = (id) => document.getElementById(id);
  const tronca = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
  const B = Area.BASE;

  function chip(icona, n, etichetta, hash, classe) {
    return `<a class="chip ${classe}" href="${B}segnalazioni.html#${hash}"><span class="chip-n">${n}</span><span>${icona} ${etichetta}</span></a>`;
  }

  function render(d) {
    const n = Area.notifiche(d);

    const tot = el("notif-totale");
    tot.textContent = n.totale;
    tot.classList.toggle("hidden", n.totale === 0);

    el("notif-chips").innerHTML = [
      chip("🔒", n.riservate, "Da esaminare", "nuove", n.riservate ? "chip-info" : ""),
      chip("🚫", n.bloccate, "Bloccate dall'AI", "nuove", n.bloccate ? "chip-danger" : ""),
      chip("💬", n.commenti, "Commenti", "commenti", n.commenti ? "chip-info" : "")
    ].join("");

    const righe = n.eventi.slice(0, 6).map((e) => `
      <a class="ev" href="${e.href}">
        <span class="ev-ico">${e.tipo === "commento" ? "💬" : "🔒"}</span>
        <span class="ev-txt"><strong>${Area.esc(tronca(e.titolo, 70))}</strong><small>${Area.esc(Area.formatData(e.quando))}</small></span>
        ${e.bloccata ? '<span class="tag tag-ai">AI</span>' : ""}${e.nuova ? '<span class="tag tag-nuova">Nuova</span>' : ""}
      </a>`);
    const memo = n.promemoria.map((m) =>
      `<div class="ev ev-memo"><span class="ev-ico">📌</span><span class="ev-txt"><small>${Area.esc(m)}</small></span></div>`);

    let html = righe.join("");
    if (n.eventi.length > 6) html += `<a class="ev-tutte" href="${B}segnalazioni.html#nuove">Vedi tutte (${n.eventi.length}) →</a>`;
    if (!righe.length) html = '<div class="vuoto-ok">✅ Tutto a posto: nessuna notifica da gestire.</div>';
    el("notif-lista").innerHTML = html + memo.join("");
    el("notif-ora").textContent = "Aggiornato alle " + new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });

    const bdg = el("bdg-segn");
    bdg.textContent = n.totale;
    bdg.classList.toggle("hidden", n.totale === 0);
    el("sub-segn").textContent = n.totale ? `${n.totale} da gestire` : "Nessuna da gestire";

    const notizie = d.notizie || [];
    const pub = notizie.filter((x) => Number(x.visibile) === 1).length;
    el("sub-not").textContent = `${pub} pubbliche · ${notizie.length - pub} nascoste`;

    const luoghi = d.luoghi || [];
    const vis = luoghi.filter((x) => Number(x.visibile) !== 0).length;
    el("sub-luo").textContent = `${vis} visibili su ${luoghi.length}`;
  }

  async function login(e) {
    e.preventDefault();
    const errBox = el("login-errore");
    const btn = el("btn-login");
    errBox.classList.add("hidden");
    btn.disabled = true;
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: el("login-user").value.trim(),
          password: el("login-pass").value,
          totp: el("login-totp").value.trim()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        errBox.textContent = data.errore || "Accesso non riuscito.";
        errBox.classList.remove("hidden");
        return;
      }
      el("login-pass").value = "";
      el("login-totp").value = "";
      await Area.ricarica();
    } catch {
      errBox.textContent = "Connessione assente. Riprova.";
      errBox.classList.remove("hidden");
    } finally {
      btn.disabled = false;
    }
  }

  el("local-login-form").addEventListener("submit", login);
  el("btn-aggiorna").addEventListener("click", () => Area.ricarica());

  // Aggiornamento automatico ogni minuto e quando si torna sull'app
  const aggiornaSeVisibile = () => { if (!document.hidden && Area.dati()) Area.ricarica(); };
  setInterval(aggiornaSeVisibile, 60000);
  document.addEventListener("visibilitychange", aggiornaSeVisibile);

  Area.avvia({ login: true }, render);
})();
