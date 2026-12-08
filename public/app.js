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
let luoghiCache = [];
let categoriaMappaAttiva = "Tutti";

function urlGoogleMaps(luogo) {
  const lat = Number(luogo.latitudine);
  const lng = Number(luogo.longitudine);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${luogo.titolo} Parghelia VV`)}`;
}

function mostraSchedaLuogo(luogo) {
  const box = document.getElementById("gaf-luogo-scheda");
  if (!box) return;
  if (!luogo) {
    box.innerHTML = `<p class="meta">Nessun luogo disponibile per questa categoria.</p>`;
    return;
  }
  const fotoHtml = luogo.foto_url
    ? `<img src="${escapeHtml(luogo.foto_url)}" alt="${escapeHtml(luogo.titolo)}" class="luogo-foto" loading="lazy" />`
    : "";
  const infoHtml = luogo.info_utili
    ? `<div class="luogo-info-box"><strong>Informazioni utili:</strong> ${escapeHtml(luogo.info_utili)}</div>`
    : "";

  box.innerHTML = `
    <span class="scopri-badge">${escapeHtml(luogo.categoria || "Luogo")}</span>
    <h3>${escapeHtml(luogo.titolo)}</h3>
    ${fotoHtml}
    <p>${escapeHtml(luogo.descrizione || "")}</p>
    ${infoHtml}
    <a href="${escapeHtml(urlGoogleMaps(luogo))}" target="_blank" rel="noopener noreferrer" class="btn-maps">Come arrivare</a>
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
    marker.bindTooltip(escapeHtml(luogo.titolo));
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

function aggiornaNavigazione(nome) {
  const isHome = nome === "notizie";
  const statoSfondo = (nome === "storia" || nome === "attivita" || nome === "scopri") ? "scopri" : nome;
  document.body.dataset.sezioneAttiva = statoSfondo;

  const btnHome = document.getElementById("btn-torna-home");
  if (btnHome) btnHome.classList.toggle("hidden", isHome);

  const btnSegnalazioni = document.getElementById("btn-segnalazioni-top");
  if (btnSegnalazioni) btnSegnalazioni.classList.toggle("hidden", !isHome);

  const maintenanceFull = document.querySelector(".maintenance-full");
  const maintenanceShort = document.querySelector(".maintenance-short");
  if (maintenanceFull) maintenanceFull.classList.toggle("hidden", !isHome);
  if (maintenanceShort) maintenanceShort.classList.toggle("hidden", isHome);

  const drawerHomeBtn = document.getElementById("drawer-home-btn");
  if (drawerHomeBtn) drawerHomeBtn.classList.toggle("hidden", isHome);

  const btnAreaTop = document.getElementById("btn-area-riservata-top");
  if (btnAreaTop) btnAreaTop.classList.toggle("hidden", !isHome);

  document.querySelectorAll(".nav-pill-btn[data-sezione]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.sezione === nome);
  });

  document.querySelectorAll(".drawer-item[data-sezione]").forEach((item) => {
    item.classList.toggle("active", item.dataset.sezione === nome);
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
  if (drawer) drawer.hidden = true;
  if (backdrop) backdrop.classList.add("hidden");
  if (openBtn) openBtn.setAttribute("aria-expanded", "false");
}

function apriMenuLaterale() {
  const drawer = document.getElementById("gaf-side-drawer");
  const backdrop = document.getElementById("gaf-drawer-backdrop");
  const openBtn = document.getElementById("btn-apri-menu");
  if (!drawer) return;
  drawer.hidden = false;
  if (backdrop) backdrop.classList.remove("hidden");
  if (openBtn) openBtn.setAttribute("aria-expanded", "true");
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
  const scheda = SCHEDE_SCOPRI[chiave] || SCHEDE_SCOPRI.storia;

  document.querySelectorAll(".scopri-nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.argomento === chiave);
  });

  const itemsHtml = scheda.punti.map(p => `<li>${escapeHtml(p)}</li>`).join("");
  box.innerHTML = `
    <span class="scopri-badge">${escapeHtml(scheda.badge)}</span>
    <h2>${escapeHtml(scheda.titolo)}</h2>
    <p class="meta">${escapeHtml(scheda.descrizione)}</p>
    <ul class="scopri-list">${itemsHtml}</ul>
    <div class="scopri-actions">
      <button type="button" id="btn-chiedi-archivio" class="btn btn-inline">Chiedi all'Assistente AI</button>
      <button type="button" id="btn-vai-segnalazione" class="btn btn-inline" data-go-piazza="1">Invia segnalazione riservata</button>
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

document.getElementById("btn-torna-home")?.addEventListener("click", () => {
  mostraSezione("notizie");
});

document.querySelectorAll(".nav-pill-btn[data-sezione], .drawer-item[data-sezione]").forEach((btn) => {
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
  });
});

document.getElementById("btn-apri-menu")?.addEventListener("click", () => {
  const drawer = document.getElementById("gaf-side-drawer");
  if (drawer && !drawer.hidden) {
    chiudiMenuLaterale();
  } else {
    apriMenuLaterale();
  }
});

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

document.getElementById("btn-invia-post")?.addEventListener("click", inviaPost);

// ==========================================
// WIDGET CHAT FLOTTANTE IN BASSO A DESTRA
// ==========================================
(() => {
  const toggleBtn = document.getElementById("gaf-chat-toggle");
  const closeBtn = document.getElementById("gaf-chat-close");
  const drawerChatBtn = document.getElementById("drawer-chat-btn");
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

  drawerChatBtn?.addEventListener("click", () => {
    chiudiMenuLaterale();
    panel.hidden = false;
    toggleBtn.setAttribute("aria-expanded", "true");
    input.focus();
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
