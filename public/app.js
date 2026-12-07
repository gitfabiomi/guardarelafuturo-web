let datiCache = { notizie: [], post: [], commenti: [] };

function mostraSezione(nome, btn) {
  document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
  btn.classList.add("active");
  document.getElementById("sez-notizie").classList.toggle("hidden", nome !== "notizie");
  document.getElementById("sez-piazza").classList.toggle("hidden", nome !== "piazza");
}

function toggleFormPost() {
  document.getElementById("box-nuovo-post").classList.toggle("hidden");
}

function mostraEsito(testo) {
  const el = document.getElementById("esito-globale");
  el.textContent = testo;
  el.classList.remove("hidden");
  window.scrollTo({ top: 0, behavior: "smooth" });
  setTimeout(() => el.classList.add("hidden"), 7000);
}

function escapeHtml(str) {
  return String(str || "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

function renderCommenti(tipo, id) {
  const lista = datiCache.commenti.filter(c => c.target_tipo === tipo && c.target_id === id);
  const htmlLista = lista.map((c, idx) => `
    <div class="commento">
      <div class="meta">Cittadino #${idx + 1} · ${new Date(c.creato_il).toLocaleDateString("it-IT")}</div>
      <div>${escapeHtml(c.contenuto)}</div>
    </div>
  `).join("");

  return `
    <div class="commenti-box">
      ${htmlLista}
      <div id="form-comm-${tipo}-${id}" class="hidden" style="margin-top:8px;">
        <textarea id="txt-comm-${tipo}-${id}" rows="2" placeholder="Scrivi un commento anonimo..."></textarea>
        <button class="btn btn-sm" onclick="inviaCommento('${tipo}', ${id})">Invia commento</button>
      </div>
      <button class="btn btn-sm" onclick="document.getElementById('form-comm-${tipo}-${id}').classList.toggle('hidden')">
        💬 Commenta (${lista.length})
      </button>
    </div>
  `;
}

async function caricaContenuti() {
  const res = await fetch("/api/contenuti");
  const data = await res.json();
  if (!data.ok) return;
  datiCache = data;

  const boxNotizie = document.getElementById("lista-notizie");
  boxNotizie.innerHTML = data.notizie.length
    ? data.notizie.map(n => `
      <article class="card">
        <span class="badge">${escapeHtml(n.categoria)}</span>
        <div class="meta">${new Date(n.creato_il).toLocaleDateString("it-IT")}</div>
        <h2>${escapeHtml(n.titolo)}</h2>
        <p>${escapeHtml(n.contenuto)}</p>
        ${n.commenti_abilitati ? renderCommenti("notizia", n.id) : ""}
      </article>
    `).join("")
    : '<div class="card">Nessuna notizia pubblicata al momento.</div>';

  const boxPost = document.getElementById("lista-post");
  boxPost.innerHTML = data.post.length
    ? data.post.map(p => {
      const fotoHtml = p.foto_key
        ? `<img src="/api/foto/${encodeURIComponent(p.foto_key)}" alt="${escapeHtml(p.titolo)}" style="width:100%; max-height:420px; object-fit:cover; border-radius:8px; margin:8px 0 12px; border:1px solid var(--border);" loading="lazy" />`
        : "";
      return `
        <article class="card">
          <span class="badge">${escapeHtml(p.categoria)}</span>
          <div class="meta">Cittadino anonimo · ${new Date(p.creato_il).toLocaleDateString("it-IT")}</div>
          <h2>${escapeHtml(p.titolo)}</h2>
          <p>${escapeHtml(p.contenuto)}</p>
          ${fotoHtml}
          ${renderCommenti("post", p.id)}
        </article>
      `;
    }).join("")
    : '<div class="card">Ancora nessun post pubblicato. Scrivi tu il primo!</div>';
}

async function inviaPost() {
  const token = document.querySelector('[name="cf-turnstile-response"]')?.value || "";
  const fileInput = document.getElementById("post-foto");
  const file = fileInput?.files?.[0];

  const formData = new FormData();
  formData.append("tipo", "post");
  formData.append("token_turnstile", token);
  formData.append("categoria", document.getElementById("post-categoria").value);
  formData.append("titolo", document.getElementById("post-titolo").value);
  formData.append("contenuto", document.getElementById("post-contenuto").value);
  formData.append("solo_privato", document.getElementById("post-privato").checked ? "true" : "false");
  if (file) {
    formData.append("foto", file);
  }

  const res = await fetch("/api/invia", {
    method: "POST",
    body: formData
  });
  const data = await res.json();
  if (data.ok) {
    document.getElementById("post-titolo").value = "";
    document.getElementById("post-contenuto").value = "";
    if (fileInput) fileInput.value = "";
    document.getElementById("box-nuovo-post").classList.add("hidden");
    if (window.turnstile) turnstile.reset();
    mostraEsito(data.messaggio);
  } else {
    alert(data.errore || "Errore durante l'invio.");
  }
}

async function inviaCommento(target_tipo, target_id) {
  const token = document.querySelector('[name="cf-turnstile-response"]')?.value || "";
  const contenuto = document.getElementById(`txt-comm-${target_tipo}-${target_id}`).value;

  const res = await fetch("/api/invia", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tipo: "commento", token_turnstile: token, target_tipo, target_id, contenuto })
  });
  const data = await res.json();
  if (data.ok) {
    document.getElementById(`txt-comm-${target_tipo}-${target_id}`).value = "";
    if (window.turnstile) turnstile.reset();
    mostraEsito(data.messaggio);
  } else {
    alert(data.errore || "Errore durante l'invio del commento.");
  }
}

