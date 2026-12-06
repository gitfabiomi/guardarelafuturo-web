# Parghelia Civica – Guardare al Futuro

Web app civica mobile-first a costo zero per notizie, post e segnalazioni anonime dei cittadini di Parghelia.

## Stack Tecnico
- **Hosting & API:** Cloudflare Pages + Pages Functions
- **Database:** Cloudflare D1 (`guardarelafuturo-db`)
- **Moderazione AI:** Cloudflare Workers AI (`@cf/meta/llama-3.1-8b-instruct`)
- **Antispam senza cookie:** Cloudflare Turnstile
- **Autenticazione Admin:** GitHub OAuth (`/admin.html`)

guardarelafuturo-web/
├── public/
│   ├── index.html          # Pagina principale (Notizie + Feed Post/Segnalazioni)
│   ├── admin.html          # Pannello di moderazione e pubblicazione notizie
│   └── app.js              # Logica frontend per leggere/inviare post e commenti
└── functions/
    └── api/
        ├── contenuti.js    # API pubblica (legge notizie, post e commenti approvati)
        ├── invia.js        # API pubblica (riceve post/commenti, verifica Turnstile, modera con AI)
        ├── auth.js         # Login e callback GitHub OAuth
        └── admin.js        # API protetta (approva/scarta contenuti e pubblica notizie)
