"use strict";
(() => {
  const el = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const token = (params.get("token") || "").trim();

  if (token) {
    el("forgot-card").classList.add("hidden");
    el("reset-card").classList.remove("hidden");
  }

  function mostraMsg(id, testo, errore = false) {
    const box = el(id);
    box.textContent = testo;
    box.className = `ai-note ${errore ? "ai-note-bloccato" : ""}`;
    box.classList.remove("hidden");
  }

  el("forgot-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = el("btn-forgot");
    const identifier = el("forgot-identifier").value.trim();
    if (!identifier) return;
    btn.disabled = true;
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: identifier, username: identifier })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        mostraMsg("forgot-msg", data.errore || "Errore durante la richiesta.", true);
        return;
      }
      mostraMsg("forgot-msg", data.messaggio || "Richiesta inviata.", false);
      el("forgot-identifier").value = "";
    } catch {
      mostraMsg("forgot-msg", "Connessione assente. Riprova.", true);
    } finally {
      btn.disabled = false;
    }
  });

  el("reset-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const newPassword = el("reset-pass").value;
    const confirmPassword = el("reset-pass-confirm").value;
    const totpCode = el("reset-totp").value.trim();

    if (newPassword !== confirmPassword) {
      mostraMsg("reset-msg", "Le password non coincidono.", true);
      return;
    }

    const btn = el("btn-reset");
    btn.disabled = true;
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, new_password: newPassword, totp_code: totpCode })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        mostraMsg("reset-msg", data.errore || "Impossibile reimpostare la password.", true);
        return;
      }
      mostraMsg("reset-msg", data.messaggio || "Password reimpostata con successo.", false);
      el("reset-pass").value = "";
      el("reset-pass-confirm").value = "";
      el("reset-totp").value = "";
    } catch {
      mostraMsg("reset-msg", "Connessione assente. Riprova.", true);
    } finally {
      btn.disabled = false;
    }
  });
})();
