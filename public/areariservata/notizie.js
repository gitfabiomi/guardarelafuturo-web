"use strict";
(() => {
  const el = (id) => document.getElementById(id);
  const esc = Area.esc;

  const LIVELLI = {
    breaking: { label: "🔴 Breaking", cls: "tag-breaking" },
    warning: { label: "🟡 Warning", cls: "tag-warning" },
    normale: { label: "🟢 Normale", cls: "tag-normale" }
  };

  function render(d) {
    const notizie = d.notizie || [];
    el("lista-notizie").innerHTML = notizie.length
      ? notizie.map((n) => {
          const id = Number(n.id);
          const vis = Number(n.visibile) === 1;
          const liv = LIVELLI[n.livello] ? n.livello : "normale";
          const livInfo = LIVELLI[liv];
          const dataStr = n.creato_il ? new Date(n.creato_il).toLocaleDateString("it-IT") : "";
          return `<div class="card notizia-row ${vis ? "" : "nascosta"}">
            <div>
              <strong>[${esc(n.categoria)}] ${esc(n.titolo)}</strong>
              <span class="tag ${livInfo.cls}">${livInfo.label}</span>
              <span class="tag ${vis ? "tag-vis" : "tag-nas"}">${vis ? "Visibile" : "Nascosta"}</span>
              <div class="meta-line">${esc(dataStr)}</div>
            </div>
            <div class="actions" style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
              <select class="not-livello-select" data-id="${id}" aria-label="Cambia tipo notizia" style="width:auto; min-width:140px; margin:0; padding:6px 8px;">
                <option value="normale" ${liv === "normale" ? "selected" : ""}>🟢 Normale</option>
                <option value="warning" ${liv === "warning" ? "selected" : ""}>🟡 Warning</option>
                <option value="breaking" ${liv === "breaking" ? "selected" : ""}>🔴 Breaking</option>
              </select>
              <button type="button" class="btn btn-sm ${vis ? "btn-warn" : "btn-ok"}" data-action="toggle-notizia" data-id="${id}" data-visibile="${vis ? 0 : 1}">${vis ? "Nascondi" : "Ripubblica"}</button>
              <button type="button" class="btn btn-sm btn-no" data-action="elimina-notizia" data-id="${id}">Elimina</button>
            </div>
          </div>`;
        }).join("")
      : '<div class="card vuoto">Nessuna notizia presente.</div>';
  }

  async function pubblica() {
    const titolo = el("not-titolo").value.trim();
    const contenuto = el("not-testo").value.trim();
    if (!titolo || !contenuto) {
      Area.toast("Titolo e testo sono obbligatori.", true);
      return;
    }
    const btn = el("btn-pubblica-notizia");
    btn.disabled = true;
    const ok = await Area.azione({
      azione: "nuova_notizia",
      categoria: el("not-cat").value,
      livello: el("not-livello")?.value || "normale",
      titolo,
      contenuto,
      commenti_abilitati: el("not-comm").checked
    }, "Notizia pubblicata!");
    btn.disabled = false;
    if (ok) {
      el("not-titolo").value = "";
      el("not-testo").value = "";
    }
  }

  el("btn-pubblica-notizia").addEventListener("click", pubblica);
  el("lista-notizie").addEventListener("change", async (e) => {
    const sel = e.target.closest("select.not-livello-select");
    if (!sel) return;
    sel.disabled = true;
    const ok = await Area.azione({
      azione: "cambia_livello_notizia",
      id: Number(sel.dataset.id),
      livello: sel.value
    }, "Tipo notizia aggiornato.");
    if (!ok) sel.disabled = false;
  });
  el("lista-notizie").addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === "toggle-notizia") {
      btn.disabled = true;
      const visibile = Number(btn.dataset.visibile);
      const ok = await Area.azione({ azione: "toggle_notizia", id: Number(btn.dataset.id), visibile }, visibile ? "Notizia ripubblicata." : "Notizia nascosta.");
      if (!ok) btn.disabled = false;
    } else if (action === "elimina-notizia") {
      if (!confirm("Vuoi eliminare definitivamente questa notizia?")) return;
      btn.disabled = true;
      const ok = await Area.azione({ azione: "elimina_notizia", id: Number(btn.dataset.id) }, "Notizia eliminata.");
      if (!ok) btn.disabled = false;
    }
  });

  Area.avvia({ sub: true, titolo: "Notizie" }, render);
})();
