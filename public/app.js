function applicaLingua(lang, salva = true) {
  const lingua = lang === "en" ? "en" : "it";
  const diz = window.GAF_I18N?.[lingua];
  if (!diz) return;
  document.documentElement.lang = lingua;
  if (salva) {
    try { localStorage.setItem("gaf-language", lingua); } catch {}
  }
  document.querySelectorAll("[data-i18n]").forEach(el => {
    const key = el.dataset.i18n;
    if (diz[key] !== undefined) el.textContent = diz[key];
  });
  const chatToggle = document.getElementById("gaf-chat-toggle");
  if (chatToggle) chatToggle.textContent = diz.chatToggle;
  const chatWelcome = document.getElementById("chat-welcome");
  if (chatWelcome) {
    chatWelcome.textContent = lingua === "en" ? "Hello! How can I help you?" : "Ciao! Come posso aiutarti?";
  }
  document.querySelectorAll("[data-i18n-placeholder]").forEach(el => {
    const key = el.dataset.i18nPlaceholder;
    if (diz[key] !== undefined) el.placeholder = diz[key];
  });
  document.querySelectorAll("[data-language]").forEach(btn => {
    const active = btn.dataset.language === lingua;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
  const english = lingua === "en";
  document.getElementById("home-tourism-intro")?.classList.toggle("hidden", !english);
  document.getElementById("home-facebook-feed")?.classList.toggle("hidden", english);
  document.querySelectorAll('[data-sezione="attivita"], [data-sezione="piazza"], #btn-area-riservata-top, #btn-area-riservata-drawer').forEach(el => {
    el.classList.toggle("hidden", english);
  });
  document.querySelectorAll('.scopri-nav-btn[data-gruppo="attivita"]').forEach(el => el.classList.toggle("hidden", english));
  const sezionePoliticaAperta = !document.getElementById("sez-piazza")?.classList.contains("hidden") ||
    (!document.getElementById("sez-scopri")?.classList.contains("hidden") &&
      document.querySelector(".scopri-nav-btn.active")?.dataset.gruppo === "attivita");
  if (english && sezionePoliticaAperta) mostraSezione("notizie");
  if (english) {
    document.title = "Discover Parghelia | Guardare al Futuro";
    const sub = document.querySelector(".header-titles p");
    if (sub) sub.textContent = "Discover Parghelia";
  } else {
    document.title = "Parghelia – Notizie, territorio e partecipazione";
    const sub = document.querySelector(".header-titles p");
    if (sub) sub.textContent = "Parghelia – Notizie, territorio e partecipazione";
  }
  const btnHome = document.getElementById("btn-torna-home");
  const btnSegnalazioni = document.querySelector('.nav-left [data-sezione="piazza"]');
  if (btnHome && btnSegnalazioni) {
    const homeVisibile = !btnHome.classList.contains("hidden");
    btnSegnalazioni.classList.toggle("hidden", english || homeVisibile);
  }
  if (!document.getElementById("sez-scopri")?.classList.contains("hidden")) {
    const active = document.querySelector(".scopri-nav-btn.active")?.dataset.argomento || "storia";
    renderSchedaScopri(active);
  }
  if (!document.getElementById("sez-mappa")?.classList.contains("hidden")) aggiornaMarkerMappa();
}

const SCHEDE_SCOPRI = {
  storia: {
    badge: "Storia e memoria",
    titolo: "Parghelia Vecchia, terremoto del 1905 e ricostruzione (1905–1926)",
    descrizione: "Dal borgo storico e dalle tradizioni marinare alla rinascita urbanistica del Novecento sull'asse di Corso Vittorio Emanuele III e sul piano regolatore del 1926 legato all'ingegnere Alberto Bedarida.",
    punti: [
      "Tracce dell'antico insediamento e memoria della ricostruzione post-sisma del 1905.",
      "Impianto viario, cordoli e scalinate in pietra granitica locale.",
      "Approfondimento disponibile tramite l'Assistente AI sull'archivio caricato."
    ],
    domandaChat: "Raccontami la storia di Parghelia, il terremoto del 1905 e la ricostruzione del 1926"
  },
  territorio: {
    badge: "Territorio e costa",
    titolo: "Luoghi, Scittarei, litorale e tutela del paesaggio",
    descrizione: "Un territorio tra collina e Costa degli Dei, caratterizzato da antichi percorsi murati verso il mare (gli scittarei), spiagge e temi ambientali seguiti nel dibattito locale.",
    punti: [
      "Antichi sentieri murati di collegamento tra abitato, campagne e litorale.",
      "Tutela della costa, qualità delle acque, rete idrica e fognaria.",
      "Prescrizioni e tutele paesaggistiche e storico-architettoniche sul centro storico."
    ],
    domandaChat: "Quali informazioni ci sono nell'archivio sugli scittarei, il litorale e l'ambiente a Parghelia?"
  },
  attivita: {
    badge: "Attività consiliare",
    titolo: "Interrogazioni, bilancio, opere pubbliche e iniziative del gruppo",
    descrizione: "Sintesi dei temi trattati dal gruppo consiliare Guardare al Futuro in Consiglio Comunale e negli incontri pubblici con i cittadini.",
    punti: [
      "Bilanci, variazioni, investimenti, opere pubbliche e finanziamenti.",
      "Interrogazioni, richieste di accesso agli atti e confronti in aula.",
      "Iniziative pubbliche di informazione e partecipazione civica."
    ],
    domandaChat: "Riassumi le principali attività e interrogazioni del gruppo Guardare al Futuro"
  },
  regole: {
    badge: "Istituzioni locali",
    titolo: "Statuto Comunale e Regolamento del Consiglio Comunale",
    descrizione: "Riferimenti essenziali sull'assetto istituzionale del Comune di Parghelia, sul funzionamento del Consiglio e sulle prerogative dei consiglieri.",
    punti: [
      "Composizione e competenze di Consiglio Comunale, Giunta e Sindaco.",
      "Termini di convocazione, numero legale e modalità di voto in Consiglio.",
      "Diritto di interrogazione e accesso agli atti amministrativi."
    ],
    domandaChat: "Quali sono le regole principali su Consiglio Comunale e accesso agli atti a Parghelia?"
  },
  bilancio: {
    badge: "Osservatorio finanziario",
    titolo: "Bilancio di previsione, rendiconti e variazioni di bilancio",
    descrizione: "Spazio dedicato all'analisi delle scelte finanziarie del Comune di Parghelia: stanziamenti, variazioni, missioni/programmi/capitoli, impegni, pagamenti e deliberazioni collegate.",
    punti: [
      "Confronto tra bilanci di previsione, rendiconti e variazioni di bilancio.",
      "Evidenziazione delle variazioni più rilevanti per missione, programma e capitolo.",
      "Collegamento a numeri, spiegazione sintetica e atti/deliberazioni di riferimento."
    ],
    domandaChat: "Quali variazioni di bilancio, impegni o scelte finanziarie risultano nell'archivio sul Comune di Parghelia?"
  }
};

const SCHEDE_SCOPRI_EN = {
  storia: {
    badge: "History and heritage",
    titolo: "Old Parghelia, the 1905 earthquake and reconstruction (1905–1926)",
    descrizione: "From the historic village and maritime traditions to the town’s twentieth-century reconstruction along Corso Vittorio Emanuele III and the 1926 town plan associated with engineer Alberto Bedarida.",
    punti: [
      "Traces of the old settlement and the memory of the reconstruction after the 1905 earthquake.",
      "The street layout, kerbs and steps made with local granite.",
      "Learn more about Parghelia’s history through the website assistant."
    ],
    domandaChat: "Tell me about Parghelia’s history and the reconstruction after the 1905 earthquake."
  },
  territorio: {
    badge: "Landscape and coastline",
    titolo: "The landscape, Scittarei paths and coastline",
    descrizione: "A landscape between the hills and the Costa degli Dei, with historic walled paths leading down to the sea (known locally as Scittarei), beaches and a distinctive coastal environment.",
    punti: [
      "Historic walled paths linking the village, countryside and coastline.",
      "The coastline, beaches and local natural landscape.",
      "Historic routes and places that help visitors understand the area."
    ],
    domandaChat: "What are the Scittarei paths and how are they connected to Parghelia’s coastline?"
  }
};

const LUOGHI_FALLBACK = [
  {
    id: 1,
    titolo: "Spiaggia Michelino",
    categoria: "Spiagge",
    latitudine: 38.6746,
    longitudine: 15.9268,
    descrizione: "Caletta sabbiosa incastonata sotto il costone roccioso di Parghelia, raggiungibile tramite scalinata e sentiero.",
    info_utili: "Accesso a piedi con scalinata; verificare condizioni del mare e segnaletica locale.",
    foto_url: "/segnalazioni.webp"
  },
  {
    id: 2,
    titolo: "Corso Vittorio Emanuele III e Centro Storico",
    categoria: "Luoghi storici",
    latitudine: 38.6786,
    longitudine: 15.9219,
    descrizione: "Asse principale nato con la ricostruzione post-1905 e il piano del 1926, con pavimentazioni in granito e affacci sul borgo.",
    info_utili: "Passeggiata centrale; area soggetta a tutele storico-paesaggistiche e ordinanze viarie.",
    foto_url: "/scopri.webp"
  },
  {
    id: 3,
    titolo: "Piazza Europa e Municipio",
    categoria: "Servizi",
    latitudine: 38.6793,
    longitudine: 15.9225,
    descrizione: "Spazio civico centrale di Parghelia dove ha sede il Comune.",
    info_utili: "Piazza Europa 1, 89861 Parghelia (VV). Riferimento istituzionale e incontri pubblici.",
    foto_url: "/sfondo.png"
  },
  {
    id: 4,
    titolo: "Accesso al Mare Scittareu / Portosalvo",
    categoria: "Accessi al mare",
    latitudine: 38.6774,
    longitudine: 15.9196,
    descrizione: "Antico percorso murato che collega l'area del Santuario di Portosalvo verso il tratto costiero.",
    info_utili: "Percorso storico pedonale/murato; verificare accessibilità e varchi sul posto.",
    foto_url: "/segnalazioni.webp"
  },
  {
    id: 5,
    titolo: "Area Sosta Centro / Via stazione",
    categoria: "Parcheggi",
    latitudine: 38.6789,
    longitudine: 15.9204,
    descrizione: "Punto di riferimento per la sosta veicolare in prossimità del centro urbano.",
    info_utili: "Verificare segnaletica oraria, eventuali strisce blu e ordinanze stagionali.",
    foto_url: "/sfondo.png"
  }
];

let gafMap = null;
let gafMarkersLayer = null;
let gafUserLocationLayer = null;
let luoghiCache = [];
let categoriaMappaAttiva = "Tutti";

function linguaCorrente() {
  return document.documentElement.lang === "en" ? "en" : "it";
}

function testoLuogo(luogo, campo) {
  const en = linguaCorrente() === "en";
  const traduzioni = window.GAF_I18N?.en?.cards?.[Number(luogo.id)];
  const chiave = campo === "titolo" ? "title" : campo === "categoria" ? "category" : campo;
  if (en) {
    const campoInglese = luogo[chiave + "_en"] || luogo[campo + "_en"];
    if (campoInglese) return campoInglese;
    if (traduzioni?.[chiave]) return traduzioni[chiave];
    if (campo === "categoria") {
      return ({ "Spiagge": "Beaches", "Luoghi storici": "Historic places", "Parcheggi": "Parking", "Servizi": "Services", "Accessi al mare": "Sea access" })[luogo.categoria] || "Place";
    }
    if (campo === "descrizione" || campo === "info_utili") return window.GAF_I18N.en.missingTranslation;
  }
  return luogo[campo] || "";
}

function urlGoogleMaps(luogo) {
  const lat = Number(luogo.latitudine);
  const lng = Number(luogo.longitudine);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${testoLuogo(luogo, "titolo")} Parghelia VV`)}`;
}

function mostraSchedaLuogo(luogo) {
  const box = document.getElementById("gaf-luogo-scheda");
  if (!box) return;
  if (!luogo) {
    const t = window.GAF_I18N?.[linguaCorrente()] || window.GAF_I18N.it;
    box.innerHTML = `<p class="meta">${escapeHtml(t.noPlaces)}</p>`;
    return;
  }
  const t = window.GAF_I18N?.[linguaCorrente()] || window.GAF_I18N.it;
  const titolo = testoLuogo(luogo, "titolo");
  const categoria = testoLuogo(luogo, "categoria") || (linguaCorrente() === "en" ? "Place" : "Luogo");
  const descrizione = testoLuogo(luogo, "descrizione") || "";
  const info = testoLuogo(luogo, "info_utili");
  const fotoHtml = luogo.foto_url
    ? `<img src="${escapeHtml(luogo.foto_url)}" alt="${escapeHtml(titolo)}" class="luogo-foto" loading="lazy" />`
    : "";
  const infoHtml = info
    ? `<div class="luogo-info-box"><strong>${escapeHtml(t.usefulInfo)}</strong> ${escapeHtml(info)}</div>`
    : "";

  box.innerHTML = `
    <span class="scopri-badge">${escapeHtml(categoria)}</span>
    <h3>${escapeHtml(titolo)}</h3>
    ${fotoHtml}
    <p>${escapeHtml(descrizione)}</p>
    ${infoHtml}
    <a href="${escapeHtml(urlGoogleMaps(luogo))}" target="_blank" rel="noopener noreferrer" class="btn-maps">${escapeHtml(t.directions)}</a>
  `;
}

function aggiornaMarkerMappa() {
  if (!gafMap || !gafMarkersLayer || typeof L === "undefined") return;
  gafMarkersLayer.clearLayers();

  const filtrati = categoriaMappaAttiva === "Tutti"
    ? luoghiCache
    : luoghiCache.filter(l => String(l.categoria || "") === categoriaMappaAttiva);

  const bounds = [];
  filtrati.forEach((luogo, idx) => {
    const lat = Number(luogo.latitudine);
    const lng = Number(luogo.longitudine);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    bounds.push([lat, lng]);
    const marker = L.marker([lat, lng]).addTo(gafMarkersLayer);
    marker.bindTooltip(escapeHtml(testoLuogo(luogo, "titolo")));
    marker.on("click", () => {
      gafMap.setView([lat, lng], Math.max(gafMap.getZoom(), 16));
      mostraSchedaLuogo(luogo);
    });
    if (idx === 0) {
      mostraSchedaLuogo(luogo);
    }
  });

  if (!filtrati.length) {
    mostraSchedaLuogo(null);
  } else if (bounds.length > 1) {
    gafMap.fitBounds(bounds, { padding: [24, 24], maxZoom: 16 });
  } else {
    gafMap.setView(bounds[0], 16);
  }
}

async function inizializzaMappaParghelia() {
  const mapEl = document.getElementById("gaf-mappa-box");
  if (!mapEl || typeof L === "undefined") return;

  if (!gafMap) {
    gafMap = L.map("gaf-mappa-box", { scrollWheelZoom: false }).setView([38.6786, 15.9219], 15);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors"
    }).addTo(gafMap);
    gafMarkersLayer = L.layerGroup().addTo(gafMap);
    gafUserLocationLayer = L.layerGroup().addTo(gafMap);
  }

  try {
    const res = await fetch("/api/luoghi");
    const data = await res.json();
    if (data?.ok && Array.isArray(data.luoghi) && data.luoghi.length) {
      luoghiCache = data.luoghi;
    } else if (!luoghiCache.length) {
      luoghiCache = LUOGHI_FALLBACK;
    }
  } catch {
    if (!luoghiCache.length) {
      luoghiCache = LUOGHI_FALLBACK;
    }
  }

  setTimeout(() => {
    if (gafMap) gafMap.invalidateSize();
    aggiornaMarkerMappa();
  }, 120);
}

