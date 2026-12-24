"use strict";
(() => {
  const el = (id) => document.getElementById(id);
  const esc = Area.esc;
  let cache = [];
  let pagina = 1;
  let totalPages = 1;
  let macroAttiva = "tutte";
  let searchTimer = null;
  let folderTimer = null;

  const MACRO_LABELS = {
    tutte: "Tutte",
    delibere_cc: "Delibere Consiglio",
    delibere_gc: "Delibere Giunta",
    determine: "Determine",
    pec: "PEC/Legalmail",
    fascicoli: "Fascicoli/Altro",
    kb_servizio: "KB/Servizio"
  };

  function formatDateInput(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function applicaPresetData(preset) {
    const dalEl = el("drive-data-dal");
    const alEl = el("drive-data-al");
    if (!preset) {
      dalEl.value = "";
      alEl.value = "";
      return;
    }
    const oggi = new Date();
    const inizio = new Date(oggi);
    if (preset === "24h") inizio.setDate(oggi.getDate() - 1);
    else if (preset === "48h") inizio.setDate(oggi.getDate() - 2);
    else if (preset === "7d") inizio.setDate(oggi.getDate() - 7);
    else if (preset === "1m") inizio.setDate(oggi.getDate() - 30);
    else if (preset === "6m") inizio.setDate(oggi.getDate() - 180);
    else if (preset === "1y") inizio.setDate(oggi.getDate() - 365);
    dalEl.value = formatDateInput(inizio);
    alEl.value = formatDateInput(oggi);
  }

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
    const testo = `${f.data_rif || ""} ${f.folder || ""} ${f.name || ""} ${f.mod_time || ""}`;
    const m = testo.match(/\b(20[12]\d)\b/);
    return m ? m[1] : "";
  }

  function estraiLabelPecFolder(folderPath) {
    const leaf = String(folderPath || "").split("/").filter(Boolean).pop() || "";
    const senzaHash = leaf.replace(/_[0-9a-f]{6}$/i, "");
    let resto = senzaHash;
    let dataStr = "";
    let protStr = "";

    const mData = resto.match(/^(\d{4}-\d{2}-\d{2})_?/);
    if (mData) {
      dataStr = mData[1];
      resto = resto.slice(mData[0].length);
    }
    const mProt = resto.match(/^Prot(\d+)_?/i);
    if (mProt) {
      protStr = `Prot. ${mProt[1]}`;
      resto = resto.slice(mProt[0].length);
    }
    const oggetto = resto.replace(/[-_]+/g, " ").trim();
    const oggettoCap = oggetto ? oggetto.charAt(0).toUpperCase() + oggetto.slice(1) : "";
    const parti = [dataStr, protStr, oggettoCap].filter(Boolean);
    return parti.length ? `PEC · ${parti.join(" · ")}` : `PEC · ${leaf}`;
  }

  function estraiInfoAtto(f) {
    const folder = String(f.folder || "");
    if (/10_pec_legalmail\//i.test(folder) || /10_pec_legalmail\//i.test(String(f.path || ""))) {
      return {
        key: `pec:${folder}`,
        label: estraiLabelPecFolder(folder)
      };
    }

    const name = String(f.name || "");
    const lower = name.toLowerCase();

    const mReg = name.match(/_(\d{7,9})_/);
    const registro = mReg ? mReg[1] : "";

    let organo = "";
    if (/c\.?\s*c\.?|consiglio|deliberadic\.c|delibera_cc/.test(lower)) organo = "C.C.";
    else if (/g\.?\s*c\.?|g\.?\s*m\.?|giunta|deliberadig\.|delibera_gc|delibera_gm/.test(lower)) organo = "G.C.";
    else if (/determin/.test(lower)) organo = "Determina";

    const mNumAnno = lower.match(/(?:nr|n|cc|gc|gm|delib|determ)[^0-9]{0,5}(\d{1,4})[-_/\.](20\d{2})/);
    const numero = mNumAnno ? String(Number(mNumAnno[1])) : "";
    const anno = mNumAnno ? mNumAnno[2] : estraiAnno(f);

    if (registro) {
      const label = (organo && numero && anno)
        ? `${organo === "Determina" ? "Determina" : `Delibera ${organo}`} n. ${numero}/${anno} · Reg. ${registro}`
        : `Atto · Registro ${registro}${anno ? ` (${anno})` : ""}`;
      return { key: `reg:${registro}`, label };
    }
    if (organo && numero && anno) {
      return {
        key: `atto:${organo}:${numero}:${anno}`,
        label: `${organo === "Determina" ? "Determina" : `Delibera ${organo}`} n. ${numero}/${anno}`
      };
    }
    return null;
  }

  function raggruppaPerAtto(files) {
    const gruppi = new Map();
    const singoli = [];

    for (const f of files) {
      const info = estraiInfoAtto(f);
      if (!info) {
        singoli.push(f);
        continue;
      }
      if (!gruppi.has(info.key)) {
        gruppi.set(info.key, { label: info.label, files: [] });
      }
      gruppi.get(info.key).files.push(f);
    }

    const righe = [];
    for (const g of gruppi.values()) {
      if (g.files.length >= 2) {
        righe.push({ tipo: "gruppo", label: g.label, files: g.files });
      } else {
        righe.push({ tipo: "singolo", file: g.files[0] });
      }
    }
    for (const f of singoli) {
      righe.push({ tipo: "singolo", file: f });
    }
    return righe;
  }

  function renderRigaFile(f) {
    const linkValido = isDriveUrlValido(f.drive_url);
    const ico = iconaFile(f.mime_type, f.name);
    const tipo = tipoFileBreve(f.mime_type, f.name);
    const anno = estraiAnno(f);
    const dataDisplay = f.data_rif || (f.mod_time ? Area.formatData(f.mod_time) : "—");
    return `<div class="ev drive-row">
      <span class="ev-ico" aria-hidden="true">${ico}</span>
      <div class="ev-txt">
        <strong>${esc(f.name)}</strong>
        <div class="drive-badges">
          <span class="drive-badge drive-badge-tipo">${esc(tipo)}</span>
          ${anno ? `<span class="drive-badge">${esc(anno)}</span>` : ""}
          <span class="drive-badge">${esc(formatBytes(f.size))}</span>
          <span class="drive-badge">${esc(dataDisplay)}</span>
          ${f.ufficio && f.ufficio !== "Non indicato" ? `<span class="drive-badge">${esc(f.ufficio)}</span>` : ""}
          ${f.folder ? `<span class="drive-badge drive-badge-folder">${esc(f.folder)}</span>` : ""}
        </div>
      </div>
      ${linkValido ? `<a class="btn btn-sm drive-open-btn" href="${esc(f.drive_url)}" target="_blank" rel="noopener noreferrer">Apri su Drive ↗</a>` : ""}
    </div>`;
  }

  function aggiornaChipCounts(macroCounts) {
    document.querySelectorAll("#drive-macro-chips .drive-chip").forEach((btn) => {
      const m = btn.dataset.macro;
      const base = MACRO_LABELS[m] || m;
      const count = macroCounts && typeof macroCounts[m] === "number" ? ` (${macroCounts[m]})` : "";
      btn.textContent = `${base}${count}`;
      btn.classList.toggle("active", m === macroAttiva);
      btn.setAttribute("aria-selected", String(m === macroAttiva));
    });
  }

  function aggiornaUffici(uffici) {
    const sel = el("drive-filtro-ufficio");
    if (!sel) return;
    const attuale = sel.value || "tutti";
    sel.innerHTML = '<option value="tutti">Tutti gli uffici</option>' +
      uffici.map((u) => `<option value="${esc(u)}">${esc(u)}</option>`).join("");
    if (uffici.includes(attuale)) sel.value = attuale;
  }

  function aggiornaCartelle(folders) {
    const datalist = el("drive-folder-list");
    if (!datalist) return;
    datalist.innerHTML = folders.map((f) => `<option value="${esc(f)}"></option>`).join("");
  }

  function render(totale, ultimoAggiornamento, macroCounts) {
    aggiornaChipCounts(macroCounts);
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
      el("lista-drive").innerHTML = '<div class="vuoto">Nessun file trovato per i filtri selezionati.</div>';
      return;
    }

    const righe = raggruppaPerAtto(cache);
    el("lista-drive").innerHTML = righe.map((r) => {
      if (r.tipo === "gruppo") {
        return `<div class="drive-group-card">
          <div class="drive-group-head">
            <strong>📎 ${esc(r.label)}</strong>
            <span class="drive-badge drive-badge-tipo">${r.files.length} file</span>
          </div>
          ${r.files.map(renderRigaFile).join("")}
        </div>`;
      }
      return renderRigaFile(r.file);
    }).join("");
  }

  async function caricaDrive(nuovaPagina = pagina) {
    pagina = Math.max(1, nuovaPagina);
    const params = new URLSearchParams({
      page: String(pagina),
      limit: "50",
      macro: macroAttiva,
      includeJson: el("drive-mostra-json")?.checked ? "1" : "0"
    });
    const q = el("drive-cerca").value.trim();
    const folder = el("drive-filtro-folder").value.trim();
    const ufficio = el("drive-filtro-ufficio").value;
    const dal = el("drive-data-dal").value;
    const al = el("drive-data-al").value;
    if (q) params.set("q", q);
    if (folder) params.set("folder", folder);
    if (ufficio && ufficio !== "tutti") params.set("ufficio", ufficio);
    if (dal) params.set("dal", dal);
    if (al) params.set("al", al);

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
      aggiornaUffici(Array.isArray(data.uffici) ? data.uffici : []);
      render(Number(data.totale || 0), data.ultimoAggiornamento || null, data.macroCounts || null);
    } catch {
      Area.toast("Errore di rete durante il caricamento.", true);
    }
  }

  el("drive-macro-chips").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-macro]");
    if (!btn) return;
    macroAttiva = btn.dataset.macro || "tutte";
    el("drive-filtro-folder").value = "";
    caricaDrive(1);
  });

  el("drive-preset-data").addEventListener("change", (e) => {
    applicaPresetData(e.target.value);
    caricaDrive(1);
  });

  el("drive-data-dal").addEventListener("change", () => {
    el("drive-preset-data").value = "";
    caricaDrive(1);
  });

  el("drive-data-al").addEventListener("change", () => {
    el("drive-preset-data").value = "";
    caricaDrive(1);
  });

  el("btn-drive-reset-date").addEventListener("click", () => {
    el("drive-preset-data").value = "";
    el("drive-data-dal").value = "";
    el("drive-data-al").value = "";
    caricaDrive(1);
  });

  el("drive-filtro-ufficio").addEventListener("change", () => caricaDrive(1));

  el("drive-cerca").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => caricaDrive(1), 250);
  });
  el("drive-filtro-folder").addEventListener("input", () => {
    clearTimeout(folderTimer);
    folderTimer = setTimeout(() => caricaDrive(1), 300);
  });
  el("btn-drive-reset-folder").addEventListener("click", () => {
    el("drive-filtro-folder").value = "";
    caricaDrive(1);
  });
  el("drive-mostra-json")?.addEventListener("change", () => caricaDrive(1));
  el("btn-drive-prev").addEventListener("click", () => {
    if (pagina > 1) caricaDrive(pagina - 1);
  });
  el("btn-drive-next").addEventListener("click", () => {
    if (pagina < totalPages) caricaDrive(pagina + 1);
  });

  Area.avvia({ sub: true, titolo: "Database Drive" }, () => caricaDrive(pagina));
})();
