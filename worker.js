function caricaUtentiLocali(env) {
  const utenti = [];
  const chiaviSecret = ["ADMIN_DANIELE", "ADMIN_PASQUALE", "ADMIN_FABIO", "ADMIN_TMP"];

  for (const chiave of chiaviSecret) {
    try {
      const raw = env[chiave];
      if (!raw) continue;
      const u = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (u && typeof u.username === "string" && typeof u.password === "string") {
        const username = u.username.trim();
        const password = u.password;
        const totp_secret = typeof u.totp_secret === "string"
          ? u.totp_secret.replace(/\s+/g, "").toUpperCase()
          : "";
        if (username.length > 0 && password.length >= 8) {
          utenti.push({ username, password, totp_secret });
        }
      }
    } catch {
      // Ignora eventuali secret vuoti o non validi
    }
  }

  return utenti;
}
