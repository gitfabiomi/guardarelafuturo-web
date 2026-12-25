// public/app.js
// ==========================================
// PORTALE PUBBLICO GUARDARE AL FUTURO - PARGHELIA
// ==========================================

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function linguaCorrente() {
  if (typeof window.getCurrentLanguage === "function") {
    return window.getCurrentLanguage();
  }
  const activeBtn = document.querySelector(".language-btn.active");
  return activeBtn?.dataset.language || document.documentElement.lang || "it";
}

function mostraEsitoGlobale(messaggio, tipo = "info") {
  const box = document.getElementById("esito-globale");
  if (!box) return;
  box.textContent = messaggio;
  box.className = `alert alert-${tipo}`;
  box.classList.remove("hidden");
  setTimeout(() => {
    box.classList.add("hidden");
  }, 6000);
}

// ==========================================
// NAVIGAZIONE SEZIONI E MENU LATERALE
// ==========================================
const drawer = document.getElementById("gaf-side-drawer");
const drawerBackdrop = document.getElementById("gaf-drawer-backdrop");
const btnApriMenu = document.getElementById("btn-apri-menu");
const bottomMenuBtn = document.getElementById("bottom-nav-menu-btn");
const btnChiudiMenu = document.getElementById("btn-chiudi-menu");

function apriMenuLaterale() {
  if (!drawer) return;
  drawer.hidden = false;
  drawerBackdrop?.classList.remove("hidden");
  btnApriMenu?.setAttribute("aria-expanded", "true");
  bottomMenuBtn?.setAttribute("aria-expanded", "true");
}

function chiudiMenuLaterale() {
  if (!drawer) return;
  drawer.hidden = true;
  drawerBackdrop?.classList.add("hidden");
  btnApriMenu?.setAttribute("aria-expanded", "false");
  bottomMenuBtn?.setAttribute("aria-expanded", "false");
}

btnApriMenu?.addEventListener("click", () => {
  if (drawer?.hidden) apriMenuLaterale();
  else chiudiMenuLaterale();
});

bottomMenuBtn?.addEventListener("click", () => {
  if (drawer?.hidden) apriMenuLaterale();
  else chiudiMenuLaterale();
});

btnChiudiMenu?.addEventListener("click", chiudiMenuLaterale);
drawerBackdrop?.addEventListener("click", chiudiMenuLaterale);

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && drawer && !drawer.hidden) {
    chiudiMenuLaterale();
  }
});

let mappaInizializzata = false;

function mostraSezione(target) {
  const sezNotizie = document.getElementById("sez-notizie");
  const sezScopri = document.getElementById("sez-scopri");
  const sezMappa = document.getElementById("sez-mappa");
  const sezPiazza = document.getElementById("sez-piazza");

  [sezNotizie, sezScopri, sezMappa, sezPiazza].forEach((el) => el?.classList.add("hidden"));

  let sezioneDom = "notizie";
  if (target === "storia" || target === "attivita") {
    sezScopri?.classList.remove("hidden");
    sezioneDom = target;
    filtraSchedaScopri(target);
  } else if (target === "scopri" || target === "mappa") {
    sezMappa?.classList.remove("hidden");
    sezioneDom = "scopri";
    inizializzaMappaParghelia();
  } else if (target === "piazza") {
    sezPiazza?.classList.remove("hidden");
    sezioneDom = "piazza";
  } else {
    sezNotizie?.classList.remove("hidden");
    sezioneDom = "notizie";
  }

  document.body.dataset.sezioneAttiva = sezioneDom;

  const isHome = sezioneDom === "notizie";
  document.getElementById("btn-torna-home")?.classList.toggle("hidden", isHome);
  document.getElementById("btn-header-back-mobile")?.classList.toggle("hidden", isHome);
  document.getElementById("drawer-home-btn")?.classList.toggle("hidden", isHome);

  document.querySelectorAll(".bottom-nav-item[data-sezione]").forEach((btn) => {
    const attiva = btn.dataset.sezione === sezioneDom;
    btn.classList.toggle("active", attiva);
    if (attiva) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });

  chiudiMenuLaterale();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.querySelectorAll("[data-sezione]").forEach((btn) => {
  btn.addEventListener("click", () => {
    mostraSezione(btn.dataset.sezione);
  });
});

document.getElementById("btn-torna-home")?.addEventListener("click", () => mostraSezione("notizie"));
document.getElementById("btn-header-back-mobile")?.addEventListener("click", () => mostraSezione("notizie"));
document.getElementById("home-open-map")?.addEventListener("click", () => mostraSezione("scopri"));
document.getElementById("home-open-history")?.addEventListener("click", () => mostraSezione("storia"));

// ==========================================
// SEZIONE STORIA E ATTIVITÀ CONSILIARE
// ==========================================
const SCHEDE_APPROFONDIMENTO = {
  storia: {
    titolo: "Storia di Parghelia e ricostruzione (1905–1926)",
    testo: "Dal borgo marinaro e mercantile dell'Ottocento al terremoto dell'8 settembre 1905, fino alla ricostruzione del nuovo abitato completata negli anni Venti. Consulta l'archivio tramite la chat in basso a destra per domande su date, rioni storici e documenti d'epoca."
  },
  territorio: {
    titolo: "Territorio, costa e Scittarei",
    testo: "Il litorale di Parghelia comprende le spiagge di Michelino, Vardano, La Grazia, Bordila e gli antichi percorsi costieri dei Scittarei. Apri la mappa interattiva nella sezione Scopri Parghelia per esplorare accessi al mare e punti di interesse."
  },
  attivita: {
    titolo: "Attività consiliare – Guardare al Futuro",
    testo: "Atti di sindacato ispettivo, interrogazioni, interpellanze, mozioni e comunicati del gruppo consiliare di opposizione nel Comune di Parghelia."
  },
  regole: {
    titolo: "Statuto Comunale e Regolamenti",
    testo: "Consultazione rapida delle norme dello Statuto del Comune di Parghelia, del Regolamento del Consiglio Comunale e dei diritti di accesso agli atti dei consiglieri (art. 43 TUEL)."
  },
  bilancio: {
    titolo: "Bilancio, DUP e variazioni",
    testo: "Analisi dei documenti contabili, Documento Unico di Programmazione (DUP), TARI, tributi locali e variazioni di bilancio dell'ente."
  }
};

function renderArgomentoScopri(argomento) {
  const box = document.getElementById("scopri-scheda");
  if (!box) return;
  const scheda = SCHEDE_APPROFONDIMENTO[argomento] || SCHEDE_APPROFONDIMENTO.storia;
  box.innerHTML = `
    <div class="card">
      <h2>${escapeHtml(scheda.titolo)}</h2>
      <p>${escapeHtml(scheda.testo)}</p>
    </div>
  `;
}

function filtraSchedaScopri(gruppo) {
  const btns = document.querySelectorAll(".scopri-nav-btn");
  let primoVisibile = null;
  btns.forEach((btn) => {
    const visibile = btn.dataset.gruppo === gruppo;
    btn.classList.toggle("hidden", !visibile);
    btn.classList.remove("active");
    if (visibile && !primoVisibile) {
      primoVisibile = btn;
    }
  });
  if (primoVisibile) {
    primoVisibile.classList.add("active");
    renderArgomentoScopri(primoVisibile.dataset.argomento);
  }
}

document.querySelectorAll(".scopri-nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".scopri-nav-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    renderArgomentoScopri(btn.dataset.argomento);
  });
});

