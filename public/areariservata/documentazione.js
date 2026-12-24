"use strict";
(() => {
  const el = (id) => document.getElementById(id);
  const esc = Area.esc;
  let cache = [];
  let pagina = 1;
  let totalPages = 1;
  let searchTimer = null;

  function aggiornaCategorie(categorie) {
    const filtro = el("kb-filtro-cat");
    const datalist = el("kb-cat-list");
    const attuale = filtro.value || "tutte";
    filtro.innerHTML = '<option value="tutte">Tutte le categorie</option>' +
      categorie.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
    if (categorie.includes(attuale)) filtro.value = attuale;
    datalist.innerHTML = categorie.map((c) => `<option value="${esc(c)}"></option>`).join("");
  }

  function render(totale) {
    el("kb-conta").textContent = `(${totale} chunk · pag. ${pagina}/${totalPages})`;
    const pagBox = el("kb-paginazione");
    if (totalPages > 1) {
      pagBox.classList.remove("hidden");
      el("kb-pag-info").textContent = `Pagina ${pagina} di ${totalPages}`;
      el("btn-kb-prev").disabled = pagina <= 1;
      el("btn-kb-next").disabled = pagina >= totalPages;
    } else {
      pagBox.classList.add("hidden");
    }

    if (!cache.length) {
      el("lista-kb").innerHTML = '<div class="card vuoto">Nessun chunk trovato per i filtri selezionati.</div>';
      return;
    }

    el("lista-kb").innerHTML = cache.map((c) => {
      const id = Number(c.id);
      const vis = Number(c.visibile) === 1;
      const anteprima = String(c.contenuto || "").slice(0, 260) + (String(c.contenuto || "").length > 260 ? "…" : "");
      return `<div class="card ${vis ? "" : "nascosta"}">
        <div>
          <strong>[${esc(c.categoria || "Doc")}] ${esc(c.titolo)}</strong>
          <span class="tag ${vis ? "tag-vis" : "tag-nas"}">${vis ? "Visibile" : "Nascosto"}</span>
          <div class="meta-line">ID #${id} · <code>${esc(c.doc_slug)}</code>${c.aggiornato_il ? ` · Aggiornato: ${esc(Area.formatData(c.aggiornato_il))}` : ""}</div>
        </div>
        ${c.fonte ? `<div class="meta-line"><strong>Fonte:</strong> ${esc(c.fonte)}${c.url_fonte ? ` · <a href="${esc(c.url_fonte)}" target="_blank" rel="noopener noreferrer">Apri link ↗</a>` : ""}</div>` : (c.url_fonte ? `<div class="meta-line"><a href="${esc(c.url_fonte)}" target="_blank" rel="noopener noreferrer">Apri link fonte ↗</a></div>` : "")}
        ${c.parole_chiave ? `<div class="meta-line"><strong>Parole chiave:</strong> ${esc(c.parole_chiave)}</div>` : ""}
        <div class="testo-pre">${esc(anteprima)}</div>
        <div class="actions">
          <button type="button" class="btn btn-sm" data-action="modifica-kb" data-id="${id}">Modifica</button>
          <button type="button" class="btn btn-sm ${vis ? "btn-warn" : "btn-ok"}" data-action="toggle-kb" data-id="${id}" data-visibile="${vis ? 0 : 1}">${vis ? "Nascondi" : "Ripubblica"}</button>
          <button type="button" class="btn btn-sm btn-no" data-action="elimina-kb" data-id="${id}">Elimina</button>
        </div>
      </div>`;
    }).join("");
  }

  async function caricaKb(nuovaPagina = pagina) {
    pagina = Math.max(1, nuovaPagina);
    const params = new URLSearchParams({
      page: String(pagina),
      limit: "20"
    });
    const q = el("kb-cerca").value.trim();
    const cat = el("kb-filtro-cat").value;
    const vis = el("kb-filtro-vis").value;
    if (q) params.set("q", q);
    if (cat && cat !== "tutte") params.set("categoria", cat);
    if (vis === "0" || vis === "1") params.set("visibile", vis);

    try {
      const res = await fetch(`/api/admin/kb?${params.toString()}`, { cache: "no-store" });
      if (res.status === 401) {
        location.replace("/areariservata/");
        return;
      }
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        Area.toast(data?.errore || "Errore caricamento documentazione.", true);
        return;
      }
      cache = Array.isArray(data.chunks) ? data.chunks : [];
      pagina = Number(data.page || 1);
      totalPages = Number(data.totalPages || 1);
      aggiornaCategorie(Array.isArray(data.categorie) ? data.categorie : []);
      render(Number(data.totale || 0));
    } catch {
      Area.toast("Errore di rete durante il caricamento.", true);
    }
  }

  function pulisciForm() {
    el("kb-id").value = "";
    ["kb-slug", "kb-cat", "kb-titolo", "kb-fonte", "kb-url", "kb-keywords", "kb-contenuto"].forEach((id) => {
      el(id).value = "";
    });
    el("kb-vis").checked = true;
    el("kb-form-titolo").textContent = "Nuovo chunk";
  }

  function popolaForm(id) {
    const c = cache.find((x) => Number(x.id) === Number(id));
    if (!c) return;
    el("kb-id").value = String(c.id);
    el("kb-slug").value = c.doc_slug || "";
    el("kb-cat").value = c.categoria || "";
    el("kb-titolo").value = c.titolo || "";
    el("kb-fonte").value = c.fonte || "";
    el("kb-url").value = c.url_fonte || "";
    el("kb-keywords").value = c.parole_chiave || "";
    el("kb-contenuto").value = c.contenuto || "";
    el("kb-vis").checked = Number(c.visibile) !== 0;
    el("kb-form-titolo").textContent = `Modifica chunk #${c.id}`;
    el("kb-titolo").scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function salva() {
    const idVal = el("kb-id").value.trim();
    const docSlug = el("kb-slug").value.trim();
    const categoria = el("kb-cat").value.trim();
    const titolo = el("kb-titolo").value.trim();
    const contenuto = el("kb-contenuto").value.trim();
    if (!docSlug || !categoria || !titolo || !contenuto) {
      Area.toast("Compila doc_slug, categoria, titolo e contenuto.", true);
      return;
    }

    const btn = el("btn-salva-kb");
    btn.disabled = true;
    const ok = await Area.azione({
      azione: idVal ? "modifica_kb_chunk" : "nuovo_kb_chunk",
      id: idVal ? Number(idVal) : undefined,
      doc_slug: docSlug,
      categoria,
      titolo,
      fonte: el("kb-fonte").value.trim(),
      url_fonte: el("kb-url").value.trim(),
      parole_chiave: el("kb-keywords").value.trim(),
      contenuto,
      visibile: el("kb-vis").checked
    }, idVal ? "Chunk aggiornato." : "Chunk aggiunto alla Knowledge Base.");
    btn.disabled = false;
    if (ok) pulisciForm();
  }

  el("btn-salva-kb").addEventListener("click", salva);
  el("btn-reset-kb").addEventListener("click", pulisciForm);
  el("kb-cerca").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => caricaKb(1), 250);
  });
  el("kb-filtro-cat").addEventListener("change", () => caricaKb(1));
  el("kb-filtro-vis").addEventListener("change", () => caricaKb(1));
  el("btn-kb-prev").addEventListener("click", () => {
    if (pagina > 1) caricaKb(pagina - 1);
  });
  el("btn-kb-next").addEventListener("click", () => {
    if (pagina < totalPages) caricaKb(pagina + 1);
  });

  el("lista-kb").addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const id = Number(btn.dataset.id);
    const azione = btn.dataset.action;

    if (azione === "modifica-kb") {
      popolaForm(id);
      return;
    }
    if (azione === "toggle-kb") {
      btn.disabled = true;
      const visibile = Number(btn.dataset.visibile);
      const ok = await Area.azione(
        { azione: "toggle_kb_chunk", id, visibile },
        visibile ? "Chunk reso visibile in chat." : "Chunk nascosto dalla chat."
      );
      if (!ok) btn.disabled = false;
    } else if (azione === "elimina-kb") {
      if (!confirm("Vuoi eliminare definitivamente questo chunk dalla Knowledge Base?")) return;
      btn.disabled = true;
      const ok = await Area.azione({ azione: "elimina_kb_chunk", id }, "Chunk eliminato.");
      if (ok && el("kb-id").value === String(id)) pulisciForm();
      if (!ok) btn.disabled = false;
    }
  });

  Area.avvia({ sub: true, titolo: "Documentazione AI" }, () => caricaKb(pagina));
})();