function centraSuMiaPosizione() {
  const btn = document.getElementById("btn-mia-posizione");
  const labelEl = document.getElementById("btn-mia-posizione-label");
  const en = linguaCorrente() === "en";

  if (!("geolocation" in navigator)) {
    mostraEsito(en
      ? "Geolocation is not supported by your browser."
      : "La geolocalizzazione non è supportata dal tuo browser.");
    return;
  }

  if (btn) btn.disabled = true;
  if (labelEl) labelEl.textContent = en ? "Locating..." : "Ricerca GPS...";

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      if (btn) btn.disabled = false;
      if (labelEl) labelEl.textContent = en ? "My location" : "La mia posizione";

      const { latitude, longitude, accuracy } = pos.coords;
      if (!gafMap || !gafUserLocationLayer || typeof L === "undefined") return;

      gafUserLocationLayer.clearLayers();
      const raggio = Math.min(Math.max(accuracy || 25, 12), 250);

      L.circle([latitude, longitude], {
        radius: raggio,
        color: "#1b2f5c",
        fillColor: "#3b82f6",
        fillOpacity: 0.16,
        weight: 1
      }).addTo(gafUserLocationLayer);

      const userMarker = L.circleMarker([latitude, longitude], {
        radius: 8,
        color: "#ffffff",
        weight: 2.5,
        fillColor: "#1d4ed8",
        fillOpacity: 1
      }).addTo(gafUserLocationLayer);

      userMarker.bindPopup(
        en ? "<strong>You are here</strong>" : "<strong>La tua posizione attuale</strong>"
      ).openPopup();

      gafMap.setView([latitude, longitude], 16);
    },
    (err) => {
      if (btn) btn.disabled = false;
      if (labelEl) labelEl.textContent = en ? "My location" : "La mia posizione";

      let msgIt = "Impossibile rilevare la posizione attuale.";
      let msgEn = "Unable to detect your current location.";
      if (err && err.code === 1) {
        msgIt = "Permesso di geolocalizzazione negato. Puoi abilitarlo dalle impostazioni del browser.";
        msgEn = "Location permission denied. You can enable it in your browser settings.";
      } else if (err && err.code === 3) {
        msgIt = "Tempo scaduto durante la ricerca del segnale GPS.";
        msgEn = "Location request timed out.";
      }
      mostraEsito(en ? msgEn : msgIt);
    },
    {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 30000
    }
  );
}

