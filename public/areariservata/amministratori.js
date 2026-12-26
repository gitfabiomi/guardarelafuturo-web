"use strict";
(() => {
  const el = (id) => document.getElementById(id);
  const esc = Area.esc;
  let usersCache = [];
  let assignablePerms = [];
  let presets = {};

  const PERM_LABELS = {
    "dashboard.view": "Dashboard · visualizza riepilogo",
    "segnalazioni.read": "Segnalazioni · lettura e foto",
    "segnalazioni.write": "Segnalazioni · moderazione ed eliminazione",
    "albo.read": "Albo Drive · lettura archivio",
    "albo.sync": "Albo Drive · sincronizzazione",
    "pec.read": "PEC / Legalmail · lettura",
    "kb.manage": "KB / Notizie / Luoghi · gestione",
    "chat.logs": "Chat AI · lettura log",
    "admins.manage": "Amministratori (solo Super Admin)"
  };

  function renderMatrix(containerId, selected = [], prefix = "perm") {
    const set = new Set(selected);
    el(containerId).innerHTML = assignablePerms.map((p) => {
      const id = `${prefix}-${p.replace(/\./g, "-")}`;
      return `<label class="checkbox-label" for="${id}" style="margin:0;">
        <input type="checkbox" id="${id}" value="${esc(p)}" ${set.has(p) ? "checked" : ""} />
        <span><strong>${esc(p)}</strong> — ${esc(PERM_LABELS[p] || p)}</span>
      </label>`;
    }).join("");
  }

  function leggiMatrix(containerId) {
    return Array.from(el(containerId).querySelectorAll("input[type='checkbox']:checked"))
      .map((cb) => cb.value);
  }

  function apriCredenzialiModal({ title, username, tempPassword, totpSecret, otpauthUri, email, emailSent, emailError, emailCount }) {
    el("cred-modal-title").textContent = title;
    const righe = [];
    if (username) righe.push(`<div><strong>Username:</strong> <code>${esc(username)}</code></div>`);
    if (tempPassword) {
      righe.push(`<div style="margin-top:8px;"><strong>Password temporanea:</strong><br><code id="cred-pass" style="user-select:all; font-size:1rem;">${esc(tempPassword)}</code></div>`);
    }
    if (totpSecret) {
      righe.push(`<div style="margin-top:8px;"><strong>Segreto TOTP (Google Authenticator):</strong><br><code style="user-select:all; font-size:0.95rem;">${esc(totpSecret)}</code></div>`);
    }
    if (otpauthUri) {
      righe.push(`<div style="margin-top:10px;"><a class="btn btn-sm" href="${esc(otpauthUri)}">Apri in Authenticator</a></div>`);
    }
    if (emailSent === true) {
      const label = emailCount === 3 ? "3 email separate inviate" : "Email inviata";
      righe.push(`<div class="ai-note" style="margin-top:10px;"><strong>✅ ${label}</strong>${email ? ` a <code>${esc(email)}</code>` : ""}.</div>`);
    } else if (emailError === "Nessuna email associata.") {
      righe.push(`<div class="meta-line" style="margin-top:10px; padding:8px 10px; background:#f3f5f9; border-radius:6px;">ℹ️ Nessuna email associata: consegna manualmente queste credenziali.</div>`);
    } else if (emailError) {
      righe.push(`<div class="ai-note ai-note-bloccato" style="margin-top:10px;"><strong>⚠️ Email non inviata:</strong> ${esc(emailError)}</div>`);
    }
    el("cred-modal-body").innerHTML = righe.join("");
    el("cred-modal").classList.remove("hidden");
  }

  function chiudiCredenzialiModal() {
    el("cred-modal-body").innerHTML = "";
    el("cred-modal").classList.add("hidden");
  }

  function apriPermModal(user) {
    el("perm-user-id").value = String(user.id);
    el("perm-email").value = user.email || "";
    el("perm-modal-title").textContent = `Modifica ${user.username}`;
    renderMatrix("perm-modal-matrix", user.permissions || [], "mperm");
    el("perm-modal").classList.remove("hidden");
  }

  function chiudiPermModal() {
    el("perm-modal").classList.add("hidden");
  }

  function apriDeleteModal(user) {
    el("delete-user-id").value = String(user.id);
    el("delete-expected-username").value = user.username;
    el("delete-username-label").textContent = user.username;
    el("delete-confirm-input").value = "";
    el("delete-modal").classList.remove("hidden");
  }

  function chiudiDeleteModal() {
    el("delete-modal").classList.add("hidden");
    el("delete-confirm-input").value = "";
  }

  function renderUsers(currentSuperAdmin) {
    el("superadmin-info").textContent = `Connesso come ${currentSuperAdmin.username} (${currentSuperAdmin.provider})`;
    const inAttesa = usersCache.filter((u) => !u.last_login_at).length;
    el("adm-conta").textContent = inAttesa > 0
      ? `(${usersCache.length} · In attesa: ${inAttesa})`
      : `(${usersCache.length})`;

    if (!usersCache.length) {
      el("lista-admin-users").innerHTML = '<div class="vuoto">Nessun account amministratore locale creato su D1.</div>';
      return;
    }

    el("lista-admin-users").innerHTML = usersCache.map((u) => {
      const attivo = Boolean(u.is_active);
      const isSuper = u.role === "super_admin";
      const lastLogin = u.last_login_at ? Area.formatData(u.last_login_at) : "Mai";
      const permsHtml = (u.permissions || []).map((p) => `<span class="drive-badge">${esc(p)}</span>`).join(" ");
      return `<div class="card ${attivo ? "" : "nascosta"}" style="margin-bottom:10px;">
        <div>
          <strong>${esc(u.display_name)}</strong> <span class="meta-line">(@${esc(u.username)})</span>
          <span class="tag ${attivo ? "tag-vis" : "tag-nas"}">${attivo ? "Attivo" : "Sospeso"}</span>
          ${!u.last_login_at ? '<span class="tag tag-warning">In attesa primo accesso</span>' : ""}
          <span class="tag">${u.totp_enabled ? "TOTP attivo" : "TOTP off"}</span>
          ${isSuper ? '<span class="tag tag-vis">Super Admin</span>' : ""}
          <div class="meta-line">${u.email ? `Email: ${esc(u.email)} · ` : ""}Ultimo accesso: ${esc(lastLogin)} · Creato: ${esc(Area.formatData(u.created_at))}</div>
          <div class="drive-badges" style="margin-top:6px;">${permsHtml || '<span class="meta-line">Nessun permesso</span>'}</div>
        </div>
        ${isSuper ? "" : `<div class="actions" style="margin-top:8px; flex-wrap:wrap;">
          <button type="button" class="btn btn-sm" data-action="edit-perms" data-id="${u.id}">Modifica</button>
          <button type="button" class="btn btn-sm btn-sec" data-action="reset-pass" data-id="${u.id}">Reset password</button>
          <button type="button" class="btn btn-sm btn-sec" data-action="reset-totp" data-id="${u.id}">Rigenera TOTP</button>
          <button type="button" class="btn btn-sm ${attivo ? "btn-warn" : "btn-ok"}" data-action="toggle-active" data-id="${u.id}" data-active="${attivo ? 0 : 1}">${attivo ? "Sospendi" : "Riattiva"}</button>
          <button type="button" class="btn btn-sm btn-no" data-action="delete-user" data-id="${u.id}">Elimina</button>
        </div>`}
      </div>`;
    }).join("");
  }

  function renderAudit(logs) {
    if (!logs.length) {
      el("lista-admin-audit").innerHTML = '<div class="vuoto">Nessun evento registrato.</div>';
      return;
    }
    el("lista-admin-audit").innerHTML = logs.map((l) => {
      let extra = "";
      if (l.action === "user.email_sent" || l.action === "user.email_failed") {
        try {
          const det = JSON.parse(l.details_json || "{}");
          const parti = [];
          if (det.tipo) parti.push(esc(det.tipo));
          if (det.error) parti.push(esc(det.error));
          if (parti.length) extra = ` · ${parti.join(" — ")}`;
        } catch {
          extra = "";
        }
      }
      return `
      <div class="ev">
        <div class="ev-txt">
          <div style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;"><strong>${esc(l.action)}</strong>${l.target_username ? ` → <code>${esc(l.target_username)}</code>` : ""}</div>
          <small>${esc(l.actor)} · ${esc(Area.formatData(l.created_at))}${extra}</small>
        </div>
      </div>
    `;
    }).join("");
  }

  async function caricaTutto() {
    try {
      const [uRes, aRes] = await Promise.all([
        fetch("/api/admin/users", { cache: "no-store", credentials: "same-origin" }),
        fetch("/api/admin/audit", { cache: "no-store", credentials: "same-origin" })
      ]);
      if (uRes.status === 401) {
        location.replace("/areariservata/");
        return;
      }
      if (uRes.status === 403) {
        el("rbac-denied").classList.remove("hidden");
        el("rbac-content").classList.add("hidden");
        el("superadmin-info").textContent = "Permesso admins.manage richiesto.";
        return;
      }
      const uData = await uRes.json();
      if (!uData?.ok) {
        Area.toast(uData?.errore || "Errore caricamento amministratori.", true);
        return;
      }
      usersCache = Array.isArray(uData.users) ? uData.users : [];
      assignablePerms = Array.isArray(uData.assignablePermissions) ? uData.assignablePermissions : [];
      presets = uData.presets || {};

      el("rbac-denied").classList.add("hidden");
      el("rbac-content").classList.remove("hidden");
      if (!el("adm-perm-matrix").children.length) {
        renderMatrix("adm-perm-matrix", ["dashboard.view", "segnalazioni.read"], "perm");
      }
      renderUsers(uData.currentSuperAdmin || { username: "superadmin", provider: "github" });

      if (aRes.ok) {
        const aData = await aRes.json();
        renderAudit(Array.isArray(aData.logs) ? aData.logs : []);
      }
    } catch {
      Area.toast("Errore di rete durante il caricamento.", true);
    }
  }

  async function creaAdmin() {
    const username = el("adm-username").value.trim().toLowerCase();
    const display_name = el("adm-display").value.trim();
    const email = el("adm-email").value.trim().toLowerCase();
    const permissions = leggiMatrix("adm-perm-matrix");
    if (!username || !display_name) {
      Area.toast("Compila username e nome visualizzato.", true);
      return;
    }
    const btn = el("btn-crea-admin");
    btn.disabled = true;
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, display_name, email, permissions })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        Area.toast(data?.errore || "Creazione fallita.", true);
        return;
      }
      el("adm-username").value = "";
      el("adm-display").value = "";
      el("adm-email").value = "";
      apriCredenzialiModal({
        title: `Amministratore @${username} creato`,
        username,
        tempPassword: data.tempPassword,
        totpSecret: data.totpSecret,
        otpauthUri: data.otpauthUri,
        email,
        emailSent: data.emailSent,
        emailError: data.emailError,
        emailCount: 3
      });
      await caricaTutto();
    } catch {
      Area.toast("Errore di rete.", true);
    } finally {
      btn.disabled = false;
    }
  }

  async function patchUser(id, payload, onSuccess) {
    try {
      const res = await fetch(`/api/admin/users/${id}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        Area.toast(data?.errore || "Operazione fallita.", true);
        return;
      }
      if (onSuccess) onSuccess(data);
      await caricaTutto();
    } catch {
      Area.toast("Errore di rete.", true);
    }
  }

  document.querySelectorAll("button[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.preset;
      renderMatrix("adm-perm-matrix", presets[key] || ["dashboard.view"], "perm");
    });
  });

  el("btn-crea-admin").addEventListener("click", creaAdmin);
  el("btn-reset-form-admin").addEventListener("click", () => {
    el("adm-username").value = "";
    el("adm-display").value = "";
    el("adm-email").value = "";
    renderMatrix("adm-perm-matrix", ["dashboard.view", "segnalazioni.read"], "perm");
  });

  el("lista-admin-users").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const id = Number(btn.dataset.id);
    const user = usersCache.find((u) => Number(u.id) === id);
    if (!user) return;
    const action = btn.dataset.action;

    if (action === "edit-perms") {
      apriPermModal(user);
    } else if (action === "delete-user") {
      apriDeleteModal(user);
    } else if (action === "reset-pass") {
      if (!confirm(`Rigenerare la password temporanea per @${user.username}?`)) return;
      patchUser(id, { reset_password: true }, (data) => {
        apriCredenzialiModal({
          title: `Nuova password per @${user.username}`,
          username: user.username,
          tempPassword: data.tempPassword,
          email: user.email,
          emailSent: data.emailSent,
          emailError: data.emailError,
          emailCount: 1
        });
      });
    } else if (action === "reset-totp") {
      if (!confirm(`Rigenerare il segreto TOTP per @${user.username}? Il vecchio codice smetterà di funzionare.`)) return;
      patchUser(id, { reset_totp: true }, (data) => {
        apriCredenzialiModal({
          title: `Nuovo TOTP per @${user.username}`,
          username: user.username,
          totpSecret: data.totpSecret,
          otpauthUri: data.otpauthUri,
          email: user.email,
          emailSent: data.emailSent,
          emailError: data.emailError,
          emailCount: 1
        });
      });
    } else if (action === "toggle-active") {
      const attivo = Number(btn.dataset.active) === 1;
      patchUser(id, { is_active: attivo }, () => {
        Area.toast(attivo ? "Account riattivato." : "Account sospeso.");
      });
    }
  });

  el("btn-salva-perm").addEventListener("click", () => {
    const id = Number(el("perm-user-id").value);
    const email = el("perm-email").value.trim().toLowerCase();
    const permissions = leggiMatrix("perm-modal-matrix");
    patchUser(id, { email, permissions }, () => {
      chiudiPermModal();
      Area.toast("Account aggiornato.");
    });
  });

  el("btn-conferma-delete").addEventListener("click", async () => {
    const id = Number(el("delete-user-id").value);
    const expected = el("delete-expected-username").value;
    const typed = el("delete-confirm-input").value.trim().toLowerCase();
    if (typed !== expected.toLowerCase()) {
      Area.toast("Digita esattamente lo username per confermare.", true);
      return;
    }
    const btn = el("btn-conferma-delete");
    btn.disabled = true;
    try {
      const res = await fetch(`/api/admin/users/${id}`, {
        method: "DELETE",
        credentials: "same-origin"
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        Area.toast(data.errore || "Eliminazione non riuscita.", true);
        return;
      }
      chiudiDeleteModal();
      Area.toast(`Account @${expected} eliminato.`);
      await caricaTutto();
    } catch {
      Area.toast("Errore di rete.", true);
    } finally {
      btn.disabled = false;
    }
  });

  el("cred-modal-close").addEventListener("click", chiudiCredenzialiModal);
  el("cred-modal-ok").addEventListener("click", chiudiCredenzialiModal);
  el("perm-modal-close").addEventListener("click", chiudiPermModal);
  el("perm-modal-cancel").addEventListener("click", chiudiPermModal);
  el("delete-modal-close").addEventListener("click", chiudiDeleteModal);
  el("delete-modal-cancel").addEventListener("click", chiudiDeleteModal);

  Area.avvia({ sub: true, titolo: "Amministratori" }, caricaTutto);
})();
