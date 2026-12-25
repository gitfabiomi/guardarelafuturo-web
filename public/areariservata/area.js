"use strict";
/* Area riservata – logica condivisa: sessione, caricamento dati, header, notifiche. */
const Area = (() => {
  const BASE = "/areariservata/";
  const CHIAVE_VISITA = "area_ultima_visita";
  let dati = null;
  let opzioni = {};
  let callback = null;

  const el = (id) => document.getElementById(id);

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function formatData(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" });
  }

  const isBloccatoAi = (esito) => String(esito || "").includes("[BLOCCATO AI]");

  function toast(msg, errore = false) {
    let t = el("area-toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "area-toast";
      t.setAttribute("role", "status");
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.className = "toast toast-on" + (errore ? " toast-err" : "");
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove("toast-on"), 3200);
  }

  /* ----- Dati ----- */
  function raccogliRiservate(d) {
    const tutte = [
      ...(d.segnalazioniPrivate || []),
      ...(d.postInAttesa || []).filter((p) => Number(p.solo_privato) === 1),
      ...(d.postGestiti || []).filter((p) => Number(p.solo_privato) === 1)
    ];
    const mappa = new Map();
    for (const item of tutte) {
      if (item && item.id != null && !mappa.has(Number(item.id))) mappa.set(Number(item.id), item);
    }
    return Array.from(mappa.values()).sort((a, b) => String(b.creato_il || "").localeCompare(String(a.creato_il || "")));
  }

  async function carica() {
    const res = await fetch("/api/admin", { cache: "no-store" });
    if (res.status === 401) return null;
    if (!res.ok) throw new Error("HTTP " + res.status);
    const d = await res.json();
    if (!d || !d.ok) throw new Error("Risposta non valida");
    return d;
  }

  async function invia(payload) {
    try {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (res.status === 401) {
        sessioneScaduta();
        return { ok: false, errore: "Sessione scaduta." };
      }
      return await res.json().catch(() => ({ ok: false, errore: "Risposta non valida." }));
    } catch {
      return { ok: false, errore: "Connessione assente." };
    }
  }

  /* Esegue un'azione, mostra l'esito e ricarica i dati. */
  async function azione(payload, msgOk) {
    const r = await invia(payload);
    if (r.ok) {
      if (msgOk) toast(msgOk);
      await ricarica();
      return true;
    }
    toast(r.errore || "Operazione non riuscita.", true);
    return false;
  }

  function sessioneScaduta() {
    if (opzioni.login) { ricarica(); return; }
    toast("Sessione scaduta: accedi di nuovo.", true);
    setTimeout(() => location.replace(BASE), 1200);
  }

  /* ----- Notifiche (calcolate dai dati già disponibili) ----- */
  function leggiVisita() {
    try { return localStorage.getItem(CHIAVE_VISITA) || ""; } catch { return ""; }
  }
  function segnaVisto() {
    try { localStorage.setItem(CHIAVE_VISITA, new Date().toISOString()); } catch { /* ignora */ }
  }

  function notifiche(d = dati) {
    const vuoto = { totale: 0, riservate: 0, bloccate: 0, commenti: 0, eventi: [], promemoria: [] };
    if (!d) return vuoto;

    const nuove = raccogliRiservate(d).filter((s) => (s.stato || "in_attesa") === "in_attesa");
    const commenti = d.commentiInAttesa || [];
    const visita = leggiVisita();

    const eventi = [
      ...nuove.map((s) => ({
        tipo: "riservata",
        titolo: `[${s.categoria || "Segnalazione"}] ${s.titolo || ""}`,
        quando: s.creato_il,
        bloccata: isBloccatoAi(s.esito_ai),
        href: `${BASE}segnalazioni.html#r-${Number(s.id)}`
      })),
      ...commenti.map((c) => ({
        tipo: "commento",
        titolo: `Commento su ${c.target_tipo} #${Number(c.target_id)}`,
        quando: c.creato_il,
        bloccata: isBloccatoAi(c.esito_ai),
        href: `${BASE}segnalazioni.html#c-${Number(c.id)}`
      }))
    ].sort((a, b) => String(b.quando || "").localeCompare(String(a.quando || "")));
    eventi.forEach((e) => { e.nuova = visita ? String(e.quando || "") > visita : true; });

    const promemoria = [];
    const pubbliche = (d.notizie || []).filter((n) => Number(n.visibile) === 1);
    if (!pubbliche.length) {
      promemoria.push("Nessuna notizia pubblica: la sezione Notizie del sito è vuota.");
    } else {
      const ultima = pubbliche.map((n) => n.creato_il).filter(Boolean).sort().pop();
      const giorni = ultima ? Math.floor((Date.now() - new Date(ultima).getTime()) / 86400000) : 0;
      if (giorni >= 14) promemoria.push(`Ultima notizia pubblicata ${giorni} giorni fa.`);
    }
    const coordErrate = (d.luoghi || []).filter((l) => !(Number.isFinite(Number(l.latitudine)) && Number.isFinite(Number(l.longitudine))));
    if (coordErrate.length) {
      promemoria.push(`${coordErrate.length} ${coordErrate.length === 1 ? "luogo ha" : "luoghi hanno"} coordinate non valide.`);
    }

    return {
      totale: nuove.length + commenti.length,
      riservate: nuove.length,
      bloccate: nuove.filter((s) => isBloccatoAi(s.esito_ai)).length,
      commenti: commenti.length,
      eventi,
      promemoria
    };
  }

  /* Numero sull'icona dell'app installata (dove il browser lo supporta). */
  function aggiornaBadge(n) {
    try {
      const p = n > 0 ? navigator.setAppBadge?.(n) : navigator.clearAppBadge?.();
      p?.catch?.(() => {});
    } catch { /* ignora */ }
  }

  /* ----- Header ----- */
  function montaHeaderBase() {
    const bar = el("area-bar");
    if (!bar) return;
    bar.innerHTML = `<div class="area-bar-in">
      <img class="bar-logo" src="/logo.jpg" alt="" />
      <div class="bar-user"><strong>Guardare al Futuro</strong><small>Area riservata</small></div>
      <div class="bar-actions"><a class="bar-btn" href="/">🌐 <span>Sito</span></a></div>
    </div>`;
  }

  function montaHeader() {
    const bar = el("area-bar");
    if (!bar || !dati) return;
    const utente = esc(dati.admin);
    if (opzioni.sub) {
      bar.innerHTML = `<div class="area-bar-in bar-sub">
        <a class="bar-btn bar-back" href="${BASE}" aria-label="Indietro">← <span>Indietro</span></a>
        <div class="bar-title">${esc(opzioni.titolo || "")}</div>
        <div class="bar-chip" title="Utente">👤 ${utente}</div>
      </div>`;
    } else {
      bar.innerHTML = `<div class="area-bar-in">
        <img class="bar-logo" src="/logo.jpg" alt="" />
        <div class="bar-user"><strong>@${utente}</strong><span class="dot-on" title="Sessione attiva"></span><small>Area riservata</small></div>
        <div class="bar-actions">
          <a class="bar-btn" href="/">🌐 <span>Sito</span></a>
          <button type="button" class="bar-btn" id="btn-esci">⎋ <span>Esci</span></button>
        </div>
      </div>`;
      el("btn-esci").addEventListener("click", esci);
    }
  }

  async function esci() {
    await fetch("/api/logout", { method: "POST" }).catch(() => null);
    aggiornaBadge(0);
    location.href = BASE;
  }

  function mostraLogin(visibile) {
    el("login-box")?.classList.toggle("hidden", !visibile);
    el("area-home")?.classList.toggle("hidden", visibile);
  }

  /* ----- Avvio e ricarica ----- */
  async function ricarica() {
    let d;
    try {
      d = await carica();
    } catch {
      if (!dati) montaHeaderBase();
      toast("Connessione assente o server non raggiungibile.", true);
      return;
    }
    if (!d) {
      dati = null;
      aggiornaBadge(0);
      if (opzioni.login) {
        montaHeaderBase();
        mostraLogin(true);
      } else {
        toast("Sessione scaduta: accedi di nuovo.", true);
        setTimeout(() => location.replace(BASE), 1200);
      }
      return;
    }
    dati = d;
    if (d.mustChangePassword && d.provider !== "github" && !opzioni.login) {
      toast("Cambio password obbligatorio al primo accesso.", true);
      setTimeout(() => location.replace(BASE), 400);
      return;
    }
    montaHeader();
    if (opzioni.login) mostraLogin(false);
    aggiornaBadge(notifiche().totale);
    if (callback) callback(dati);
  }

  function avvia(opz, cb) {
    opzioni = opz || {};
    callback = cb || null;
    return ricarica();
  }

  return {
    BASE, esc, formatData, isBloccatoAi, toast, avvia, ricarica, invia, azione,
    notifiche, raccogliRiservate, segnaVisto, dati: () => dati
  };
})();