function aggiornaNavigazione(nome) {
  const isHome = nome === "notizie";
  const statoSfondo = (nome === "storia" || nome === "attivita" || nome === "scopri") ? "scopri" : nome;
  document.body.dataset.sezioneAttiva = statoSfondo;

  const btnHome = document.getElementById("btn-torna-home");
  if (btnHome) btnHome.classList.toggle("hidden", isHome);

  const btnSegnalazioni = document.querySelector('.nav-left [data-sezione="piazza"]');
  if (btnSegnalazioni) {
    const english = linguaCorrente() === "en";
    btnSegnalazioni.classList.toggle("hidden", !isHome || english);
  }

  const drawerHomeBtn = document.getElementById("drawer-home-btn");
  if (drawerHomeBtn) drawerHomeBtn.classList.toggle("hidden", isHome);

  const english = linguaCorrente() === "en";
  const btnAreaTop = document.getElementById("btn-area-riservata-top");
  if (btnAreaTop) btnAreaTop.classList.toggle("hidden", !isHome || english);

  const btnAreaDrawer = document.getElementById("btn-area-riservata-drawer");
  if (btnAreaDrawer) btnAreaDrawer.classList.toggle("hidden", english);

  document.querySelectorAll(".nav-pill-btn[data-sezione]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.sezione === nome);
  });

  document.querySelectorAll(".drawer-item[data-sezione]").forEach((item) => {
    item.classList.toggle("active", item.dataset.sezione === nome);
  });

  document.querySelectorAll(".bottom-nav-item[data-sezione]").forEach((item) => {
    const isActive = item.dataset.sezione === nome;
    item.classList.toggle("active", isActive);
    if (isActive) {
      item.setAttribute("aria-current", "page");
    } else {
      item.removeAttribute("aria-current");
    }
  });

  const mainEl = document.getElementById("main-container");
  if (mainEl) {
    mainEl.classList.toggle("wide-main", nome === "storia" || nome === "attivita" || nome === "scopri");
  }
}

