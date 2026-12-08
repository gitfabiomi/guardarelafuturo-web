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
  document.getElementById("login-errore").textContent = "";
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

  const notizie = data.notizie || [];
  document.getElementById("lista-notizie-admin").innerHTML = notizie.length
    ? notizie.map(n => {
        const id = Number(n.id);
        const vis = Number(n.visibile) === 1;
        const dataStr = n.creato_il ? new Date(n.creato_il).toLocaleDateString("it-IT") : "";
        return `
          <div class="card notizia-row ${vis ? "" : "nascosta"}">
            <div>
              <strong>[${esc(n.categoria)}] ${esc(n.titolo)}</strong>
              <span class="tag ${vis ? "tag-vis" : "tag-nas"}">${vis ? "Visibile" : "Nascosta"}</span>
              <div class="meta-line">${esc(dataStr)}</div>
            </div>
            <button type="button" class="btn ${vis ? "btn-warn" : "btn-ok"}" data-action="toggle-notizia" data-id="${id}" data-visibile="${vis ? 0 : 1}">
              ${vis ? "Nascondi" : "Ripubblica"}
            </button>
          </div>
        `;
      }).join("")
    : '<div class="card">Nessuna notizia presente.</div>';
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
});

caricaAdmin();
