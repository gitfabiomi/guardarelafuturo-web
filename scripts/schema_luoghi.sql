CREATE TABLE IF NOT EXISTS luoghi (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  titolo TEXT NOT NULL,
  categoria TEXT NOT NULL,
  latitudine REAL NOT NULL,
  longitudine REAL NOT NULL,
  descrizione TEXT NOT NULL,
  info_utili TEXT DEFAULT '',
  foto_url TEXT DEFAULT '',
  visibile INTEGER DEFAULT 1,
  creato_il TEXT DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO luoghi (id, titolo, categoria, latitudine, longitudine, descrizione, info_utili, foto_url, visibile, creato_il)
VALUES
  (1, 'Spiaggia Michelino', 'Spiagge', 38.6746, 15.9268, 'Caletta sabbiosa incastonata sotto il costone roccioso di Parghelia, raggiungibile tramite scalinata e sentiero.', 'Accesso a piedi con scalinata; verificare condizioni del mare e segnaletica locale.', '/segnalazioni.webp', 1, '2026-12-08T10:00:00.000Z'),
  (2, 'Corso Vittorio Emanuele III e Centro Storico', 'Luoghi storici', 38.6786, 15.9219, 'Asse principale nato con la ricostruzione post-1905 e il piano del 1926, con pavimentazioni in granito e affacci sul borgo.', 'Passeggiata centrale; area soggetta a tutele storico-paesaggistiche e ordinanze viarie.', '/scopri.webp', 1, '2026-12-08T10:01:00.000Z'),
  (3, 'Piazza Europa e Municipio', 'Servizi', 38.6793, 15.9225, 'Spazio civico centrale di Parghelia dove ha sede il Comune.', 'Piazza Europa 1, 89861 Parghelia (VV). Riferimento istituzionale e incontri pubblici.', '/sfondo.png', 1, '2026-12-08T10:02:00.000Z'),
  (4, 'Accesso al Mare Scittareu / Portosalvo', 'Accessi al mare', 38.6774, 15.9196, 'Antico percorso murato che collega l''area del Santuario di Portosalvo verso il tratto costiero.', 'Percorso storico pedonale/murato; verificare accessibilità e varchi sul posto.', '/segnalazioni.webp', 1, '2026-12-08T10:03:00.000Z'),
  (5, 'Area Sosta Centro / Via stazione', 'Parcheggi', 38.6789, 15.9204, 'Punto di riferimento per la sosta veicolare in prossimità del centro urbano.', 'Verificare segnaletica oraria, eventuali strisce blu e ordinanze stagionali.', '/sfondo.png', 1, '2026-12-08T10:04:00.000Z');