function aggiornaMenuSinistroGruppo(gruppo, argomentoScelto) {
  const gruppoAttivo = gruppo === "attivita" ? "attivita" : "storia";
  const bottoni = Array.from(document.querySelectorAll(".scopri-nav-btn[data-gruppo]"));
  let primoVisibile = null;

  bottoni.forEach((btn) => {
    const appartiene = btn.dataset.gruppo === gruppoAttivo;
    btn.classList.toggle("hidden", !appartiene);
    if (appartiene && !primoVisibile) {
      primoVisibile = btn.dataset.argomento;
    }
  });

  const targetArg = argomentoScelto || primoVisibile || "storia";
  renderSchedaScopri(targetArg);
}

function mostraSezione(nome, argomentoIniziale) {
  const mostraStoriaAttivita = nome === "storia" || nome === "attivita";
  document.getElementById("sez-notizie")?.classList.toggle("hidden", nome !== "notizie");
  document.getElementById("sez-scopri")?.classList.toggle("hidden", !mostraStoriaAttivita);
  document.getElementById("sez-mappa")?.classList.toggle("hidden", nome !== "scopri");
  document.getElementById("sez-piazza")?.classList.toggle("hidden", nome !== "piazza");

  aggiornaNavigazione(nome);

  if (mostraStoriaAttivita) {
    const gruppo = nome === "attivita" ? "attivita" : "storia";
    const defaultArg = argomentoIniziale || (gruppo === "attivita" ? "attivita" : "storia");
    aggiornaMenuSinistroGruppo(gruppo, defaultArg);
  } else if (nome === "scopri") {
    inizializzaMappaParghelia();
  }
}

