import fs from "node:fs";

const inputPath = "docs/archivio_parghelia.md";
const outputPath = "scripts/seed_kb.sql";

const raw = fs.readFileSync(inputPath, "utf8");

// Divide il documento nelle 3 parti principali (# PARTE 1, # PARTE 2, # PARTE 3)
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
