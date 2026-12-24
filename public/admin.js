let luoghiAdminCache = [];

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatData(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString("it-IT");
}

function isBloccatoAi(esitoAi) {
  return String(esitoAi || "").includes("[BLOCCATO AI]");
}

function renderFotoAdmin(fotoKey, titolo) {
  if (!fotoKey) return "";
  const url = `/api/foto/${encodeURIComponent(fotoKey)}`;
  return `
    <img src="${url}" alt="Allegato: ${esc(titolo)}" class="foto-anteprima" loading="lazy" />
    <div><a href="${url}" target="_blank" rel="noopener noreferrer" class="foto-link">Apri foto originale in nuova scheda ↗</a></div>
  `;
}

function raccogliSegnalazioniRiservate(data) {
  const tutte = [
    ...(data.segnalazioniPrivate || []),
    ...(data.postInAttesa || []).filter(p => Number(p.solo_privato) === 1),
    ...(data.postGestiti || []).filter(p => Number(p.solo_privato) === 1)
  ];
  const mappa = new Map();
  for (const item of tutte) {
    if (item && item.id != null && !mappa.has(Number(item.id))) {
      mappa.set(Number(item.id), item);
    }
  }
  return Array.from(mappa.values()).sort((a, b) => String(b.creato_il || "").localeCompare(String(a.creato_il || "")));
}

async function loginLocale(e) {
  e.preventDefault();
  const errBox = document.getElementById("login-errore");
  errBox.textContent = "";
  errBox.classList.add("hidden");
  const username = document.getElementById("login-user").value.trim();
  const password = document.getElementById("login-pass").value;
  const totp = document.getElementById("login-totp").value.trim();

  const res = await fetch("/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password, totp })
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    errBox.textContent = data.errore || "Accesso non riuscito.";
    errBox.classList.remove("hidden");
    return;
  }
  document.getElementById("login-totp").value = "";
  caricaAdmin();
}

async function logoutAdmin() {
  await fetch("/api/logout", { method: "POST" }).catch(() => null);
  document.getElementById("admin-panel").classList.add("hidden");
  document.getElementById("login-box").classList.remove("hidden");
  document.getElementById("login-pass").value = "";
  document.getElementById("login-totp").value = "";
  const errBox = document.getElementById("login-errore");
  errBox.textContent = "";
  errBox.classList.add("hidden");
}