function chiudiMenuLaterale() {
  const drawer = document.getElementById("gaf-side-drawer");
  const backdrop = document.getElementById("gaf-drawer-backdrop");
  const openBtn = document.getElementById("btn-apri-menu");
  const bottomMenuBtn = document.getElementById("bottom-nav-menu-btn");
  if (drawer) drawer.hidden = true;
  if (backdrop) backdrop.classList.add("hidden");
  if (openBtn) openBtn.setAttribute("aria-expanded", "false");
  if (bottomMenuBtn) {
    bottomMenuBtn.setAttribute("aria-expanded", "false");
    bottomMenuBtn.classList.remove("active");
  }
}

function apriMenuLaterale() {
  const drawer = document.getElementById("gaf-side-drawer");
  const backdrop = document.getElementById("gaf-drawer-backdrop");
  const openBtn = document.getElementById("btn-apri-menu");
  const bottomMenuBtn = document.getElementById("bottom-nav-menu-btn");
  if (!drawer) return;
  drawer.hidden = false;
  if (backdrop) backdrop.classList.remove("hidden");
  if (openBtn) openBtn.setAttribute("aria-expanded", "true");
  if (bottomMenuBtn) {
    bottomMenuBtn.setAttribute("aria-expanded", "true");
    bottomMenuBtn.classList.add("active");
  }
}

