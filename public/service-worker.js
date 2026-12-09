<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>Parghelia – Notizie, territorio e partecipazione</title>

  <!-- PWA & iOS Safari -->
  <link rel="manifest" href="/manifest.webmanifest" />
  <meta name="theme-color" content="#1b2f5c" />
  <meta name="mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="default" />
  <meta name="apple-mobile-web-app-title" content="Guardare al Futuro" />
  <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />

  <link rel="stylesheet" href="/style.css" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" crossorigin="" />
  <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
</head>
<body class="public-portal" data-sezione-attiva="notizie">
  <div class="sticky-top">
    <header>
      <div class="header-inner">
        <div class="header-brand">
          <img src="/logo.jpg" alt="Logo Guardare al Futuro" class="logo" />
          <div class="header-titles">
            <h1>GUARDARE AL FUTURO</h1>
            <p>Parghelia – Notizie, territorio e partecipazione</p>
          </div>
        </div>
        <div class="header-actions header-actions-desktop">
          <div class="language-switch" role="group" aria-label="Language">
            <button type="button" class="language-btn active" data-language="it" aria-pressed="true">IT</button>
            <button type="button" class="language-btn" data-language="en" aria-pressed="false">EN</button>
          </div>
          <a href="/admin.html" id="btn-area-riservata-top" class="btn-area-riservata" data-i18n="reserved">Area riservata</a>
        </div>
      </div>
    </header>

    <div class="nav-strip">
      <div class="nav-strip-inner">
        <div class="nav-left">
          <button type="button" id="btn-torna-home" class="nav-pill-btn hidden" data-i18n="home">← Home</button>
          <button type="button" class="nav-pill-btn" data-sezione="piazza" data-i18n="privateReports">Segnalazioni riservate</button>
        </div>
        <button type="button" id="btn-apri-menu" class="nav-menu-btn" aria-expanded="false" aria-controls="gaf-side-drawer">
          <span>☰</span>
          <span data-i18n="menu">Menu</span>
        </button>
      </div>
    </div>
  </div>

  <!-- BANNER DISCRETO INSTALLAZIONE PWA (SOLO MOBILE BROWSER) -->
  <div id="pwa-install-banner" class="pwa-install-banner hidden" role="region" aria-label="Installa applicazione">
    <div class="pwa-install-content">
      <img src="/icons/icon-192.png" alt="" class="pwa-install-icon" />
      <div class="pwa-install-text">
        <strong id="pwa-install-title" data-i18n="pwaBannerTitle">Installa l'app di Parghelia</strong>
        <span id="pwa-install-desc" data-i18n="pwaBannerDesc">Accesso rapido a notizie, mappa e segnalazioni dal telefono.</span>
      </div>
    </div>
    <div class="pwa-install-actions">
      <button type="button" id="pwa-install-btn" class="pwa-install-action-btn" data-i18n="pwaInstallBtn">Installa App</button>
      <button type="button" id="pwa-install-close" class="pwa-install-close-btn" aria-label="Chiudi avviso">✕</button>
    </div>
  </div>

  <!-- MODALE GUIDATA INSTALLAZIONE iOS / ANDROID -->
  <div id="pwa-ios-modal" class="pwa-modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="pwa-ios-modal-title">
    <div class="pwa-modal-card">
      <div class="pwa-modal-head">
        <div class="pwa-modal-brand">
          <img src="/icons/icon-192.png" alt="" class="pwa-modal-icon" />
          <div>
            <h3 id="pwa-ios-modal-title" data-i18n="iosModalTitle">Installa Guardare al Futuro</h3>
            <p data-i18n="iosModalSubtitle">Aggiungi l'app alla schermata Home del tuo iPhone</p>
          </div>
        </div>
        <button type="button" id="pwa-ios-modal-close" class="pwa-modal-close" aria-label="Chiudi">✕</button>
      </div>
      <ol class="pwa-ios-steps">
        <li>
          <span class="pwa-step-badge">1</span>
          <span data-i18n="iosStep1">Tocca il pulsante Condividi (⬆️) nella barra di Safari.</span>
        </li>
        <li>
          <span class="pwa-step-badge">2</span>
          <span data-i18n="iosStep2">Scorri verso il basso e tocca «Aggiungi alla schermata Home» (➕).</span>
        </li>
        <li>
          <span class="pwa-step-badge">3</span>
          <span data-i18n="iosStep3">Tocca «Aggiungi» in alto a destra per creare l'icona.</span>
        </li>
      </ol>
      <button type="button" id="pwa-ios-modal-ok" class="btn" data-i18n="iosModalOk">Ho capito</button>
    </div>
  </div>

  <!-- MENU A SCOMPARSA A DESTRA -->
  <div id="gaf-drawer-backdrop" class="side-drawer-backdrop hidden"></div>
  <aside id="gaf-side-drawer" class="side-drawer" aria-label="Menu di navigazione" hidden>
    <div class="side-drawer-head">
      <span data-i18n="portalSections">Sezioni del portale</span>
      <button type="button" id="btn-chiudi-menu" class="side-drawer-close" aria-label="Chiudi menu">✕</button>
    </div>
    <nav class="side-drawer-list">
      <button type="button" id="drawer-home-btn" class="drawer-item hidden" data-sezione="notizie" data-i18n="homeTimeline">← Home (Timeline)</button>
      <button type="button" class="drawer-item" data-sezione="storia" data-i18n="history">Storia</button>
      <button type="button" class="drawer-item" data-sezione="attivita" data-i18n="councilActivity">Attività consiliare</button>
      <button type="button" class="drawer-item" data-sezione="scopri" data-i18n="discover">Scopri Parghelia</button>
      <button type="button" class="drawer-item" data-sezione="piazza" data-i18n="privateReports">Segnalazioni riservate</button>
      <button type="button" id="drawer-install-btn" class="drawer-item drawer-item-install hidden" data-i18n="installAppMenu">📲 Installa l'App sul telefono</button>
    </nav>

    <!-- CONTROLLI LINGUA E AREA RISERVATA NEL DRAWER (VISIBILI SU MOBILE) -->
    <div class="side-drawer-footer mobile-only-controls">
      <div class="language-switch drawer-language-switch" role="group" aria-label="Language">
        <button type="button" class="language-btn active" data-language="it" aria-pressed="true">IT</button>
        <button type="button" class="language-btn" data-language="en" aria-pressed="false">EN</button>
      </div>
      <a href="/admin.html" id="btn-area-riservata-drawer" class="btn-area-riservata drawer-area-btn" data-i18n="reserved">Area riservata</a>
    </div>
  </aside>

  <main id="main-container" class="home-main">
    <div id="esito-globale" class="alert hidden"></div>

    <!-- SEZIONE 1: HOME / NOTIZIE -->
    <section id="sez-notizie">
      <div id="home-tourism-intro" class="card home-tourism-intro hidden">
        <span class="scopri-badge" data-i18n="welcomeBadge">Costa degli Dei · Calabria</span>
        <h2 data-i18n="welcomeTitle">Discover Parghelia</h2>
        <p data-i18n="welcomeText">Explore the village, its history, beaches and coastal paths. Use the map to find places of interest and plan your visit.</p>
        <div class="scopri-actions">
          <button type="button" id="home-open-map" class="btn btn-inline" data-i18n="exploreMap">Explore the map</button>
          <button type="button" id="home-open-history" class="btn btn-inline" data-i18n="villageHistory">Village history</button>
        </div>
      </div>
      <div class="card gruppo-box" id="home-facebook-feed">
        <div class="fb-wrap">
          <iframe
            src="https://www.facebook.com/plugins/page.php?href=https%3A%2F%2Fwww.facebook.com%2Fguardarealfuturo2023%2F&tabs=timeline&width=360&height=720&small_header=true&adapt_container_width=true&hide_cover=true&show_facepile=false"
            scrolling="yes"
            frameborder="0"
            allowfullscreen="true"
            allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share">
          </iframe>
        </div>
      </div>
    </section>

    <!-- SEZIONE 2: STORIA E ATTIVITÀ CONSILIARE (MENU VERTICALE A SINISTRA FILTRATO) -->
    <section id="sez-scopri" class="hidden">
      <div class="scopri-layout">
        <nav class="scopri-sidebar" aria-label="Argomenti">
          <button type="button" class="scopri-nav-btn active" data-gruppo="storia" data-argomento="storia" data-i18n="history1905">Storia e 1905–1926</button>
          <button type="button" class="scopri-nav-btn" data-gruppo="storia" data-argomento="territorio" data-i18n="coastPaths">Territorio e Scittarei</button>
          <button type="button" class="scopri-nav-btn hidden" data-gruppo="attivita" data-argomento="attivita">Attività consiliare</button>
          <button type="button" class="scopri-nav-btn hidden" data-gruppo="attivita" data-argomento="regole">Statuto e Regolamenti</button>
          <button type="button" class="scopri-nav-btn hidden" data-gruppo="attivita" data-argomento="bilancio">Bilancio e variazioni</button>
        </nav>

        <div id="scopri-scheda" class="scopri-content"></div>
      </div>
    </section>

    <!-- SEZIONE 3: SCOPRI PARGHELIA (MAPPA INTERATTIVA) -->
    <section id="sez-mappa" class="hidden">
      <div class="card mappa-card">
        <div class="mappa-header-row">
          <div>
            <span class="scopri-badge" data-i18n="mapBadge">Mappa interattiva · OpenStreetMap</span>
            <h2 data-i18n="discover">Scopri Parghelia</h2>
          </div>
          <button type="button" id="btn-mia-posizione" class="btn-geolocate" aria-label="Mostra la mia posizione sulla mappa">
            <span aria-hidden="true">📍</span>
            <span id="btn-mia-posizione-label" data-i18n="myLocation">La mia posizione</span>
          </button>
        </div>
        <p class="meta" data-i18n="mapHelp">Tocca un filtro o un segnaposto sulla mappa per aprire la scheda del luogo e avviare le indicazioni su Google Maps.</p>

        <div id="mappa-filtri" class="mappa-filtri" role="group" aria-label="Filtra luoghi per categoria">
          <button type="button" class="filtro-btn active" data-categoria="Tutti" data-i18n="all">Tutti</button>
          <button type="button" class="filtro-btn" data-categoria="Spiagge" data-i18n="beaches">Spiagge</button>
          <button type="button" class="filtro-btn" data-categoria="Luoghi storici" data-i18n="historicPlaces">Luoghi storici</button>
          <button type="button" class="filtro-btn" data-categoria="Parcheggi" data-i18n="parking">Parcheggi</button>
          <button type="button" class="filtro-btn" data-categoria="Servizi" data-i18n="services">Servizi</button>
          <button type="button" class="filtro-btn" data-categoria="Accessi al mare" data-i18n="seaAccess">Accessi al mare</button>
        </div>

        <div id="gaf-mappa-box" class="gaf-mappa-box" aria-label="Mappa interattiva di Parghelia"></div>
        <div id="gaf-luogo-scheda" class="luogo-scheda"></div>
      </div>
    </section>

    <!-- SEZIONE 4: SEGNALAZIONI RISERVATE AI CONSIGLIERI -->
    <section id="sez-piazza" class="hidden">
      <div class="card">
        <h2>Invia una segnalazione riservata</h2>
        <p class="meta">Le segnalazioni inviate non vengono pubblicate sul sito: restano riservate ai consiglieri di Guardare al Futuro per esame e attività istituzionale.</p>
        <select id="post-categoria">
          <option value="Acqua e Reti">Acqua e Reti</option>
          <option value="Viabilità e Decoro">Viabilità e Decoro</option>
          <option value="Ambiente e Rifiuti">Ambiente e Rifiuti</option>
          <option value="Proposte e Idee">Proposte e Idee</option>
          <option value="Segnalazione generica">Segnalazione generica</option>
        </select>
        <input type="text" id="post-titolo" placeholder="Titolo breve" maxlength="120" />
        <textarea id="post-contenuto" rows="4" placeholder="Descrivi luogo, data e fatti in modo chiaro (evita dati personali non necessari)..."></textarea>
        <label for="post-foto" class="foto-label">Allega una foto (opzionale – JPG, PNG, WebP, max 4 MB)</label>
        <input type="file" id="post-foto" accept="image/jpeg,image/png,image/webp" />
        <div class="cf-turnstile" data-sitekey="0x4AAAAAAGjET3jVeKaGQS9m"></div>
        <div class="gdpr-note">
          <strong>Informativa riservatezza (GDPR):</strong> le segnalazioni e gli eventuali allegati sono trasmessi in forma riservata al gruppo consiliare <em>"Guardare al Futuro"</em> di Parghelia esclusivamente per finalità di sindacato ispettivo e attività consiliare, senza pubblicazione sul portale. Non inserire dati personali di terzi non necessari; le immagini allegate vengono ripulite dei metadati tecnici (es. EXIF/GPS).
        </div>
        <button type="button" id="btn-invia-post" class="btn">Invia segnalazione riservata</button>
      </div>
    </section>

    <footer class="site-footer">
      <p id="site-footer-text" data-i18n="footer">Guardare al Futuro – Gruppo Consiliare Comune di Parghelia</p>
    </footer>
  </main>

  <!-- BARRA DI NAVIGAZIONE INFERIORE MOBILE-FIRST (PWA): Notizie, Segnala, Mappa, Menu -->
  <nav id="gaf-bottom-nav" class="gaf-bottom-nav" aria-label="Navigazione rapida">
    <button type="button" class="bottom-nav-item active" data-sezione="notizie" aria-current="page">
      <span class="bottom-nav-icon" aria-hidden="true">📰</span>
      <span class="bottom-nav-label" data-i18n="navNews">Notizie</span>
    </button>
    <button type="button" class="bottom-nav-item" data-sezione="piazza">
      <span class="bottom-nav-icon" aria-hidden="true">📩</span>
      <span class="bottom-nav-label" data-i18n="navReport">Segnala</span>
    </button>
    <button type="button" class="bottom-nav-item" data-sezione="scopri">
      <span class="bottom-nav-icon" aria-hidden="true">🗺️</span>
      <span class="bottom-nav-label" data-i18n="navMap">Mappa</span>
    </button>
    <button type="button" id="bottom-nav-menu-btn" class="bottom-nav-item" aria-expanded="false" aria-controls="gaf-side-drawer">
      <span class="bottom-nav-icon" aria-hidden="true">☰</span>
      <span class="bottom-nav-label" data-i18n="menu">Menu</span>
    </button>
  </nav>

  <!-- WIDGET CHAT FLOTTANTE IN BASSO A DESTRA -->
  <div id="gaf-chat-widget" class="gaf-chat-widget">
    <div id="gaf-chat-panel" class="gaf-chat-panel" hidden>
      <div class="gaf-chat-header">
        <strong>Chat Parghelia</strong>
        <button id="gaf-chat-close" class="gaf-chat-close" type="button" aria-label="Chiudi chat">✕</button>
      </div>

      <div class="gaf-chat-disclaimer" data-i18n="chatDisclaimer">
        Assistente automatico su archivio caricato: verifica sempre le fonti originali.
      </div>

      <div id="gaf-chat-messages" class="gaf-chat-messages">
        <div class="gaf-msg gaf-msg-bot" id="chat-welcome" data-i18n="chatWelcome">Ciao! Chiedimi pure informazioni su Parghelia, storia, ricostruzione del 1905–1926 o articoli recenti.</div>
      </div>

      <form id="gaf-chat-form" class="gaf-chat-form">
        <input
          id="gaf-chat-input"
          type="text"
          maxlength="600"
          placeholder="Scrivi una domanda..." data-i18n-placeholder="chatPlaceholder"
          autocomplete="off"
          required
        />
        <button type="submit" data-i18n="send">Invia</button>
      </form>
    </div>

    <button id="gaf-chat-toggle" class="gaf-chat-toggle" type="button" aria-expanded="false">
      💬 Chat
    </button>
  </div>

  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" crossorigin=""></script>
  <script src="/i18n.js"></script>
  <script src="/app.js"></script>
</body>
</html>