async function caricaAdmin() {
  const res = await fetch("/api/admin");
  if (res.status === 401) {
    document.getElementById("admin-panel").classList.add("hidden");
    document.getElementById("login-box").classList.remove("hidden");
    return;
  }
  const data = await res.json();
  if (!data.ok) return;

  document.getElementById("login-box").classList.add("hidden");
  document.getElementById("admin-panel").classList.remove("hidden");
  document.getElementById("benvenuto").innerHTML = `Connesso come @${esc(data.admin)} · <a href="/">Torna al sito</a>`;

  const riservate = raccogliSegnalazioniRiservate(data);
  const nuove = riservate.filter(s => (s.stato || "in_attesa") === "in_attesa");
  const archivio = riservate.filter(s => (s.stato || "in_attesa") !== "in_attesa");

  document.getElementById("coda-riservate-nuove").innerHTML = nuove.length
    ? nuove.map(s => {
        const id = Number(s.id);
        const bloccato = isBloccatoAi(s.esito_ai);
        const badge = bloccato
          ? '<span class="tag tag-ai">Bloccata da AI</span>'
          : '<span class="tag tag-nuova">Da esaminare</span>';
        return `
          <div class="card">
            <div class="ai-note ${bloccato ? "ai-note-bloccato" : ""}"><strong>Analisi AI:</strong> ${esc(s.esito_ai || "Non disponibile")}</div>
            <div>
              <strong>[${esc(s.categoria || "Segnalazione")}] ${esc(s.titolo)}</strong>
              ${badge}
            </div>
            <div class="meta-line">Ricevuta il: ${esc(formatData(s.creato_il))} · ID #${id}</div>
            <textarea id="edit-ris-${id}" rows="3" style="margin-top:10px;">${esc(s.contenuto)}</textarea>
            ${renderFotoAdmin(s.foto_key, s.titolo)}
            <div class="actions">
              <button type="button" class="btn btn-ok" data-action="salva-riservata" data-id="${id}" data-stato="esaminata">${bloccato ? "Recupera ed esamina" : "Segna come esaminata"}</button>
              <button type="button" class="btn btn-warn" data-action="salva-riservata" data-id="${id}" data-stato="archiviata">Archivia</button>
              <button type="button" class="btn btn-no" data-action="elimina-post" data-id="${id}">Elimina definitivamente</button>
            </div>
          </div>
        `;
      }).join("")
    : '<div class="card">Nessuna nuova segnalazione riservata da esaminare.</div>';

  document.getElementById("coda-riservate-archivio").innerHTML = archivio.length
    ? archivio.map(s => {
        const id = Number(s.id);
        const stato = s.stato || "archiviata";
        return `
          <div class="card nascosta">
            <div>
              <strong>[${esc(s.categoria || "Segnalazione")}] ${esc(s.titolo)}</strong>
              <span class="tag tag-nas">${esc(stato)}</span>
            </div>
            <div class="meta-line">Ricevuta il: ${esc(formatData(s.creato_il))} · ID #${id}</div>
            <p style="white-space:pre-line; margin:10px 0 6px; font-size:0.92rem;">${esc(s.contenuto)}</p>
            ${renderFotoAdmin(s.foto_key, s.titolo)}
            <div class="actions">
              <button type="button" class="btn btn-sec" data-action="stato-post" data-id="${id}" data-stato="in_attesa">Rimetti da esaminare</button>
              <button type="button" class="btn btn-no" data-action="elimina-post" data-id="${id}">Elimina definitivamente</button>
            </div>
          </div>
        `;
      }).join("")
    : '<div class="card">Nessuna segnalazione esaminata o archiviata.</div>';

  const commenti = data.commentiInAttesa || [];
  document.getElementById("coda-commenti-nuovi").innerHTML = commenti.length
    ? commenti.map(c => {
        const id = Number(c.id);
        const bloccato = isBloccatoAi(c.esito_ai);
        return `
          <div class="card">
            <div class="ai-note ${bloccato ? "ai-note-bloccato" : ""}"><strong>Analisi AI:</strong> ${esc(c.esito_ai || "Non disponibile")}</div>
            <div class="meta-line">Su ${esc(c.target_tipo)} #${Number(c.target_id)} · Ricevuto il: ${esc(formatData(c.creato_il))} · ID #${id}</div>
            <textarea id="edit-comm-${id}" rows="2" style="margin-top:8px;">${esc(c.contenuto)}</textarea>
            <div class="actions">
              <button type="button" class="btn btn-ok" data-action="modera-commento" data-id="${id}" data-stato="approvato">Approva</button>
              <button type="button" class="btn btn-no" data-action="modera-commento" data-id="${id}" data-stato="scartato">Scarta</button>
            </div>
          </div>
        `;
      }).join("")
    : '<div class="card">Nessun commento in attesa di moderazione.</div>';

  const LIVELLI_NOTIZIA = {
    breaking: "🔴 Breaking",
    warning: "🟡 Warning",
    normale: "🟢 Normale"
  };

  const notizie = data.notizie || [];
  document.getElementById("lista-notizie-admin").innerHTML = notizie.length
    ? notizie.map(n => {
        const id = Number(n.id);
        const vis = Number(n.visibile) === 1;
        const liv = LIVELLI_NOTIZIA[n.livello] ? n.livello : "normale";
        const dataStr = n.creato_il ? new Date(n.creato_il).toLocaleDateString("it-IT") : "";
        return `
          <div class="card notizia-row ${vis ? "" : "nascosta"}">
            <div>
              <strong>[${esc(n.categoria)}] ${esc(n.titolo)}</strong>
              <span class="tag">${LIVELLI_NOTIZIA[liv]}</span>
              <span class="tag ${vis ? "tag-vis" : "tag-nas"}">${vis ? "Visibile" : "Nascosta"}</span>
              <div class="meta-line">${esc(dataStr)}</div>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
              <select class="not-livello-select" data-id="${id}" aria-label="Cambia tipo notizia" style="width:auto; margin:0; padding:6px 8px;">
                <option value="normale" ${liv === "normale" ? "selected" : ""}>🟢 Normale</option>
                <option value="warning" ${liv === "warning" ? "selected" : ""}>🟡 Warning</option>
                <option value="breaking" ${liv === "breaking" ? "selected" : ""}>🔴 Breaking</option>
              </select>
              <button type="button" class="btn ${vis ? "btn-warn" : "btn-ok"}" data-action="toggle-notizia" data-id="${id}" data-visibile="${vis ? 0 : 1}">
                ${vis ? "Nascondi" : "Ripubblica"}
              </button>
              <button type="button" class="btn btn-no" data-action="elimina-notizia" data-id="${id}">Elimina</button>
            </div>
          </div>
        `;
      }).join("")
    : '<div class="card">Nessuna notizia presente.</div>';

  luoghiAdminCache = Array.isArray(data.luoghi) ? data.luoghi : [];
  renderLuoghiAdmin(luoghiAdminCache);
}

