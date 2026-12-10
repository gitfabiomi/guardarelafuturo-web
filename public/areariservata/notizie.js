"use strict";
(() => {
  const el = (id) => document.getElementById(id);
  const esc = Area.esc;

  function render(d) {
    const notizie = d.notizie || [];
    el("lista-notizie").innerHTML = notizie.length
      ? notizie.map((n) => {
          const id = Number(n.id);
          const vis = Number(n.visibile) === 1;
          const dataStr = n.creato_il ? new Date(n.creato_il).toLocaleDateString("it-IT") : "";
          return `<div class="card notizia-row ${vis ? "" : "nascosta"}">
            <div>
              <strong>[${esc(n.categoria)}] ${esc(n.titolo)}</strong>
              <span class="tag ${vis ? "tag-vis" : "tag-nas"}">${vis ? "Visibile" : "Nascosta"}</span>
              <div class="meta-line">${esc(dataStr)}</div>
            </div>
            <button type="button" class="btn btn-sm ${vis ? "btn-warn" : "btn-ok"}" data-action="toggle-notizia" data-id="${id}" data-visibile="${vis ? 0 : 1}">${vis ? "Nascondi" : "Ripubblica"}</button>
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
  el("lista-notizie").addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-action='toggle-notizia']");
    if (!btn) return;
    btn.disabled = true;
    const visibile = Number(btn.dataset.visibile);
    const ok = await Area.azione({ azione: "toggle_notizia", id: Number(btn.dataset.id), visibile }, visibile ? "Notizia ripubblicata." : "Notizia nascosta.");
    if (!ok) btn.disabled = false;
  });

  Area.avvia({ sub: true, titolo: "Notizie" }, render);
})();
