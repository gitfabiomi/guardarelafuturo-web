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