// ==========================================
// MAPPA INTERATTIVA OPENSTREETMAP / LEAFLET
// ==========================================
let mappaInstance = null;
let markersLayer = null;
let luoghiCache = [];

async function inizializzaMappaParghelia() {
  const box = document.getElementById("gaf-mappa-box");
  if (!box || typeof L === "undefined") return;

  if (!mappaInizializzata) {
    mappaInizializzata = true;
    mappaInstance = L.map("gaf-mappa-box").setView([38.6828, 15.9236], 14);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap"
    }).addTo(mappaInstance);
    markersLayer = L.layerGroup().addTo(mappaInstance);

    try {
      const res = await fetch("/api/luoghi");
      const data = await res.json();
      luoghiCache = Array.isArray(data?.luoghi) ? data.luoghi : [];
      renderMarkersMappa("Tutti");
    } catch {
      luoghiCache = [];
    }
  } else {
    setTimeout(() => mappaInstance?.invalidateSize(), 120);
  }
}

function renderMarkersMappa(categoria) {
  if (!markersLayer || !mappaInstance) return;
  markersLayer.clearLayers();
  const schedaBox = document.getElementById("gaf-luogo-scheda");

  const filtrati = categoria === "Tutti"
    ? luoghiCache
    : luoghiCache.filter((l) => String(l.categoria || "").toLowerCase() === categoria.toLowerCase());

  filtrati.forEach((luogo) => {
    const lat = Number(luogo.latitudine ?? luogo.lat);
    const lng = Number(luogo.longitudine ?? luogo.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    const marker = L.marker([lat, lng]).addTo(markersLayer);
    marker.on("click", () => {
      if (!schedaBox) return;
      const mapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
      schedaBox.innerHTML = `
        <div class="card" style="margin-top:12px;">
          <span class="scopri-badge">${escapeHtml(luogo.categoria || "")}</span>
          <h3>${escapeHtml(luogo.titolo || "")}</h3>
          <p>${escapeHtml(luogo.descrizione || "")}</p>
          ${luogo.info_utili ? `<p class="meta">${escapeHtml(luogo.info_utili)}</p>` : ""}
          <a href="${mapsUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-inline">Apri su Google Maps</a>
        </div>
      `;
    });
  });
}

document.querySelectorAll("#mappa-filtri .filtro-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#mappa-filtri .filtro-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    renderMarkersMappa(btn.dataset.categoria || "Tutti");
  });
});

document.getElementById("btn-mia-posizione")?.addEventListener("click", () => {
  if (!navigator.geolocation || !mappaInstance) return;
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude, longitude } = pos.coords;
      mappaInstance.setView([latitude, longitude], 16);
      L.circleMarker([latitude, longitude], { radius: 8, color: "#1b2f5c" })
        .addTo(mappaInstance)
        .bindPopup("La tua posizione")
        .openPopup();
    },
    () => mostraEsitoGlobale("Impossibile rilevare la posizione GPS.", "error")
  );
});

