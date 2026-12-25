"use strict";
(() => {
  const el = (id) => document.getElementById(id);
  const esc = Area.esc;

  let itemsCache = [];
  let filtroAttivo = "tutti";

  function oggiRoma() {
    return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(new Date());
  }

  function formatOra(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleTimeString("it-IT", {
      timeZone: "Europe/Rome",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
  }

  function isAnomalia(item) {
    return Boolean(item.offTopic || item.promptInjection || item.tettoRaggiunto);
  }

  function renderStats(stats) {
    const s = stats || { total: 0, ok: 0, offTopic: 0, promptInjection: 0, tettoRaggiunto: 0, avgMs: 0 };
    el("cl-stats").innerHTML = [
      `<span class="chip chip-info"><span class="chip-n">${Number(s.total || 0)}</span><span>Totale</span></span>`,
      `<span class="chip ${s.offTopic ? "chip-danger" : ""}"><span class="chip-n">${Number(s.offTopic || 0)}</span><span>Off-topic</span></span>`,
      `<span class="chip ${s.promptInjection ? "chip-danger" : ""}"><span class="chip-n">${Number(s.promptInjection || 0)}</span><span>Injection</span></span>`,
      `<span class="chip ${s.tettoRaggiunto ? "chip-danger" : ""}"><span class="chip-n">${Number(s.tettoRaggiunto || 0)}</span><span>429</span></span>`,
      `<span class="chip"><span class="chip-n">${Number(s.avgMs || 0)} ms</span><span>Tempo medio</span></span>`
    ].join("");
  }

  function badgeStato(item) {
    const tags = [];
    if (item.promptInjection) tags.push('<span class="tag tag-breaking">Injection</span>');
    else if (item.tettoRaggiunto) tags.push('<span class="tag tag-breaking">429</span>');
    else if (item.offTopic) tags.push('<span class="tag tag-warning">Off-topic</span>');
    else tags.push('<span class="tag tag-vis">OK</span>');
    if (item.mostraApprofondisci) {
      tags.push('<span class="tag">Approfondisci</span>');
    }
    return tags.join(" ");
  }

  function renderList() {
    const filtrati = itemsCache.filter((item) => {
      if (filtroAttivo === "anomalie") return isAnomalia(item);
      if (filtroAttivo === "ai") return !isAnomalia(item);
      return true;
    });

    el("cl-count").textContent = `(${filtrati.length})`;

    if (!filtrati.length) {
      el("cl-list").innerHTML = '<div class="vuoto">Nessun log trovato per questa data o filtro.</div>';
      return;
    }

    el("cl-list").innerHTML = filtrati.map((item, idx) => {
      const rispostaFull = String(item.risposta || "");
      const lunga = rispostaFull.length > 220;
      const anteprima = lunga ? `${rispostaFull.slice(0, 220)}…` : rispostaFull;
      return `<div class="card" style="margin-bottom:10px;">
        <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px;">
          <div style="display:flex; flex-wrap:wrap; align-items:center; gap:6px;">
            <strong>${esc(formatOra(item.ts))}</strong>
            <span class="meta-line">${Number(item.ms || 0)} ms</span>
          </div>
          <div>${badgeStato(item)}</div>
        </div>
        <div style="margin-top:8px;"><strong>D:</strong> ${esc(item.domanda || "")}</div>
        <div class="testo-pre" style="margin-top:6px;">
          <strong>R:</strong>
          <span class="cl-resp-short" data-idx="${idx}">${esc(anteprima)}</span>
          ${lunga ? `<span class="cl-resp-full hidden" data-idx="${idx}">${esc(rispostaFull)}</span> <button type="button" class="btn btn-sec btn-sm" data-toggle-resp="${idx}" style="margin-left:4px; padding:2px 8px; font-size:0.75rem;">Mostra tutto</button>` : ""}
        </div>
      </div>`;
    }).join("");
  }

  async function caricaLogs() {
    const day = el("cl-day").value || oggiRoma();
    const btn = el("btn-cl-refresh");
    btn.disabled = true;
    try {
      const res = await fetch(`/api/admin/chat-logs?day=${encodeURIComponent(day)}`, {
        cache: "no-store",
        credentials: "same-origin"
      });
      if (res.status === 401) {
        location.replace("/areariservata/");
        return;
      }
      if (res.status === 403) {
        el("cl-denied").classList.remove("hidden");
        el("cl-content").classList.add("hidden");
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        Area.toast(data?.errore || "Errore lettura log chat.", true);
        return;
      }
      el("cl-denied").classList.add("hidden");
      el("cl-content").classList.remove("hidden");
      itemsCache = Array.isArray(data.items) ? data.items : [];
      if (data.day) el("cl-day").value = data.day;
      renderStats(data.stats);
      renderList();
    } catch {
      Area.toast("Errore di rete durante la lettura dei log.", true);
    } finally {
      btn.disabled = false;
    }
  }

  el("cl-filters").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-cl-filter]");
    if (!btn) return;
    filtroAttivo = btn.dataset.clFilter || "tutti";
    el("cl-filters").querySelectorAll("button[data-cl-filter]").forEach((b) => {
      b.classList.toggle("btn-sec", b !== btn);
    });
    renderList();
  });

  el("cl-list").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-toggle-resp]");
    if (!btn) return;
    const idx = btn.dataset.toggleResp;
    const shortEl = el("cl-list").querySelector(`.cl-resp-short[data-idx="${idx}"]`);
    const fullEl = el("cl-list").querySelector(`.cl-resp-full[data-idx="${idx}"]`);
    if (!shortEl || !fullEl) return;
    const aperto = !fullEl.classList.contains("hidden");
    shortEl.classList.toggle("hidden", !aperto);
    fullEl.classList.toggle("hidden", aperto);
    btn.textContent = aperto ? "Mostra tutto" : "Riduci";
  });

  el("btn-cl-refresh").addEventListener("click", caricaLogs);
  el("cl-day").addEventListener("change", caricaLogs);

  el("cl-day").value = oggiRoma();
  Area.avvia({ sub: true, titolo: "Log Chat AI" }, caricaLogs);
})();