function mostraEsito(testo) {
  const el = document.getElementById("esito-globale");
  el.textContent = testo;
  el.classList.remove("hidden");
  window.scrollTo({ top: 0, behavior: "smooth" });
  setTimeout(() => el.classList.add("hidden"), 7000);
}

function escapeHtml(str) {
  return String(str || "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

function renderSchedaScopri(chiave) {
  const box = document.getElementById("scopri-scheda");
  if (!box) return;
  const archivioSchede = linguaCorrente() === "en" ? SCHEDE_SCOPRI_EN : SCHEDE_SCOPRI;
  const scheda = archivioSchede[chiave] || archivioSchede.storia;

  document.querySelectorAll(".scopri-nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.argomento === chiave);
  });

  const itemsHtml = scheda.punti.map(p => `<li>${escapeHtml(p)}</li>`).join("");
  const t = window.GAF_I18N?.[linguaCorrente()] || window.GAF_I18N.it;
  box.innerHTML = `
    <span class="scopri-badge">${escapeHtml(scheda.badge)}</span>
    <h2>${escapeHtml(scheda.titolo)}</h2>
    <p class="meta">${escapeHtml(scheda.descrizione)}</p>
    <ul class="scopri-list">${itemsHtml}</ul>
    <div class="scopri-actions">
      <button type="button" id="btn-chiedi-archivio" class="btn btn-inline">${escapeHtml(t.askAssistant)}</button>
      ${linguaCorrente() === "it" ? '<button type="button" id="btn-vai-segnalazione" class="btn btn-inline" data-go-piazza="1">Invia segnalazione riservata</button>' : ""}
    </div>
  `;

  document.getElementById("btn-chiedi-archivio")?.addEventListener("click", () => {
    const toggleBtn = document.getElementById("gaf-chat-toggle");
    const panel = document.getElementById("gaf-chat-panel");
    const input = document.getElementById("gaf-chat-input");
    if (panel && toggleBtn && input) {
      panel.hidden = false;
      toggleBtn.setAttribute("aria-expanded", "true");
      input.value = scheda.domandaChat;
      input.focus();
    }
  });

  document.getElementById("btn-vai-segnalazione")?.addEventListener("click", () => {
    mostraSezione("piazza");
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
}

async function preparaFoto(file) {
  try {
    let bitmap;
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      bitmap = await createImageBitmap(file);
    }
    const MAX = 1600;
    const scala = Math.min(1, MAX / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scala));
    canvas.height = Math.max(1, Math.round(bitmap.height * scala));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    if (bitmap.close) bitmap.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    return blob ? new File([blob], "foto.jpg", { type: "image/jpeg" }) : null;
  } catch {
    return null;
  }
}

async function inviaPost() {
  const token = document.querySelector('[name="cf-turnstile-response"]')?.value || "";
  const fileInput = document.getElementById("post-foto");
  const file = fileInput?.files?.[0];

  const formData = new FormData();
  formData.append("tipo", "post");
  formData.append("token_turnstile", token);
  formData.append("categoria", document.getElementById("post-categoria").value);
  formData.append("titolo", document.getElementById("post-titolo").value);
  formData.append("contenuto", document.getElementById("post-contenuto").value);
  formData.append("solo_privato", "true");
  if (file) {
    const fotoPulita = await preparaFoto(file);
    if (!fotoPulita) {
      alert("Non riesco a elaborare la foto. Prova con un'altra immagine o invia senza foto.");
      return;
    }
    formData.append("foto", fotoPulita);
  }

  const res = await fetch("/api/invia", {
    method: "POST",
    body: formData
  });
  const data = await res.json();
  if (data.ok) {
    document.getElementById("post-titolo").value = "";
    document.getElementById("post-contenuto").value = "";
    if (fileInput) fileInput.value = "";
    if (window.turnstile) turnstile.reset();
    mostraEsito(data.messaggio);
  } else {
    alert(data.errore || "Errore durante l'invio.");
  }
}

document.querySelectorAll("[data-language]").forEach(btn => btn.addEventListener("click", () => applicaLingua(btn.dataset.language)));
document.getElementById("home-open-map")?.addEventListener("click", () => mostraSezione("scopri"));
document.getElementById("home-open-history")?.addEventListener("click", () => mostraSezione("storia", "storia"));
let linguaSalvata = "it";
try { linguaSalvata = localStorage.getItem("gaf-language") || "it"; } catch {}
applicaLingua(linguaSalvata, false);

document.getElementById("btn-torna-home")?.addEventListener("click", () => {
  mostraSezione("notizie");
});

document.querySelectorAll(".nav-pill-btn[data-sezione], .drawer-item[data-sezione], .bottom-nav-item[data-sezione]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const sez = btn.dataset.sezione;
    if (sez === "storia") {
      mostraSezione("storia", "storia");
    } else if (sez === "attivita") {
      mostraSezione("attivita", "attivita");
    } else {
      mostraSezione(sez);
    }
    chiudiMenuLaterale();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
});