// ==========================================
// INVIO SEGNALAZIONI RISERVATE
// ==========================================
document.getElementById("btn-invia-post")?.addEventListener("click", async () => {
  const btn = document.getElementById("btn-invia-post");
  const categoria = document.getElementById("post-categoria")?.value || "Segnalazione generica";
  const titolo = document.getElementById("post-titolo")?.value.trim() || "";
  const contenuto = document.getElementById("post-contenuto")?.value.trim() || "";
  const fotoInput = document.getElementById("post-foto");
  const turnstileToken = document.querySelector('[name="cf-turnstile-response"]')?.value || "";

  if (!titolo || !contenuto) {
    mostraEsitoGlobale("Compila titolo e descrizione prima di inviare.", "error");
    return;
  }

  btn.disabled = true;
  try {
    const fd = new FormData();
    fd.append("categoria", categoria);
    fd.append("titolo", titolo);
    fd.append("contenuto", contenuto);
    fd.append("cf-turnstile-response", turnstileToken);
    if (fotoInput?.files?.[0]) {
      fd.append("foto", fotoInput.files[0]);
    }

    const res = await fetch("/api/invia", { method: "POST", body: fd });
    const data = await res.json();
    if (data?.ok) {
      document.getElementById("post-titolo").value = "";
      document.getElementById("post-contenuto").value = "";
      if (fotoInput) fotoInput.value = "";
      if (window.turnstile) window.turnstile.reset();
      mostraEsitoGlobale("Segnalazione inviata in forma riservata ai consiglieri.", "success");
    } else {
      mostraEsitoGlobale(data?.errore || "Errore durante l'invio.", "error");
    }
  } catch {
    mostraEsitoGlobale("Errore di rete durante l'invio.", "error");
  } finally {
    btn.disabled = false;
  }
});

// ==========================================
// CAMBIO LINGUA + PWA SERVICE WORKER + INSTALL BANNER
// ==========================================
document.querySelectorAll(".language-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const lang = btn.dataset.language || "it";
    document.querySelectorAll(".language-btn").forEach((b) => {
      const attiva = b.dataset.language === lang;
      b.classList.toggle("active", attiva);
      b.setAttribute("aria-pressed", String(attiva));
    });
    document.documentElement.lang = lang;
    document.getElementById("home-tourism-intro")?.classList.toggle("hidden", lang !== "en");
    if (typeof window.applyTranslations === "function") {
      window.applyTranslations(lang);
    }
  });
});

let deferredInstallPrompt = null;
const pwaBanner = document.getElementById("pwa-install-banner");
const pwaInstallBtn = document.getElementById("pwa-install-btn");
const pwaCloseBtn = document.getElementById("pwa-install-close");
const drawerInstallBtn = document.getElementById("drawer-install-btn");
const iosModal = document.getElementById("pwa-ios-modal");
const iosModalClose = document.getElementById("pwa-ios-modal-close");
const iosModalOk = document.getElementById("pwa-ios-modal-ok");

const isIosSafari = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
const isStandalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;

if (!isStandalone && isIosSafari) {
  drawerInstallBtn?.classList.remove("hidden");
  if (!localStorage.getItem("gaf_pwa_dismissed")) {
    pwaBanner?.classList.remove("hidden");
  }
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (!isStandalone) {
    drawerInstallBtn?.classList.remove("hidden");
    if (!localStorage.getItem("gaf_pwa_dismissed")) {
      pwaBanner?.classList.remove("hidden");
    }
  }
});

async function avviaInstallazionePwa() {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice.catch(() => null);
    deferredInstallPrompt = null;
    pwaBanner?.classList.add("hidden");
  } else if (isIosSafari) {
    iosModal?.classList.remove("hidden");
  }
}

pwaInstallBtn?.addEventListener("click", avviaInstallazionePwa);
drawerInstallBtn?.addEventListener("click", () => {
  chiudiMenuLaterale();
  avviaInstallazionePwa();
});

pwaCloseBtn?.addEventListener("click", () => {
  pwaBanner?.classList.add("hidden");
  localStorage.setItem("gaf_pwa_dismissed", "1");
});

iosModalClose?.addEventListener("click", () => iosModal?.classList.add("hidden"));
iosModalOk?.addEventListener("click", () => iosModal?.classList.add("hidden"));

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/service-worker.js").catch(() => null);
  });
}

