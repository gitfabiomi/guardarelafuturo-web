# Guardare al Futuro – Portale civico di Parghelia

Portale civico con area pubblica, invio riservato di segnalazioni, dashboard amministrativa, autenticazione locale con TOTP, accesso super amministratore tramite GitHub OAuth e assistente informativo basato sulla knowledge base.

## Architettura effettiva

Il progetto è distribuito come **Cloudflare Worker con Static Assets**, non come Cloudflare Pages Functions.

- `worker.js`: backend unico e router delle API.
- `public/`: sito pubblico e dashboard statica.
- `wrangler.toml`: configurazione del Worker, binding D1, Workers AI, R2 e Cron Trigger.
- Le funzioni backend sono implementate direttamente in `worker.js`. Non sono richiesti moduli `src/immagini.js`, `src/chat-filtri.js`, `src/retention.js` né una cartella `functions/api/`.

## Struttura

```text
guardarelafuturo-web/
├── worker.js
├── wrangler.toml
├── README.md
└── public/
    ├── index.html
    ├── app.js
    ├── admin.html
    ├── admin.js
    ├── logo.jpg
    └── sfondo.png
```

## Deployment corretto

Usare **Workers Builds**, non il flusso di build di Cloudflare Pages.

Nel pannello Cloudflare:

1. Aprire **Workers & Pages** e selezionare il Worker `guardarelafuturo-web`.
2. In **Settings → Builds**, collegare il repository `gitfabiomi/guardarelafuturo-web`.
3. Impostare il branch di produzione su `main`.
4. Impostare la root directory sulla radice del repository (`/`).
5. Lasciare vuoto il Build command: il progetto non ha una fase di compilazione frontend.
6. Impostare il Deploy command su `npx wrangler deploy`.
7. Verificare che il file `wrangler.toml` venga letto dalla root del repository.

In alternativa, dalla cartella del progetto, con Wrangler autenticato:

```bash
npx wrangler deploy
```

Non impostare `npm run build`: non esiste un processo di build Node/Vite e il backend non deve essere compilato da Pages Functions.

## Binding e risorse Cloudflare

Il file `wrangler.toml` dichiara:

| Binding | Tipo | Risorsa |
|---|---|---|
| `ASSETS` | Static Assets | Cartella `./public` |
| `DB` | D1 | `guardarelafuturo-db` |
| `AI` | Workers AI | Binding AI |
| `FOTO_BUCKET` | R2 | `guardarelafuturo-foto` |

Il Worker deve essere associato alle risorse D1 e R2 indicate. Verificare che il database contenga le tabelle utilizzate dal codice: `notizie`, `post`, `commenti` e `kb_docs`.

## Variabili e Secrets runtime

Configurare nel Worker, in **Settings → Variables and Secrets**, i valori runtime richiesti:

- `SESSION_SECRET`: segreto casuale robusto di almeno 32 caratteri.
- `TURNSTILE_SECRET_KEY`: secret key Turnstile corrispondente alla site key presente in `public/index.html`.
- `GITHUB_CLIENT_ID` e `GITHUB_CLIENT_SECRET`: credenziali dell'app OAuth GitHub.
- `ADMIN_GITHUB_IDS`: ID numerici GitHub autorizzati, separati da virgola.
- `ADMIN_USERS`: username GitHub autorizzati, separati da virgola.
- `ADMIN_DANIELE`, `ADMIN_PASQUALE`, `ADMIN_FABIO` ed eventualmente `ADMIN_TMP`: JSON degli account locali con username, password hash PBKDF2 e segreto TOTP Base32.
- `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID`: opzionali, per le notifiche.

Non inserire mai i valori segreti nel repository.

## Accessi

- Il sito pubblico è consultabile senza autenticazione.
- Solo `/admin.html` e le API amministrative richiedono una sessione valida.
- Gli account locali richiedono password e codice TOTP.
- Il super amministratore entra tramite GitHub OAuth ed è verificato sia tramite ID numerico sia tramite username in allowlist.

Callback OAuth da configurare su GitHub:

```text
https://IL-DOMINIO-PUBBLICO/api/auth
```

Sostituire il dominio con quello effettivamente assegnato al Worker.

## Retention

Il Worker implementa l'handler `scheduled` e il file Wrangler dichiara un Cron Trigger giornaliero alle 03:00 UTC. La pulizia elimina a blocchi i post archiviati/scartati e i commenti scartati più vecchi di 90 giorni, oltre agli eventuali allegati R2 dei post eliminati.

## Verifiche dopo il deploy

1. Aprire la home page in una finestra anonima: deve essere accessibile senza login.
2. Aprire `/admin.html`: la dashboard deve chiedere credenziali.
3. Provare il login locale con password e TOTP.
4. Provare il login GitHub OAuth del super amministratore.
5. Verificare `GET /api/contenuti`, `POST /api/chat` e l'invio di una segnalazione con Turnstile.
6. Verificare che le foto siano visibili solo agli amministratori autenticati.
7. In Cloudflare controllare che il Cron Trigger risulti associato al Worker.

Il completamento della modifica su GitHub non equivale alla conferma di un deployment riuscito: l'esito va verificato nella sezione Deployments di Cloudflare.
