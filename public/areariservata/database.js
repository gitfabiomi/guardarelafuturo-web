"use strict";
(() => {
  const el = (id) => document.getElementById(id);
  const esc = Area.esc;
  let cache = [];
  let pagina = 1;
  let totalPages = 1;
  let searchTimer = null;

  function isDriveUrlValido(rawUrl) {
    const val = String(rawUrl || "").trim();
    if (!val) return false;
    try {
      const parsed = new URL(val);
      return parsed.protocol === "https:" && parsed.hostname === "drive.google.com";
    } catch {
      return false;
    }
  }

  function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (!Number.isFinite(n) || n <= 0) return "—";
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function iconaFile(mimeType, name) {
    const m = String(mimeType || "").toLowerCase();
    const ext = String(name || "").toLowerCase();
    if (m.includes("pdf") || ext.endsWith(".pdf")) return "📕";
    if (m.includes("spreadsheet") || m.includes("excel") || ext.endsWith(".xlsx") || ext.endsWith(".csv")) return "📊";
    if (m.includes("word") || m.includes("document") || ext.endsWith(".docx") || ext.endsWith(".doc")) return "📝";
    if (m.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(ext)) return "🖼️";
    if (ext.endsWith(".md") || ext.endsWith(".txt")) return "📄";
    return "📁";
  }

  function tipoFileBreve(mimeType, name) {
    const m = String(mimeType || "").toLowerCase();
    const ext = String(name || "").toLowerCase();
    if (m.includes("pdf") || ext.endsWith(".pdf")) return "PDF";
    if (ext.endsWith(".json") || m.includes("json")) return "JSON";
    if (m.includes("spreadsheet") || m.includes("excel") || ext.endsWith(".xlsx") || ext.endsWith(".csv")) return "FOGLIO";
    if (m.includes("word") || m.includes("document") || ext.endsWith(".docx") || ext.endsWith(".doc")) return "DOC";
    if (m.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(ext)) return "IMG";
    if (ext.endsWith(".md") || ext.endsWith(".txt")) return "TESTO";
    return "FILE";
  }

  function estraiAnno(f) {
    const testo = `${f.folder || ""} ${f.name || ""} ${f.mod_time || ""}`;
    const m = testo.match(/\b(20[12]\d)\b/);
    return m ? m[1] : "";
  }

  function aggiornaCartelle(folders) {
    const sel = el("drive-filtro-folder");
    const attuale = sel.value || "tutte";
    sel.innerHTML = '<option value="tutte">Tutte le cartelle</option>' +
      folders.map((f) => `<option value="${esc(f)}">${esc(f)}</option>`).join("");
    if (folders.includes(attuale)) sel.value = attuale;
  }

  function render(totale, ultimoAggiornamento) {
    el("drive-conta").textContent = `(${totale} file · pag. ${pagina}/${totalPages})`;
    el("drive-aggiornamento").textContent = ultimoAggiornamento
      ? `Ultimo aggiornamento indice: ${Area.formatData(ultimoAggiornamento)}`
      : "Indice non ancora sincronizzato (esegui sync_drive_to_d1.py).";

    const pagBox = el("drive-paginazione");
    if (totalPages > 1) {
      pagBox.classList.remove("hidden");
      el("drive-pag-info").textContent = `Pagina ${pagina} di ${totalPages}`;
      el("btn-drive-prev").disabled = pagina <= 1;
      el("btn-drive-next").disabled = pagina >= totalPages;
    } else {
      pagBox.classList.add("hidden");
    }

    if (!cache.length) {
      el("lista-drive").innerHTML = '<div class="vuoto">Nessun file trovato nell\'indice.</div>';
      return;
    }

    el("lista-drive").innerHTML = cache.map((f) => {
      const linkValido = isDriveUrlValido(f.drive_url);
      const ico = iconaFile(f.mime_type, f.name);
      const tipo = tipoFileBreve(f.mime_type, f.name);
      const anno = estraiAnno(f);
      const dataMod = f.mod_time ? Area.formatData(f.mod_time) : "—";
      return `<div class="ev drive-row">
        <span class="ev-ico" aria-hidden="true">${ico}</span>
        <div class="ev-txt">
          <strong>${esc(f.name)}</strong>
          <div class="drive-badges">
            <span class="drive-badge drive-badge-tipo">${esc(tipo)}</span>
            ${anno ? `<span class="drive-badge">${esc(anno)}</span>` : ""}
            <span class="drive-badge">${esc(formatBytes(f.size))}</span>
            <span class="drive-badge">${esc(dataMod)}</span>
            ${f.folder ? `<span class="drive-badge drive-badge-folder">${esc(f.folder)}</span>` : ""}
          </div>
        </div>
        ${linkValido ? `<a class="btn btn-sm drive-open-btn" href="${esc(f.drive_url)}" target="_blank" rel="noopener noreferrer">Apri su Drive ↗</a>` : ""}
      </div>`;
    }).join("");
  }

  async function caricaDrive(nuovaPagina = pagina) {
    pagina = Math.max(1, nuovaPagina);
    const params = new URLSearchParams({
      page: String(pagina),
      limit: "50",
      includeJson: el("drive-mostra-json")?.checked ? "1" : "0"
    });
    const q = el("drive-cerca").value.trim();
    const folder = el("drive-filtro-folder").value;
    if (q) params.set("q", q);
    if (folder && folder !== "tutte") params.set("folder", folder);

    try {
      const res = await fetch(`/api/admin/drive?${params.toString()}`, { cache: "no-store" });
      if (res.status === 401) {
        location.replace("/areariservata/");
        return;
      }
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        Area.toast(data?.errore || "Errore caricamento archivio Drive.", true);
        return;
      }
      cache = Array.isArray(data.files) ? data.files : [];
      pagina = Number(data.page || 1);
      totalPages = Number(data.totalPages || 1);
      aggiornaCartelle(Array.isArray(data.folders) ? data.folders : []);
      render(Number(data.totale || 0), data.ultimoAggiornamento || null);
    } catch {
      Area.toast("Errore di rete durante il caricamento.", true);
    }
  }

  el("drive-cerca").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => caricaDrive(1), 250);
  });
  el("drive-filtro-folder").addEventListener("change", () => caricaDrive(1));
  el("drive-mostra-json")?.addEventListener("change", () => caricaDrive(1));
  el("btn-drive-prev").addEventListener("click", () => {
    if (pagina > 1) caricaDrive(pagina - 1);
  });
  el("btn-drive-next").addEventListener("click", () => {
    if (pagina < totalPages) caricaDrive(pagina + 1);
  });

  Area.avvia({ sub: true, titolo: "Database Drive" }, () => caricaDrive(pagina));
})();
