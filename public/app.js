function mostraSezione(nome, btn) {
  document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
  if (btn) btn.classList.add("active");
  document.getElementById("sez-notizie").classList.toggle("hidden", nome !== "notizie");
  document.getElementById("sez-piazza").classList.toggle("hidden", nome !== "piazza");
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

async function preparaFoto(file) {
  try {
    let bitmap;
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      bitmap = await createImageBitmap(file);
    }
    const MAX = 1600;
    const scala = Math.min(1, MAX / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scala));
    canvas.height = Math.max(1, Math.round(bitmap.height * scala));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    if (bitmap.close) bitmap.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    return blob ? new File([blob], "foto.jpg", { type: "image/jpeg" }) : null;
  } catch {
    return null;
  }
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
  formData.append("solo_privato", "true");
  if (file) {
    const fotoPulita = await preparaFoto(file);
    if (!fotoPulita) {
      alert("Non riesco a elaborare la foto. Prova con un'altra immagine o invia senza foto.");
      return;
    }
    formData.append("foto", fotoPulita);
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
    if (window.turnstile) turnstile.reset();
    mostraEsito(data.messaggio);
  } else {
    alert(data.errore || "Errore durante l'invio.");
  }
}

document.querySelectorAll(".tab[data-sezione]").forEach((btn) => {
  btn.addEventListener("click", () => mostraSezione(btn.dataset.sezione, btn));
});

document.getElementById("btn-invia-post")?.addEventListener("click", inviaPost);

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

  function aggiungiPulsanteSegnalazioni(container) {
    if (!/segnalazion[ei]\s+riservat[ae]/i.test(container.textContent || "")) return;

    const btnJump = document.createElement("button");
    btnJump.type = "button";
    btnJump.textContent = "Apri Segnalazioni riservate";
    btnJump.style.cssText =
      "display:block; margin-top:8px; background:#1b2f5c; color:#fff; border:none; border-radius:6px; padding:6px 10px; font-size:0.78rem; font-weight:600; cursor:pointer;";
    btnJump.addEventListener("click", () => {
      const tabSegn = document.querySelectorAll(".tab")[1];
      if (tabSegn) mostraSezione("piazza", tabSegn);
      panel.hidden = true;
      toggleBtn.setAttribute("aria-expanded", "false");
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    container.appendChild(btnJump);
  }

  function appendMessage(role, text, isHtml = false) {
    const div = document.createElement("div");
    div.className = `gaf-msg ${role === "user" ? "gaf-msg-user" : "gaf-msg-bot"}`;
    if (isHtml) {
      div.innerHTML = formatSafeText(text);
    } else {
      div.textContent = text;
    }
    if (role === "bot") {
      aggiungiPulsanteSegnalazioni(div);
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
      aggiungiPulsanteSegnalazioni(loadingEl);
      messagesBox.scrollTop = messagesBox.scrollHeight;

      if (data?.ok && data?.reply) {
        history.push({ role: "user", content: text }, { role: "assistant", content: reply });
        if (history.length > 8) history.splice(0, history.length - 8);
      }
    } catch {
      loadingEl.textContent = "Errore di connessione con il server.";
    }
  });
})();