function renderLuoghiAdmin(luoghi) {
  const container = document.getElementById("lista-luoghi-admin");
  if (!container) return;

  if (!luoghi.length) {
    container.innerHTML = '<div class="card">Nessun luogo inserito per la mappa.</div>';
    return;
  }

  container.innerHTML = luoghi.map(l => {
    const id = Number(l.id);
    const vis = Number(l.visibile) === 1;
    const lat = Number(l.latitudine);
    const lng = Number(l.longitudine);
    const coords = Number.isFinite(lat) && Number.isFinite(lng) ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : "Coordinate non valide";
    return `
      <div class="card ${vis ? "" : "nascosta"}">
        <div class="notizia-row">
          <div>
            <strong>[${esc(l.categoria || "Luogo")}] ${esc(l.titolo)}</strong>
            <span class="tag ${vis ? "tag-vis" : "tag-nas"}">${vis ? "Visibile" : "Nascosto"}</span>
            <div class="meta-line">Coordinate: ${esc(coords)} · ID #${id}</div>
          </div>
        </div>
        <p style="white-space:pre-line; margin:8px 0 6px; font-size:0.9rem;">${esc(l.descrizione)}</p>
        ${l.info_utili ? `<div class="meta-line"><strong>Info utili:</strong> ${esc(l.info_utili)}</div>` : ""}
        ${l.foto_url ? `<div class="meta-line"><strong>Foto:</strong> ${esc(l.foto_url)}</div>` : ""}
        <div class="actions">
          <button type="button" class="btn btn-sm" data-action="modifica-luogo" data-id="${id}">Modifica</button>
          <button type="button" class="btn btn-sm ${vis ? "btn-warn" : "btn-ok"}" data-action="toggle-luogo" data-id="${id}" data-visibile="${vis ? 0 : 1}">
            ${vis ? "Nascondi" : "Mostra sulla mappa"}
          </button>
          <button type="button" class="btn btn-sm btn-no" data-action="elimina-luogo" data-id="${id}">Elimina</button>
        </div>
      </div>
    `;
  }).join("");
}

function pulisciFormLuogo() {
  document.getElementById("luogo-id").value = "";
  document.getElementById("luogo-cat").value = "Spiagge";
  document.getElementById("luogo-titolo").value = "";
  document.getElementById("luogo-lat").value = "";
  document.getElementById("luogo-lng").value = "";
  document.getElementById("luogo-foto").value = "";
  document.getElementById("luogo-info").value = "";
  document.getElementById("luogo-desc").value = "";
  document.getElementById("luogo-vis").checked = true;
}

function popolaFormLuogo(id) {
  const luogo = luoghiAdminCache.find(l => Number(l.id) === Number(id));
  if (!luogo) return;
  document.getElementById("luogo-id").value = String(luogo.id);
  document.getElementById("luogo-cat").value = luogo.categoria || "Servizi";
  document.getElementById("luogo-titolo").value = luogo.titolo || "";
  document.getElementById("luogo-lat").value = luogo.latitudine ?? "";
  document.getElementById("luogo-lng").value = luogo.longitudine ?? "";
  document.getElementById("luogo-foto").value = luogo.foto_url || "";
  document.getElementById("luogo-info").value = luogo.info_utili || "";
  document.getElementById("luogo-desc").value = luogo.descrizione || "";
  document.getElementById("luogo-vis").checked = Number(luogo.visibile) !== 0;
  document.getElementById("luogo-titolo").scrollIntoView({ behavior: "smooth", block: "center" });
}

async function salvaLuogo() {
  const idVal = document.getElementById("luogo-id").value.trim();
  const payload = {
    azione: idVal ? "modifica_luogo" : "nuovo_luogo",
    id: idVal ? Number(idVal) : undefined,
    categoria: document.getElementById("luogo-cat").value,
    titolo: document.getElementById("luogo-titolo").value.trim(),
    latitudine: Number(String(document.getElementById("luogo-lat").value).replace(",", ".")),
    longitudine: Number(String(document.getElementById("luogo-lng").value).replace(",", ".")),
    foto_url: document.getElementById("luogo-foto").value.trim(),
    info_utili: document.getElementById("luogo-info").value.trim(),
    descrizione: document.getElementById("luogo-desc").value.trim(),
    visibile: document.getElementById("luogo-vis").checked
  };

  const res = await fetch("/api/admin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (data.ok) {
    alert(idVal ? "Luogo aggiornato!" : "Luogo aggiunto alla mappa!");
    pulisciFormLuogo();
    caricaAdmin();
  } else {
    alert(data.errore || "Errore salvataggio luogo.");
  }
}