function toggleMenuLaterale() {
  const drawer = document.getElementById("gaf-side-drawer");
  if (drawer && !drawer.hidden) {
    chiudiMenuLaterale();
  } else {
    apriMenuLaterale();
  }
}

document.getElementById("btn-apri-menu")?.addEventListener("click", toggleMenuLaterale);
document.getElementById("bottom-nav-menu-btn")?.addEventListener("click", toggleMenuLaterale);

document.getElementById("btn-chiudi-menu")?.addEventListener("click", chiudiMenuLaterale);
document.getElementById("gaf-drawer-backdrop")?.addEventListener("click", chiudiMenuLaterale);

document.querySelectorAll(".scopri-nav-btn[data-argomento]").forEach((btn) => {
  btn.addEventListener("click", () => renderSchedaScopri(btn.dataset.argomento));
});

document.querySelectorAll("#mappa-filtri .filtro-btn[data-categoria]").forEach((btn) => {
  btn.addEventListener("click", () => {
    categoriaMappaAttiva = btn.dataset.categoria;
    document.querySelectorAll("#mappa-filtri .filtro-btn").forEach(b => b.classList.toggle("active", b === btn));
    aggiornaMarkerMappa();
  });
});

document.getElementById("btn-mia-posizione")?.addEventListener("click", centraSuMiaPosizione);
document.getElementById("btn-invia-post")?.addEventListener("click", inviaPost);

// ==========================================
// ROUTING INIZIALE DA SHORTCUTS PWA (?sezione=...)
// ==========================================
(() => {
  try {
    const params = new URLSearchParams(window.location.search);
    const sez = params.get("sezione");
    if (sez && ["notizie", "scopri", "storia", "attivita", "piazza"].includes(sez)) {
      if (sez === "piazza" && linguaCorrente() === "en") return;
      mostraSezione(sez);
    }
  } catch {}
})();