// ==========================================
// WIDGET CHAT FLOTTANTE IN BASSO A DESTRA
// ==========================================
(() => {
  const toggleBtn = document.getElementById("gaf-chat-toggle");
  const closeBtn = document.getElementById("gaf-chat-close");
  const panel = document.getElementById("gaf-chat-panel");
  const form = document.getElementById("gaf-chat-form");
  const input = document.getElementById("gaf-chat-input");
  const messagesBox = document.getElementById("gaf-chat-messages");
  if (!toggleBtn || !panel || !form || !input || !messagesBox) return;

  const history = [];

  function formatSafeText(text) {
    const escaped = escapeHtml(text);
    return escaped.replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
    );
  }

  function appendMessage(role, text, isHtml = false) {
    const div = document.createElement("div");
    div.className = `gaf-msg ${role === "user" ? "gaf-msg-user" : "gaf-msg-bot"}`;
    if (isHtml) {
      div.innerHTML = formatSafeText(text);
    } else {
      div.textContent = text;
    }
    messagesBox.appendChild(div);
    messagesBox.scrollTop = messagesBox.scrollHeight;
    return div;
  }

  toggleBtn.addEventListener("click", () => {
    const isOpen = !panel.hidden;
    panel.hidden = isOpen;
    toggleBtn.setAttribute("aria-expanded", String(!isOpen));
    if (!isOpen) input.focus();
  });

  closeBtn?.addEventListener("click", () => {
    panel.hidden = true;
    toggleBtn.setAttribute("aria-expanded", "false");
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;

    input.value = "";
    appendMessage("user", text);
    const loadingEl = appendMessage("bot", "Sto cercando nell'archivio...");

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, history })
      });
      const data = await res.json();
      const reply = data?.reply || data?.errore || "Nessuna risposta disponibile.";

      loadingEl.innerHTML = formatSafeText(reply);
      if (data?.ok && data?.reply) {
        history.push({ role: "user", content: text }, { role: "assistant", content: reply });
        if (history.length > 8) history.splice(0, history.length - 8);
      }
    } catch {
      loadingEl.textContent = "Errore di connessione con il server.";
    }
  });
})();

caricaContenuti();
