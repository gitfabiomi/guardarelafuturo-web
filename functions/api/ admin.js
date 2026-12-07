<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Moderazione – Parghelia Civica</title>
  <style>
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    body { margin: 0; background: #f4f6f9; color: #1f2937; padding: 16px; }
    main { max-width: 720px; margin: 0 auto; }
    .card { background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; padding: 14px; margin-bottom: 14px; }
    input, select, textarea { width: 100%; padding: 9px; margin-bottom: 10px; border: 1px solid #d1d5db; border-radius: 8px; }
    .btn { padding: 8px 12px; border: none; border-radius: 8px; font-weight: 600; cursor: pointer; color: #fff; background: #0f4c81; }
    .btn-ok { background: #16a34a; }
    .btn-no { background: #dc2626; }
    .btn-warn { background: #d97706; }
    .ai-note { background: #fef9c3; border: 1px solid #fde047; padding: 8px; border-radius: 6px; font-size: 0.85rem; margin-bottom: 8px; }
    .notizia-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
    .nascosta { opacity: 0.72; background: #f9fafb; }
    .tag { display: inline-block; font-size: 0.75rem; font-weight: 600; padding: 2px 8px; border-radius: 99px; margin-left: 6px; }
    .tag-vis { background: #dcfce7; color: #166534; }
    .tag-nas { background: #fee2e2; color: #991b1b; }
    .foto-anteprima { width: 100%; max-height: 280px; object-fit: cover; border-radius: 8px; margin: 8px 0 10px; border: 1px solid #e5e7eb; }
    .actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px; }
    .hidden { display: none; }
  </style>
</head>
<body>
  <main>
    <h1>Pannello Moderazione</h1>

    <div id="login-box" class="card">
      <p>Area riservata ai consiglieri autorizzati.</p>
      <a href="/api/auth" class="btn" style="display:inline-block; text-decoration:none;">Accedi con GitHub</a>
    </div>

    <div id="admin-panel" class="hidden">
      <p id="benvenuto" style="font-weight:600;"></p>

      <div class="card">
        <h2>Pubblica nuova Notizia</h2>
        <select id="not-cat">
          <option value="Comunicato">Comunicato</option>
          <option value="Consiglio Comunale">Consiglio Comunale</option>
          <option value="Servizi e Avvisi">Servizi e Avvisi</option>
        </select>
        <input type="text" id="not-titolo" placeholder="Titolo notizia" maxlength="150" />
        <textarea id="not-testo" rows="4" placeholder="Testo della notizia..." maxlength="5000"></textarea>
        <label style="display:flex; align-items:center; gap:8px; margin-bottom:10px; font-size:0.9rem;">
          <input type="checkbox" id="not-comm" checked style="width:auto; margin:0;" /> Abilita commenti dei cittadini
        </label>
        <button class="btn" onclick="pubblicaNotizia()">Pubblica Notizia</button>
      </div>

      <h2>Gestione Notizie</h2>
      <div id="lista-notizie-admin"></div>

      <h2>Post in attesa di approvazione</h2>
      <div id="coda-post"></div>

      <h2>Gestione Segnalazioni & Post pubblicati</h2>
      <div id="lista-post-gestiti"></div>

      <h2>Commenti in attesa di approvazione</h2>
      <div id="coda-commenti"></div>

      <h2>Segnalazioni riservate (solo per voi)</h2>
      <div id="coda-private"></div>
    </div>
  </main>

  <script>
    // Protezione anti-XSS: converte caratteri speciali HTML in testo sicuro
    function esc(str) {
      return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    }

    function renderFotoAdmin(fotoKey, titolo) {
      if (!fotoKey) return "";
      return `<img src="/api/foto/${encodeURIComponent(fotoKey)}" alt="Allegato: ${esc(titolo)}" class="foto-anteprima" loading="lazy" />`;
    }

    async function caricaAdmin() {
      const res = await fetch("/api/admin");
      if (res.status === 401) return;
      const data = await res.json();
      if (!data.ok) return;

      document.getElementById("login-box").classList.add("hidden");
      document.getElementById("admin-panel").classList.remove("hidden");
      document.getElementById("benvenuto").innerHTML = `Connesso come @${esc(data.admin)} · <a href="/">Torna al sito</a>`;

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
                  <div style="font-size:0.8rem; color:#6b7280; margin-top:4px;">${esc(dataStr)}</div>
                </div>
                <button class="btn ${vis ? "btn-warn" : "btn-ok"}" onclick="toggleNotizia(${id}, ${vis ? 0 : 1})">
                  ${vis ? "Nascondi" : "Ripubblica"}
                </button>
              </div>
            `;
          }).join("")
        : '<div class="card">Nessuna notizia presente.</div>';

      document.getElementById("coda-post").innerHTML = data.postInAttesa.length
        ? data.postInAttesa.map(p => {
            const id = Number(p.id);
            return `
              <div class="card">
                <div class="ai-note"><strong>Analisi AI:</strong> ${esc(p.esito_ai || "-")}</div>
                <strong>[${esc(p.categoria)}] ${esc(p.titolo)}</strong> ${p.solo_privato ? "<em>(Segnalazione privata)</em>" : ""}
                ${renderFotoAdmin(p.foto_key, p.titolo)}
                <textarea id="edit-post-${id}" rows="3" style="margin-top:8px;">${esc(p.contenuto)}</textarea>
                <button class="btn btn-ok" onclick="modera('modera_post', ${id}, 'approvato')">Approva</button>
                <button class="btn btn-no" onclick="modera('modera_post', ${id}, 'scartato')">Scarta</button>
              </div>
            `;
          }).join("")
        : '<div class="card">Nessun post in attesa.</div>';

      const postGestiti = data.postGestiti || [];
      document.getElementById("lista-post-gestiti").innerHTML = postGestiti.length
        ? postGestiti.map(p => {
            const id = Number(p.id);
            const vis = p.stato === "approvato";
            const dataStr = p.creato_il ? new Date(p.creato_il).toLocaleDateString("it-IT") : "";
            return `
              <div class="card ${vis ? "" : "nascosta"}">
                <div>
                  <strong>[${esc(p.categoria)}] ${esc(p.titolo)}</strong>
                  <span class="tag ${vis ? "tag-vis" : "tag-nas"}">${vis ? "Visibile" : "Nascosto"}</span>
                  <div style="font-size:0.8rem; color:#6b7280; margin-top:4px;">${esc(dataStr)}</div>
                </div>
                <p style="white-space:pre-line; margin:10px 0 0; font-size:0.92rem;">${esc(p.contenuto)}</p>
                ${renderFotoAdmin(p.foto_key, p.titolo)}
                <div class="actions">
                  <button class="btn ${vis ? "btn-warn" : "btn-ok"}" onclick="cambiaStatoPost(${id}, '${vis ? "nascosto" : "approvato"}')">
                    ${vis ? "Nascondi" : "Ripubblica"}
                  </button>
                  <button class="btn btn-no" onclick="eliminaPost(${id})">Elimina definitivamente</button>
                </div>
              </div>
            `;
          }).join("")
        : '<div class="card">Nessun post pubblicato o nascosto.</div>';

      document.getElementById("coda-commenti").innerHTML = data.commentiInAttesa.length
        ? data.commentiInAttesa.map(c => {
            const id = Number(c.id);
            return `
              <div class="card">
                <div class="ai-note"><strong>Analisi AI:</strong> ${esc(c.esito_ai || "-")}</div>
                <small>Su ${esc(c.target_tipo)} #${Number(c.target_id)}</small>
                <textarea id="edit-comm-${id}" rows="2" style="margin-top:6px;">${esc(c.contenuto)}</textarea>
                <button class="btn btn-ok" onclick="modera('modera_commento', ${id}, 'approvato')">Approva</button>
                <button class="btn btn-no" onclick="modera('modera_commento', ${id}, 'scartato')">Scarta</button>
              </div>
            `;
          }).join("")
        : '<div class="card">Nessun commento in attesa.</div>';

      document.getElementById("coda-private").innerHTML = data.segnalazioniPrivate.length
        ? data.segnalazioniPrivate.map(s => `
          <div class="card">
            <strong>[${esc(s.categoria)}] ${esc(s.titolo)}</strong>
            <p style="white-space:pre-line;">${esc(s.contenuto)}</p>
            ${renderFotoAdmin(s.foto_key, s.titolo)}
          </div>
        `).join("")
        : '<div class="card">Nessuna segnalazione privata.</div>';
    }

    async function pubblicaNotizia() {
      const payload = {
        azione: "nuova_notizia",
        categoria: document.getElementById("not-cat").value,
        titolo: document.getElementById("not-titolo").value,
        contenuto: document.getElementById("not-testo").value,
        commenti_abilitati: document.getElementById("not-comm").checked
      };
      const res = await fetch("/api/admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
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
      if (!confirm("Vuoi eliminare definitivamente questa segnalazione dal database?")) return;
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ azione: "elimina_post", id })
      });
      if ((await res.json()).ok) caricaAdmin();
    }

    async function modera(azione, id, stato) {
      const campo = azione === "modera_post" ? `edit-post-${id}` : `edit-comm-${id}`;
      const contenuto = document.getElementById(campo).value;
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ azione, id, stato, contenuto })
      });
      if ((await res.json()).ok) caricaAdmin();
    }

    caricaAdmin();
  </script>
</body>
</html>
