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
    return escaped
      .replace(
        /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
        '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
      )
      .replace(/\n/g, "<br>");
  }

  function aggiungiPulsanteSegnalazioni(container) {
    if (!/segnalazion[ei]\s+riservat[ae]/i.test(container.textContent || "")) return;

    const btnJump = document.createElement("button");
    btnJump.type = "button";
    btnJump.textContent = "Apri Segnalazioni riservate";
    btnJump.style.cssText =
      "display:block; margin-top:8px; background:#1b2f5c; color:#fff; border:none; border-radius:6px; padding:6px 10px; font-size:0.78rem; font-weight:600; cursor:pointer;";
    btnJump.addEventListener("click", () => {
      mostraSezione("piazza");
      panel.hidden = true;
      toggleBtn.setAttribute("aria-expanded", "false");
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    container.appendChild(btnJump);
  }

  function aggiungiPulsanteApprofondisci(container, domandaOriginale, rispostaAttuale) {
    const en = linguaCorrente() === "en";
    const btnMore = document.createElement("button");
    btnMore.type = "button";
    btnMore.className = "btn-approfondisci";
    btnMore.textContent = en ? "More details" : "Approfondisci";
    btnMore.style.cssText =
      "display:inline-block; margin-top:8px; margin-right:6px; background:#eef2ff; color:#1b2f5c; border:1px solid #c7d2fe; border-radius:6px; padding:5px 10px; font-size:0.78rem; font-weight:600; cursor:pointer;";
    btnMore.addEventListener("click", () => {
      btnMore.remove();
      inviaRichiestaChat(domandaOriginale, {
        approfondisci: true,
        previous_reply: rispostaAttuale
      });
    });
    container.appendChild(btnMore);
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

  async function inviaRichiestaChat(text, opzioni = {}) {
    const en = linguaCorrente() === "en";
    const isApprofondimento = Boolean(opzioni.approfondisci);

    if (!isApprofondimento) {
      appendMessage("user", text);
    }

    const loadingEl = appendMessage(
      "bot",
      isApprofondimento
        ? (en ? "Loading more details..." : "Approfondisco...")
        : (en ? "Searching the archive..." : "Sto cercando nell'archivio...")
    );

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          history,
          approfondisci: isApprofondimento,
          previous_reply: opzioni.previous_reply || ""
        })
      });
      const data = await res.json();
      const reply = data?.reply || data?.errore || (en ? "No reply available." : "Nessuna risposta disponibile.");

      loadingEl.innerHTML = formatSafeText(reply);
      aggiungiPulsanteSegnalazioni(loadingEl);

      if (data?.ok && data?.mostraApprofondisci) {
        aggiungiPulsanteApprofondisci(loadingEl, text, reply);
      }

      messagesBox.scrollTop = messagesBox.scrollHeight;

      if (data?.ok && data?.reply) {
        if (!isApprofondimento) {
          history.push({ role: "user", content: text }, { role: "assistant", content: reply });
        } else {
          history.push({ role: "assistant", content: reply });
        }
        if (history.length > 8) history.splice(0, history.length - 8);
      }
    } catch {
      loadingEl.textContent = en
        ? "Server connection error."
        : "Errore di connessione con il server.";
    }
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
    await inviaRichiestaChat(text);
  });
})();
