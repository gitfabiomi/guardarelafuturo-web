"use strict";
(() => {
  const el = (id) => document.getElementById(id);
  const esc = Area.esc;
  let tab = "nuove";
  let primoRender = true;

  function fotoHtml(key, titolo) {
    if (!key) return "";
    const url = `/api/foto/${encodeURIComponent(key)}`;
    return `<img src="${url}" alt="Allegato: ${esc(titolo)}" class="foto-anteprima" loading="lazy" />` +
      `<div><a href="${url}" target="_blank" rel="noopener noreferrer" class="foto-link">Apri foto originale in nuova scheda ↗</a></div>`;
  }

  function badgeClassificazioneHtml(s) {
    const ufficio = s.ufficio_competente || "Altro";
    const urgenza = String(s.urgenza || "media").toLowerCase();
    const urgCls = urgenza === "alta" ? "tag-breaking" : urgenza === "bassa" ? "tag-normale" : "tag-warning";
    const urgLbl = urgenza === "alta" ? "Urgenza alta" : urgenza === "bassa" ? "Urgenza bassa" : "Urgenza media";
    return `<span class="tag">${esc(ufficio)}</span> <span class="tag ${urgCls}">${esc(urgLbl)}</span>`;
  }

  function tabDaHash(rise, commenti) {
    const h = location.hash.slice(1);
    if (h === "commenti" || h.startsWith("c-")) return "commenti";
    if (h === "archivio") return "archivio";
    if (h.startsWith("r-")) {
      const id = Number(h.slice(2));
      const s = rise.find((x) => Number(x.id) === id);
      if (s && (s.stato || "in_attesa") !== "in_attesa") return "archivio";
    }
    return "nuove";
  }

  function cardNuova(s) {
    const id = Number(s.id);
    const bloccato = Area.isBloccatoAi(s.esito_ai);
    const badge = bloccato ? '<span class="tag tag-ai">Bloccata da AI</span>' : '<span class="tag tag-nuova">Da esaminare</span>';
    return `<div class="card" id="r-${id}">
      <div class="ai-note ${bloccato ? "ai-note-bloccato" : ""}"><strong>Analisi AI:</strong> ${esc(s.esito_ai || "Non disponibile")}</div>
      <div><strong>[${esc(s.categoria || "Segnalazione")}] ${esc(s.titolo)}</strong> ${badge} ${badgeClassificazioneHtml(s)}</div>
      <div class="meta-line">Ricevuta il ${esc(Area.formatData(s.creato_il))} · ID #${id}</div>
      <textarea id="edit-ris-${id}" rows="3" style="margin-top:10px;">${esc(s.contenuto)}</textarea>
      ${fotoHtml(s.foto_key, s.titolo)}
      <div class="actions">
        <button type="button" class="btn btn-ok" data-action="salva-riservata" data-id="${id}" data-stato="esaminata">${bloccato ? "Recupera ed esamina" : "Segna come esaminata"}</button>
        <button type="button" class="btn btn-warn" data-action="salva-riservata" data-id="${id}" data-stato="archiviata">Archivia</button>
        <button type="button" class="btn btn-no" data-action="elimina-post" data-id="${id}">Elimina definitivamente</button>
      </div>
    </div>`;
  }

  function cardArchivio(s) {
    const id = Number(s.id);
    return `<div class="card nascosta" id="r-${id}">
      <div><strong>[${esc(s.categoria || "Segnalazione")}] ${esc(s.titolo)}</strong> <span class="tag tag-nas">${esc(s.stato || "archiviata")}</span> ${badgeClassificazioneHtml(s)}</div>
      <div class="meta-line">Ricevuta il ${esc(Area.formatData(s.creato_il))} · ID #${id}</div>
      <div class="testo-pre">${esc(s.contenuto)}</div>
      ${fotoHtml(s.foto_key, s.titolo)}
      <div class="actions">
        <button type="button" class="btn btn-sec" data-action="stato-post" data-id="${id}" data-stato="in_attesa">Rimetti da esaminare</button>
        <button type="button" class="btn btn-no" data-action="elimina-post" data-id="${id}">Elimina definitivamente</button>
      </div>
    </div>`;
  }

  function cardCommento(c) {
    const id = Number(c.id);
    const bloccato = Area.isBloccatoAi(c.esito_ai);
    return `<div class="card" id="c-${id}">
      <div class="ai-note ${bloccato ? "ai-note-bloccato" : ""}"><strong>Analisi AI:</strong> ${esc(c.esito_ai || "Non disponibile")}</div>
      <div class="meta-line">Su ${esc(c.target_tipo)} #${Number(c.target_id)} · Ricevuto il ${esc(Area.formatData(c.creato_il))} · ID #${id}</div>
      <textarea id="edit-comm-${id}" rows="2" style="margin-top:8px;">${esc(c.contenuto)}</textarea>
      <div class="actions">
        <button type="button" class="btn btn-ok" data-action="modera-commento" data-id="${id}" data-stato="approvato">Approva</button>
        <button type="button" class="btn btn-no" data-action="modera-commento" data-id="${id}" data-stato="scartato">Scarta</button>
      </div>
    </div>`;
  }

  function render(d) {
    const rise = Area.raccogliRiservate(d);
    const nuove = rise.filter((s) => (s.stato || "in_attesa") === "in_attesa");
    const archivio = rise.filter((s) => (s.stato || "in_attesa") !== "in_attesa");
    const commenti = d.commentiInAttesa || [];

    if (primoRender) tab = tabDaHash(rise, commenti);

    const defTab = [
      ["nuove", "Da esaminare", nuove.length, nuove.length > 0],
      ["commenti", "Commenti", commenti.length, commenti.length > 0],
      ["archivio", "Archivio", archivio.length, false]
    ];
    el("tabs").innerHTML = defTab.map(([k, nome, n, allerta]) =>
      `<button type="button" role="tab" class="tab ${allerta ? "tab-alert" : ""}" data-tab="${k}" aria-selected="${tab === k}">${nome}<span class="tab-n">${n}</span></button>`
    ).join("");

    let html = "";
    if (tab === "nuove") html = nuove.length ? nuove.map(cardNuova).join("") : '<div class="card vuoto">Nessuna nuova segnalazione riservata da esaminare.</div>';
    else if (tab === "commenti") html = commenti.length ? commenti.map(cardCommento).join("") : '<div class="card vuoto">Nessun commento in attesa di moderazione.</div>';
    else html = archivio.length ? archivio.map(cardArchivio).join("") : '<div class="card vuoto">Nessuna segnalazione esaminata o archiviata.</div>';
    el("contenuto").innerHTML = html;

    if (primoRender) {
      primoRender = false;
      const h = location.hash.slice(1);
      const bersaglio = /^[rc]-\d+$/.test(h) ? el(h) : null;
      if (bersaglio) {
        bersaglio.classList.add("evidenzia");
        bersaglio.scrollIntoView({ block: "center" });
      }
      Area.segnaVisto();
    }
  }

  el("tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-tab]");
    if (!b) return;
    tab = b.dataset.tab;
    if (Area.dati()) render(Area.dati());
  });

  el("contenuto").addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const id = Number(btn.dataset.id);
    const stato = btn.dataset.stato;
    const azione = btn.dataset.action;
    btn.disabled = true;
    let ok = false;

    if (azione === "salva-riservata") {
      const contenuto = el(`edit-ris-${id}`)?.value ?? "";
      ok = await Area.azione({ azione: "modera_post", id, stato, contenuto }, stato === "archiviata" ? "Segnalazione archiviata." : "Segnalazione esaminata.");
    } else if (azione === "stato-post") {
      ok = await Area.azione({ azione: "cambia_stato_post", id, stato }, "Segnalazione rimessa da esaminare.");
    } else if (azione === "elimina-post") {
      if (!confirm("Vuoi eliminare definitivamente questa segnalazione e l'eventuale foto allegata?")) { btn.disabled = false; return; }
      ok = await Area.azione({ azione: "elimina_post", id }, "Segnalazione eliminata.");
    } else if (azione === "modera-commento") {
      const contenuto = el(`edit-comm-${id}`)?.value ?? "";
      ok = await Area.azione({ azione: "modera_commento", id, stato, contenuto }, stato === "approvato" ? "Commento approvato." : "Commento scartato.");
    }
    if (!ok) btn.disabled = false;
  });

  Area.avvia({ sub: true, titolo: "Segnalazioni" }, render);
})();
