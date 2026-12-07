import fs from "node:fs";

const inputPath = "docs/archivio_parghelia.md";
const outputPath = "scripts/seed_kb.sql";

const raw = fs.readFileSync(inputPath, "utf8");

// Divide il documento principale nelle 3 parti (# PARTE 1, # PARTE 2, # PARTE 3)
const idxParte1 = raw.indexOf("# PARTE 1:");
const idxParte2 = raw.indexOf("# PARTE 2:");
const idxParte3 = raw.indexOf("# PARTE 3:");

if (idxParte1 === -1 || idxParte2 === -1 || idxParte3 === -1) {
  throw new Error("Intestazioni '# PARTE 1:', '# PARTE 2:' o '# PARTE 3:' non trovate nel file .md");
}

const sezioni = [
  {
    slug: "parghelia-storia-1905",
    titolo: "Storia di Parghelia Vecchia, Velieri e Terremoto dell'8 Settembre 1905",
    contenuto: raw.slice(idxParte1, idxParte2).trim()
  },
  {
    slug: "parghelia-ricostruzione-meligrana",
    titolo: "La ricostruzione di Parghelia (1905-1926) - Saggio di Luciano Meligrana e Piano Bedarida",
    contenuto: raw.slice(idxParte2, idxParte3).trim()
  },
  {
    slug: "parghelia-rassegna-stampa-2025-2026",
    titolo: "Rassegna stampa Parghelia 2025-2026: Consiglio Comunale, Bilancio, CIS, Soprintendenza, Acqua e Ambiente",
    contenuto: raw.slice(idxParte3).trim()
  }
];

// Documenti aggiuntivi nella cartella docs/
const documentiExtra = [
  {
    file: "docs/bilancio-delibere-2025-2026.md",
    slug: "parghelia-bilancio-delibere-2025-2026",
    titolo: "Bilancio di Previsione 2026-2028, Rendiconto 2025, Variazioni, TARI e Delibere di Consiglio e Giunta di Parghelia"
  },
  {
    file: "docs/statuto-regolamenti-parghelia.md",
    slug: "parghelia-statuto-regolamenti",
    titolo: "Statuto Comunale, Regolamento del Consiglio Comunale e Principali Regolamenti del Comune di Parghelia"
  }
];

for (const doc of documentiExtra) {
  if (fs.existsSync(doc.file)) {
    sezioni.push({
      slug: doc.slug,
      titolo: doc.titolo,
      contenuto: fs.readFileSync(doc.file, "utf8").trim()
    });
  } else {
    console.warn(`Attenzione: file non trovato e saltato -> ${doc.file}`);
  }
}

function escapeSql(str) {
  return `'${String(str).replace(/'/g, "''")}'`;
}

const sqlLines = [
  `CREATE TABLE IF NOT EXISTS kb_docs (`,
  `  id INTEGER PRIMARY KEY AUTOINCREMENT,`,
  `  slug TEXT UNIQUE NOT NULL,`,
  `  titolo TEXT NOT NULL,`,
  `  contenuto_md TEXT NOT NULL,`,
  `  aggiornato_il TEXT DEFAULT CURRENT_TIMESTAMP`,
  `);`,
  ``
];

for (const s of sezioni) {
  sqlLines.push(
    `INSERT INTO kb_docs (slug, titolo, contenuto_md, aggiornato_il) VALUES (${escapeSql(s.slug)}, ${escapeSql(s.titolo)}, ${escapeSql(s.contenuto)}, CURRENT_TIMESTAMP) ` +
    `ON CONFLICT(slug) DO UPDATE SET titolo = excluded.titolo, contenuto_md = excluded.contenuto_md, aggiornato_il = CURRENT_TIMESTAMP;`
  );
}

fs.writeFileSync(outputPath, sqlLines.join("\n"), "utf8");
console.log(`Generato ${outputPath} con ${sezioni.length} documenti.`);