async function toggleLuogo(id, visibile) {
  const res = await fetch("/api/admin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ azione: "toggle_luogo", id, visibile })
  });
  if ((await res.json()).ok) caricaAdmin();
}

async function eliminaLuogo(id) {
  if (!confirm("Vuoi eliminare questo luogo dalla mappa?")) return;
  const res = await fetch("/api/admin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ azione: "elimina_luogo", id })
  });
  if ((await res.json()).ok) {
    if (document.getElementById("luogo-id").value === String(id)) pulisciFormLuogo();
    caricaAdmin();
  }
}

async function salvaStatoRiservata(id, stato) {
  const textarea = document.getElementById(`edit-ris-${id}`);
  const contenuto = textarea ? textarea.value : "";
  const res = await fetch("/api/admin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ azione: "modera_post", id, stato, contenuto })
  });
  if ((await res.json()).ok) caricaAdmin();
}

async function moderaCommento(id, stato) {
  const textarea = document.getElementById(`edit-comm-${id}`);
  const contenuto = textarea ? textarea.value : "";
  const res = await fetch("/api/admin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ azione: "modera_commento", id, stato, contenuto })
  });
  if ((await res.json()).ok) caricaAdmin();
}

async function pubblicaNotizia() {
  const payload = {
    azione: "nuova_notizia",
    categoria: document.getElementById("not-cat").value,
    livello: document.getElementById("not-livello")?.value || "normale",
    titolo: document.getElementById("not-titolo").value,
    contenuto: document.getElementById("not-testo").value,
    commenti_abilitati: document.getElementById("not-comm").checked
  };
  const res = await fetch("/api/admin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if ((await res.json()).ok) {
    alert("Notizia pubblicata!");
    document.getElementById("not-titolo").value = "";
    document.getElementById("not-testo").value = "";
    caricaAdmin();
  }
}

async function toggleNotizia(id, visibile) {
  const res = await fetch("/api/admin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ azione: "toggle_notizia", id, visibile })
  });
  if ((await res.json()).ok) caricaAdmin();
}

async function cambiaLivelloNotizia(id, livello) {
  const res = await fetch("/api/admin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ azione: "cambia_livello_notizia", id, livello })
  });
  if ((await res.json()).ok) caricaAdmin();
}

async function eliminaNotizia(id) {
  if (!confirm("Vuoi eliminare definitivamente questa notizia?")) return;
  const res = await fetch("/api/admin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ azione: "elimina_notizia", id })
  });
  if ((await res.json()).ok) caricaAdmin();
}

async function cambiaStatoPost(id, stato) {
  const res = await fetch("/api/admin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ azione: "cambia_stato_post", id, stato })
  });
  if ((await res.json()).ok) caricaAdmin();
}

async function eliminaPost(id) {
  if (!confirm("Vuoi eliminare definitivamente questa segnalazione e l'eventuale foto allegata?")) return;
  const res = await fetch("/api/admin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ azione: "elimina_post", id })
  });
  if ((await res.json()).ok) caricaAdmin();
}

document.getElementById("local-login-form")?.addEventListener("submit", loginLocale);
document.getElementById("btn-logout-admin")?.addEventListener("click", logoutAdmin);
document.getElementById("btn-pubblica-notizia")?.addEventListener("click", pubblicaNotizia);
document.getElementById("btn-salva-luogo")?.addEventListener("click", salvaLuogo);
document.getElementById("btn-reset-luogo")?.addEventListener("click", pulisciFormLuogo);

document.getElementById("admin-panel")?.addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  const action = btn.dataset.action;
  const id = Number(btn.dataset.id);
  if (action === "salva-riservata") salvaStatoRiservata(id, btn.dataset.stato);
  else if (action === "elimina-post") eliminaPost(id);
  else if (action === "stato-post") cambiaStatoPost(id, btn.dataset.stato);
  else if (action === "modera-commento") moderaCommento(id, btn.dataset.stato);
  else if (action === "toggle-notizia") toggleNotizia(id, Number(btn.dataset.visibile));
  else if (action === "elimina-notizia") eliminaNotizia(id);
  else if (action === "modifica-luogo") popolaFormLuogo(id);
  else if (action === "toggle-luogo") toggleLuogo(id, Number(btn.dataset.visibile));
  else if (action === "elimina-luogo") eliminaLuogo(id);
});

document.getElementById("admin-panel")?.addEventListener("change", (e) => {
  const sel = e.target.closest("select.not-livello-select");
  if (!sel) return;
  cambiaLivelloNotizia(Number(sel.dataset.id), sel.value);
});

caricaAdmin();
