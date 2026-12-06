# Parghelia Civica – Guardare al Futuro

Web app civica mobile-first a costo zero per notizie ufficiali, post e segnalazioni anonime dei cittadini di Parghelia.

---

## Link Rapidi & Pannelli di Controllo

| Servizio | Link Diretto | Scopo |
| :--- | :--- | :--- |
| **Sito Web Pubblico** | https://guardarelafuturo.pages.dev | Bacheca notizie e Piazza/Segnalazioni anonime |
| **Pannello Moderazione** | https://guardarelafuturo.pages.dev/admin.html | Pubblicazione notizie e approvazione post/commenti (accesso GitHub OAuth) |
| **Repository GitHub** | https://github.com/gitfabiomi/guardarelafuturo-web | Codice sorgente frontend e backend |
| **GitHub OAuth Apps** | https://github.com/settings/developers | Gestione Client ID, Client Secret e Callback URL (`/api/auth`) |
| **Cloudflare Dashboard** | https://dash.cloudflare.com | Gestione hosting Pages, Database D1, Workers AI e Turnstile |

---

## Struttura del Progetto

```text
guardarelafuturo-web/
├── public/                     # Frontend statico (servito da Cloudflare Pages)
│   ├── index.html              # Pagina principale (Notizie + Feed Post/Segnalazioni)
│   ├── admin.html              # Pannello riservato di moderazione e pubblicazione
│   └── app.js                  # Logica frontend per leggere/inviare post e commenti
└── functions/                  # Backend serverless (Cloudflare Pages Functions)
    └── api/
        ├── contenuti.js        # GET /api/contenuti -> legge notizie, post e commenti approvati
        ├── invia.js            # POST /api/invia -> verifica Turnstile, modera con AI, salva in D1
        ├── auth.js             # GET /api/auth -> login e callback GitHub OAuth
        └── admin.js            # GET/POST /api/admin -> coda moderazione e gestione notizie