// ==========================================
// BARRA BREAKING NEWS SCORREVOLE
// ==========================================
(() => {
  const bar = document.getElementById("breaking-news-bar");
  const track = document.getElementById("breaking-news-track");
  const modal = document.getElementById("notizia-modal");
  const modalCat = document.getElementById("notizia-modal-cat");
  const modalTitolo = document.getElementById("notizia-modal-titolo");
  const modalData = document.getElementById("notizia-modal-data");
  const modalTesto = document.getElementById("notizia-modal-testo");
  const modalClose = document.getElementById("notizia-modal-close");
  const modalOk = document.getElementById("notizia-modal-ok");
  if (!bar || !track) return;

  let notizieCache = [];

  const LIVELLI_CONFIG = {
    breaking: { etichetta: "BREAKING", classe: "livello-breaking" },
    warning: { etichetta: "WARNING", classe: "livello-warning" },
    normale: { etichetta: "NEWS", classe: "livello-normale" }
  };

  function getLivelloConfig(livello) {
    const key = String(livello || "").trim().toLowerCase();
    return LIVELLI_CONFIG[key] || LIVELLI_CONFIG.normale;
  }

  function apriNotiziaModal(notizia) {
    if (!modal || !notizia) return;
    const liv = getLivelloConfig(notizia.livello);
    if (modalCat) {
      modalCat.textContent = `${liv.etichetta} · ${notizia.categoria || "Comunicato"}`;
      modalCat.className = `scopri-badge notizia-badge-${liv.classe}`;
    }
    if (modalTitolo) modalTitolo.textContent = notizia.titolo || "";
    if (modalData) {
      const d = notizia.creato_il ? new Date(notizia.creato_il) : null;
      modalData.textContent = d && !Number.isNaN(d.getTime())
        ? d.toLocaleDateString("it-IT", { day: "2-digit", month: "long", year: "numeric" })
        : "";
    }
    if (modalTesto) {
      const imgUrl = typeof notizia.immagine_url === "string" && /^\/api\/tg-img\/[a-zA-Z0-9._-]+$/.test(notizia.immagine_url)
        ? notizia.immagine_url
        : "";
      const imgHtml = imgUrl
        ? `<img src="${escapeHtml(imgUrl)}" alt="Locandina avviso" style="display:block; max-width:100%; height:auto; border-radius:8px; margin-bottom:12px;" loading="lazy" />`
        : "";
      const testoEscaped = escapeHtml(notizia.contenuto || "").replace(
        /https:\/\/t\.me\/[a-zA-Z0-9_]+\/\d+/g,
        (url) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`
      );
      modalTesto.innerHTML = `${imgHtml}${testoEscaped}`;
    }
    modal.classList.remove("hidden");
  }

  function chiudiNotiziaModal() {
    modal?.classList.add("hidden");
  }

  modalClose?.addEventListener("click", chiudiNotiziaModal);
  modalOk?.addEventListener("click", chiudiNotiziaModal);
  modal?.addEventListener("click", (e) => {
    if (e.target === modal) chiudiNotiziaModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modal && !modal.classList.contains("hidden")) {
      chiudiNotiziaModal();
    }
  });

  function costruisciHtmlElementi(notizie, isDuplicato) {
    return notizie.map((n, idx) => {
      const liv = getLivelloConfig(n.livello);
      const livKey = String(n.livello || "normale").toLowerCase();
      const cat = escapeHtml(n.categoria || "Avviso");
      const tit = escapeHtml(n.titolo || "");
      const dupAttr = isDuplicato ? ' aria-hidden="true" tabindex="-1"' : "";
      const dupClass = isDuplicato ? " breaking-news-item-dup" : "";
      return `<button type="button" class="breaking-news-item${dupClass}" data-notizia-idx="${idx}" data-livello="${escapeHtml(livKey)}"${dupAttr}><span class="breaking-news-pill ${liv.classe}">${liv.etichetta}</span><span class="breaking-news-cat">[${cat}]</span> <span>${tit}</span></button><span class="breaking-news-sep${dupClass}" aria-hidden="true">•</span>`;
    }).join("");
  }

  function aggiornaColoreBarraAttiva() {
    const viewport = bar.querySelector(".breaking-news-viewport");
    if (!viewport) return;
    const vRect = viewport.getBoundingClientRect();
    const puntoControllo = vRect.left + Math.min(80, vRect.width * 0.2);
    const items = track.querySelectorAll(".breaking-news-item");
    let attivo = items[0];
    for (const item of items) {
      const r = item.getBoundingClientRect();
      if (r.left <= puntoControllo && r.right >= vRect.left) {
        attivo = item;
        break;
      }
      if (r.left > puntoControllo) break;
      attivo = item;
    }
    if (attivo?.dataset.livello) {
      bar.dataset.livello = attivo.dataset.livello;
    }
  }

  async function caricaBreakingNews() {
    try {
      const res = await fetch("/api/contenuti");
      if (!res.ok) return;
      const data = await res.json();
      const notizie = Array.isArray(data?.notizie) ? data.notizie : [];
      if (!notizie.length) return;

      notizieCache = notizie;

      const totaleCaratteri = notizie.reduce(
        (acc, n) => acc + String(n.categoria || "").length + String(n.titolo || "").length + 14,
        0
      );
      const durataSecondi = Math.max(18, Math.min(90, Math.round(totaleCaratteri * 0.24)));
      track.style.setProperty("--ticker-duration", `${durataSecondi}s`);

      track.innerHTML = costruisciHtmlElementi(notizie, false) + costruisciHtmlElementi(notizie, true);
      bar.dataset.livello = String(notizie[0]?.livello || "normale").toLowerCase();
      bar.classList.remove("hidden");

      setInterval(aggiornaColoreBarraAttiva, 250);
    } catch {
      // Se offline o errore rete, la barra resta nascosta
    }
  }

  track.addEventListener("click", (e) => {
    const btn = e.target.closest(".breaking-news-item");
    if (!btn) return;
    const idx = Number(btn.dataset.notiziaIdx);
    if (Number.isInteger(idx) && notizieCache[idx]) {
      apriNotiziaModal(notizieCache[idx]);
    }
  });

  caricaBreakingNews();
})();

// public/app.js — parte finale: WIDGET CHAT FLOTTANTE IN BASSO A DESTRA
// ==========================================
// WIDGET CHAT FLOTTANTE IN BASSO A DESTRA
// ==========================================
(() => {
  const toggleBtn = document.getElementById("gaf-chat-toggle");
  const closeBtn = document.getElementById("gaf-chat-close");
  const panel = document.getElementById("gaf-chat-panel");
  const form = document.getElementById("gaf-chat-form");
  const input = document.getElementById("gaf-chat-input");
  const messagesBox = document.getElementById("gaf-chat-messages");
  if (!toggleBtn || !panel || !form || !input || !messagesBox) return;

  function scegliSalutoDinamico() {
    const now = new Date();
    const hour = now.getHours();
    let fascia = "notte";
    if (hour >= 5 && hour < 12) fascia = "mattina";
    else if (hour >= 12 && hour < 18) fascia = "pomeriggio";
    else if (hour >= 18 && hour < 23) fascia = "sera";

    const varianti = {
      mattina: [
        "Buongiorno! Chiedimi informazioni su Parghelia, storia, delibere o articoli recenti.",
        "Buongiorno! Posso aiutarti a cercare atti, notizie o luoghi di Parghelia.",
        "Buongiorno! Cosa vuoi sapere oggi su Parghelia e sulla ricostruzione del 1905–1926?"
      ],
      pomeriggio: [
        "Buon pomeriggio! Chiedimi pure informazioni su Parghelia, atti comunali o storia locale.",
        "Buon pomeriggio! Posso cercare delibere, rassegna stampa o percorsi del territorio.",
        "Buon pomeriggio! Come posso aiutarti con l'archivio di Parghelia?"
      ],
      sera: [
        "Buonasera! Chiedimi informazioni su Parghelia, delibere, storia o articoli recenti.",
        "Buonasera! Posso aiutarti a consultare gli atti e la documentazione del Comune.",
        "Buonasera! Cosa vuoi approfondire oggi su Parghelia?"
      ],
      notte: [
        "Benvenuto! Anche a quest'ora puoi consultare l'archivio su Parghelia, delibere e storia.",
        "Ciao! L'archivio di Parghelia è sempre disponibile: chiedimi atti, storia o luoghi.",
        "Benvenuto! Dimmi cosa vuoi cercare su Parghelia, delibere o documentazione comunale."
      ]
    };

    const lista = varianti[fascia];
    const chiaveStorage = "gaf_chat_welcome_last";
    let ultimo = "";
    try {
      ultimo = sessionStorage.getItem(chiaveStorage) || "";
    } catch {
      ultimo = "";
    }

    const disponibili = lista.filter((msg) => msg !== ultimo);
    const pool = disponibili.length > 0 ? disponibili : lista;
    const scelto = pool[Math.floor(Math.random() * pool.length)];

    try {
      sessionStorage.setItem(chiaveStorage, scelto);
    } catch {
      // ignora se sessionStorage non disponibile
    }

    let notaOrario = "";
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz && tz !== "Europe/Rome") {
        const oraRoma = new Intl.DateTimeFormat("it-IT", {
          timeZone: "Europe/Rome",
          hour: "2-digit",
          minute: "2-digit"
        }).format(now);
        notaOrario = ` (a Parghelia sono le ${oraRoma})`;
      }
    } catch {
      notaOrario = "";
    }

    return `${scelto}${notaOrario}`;
  }

  const welcomeEl = document.getElementById("chat-welcome");
  if (welcomeEl && linguaCorrente() === "it") {
    welcomeEl.textContent = scegliSalutoDinamico();
  }

  const history = [];
  let ultimaDomandaSostanziale = "";
  let ultimaRispostaBot = "";

  function isConfermaOApprofondimento(testo) {
    const pulito = String(testo || "")
      .toLowerCase()
      .replace(/[!?.…,;:]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return /^(s[iì]|ok|va bene|certo|volontieri|approfondisci|approfondiamo|continua|avanti|dimmi di pi[uù]|spiega meglio|pi[uù] dettagli|altri dettagli|yes|more|more details|tell me more|go on|continue)(\s+(grazie|approfondisci|continua|dimmi|volontieri))?$/.test(pulito);
  }

  function rimuoviInvitoFinale(testo) {
    return String(testo || "")
      .replace(/\n*\s*(Vuoi che approfondisca[^?\n]*\?|Would you like more details[^?\n]*\?)\s*$/i, "")
      .trim();
  }

  function formatSafeText(text) {
    const escaped = escapeHtml(text);
    return escaped
      .replace(
        /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
        (_, label, rawUrl) => {
          try {
            const parsed = new URL(rawUrl.replace(/&amp;/g, "&"));
            if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || parsed.username || parsed.password) {
              return label;
            }
            return `<a href="${escapeHtml(parsed.toString())}" target="_blank" rel="noopener noreferrer">${label}</a>`;
          } catch {
            return label;
          }
        }
      )
      .replace(/\n/g, "<br>");
  }

  function aggiungiPulsanteSegnalazioni(container) {
    if (!/segnalazion[ei]\s+riservat[ae]/i.test(container.textContent || "")) return;

    const btnJump = document.createElement("button");
    btnJump.type = "button";
    btnJump.textContent = "Apri Segnalazioni riservate";
    btnJump.style.cssText =
      "display:block; margin-top:8px; background:#1b2f5c; color:#fff; border:none; border-radius:6px; padding:6px 10px; font-size:0.78rem; font-weight:600; cursor:pointer; user-select:none;";
    btnJump.addEventListener("click", () => {
      mostraSezione("piazza");
      panel.hidden = true;
      toggleBtn.setAttribute("aria-expanded", "false");
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    container.appendChild(btnJump);
  }

  function aggiungiPulsanteApprofondisci(container, domandaArgomento, rispostaAttuale) {
    const en = linguaCorrente() === "en";
    const btnMore = document.createElement("button");
    btnMore.type = "button";
    btnMore.className = "btn-approfondisci";
    btnMore.textContent = en ? "More details" : "Approfondisci";
    btnMore.style.cssText =
      "display:inline-block; margin-top:8px; margin-right:6px; background:#eef2ff; color:#1b2f5c; border:1px solid #c7d2fe; border-radius:6px; padding:5px 10px; font-size:0.78rem; font-weight:600; cursor:pointer; user-select:none;";
    btnMore.addEventListener("click", () => {
      btnMore.remove();
      inviaRichiestaChat(domandaArgomento || ultimaDomandaSostanziale, {
        approfondisci: true,
        previous_reply: rimuoviInvitoFinale(rispostaAttuale)
      });
    });
    container.appendChild(btnMore);
  }

  function appendMessage(role, text, isHtml = false) {
    const div = document.createElement("div");
    div.className = `gaf-msg ${role === "user" ? "gaf-msg-user" : "gaf-msg-bot"}`;
    if (isHtml) {
      div.innerHTML = formatSafeText(text);
    } else {
      div.textContent = text;
    }
    if (role === "bot") {
      aggiungiPulsanteSegnalazioni(div);
    }
    messagesBox.appendChild(div);
    messagesBox.scrollTop = messagesBox.scrollHeight;
    return div;
  }

  async function inviaRichiestaChat(text, opzioni = {}) {
    const en = linguaCorrente() === "en";
    const testoPulito = String(text || "").trim().slice(0, 800);
    const approfondimentoTestuale = !opzioni.approfondisci && isConfermaOApprofondimento(testoPulito);
    const isApprofondimento = Boolean(opzioni.approfondisci) || approfondimentoTestuale;

    if (!opzioni.approfondisci) {
      appendMessage("user", testoPulito);
    }

    if (!isApprofondimento) {
      ultimaDomandaSostanziale = testoPulito;
    }

    const domandaDaInviare = isApprofondimento && ultimaDomandaSostanziale
      ? ultimaDomandaSostanziale
      : testoPulito;

    const rispostaPrecedentePulita = rimuoviInvitoFinale(
      opzioni.previous_reply || (isApprofondimento ? ultimaRispostaBot : "")
    );

    const loadingEl = appendMessage(
      "bot",
      isApprofondimento
        ? (en ? "Loading more details..." : "Approfondisco...")
        : (en ? "Searching the archive..." : "Sto cercando nell'archivio...")
    );

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: domandaDaInviare,
          history,
          approfondisci: isApprofondimento,
          previous_reply: rispostaPrecedentePulita
        })
      });
      const data = await res.json();
      const reply = data?.reply || data?.errore || (en ? "No reply available." : "Nessuna risposta disponibile.");

      loadingEl.innerHTML = formatSafeText(reply);
      aggiungiPulsanteSegnalazioni(loadingEl);

      if (data?.ok && data?.mostraApprofondisci) {
        aggiungiPulsanteApprofondisci(loadingEl, domandaDaInviare, reply);
      }

      messagesBox.scrollTop = messagesBox.scrollHeight;

      if (data?.ok && data?.reply) {
        const replyPerStorico = rimuoviInvitoFinale(reply)
          .replace(/\[([^\]]+)\]\([^)\s]*\)?/g, "$1")
          .replace(/https?:\/\/\S+/gi, "")
          .trim();
        ultimaRispostaBot = isApprofondimento && ultimaRispostaBot
          ? `${ultimaRispostaBot}\n${replyPerStorico}`.slice(-750)
          : replyPerStorico.slice(0, 750);

        if (!isApprofondimento) {
          history.push({ role: "user", content: testoPulito }, { role: "assistant", content: replyPerStorico.slice(0, 450) });
        } else {
          history.push({ role: "assistant", content: replyPerStorico.slice(0, 450) });
        }
        if (history.length > 4) history.splice(0, history.length - 4);
      }
    } catch {
      loadingEl.textContent = en
        ? "Server connection error."
        : "Errore di connessione con il server.";
    }
  }

  toggleBtn.addEventListener("click", () => {
    const isOpen = !panel.hidden;
    panel.hidden = isOpen;
    toggleBtn.setAttribute("aria-expanded", String(!isOpen));
    if (!isOpen && window.innerWidth > 640) input.focus();
  });

  closeBtn?.addEventListener("click", () => {
    panel.hidden = true;
    toggleBtn.setAttribute("aria-expanded", "false");
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;

    input.value = "";
    await inviaRichiestaChat(text);
  });
})();

/* =========================================================================
   Tema stagionale Feste (20 dic – 7 gen) — solo portale pubblico
   ========================================================================= */
(() => {
  if (!document.body.classList.contains("public-portal")) return;

  const now = new Date();
  const month = now.getMonth() + 1;
  const day = now.getDate();

  const isFestivo = (month === 12 && day >= 20) || (month === 1 && day <= 7);
  if (!isFestivo) return;

  const seasonYear = month === 12 ? now.getFullYear() : now.getFullYear() - 1;
  const nextYear = seasonYear + 1;
  const DISMISS_KEY = `gaf_xmas_dismissed_${seasonYear}`;
  try {
    if (sessionStorage.getItem(DISMISS_KEY) === "1") return;
  } catch {
    // sessionStorage non disponibile
  }

  const isCapodanno = (month === 12 && day === 31) || (month === 1 && day === 1);

  let greeting = "Buone Feste e Buon Natale da Guardare al Futuro – Parghelia";
  if ((month === 12 && day >= 27) || (month === 1 && day === 1)) {
    greeting = `Buone Feste e Felice Anno Nuovo ${nextYear} da Guardare al Futuro – Parghelia`;
  } else if (month === 1 && day >= 2 && day <= 7) {
    greeting = "Buone Feste e Buona Epifania da Guardare al Futuro – Parghelia";
  }

  const stickyTop = document.querySelector(".sticky-top");
  const header = stickyTop?.querySelector("header");

  // 1) Luci natalizie discrete lungo il bordo inferiore dell'header
  let lightsEl = null;
  if (header) {
    header.classList.add("xmas-header");
    lightsEl = document.createElement("div");
    lightsEl.className = "xmas-lights";
    lightsEl.setAttribute("aria-hidden", "true");
    const colors = ["gold", "red", "green", "white"];
    const bulbCount = window.innerWidth < 640 ? 16 : 28;
    for (let i = 0; i < bulbCount; i++) {
      const b = document.createElement("span");
      b.className = `xmas-bulb ${colors[i % colors.length]}`;
      lightsEl.appendChild(b);
    }
    header.appendChild(lightsEl);
  }

  // 2) Banner auguri con pulsante di chiusura per la sessione
  let bannerEl = null;
  if (stickyTop) {
    bannerEl = document.createElement("div");
    bannerEl.className = "xmas-banner";
    bannerEl.setAttribute("role", "status");

    const textSpan = document.createElement("span");
    textSpan.className = "xmas-banner-text";
    textSpan.textContent = greeting;

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "xmas-close";
    closeBtn.setAttribute("aria-label", "Nascondi effetti natalizi");
    closeBtn.textContent = "✕";

    bannerEl.append(textSpan, closeBtn);
    stickyTop.appendChild(bannerEl);

    closeBtn.addEventListener("click", () => {
      try {
        sessionStorage.setItem(DISMISS_KEY, "1");
      } catch {
        // ignora
      }
      bannerEl?.remove();
      lightsEl?.remove();
      header?.classList.remove("xmas-header");
      layerEl?.remove();
    });
  }

  // 3) Layer non bloccante: slitta di Babbo Natale con renne + neve leggera (+ scintille 31 dic / 1 gen)
  const layerEl = document.createElement("div");
  layerEl.className = "xmas-layer";
  layerEl.setAttribute("aria-hidden", "true");

  const sleighEl = document.createElement("div");
  sleighEl.className = "xmas-sleigh";
  sleighEl.innerHTML = `<svg viewBox="0 0 220 62" width="100%" height="100%" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <!-- Redini -->
    <path d="M80 34 Q108 38 134 29 M80 36 Q128 42 178 30" stroke="#fbbf24" stroke-width="1.2" stroke-linecap="round" opacity="0.85"/>
    <!-- Slitta -->
    <path d="M18 46 Q24 52 54 52 L74 52 Q84 52 86 44" stroke="#fbbf24" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M22 46 L26 42 M68 46 L72 51" stroke="#fbbf24" stroke-width="2" stroke-linecap="round"/>
    <path d="M22 42 L76 42 Q80 34 72 28 L60 28 L56 36 L30 36 Q22 36 22 42 Z" fill="#b91c1c" stroke="#7f1d1d" stroke-width="1"/>
    <!-- Sacco regali -->
    <ellipse cx="34" cy="29" rx="11" ry="8" fill="#15803d"/>
    <path d="M28 23 Q34 20 40 23" stroke="#fbbf24" stroke-width="1.4" stroke-linecap="round"/>
    <!-- Babbo Natale -->
    <circle cx="52" cy="24" r="6" fill="#dc2626"/>
    <circle cx="52" cy="15" r="4.2" fill="#fde68a"/>
    <path d="M47 13 Q52 5 57 12 Z" fill="#dc2626"/>
    <circle cx="58" cy="12" r="1.8" fill="#f8fafc"/>
    <path d="M48 18 Q52 22 56 18 Z" fill="#f8fafc"/>
    <!-- Renna 1 -->
    <g transform="translate(122, 18)">
      <ellipse cx="14" cy="16" rx="10" ry="5.5" fill="#92400e"/>
      <path d="M21 13 L26 7 L29 8 L25 16 Z" fill="#92400e"/>
      <circle cx="29.5" cy="7.5" r="1.6" fill="#dc2626"/>
      <path d="M24 6 L22 1 M24 6 L26 2 M26 2 L28 1" stroke="#451a03" stroke-width="1.1" stroke-linecap="round"/>
      <path d="M8 20 L5 29 M12 20 L10 29 M17 20 L19 29 M21 20 L24 28" stroke="#78350f" stroke-width="1.8" stroke-linecap="round"/>
    </g>
    <!-- Renna 2 (Rudolph davanti) -->
    <g transform="translate(166, 15)">
      <ellipse cx="14" cy="16" rx="10.5" ry="5.5" fill="#92400e"/>
      <path d="M21 13 L27 6 L30 7 L25 16 Z" fill="#92400e"/>
      <circle cx="30.5" cy="6.8" r="2.2" fill="#ef4444"/>
      <path d="M24 6 L22 0 M24 6 L27 1 M27 1 L29 0" stroke="#451a03" stroke-width="1.1" stroke-linecap="round"/>
      <path d="M8 20 L4 29 M12 20 L10 29 M18 20 L21 29 M22 20 L26 28" stroke="#78350f" stroke-width="1.8" stroke-linecap="round"/>
    </g>
  </svg>`;
  layerEl.appendChild(sleighEl);

  // Babbo Natale che cavalca una renna, in volo occasionale in senso opposto
  const riderSvg = `<svg viewBox="0 0 112 70" width="100%" height="100%" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <!-- Corpo renna -->
    <ellipse cx="52" cy="44" rx="22" ry="11" fill="#92400e"/>
    <path d="M68 38 L80 22 L87 24 L76 44 Z" fill="#92400e"/>
    <!-- Muso e naso rosso -->
    <ellipse cx="88" cy="24" rx="8" ry="5" fill="#78350f"/>
    <circle cx="95" cy="23" r="3" fill="#ef4444"/>
    <circle cx="86" cy="21" r="1.2" fill="#1e293b"/>
    <!-- Corna -->
    <path d="M81 19 L77 6 M79 12 L72 9 M84 19 L89 7 M86 12 L93 10" stroke="#451a03" stroke-width="2" stroke-linecap="round"/>
    <!-- Zampe in corsa -->
    <path d="M36 52 L24 64 M45 53 L39 66 M60 52 L67 65 M68 50 L79 62" stroke="#78350f" stroke-width="3.2" stroke-linecap="round"/>
    <!-- Coda -->
    <path d="M30 42 L22 39" stroke="#fef3c7" stroke-width="3" stroke-linecap="round"/>
    <!-- Babbo Natale in sella -->
    <path d="M40 34 L48 18 L60 20 L56 36 Z" fill="#dc2626"/>
    <!-- Sciarpa svolazzante -->
    <path d="M47 21 Q32 18 20 24" stroke="#fbbf24" stroke-width="3" stroke-linecap="round"/>
    <!-- Braccio che saluta / tiene le redini -->
    <path d="M58 22 L76 24" stroke="#dc2626" stroke-width="3.2" stroke-linecap="round"/>
    <circle cx="77" cy="24" r="2.2" fill="#f8fafc"/>
    <path d="M48 21 L38 11" stroke="#dc2626" stroke-width="3" stroke-linecap="round"/>
    <circle cx="37" cy="10" r="2.2" fill="#f8fafc"/>
    <!-- Testa, barba e cappello -->
    <circle cx="53" cy="14" r="5.5" fill="#fde68a"/>
    <path d="M48 16 Q53 23 58 16 Z" fill="#f8fafc"/>
    <path d="M47 11 Q53 1 60 11 Z" fill="#dc2626"/>
    <rect x="46" y="10" width="15" height="3" rx="1.5" fill="#f8fafc"/>
    <circle cx="46" cy="5" r="2.4" fill="#f8fafc"/>
  </svg>`;

  for (const cls of ["xmas-rider xmas-rider-a", "xmas-rider xmas-rider-b"]) {
    const rider = document.createElement("div");
    rider.className = cls;
    rider.innerHTML = riderSvg;
    layerEl.appendChild(rider);
  }

  const flakes = [
    { left: 6, size: 12, dur: 11, delay: -2 },
    { left: 14, size: 10, dur: 14, delay: -7 },
    { left: 23, size: 14, dur: 12, delay: -4 },
    { left: 32, size: 9, dur: 16, delay: -10 },
    { left: 41, size: 11, dur: 13, delay: -1 },
    { left: 52, size: 13, dur: 15, delay: -6 },
    { left: 61, size: 10, dur: 12, delay: -8 },
    { left: 70, size: 12, dur: 14, delay: -3 },
    { left: 79, size: 9, dur: 17, delay: -9 },
    { left: 86, size: 13, dur: 13, delay: -5 },
    { left: 93, size: 11, dur: 15, delay: -11 },
    { left: 47, size: 8, dur: 18, delay: -13 }
  ];
  for (const f of flakes) {
    const el = document.createElement("span");
    el.className = "xmas-flake";
    el.textContent = "❄";
    el.style.left = `${f.left}%`;
    el.style.fontSize = `${f.size}px`;
    el.style.animationDuration = `${f.dur}s`;
    el.style.animationDelay = `${f.delay}s`;
    layerEl.appendChild(el);
  }

  if (isCapodanno) {
    const sparkles = [
      { left: 15, top: 24, delay: 0 },
      { left: 28, top: 38, delay: 1.2 },
      { left: 45, top: 22, delay: 0.6 },
      { left: 63, top: 34, delay: 1.9 },
      { left: 78, top: 26, delay: 0.9 },
      { left: 88, top: 42, delay: 2.4 }
    ];
    for (const s of sparkles) {
      const sp = document.createElement("span");
      sp.className = "xmas-sparkle";
      sp.style.left = `${s.left}%`;
      sp.style.top = `${s.top}%`;
      sp.style.animationDelay = `${s.delay}s`;
      layerEl.appendChild(sp);
    }
  }

  document.body.appendChild(layerEl);
})();