// ==========================================
// REGISTRAZIONE SERVICE WORKER, BANNER, MODALE & VOCE MENU PWA
// ==========================================
(() => {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker
        .register("/service-worker.js", { scope: "/" })
        .then((registration) => {
          registration.addEventListener("updatefound", () => {
            const newWorker = registration.installing;
            if (!newWorker) return;
            newWorker.addEventListener("statechange", () => {
              if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
                newWorker.postMessage({ type: "SKIP_WAITING" });
              }
            });
          });
        })
        .catch(() => {});

      let refreshing = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
      });
    });
  }

  const banner = document.getElementById("pwa-install-banner");
  const installBtn = document.getElementById("pwa-install-btn");
  const closeBtn = document.getElementById("pwa-install-close");
  const drawerInstallBtn = document.getElementById("drawer-install-btn");
  const iosModal = document.getElementById("pwa-ios-modal");
  const iosModalClose = document.getElementById("pwa-ios-modal-close");
  const iosModalOk = document.getElementById("pwa-ios-modal-ok");

  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;

  // Se l'app è già installata e aperta da schermata Home, non mostra alcun invito
  if (isStandalone) return;

  const isMobileViewport = window.matchMedia("(max-width: 768px)").matches;
  const ua = window.navigator.userAgent || "";
  const isAndroid = /Android/i.test(ua);
  const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  let deferredPrompt = null;

  let closedThisSession = false;
  try {
    closedThisSession = sessionStorage.getItem("gaf-pwa-banner-closed") === "1";
  } catch {}

  function nascondiBanner() {
    if (banner) banner.classList.add("hidden");
    try { sessionStorage.setItem("gaf-pwa-banner-closed", "1"); } catch {}
  }

  function apriModaleIstruzioni() {
    if (!iosModal) return;
    const en = linguaCorrente() === "en";
    const sub = iosModal.querySelector(".pwa-modal-brand p");
    const steps = iosModal.querySelectorAll(".pwa-ios-steps li span:last-child");

    if (isAndroid && steps.length >= 3) {
      if (sub) {
        sub.textContent = en
          ? "Add the app to your Android Home Screen"
          : "Aggiungi l'app alla schermata Home del tuo Android";
      }
      steps[0].textContent = en
        ? "Tap the browser menu icon (⋮) in the top or bottom bar."
        : "Tocca il menu del browser (⋮) nella barra in alto o in basso.";
      steps[1].textContent = en
        ? "Select «Install app» or «Add to Home screen»."
        : "Seleziona «Installa app» o «Aggiungi a schermata Home».";
      steps[2].textContent = en
        ? "Confirm by tapping «Install» or «Add»."
        : "Conferma toccando «Installa» o «Aggiungi».";
    }
    iosModal.classList.remove("hidden");
  }

  function chiudiModaleIstruzioni() {
    if (iosModal) iosModal.classList.add("hidden");
  }

  async function avviaInstallazione() {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      try {
        const choice = await deferredPrompt.userChoice;
        if (choice?.outcome === "accepted") {
          nascondiBanner();
          drawerInstallBtn?.classList.add("hidden");
        }
      } catch {}
      deferredPrompt = null;
      return;
    }

    apriModaleIstruzioni();
  }

  closeBtn?.addEventListener("click", nascondiBanner);
  installBtn?.addEventListener("click", avviaInstallazione);
  drawerInstallBtn?.addEventListener("click", () => {
    chiudiMenuLaterale();
    avviaInstallazione();
  });

  iosModalClose?.addEventListener("click", chiudiModaleIstruzioni);
  iosModalOk?.addEventListener("click", chiudiModaleIstruzioni);
  iosModal?.addEventListener("click", (e) => {
    if (e.target === iosModal) chiudiModaleIstruzioni();
  });

  // Cattura il prompt nativo su Android Chrome / Brave se disponibile
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    drawerInstallBtn?.classList.remove("hidden");
    if (isMobileViewport && !closedThisSession && banner) {
      banner.classList.remove("hidden");
    }
  });

  window.addEventListener("appinstalled", () => {
    nascondiBanner();
    drawerInstallBtn?.classList.add("hidden");
    chiudiModaleIstruzioni();
  });

  // Su qualsiasi smartphone (sia Android che iOS), mostra subito la voce nel Menu e il banner iniziale
  if (isMobileViewport && (isIos || isAndroid)) {
    drawerInstallBtn?.classList.remove("hidden");
    if (!closedThisSession && banner) {
      banner.classList.remove("hidden");
    }
  }
})();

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

  const history = [];

  function formatSafeText(text) {
    const escaped = escapeHtml(text);
    return escaped.replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
    );
  }

  function aggiungiPulsanteSegnalazioni(container) {
    if (!/segnalazion[ei]\s+riservat[ae]/i.test(container.textContent || "")) return;

    const btnJump = document.createElement("button");
    btnJump.type = "button";
    btnJump.textContent = "Apri Segnalazioni riservate";
    btnJump.style.cssText =
      "display:block; margin-top:8px; background:#1b2f5c; color:#fff; border:none; border-radius:6px; padding:6px 10px; font-size:0.78rem; font-weight:600; cursor:pointer;";
    btnJump.addEventListener("click", () => {
      mostraSezione("piazza");
      panel.hidden = true;
      toggleBtn.setAttribute("aria-expanded", "false");
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    container.appendChild(btnJump);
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
    appendMessage("user", text);
    const loadingEl = appendMessage("bot", "Sto cercando nell'archivio...");

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, history })
      });
      const data = await res.json();
      const reply = data?.reply || data?.errore || "Nessuna risposta disponibile.";

      loadingEl.innerHTML = formatSafeText(reply);
      aggiungiPulsanteSegnalazioni(loadingEl);
      messagesBox.scrollTop = messagesBox.scrollHeight;

      if (data?.ok && data?.reply) {
        history.push({ role: "user", content: text }, { role: "assistant", content: reply });
        if (history.length > 8) history.splice(0, history.length - 8);
      }
    } catch {
      loadingEl.textContent = "Errore di connessione con il server.";
    }
  });
})();
