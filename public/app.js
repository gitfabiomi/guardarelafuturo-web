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
    if (modalTesto) modalTesto.textContent = notizia.contenuto || "";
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
    if (!isOpen) input.focus();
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
