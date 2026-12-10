"use strict";
(() => {
  const el = (id) => document.getElementById(id);
  const esc = Area.esc;
  let cache = [];

  function render() {
    const q = el("luoghi-cerca").value.trim().toLowerCase();
    const filtrati = q
      ? cache.filter((l) => `${l.titolo || ""} ${l.categoria || ""}`.toLowerCase().includes(q))
      : cache;
    el("luoghi-conta").textContent = `(${filtrati.length}${q ? ` di ${cache.length}` : ""})`;

    if (!filtrati.length) {
      el("lista-luoghi").innerHTML = `<div class="card vuoto">${cache.length ? "Nessun luogo corrisponde alla ricerca." : "Nessun luogo inserito per la mappa."}</div>`;
      return;
    }
    el("lista-luoghi").innerHTML = filtrati.map((l) => {
      const id = Number(l.id);
      const vis = Number(l.visibile) === 1;
      const lat = Number(l.latitudine);
      const lng = Number(l.longitudine);
      const coords = Number.isFinite(lat) && Number.isFinite(lng) ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : "Coordinate non valide";
      return `<div class="card ${vis ? "" : "nascosta"}">
        <div>
          <strong>[${esc(l.categoria || "Luogo")}] ${esc(l.titolo)}</strong>
          <span class="tag ${vis ? "tag-vis" : "tag-nas"}">${vis ? "Visibile" : "Nascosto"}</span>
          <div class="meta-line">Coordinate: ${esc(coords)} · ID #${id}</div>
        </div>
        <div class="testo-pre">${esc(l.descrizione)}</div>
        ${l.info_utili ? `<div class="meta-line"><strong>Info utili:</strong> ${esc(l.info_utili)}</div>` : ""}
        ${l.foto_url ? `<div class="meta-line"><strong>Foto:</strong> ${esc(l.foto_url)}</div>` : ""}
        <div class="actions">
          <button type="button" class="btn btn-sm" data-action="modifica-luogo" data-id="${id}">Modifica</button>
          <button type="button" class="btn btn-sm ${vis ? "btn-warn" : "btn-ok"}" data-action="toggle-luogo" data-id="${id}" data-visibile="${vis ? 0 : 1}">${vis ? "Nascondi" : "Mostra sulla mappa"}</button>
          <button type="button" class="btn btn-sm btn-no" data-action="elimina-luogo" data-id="${id}">Elimina</button>
        </div>
      </div>`;
    }).join("");
  }

  function pulisciForm() {
    el("luogo-id").value = "";
    el("luogo-cat").value = "Spiagge";
    ["luogo-titolo", "luogo-lat", "luogo-lng", "luogo-foto", "luogo-info", "luogo-desc"].forEach((id) => { el(id).value = ""; });
    el("luogo-vis").checked = true;
    el("luogo-form-titolo").textContent = "Nuovo luogo";
  }

  function popolaForm(id) {
    const l = cache.find((x) => Number(x.id) === Number(id));
    if (!l) return;
    el("luogo-id").value = String(l.id);
    el("luogo-cat").value = l.categoria || "Servizi";
    el("luogo-titolo").value = l.titolo || "";
    el("luogo-lat").value = l.latitudine ?? "";
    el("luogo-lng").value = l.longitudine ?? "";
    el("luogo-foto").value = l.foto_url || "";
    el("luogo-info").value = l.info_utili || "";
    el("luogo-desc").value = l.descrizione || "";
    el("luogo-vis").checked = Number(l.visibile) !== 0;
    el("luogo-form-titolo").textContent = `Modifica luogo #${l.id}`;
    el("luogo-titolo").scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function salva() {
    const idVal = el("luogo-id").value.trim();
    const lat = Number(String(el("luogo-lat").value).replace(",", "."));
    const lng = Number(String(el("luogo-lng").value).replace(",", "."));
    const titolo = el("luogo-titolo").value.trim();
    const descrizione = el("luogo-desc").value.trim();
    if (!titolo || !descrizione) { Area.toast("Nome e descrizione sono obbligatori.", true); return; }
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || el("luogo-lat").value.trim() === "" || el("luogo-lng").value.trim() === "") {
      Area.toast("Coordinate non valide.", true);
      return;
    }
    const btn = el("btn-salva-luogo");
    btn.disabled = true;
    const ok = await Area.azione({
      azione: idVal ? "modifica_luogo" : "nuovo_luogo",
      id: idVal ? Number(idVal) : undefined,
      categoria: el("luogo-cat").value,
      titolo,
      latitudine: lat,
      longitudine: lng,
      foto_url: el("luogo-foto").value.trim(),
      info_utili: el("luogo-info").value.trim(),
      descrizione,
      visibile: el("luogo-vis").checked
    }, idVal ? "Luogo aggiornato." : "Luogo aggiunto alla mappa.");
    btn.disabled = false;
    if (ok) pulisciForm();
  }

  el("btn-salva-luogo").addEventListener("click", salva);
  el("btn-reset-luogo").addEventListener("click", pulisciForm);
  el("luoghi-cerca").addEventListener("input", render);

  el("lista-luoghi").addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const id = Number(btn.dataset.id);
    const azione = btn.dataset.action;
    if (azione === "modifica-luogo") { popolaForm(id); return; }
    if (azione === "toggle-luogo") {
      btn.disabled = true;
      const visibile = Number(btn.dataset.visibile);
      const ok = await Area.azione({ azione: "toggle_luogo", id, visibile }, visibile ? "Luogo visibile sulla mappa." : "Luogo nascosto.");
      if (!ok) btn.disabled = false;
    } else if (azione === "elimina-luogo") {
      if (!confirm("Vuoi eliminare questo luogo dalla mappa?")) return;
      btn.disabled = true;
      const ok = await Area.azione({ azione: "elimina_luogo", id }, "Luogo eliminato.");
      if (ok && el("luogo-id").value === String(id)) pulisciForm();
      if (!ok) btn.disabled = false;
    }
  });

  Area.avvia({ sub: true, titolo: "Luoghi" }, (d) => {
    cache = Array.isArray(d.luoghi) ? d.luoghi : [];
    render();
  });
})();
