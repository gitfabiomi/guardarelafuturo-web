// Bonifica di docs/archivio_parghelia.md (stampe PDF di articoli web).
// Uso: node scripts/bonifica-archivio.mjs [input.md] [cartella_output]
// Non modifica mai l'originale. Scrive:
//   <out>/<data>-<slug>.md   un file per articolo, con front matter (fonte, url, data, classificazione)
//   <out>/_scartati.md       tutto ciò che è stato tolto, con il motivo (da rivedere a mano)
//   <out>/_report.md         riepilogo numerico e controllo di copertura
import fs from "node:fs";
import path from "node:path";

const IN = process.argv[2] ?? "docs/archivio_parghelia.md";
const OUT = process.argv[3] ?? "docs/kb";
const raw = fs.readFileSync(IN, "utf8").replace(/\r/g, "");

const MESI = ["gennaio","febbraio","marzo","aprile","maggio","giugno","luglio","agosto","settembre","ottobre","novembre","dicembre"];

// ---------- 1. Rimozione HTML (conservando gli URL di fonte) ----------
let txt = raw
  .replace(/<div[^>]*>\s*<p[^>]*>\s*(https?:\/\/[^<\s]+)\s*<\/p>\s*<\/div>/g, "\n@@URL@@ $1\n")
  .replace(/<div[\s\S]*?<\/div>/g, "\n")
  .replace(/<[^>]+>/g, " ");
const righe0 = txt.split("\n").map(l => l.replace(/\s+/g, " ").trim()).filter(Boolean);
// una riga lunga che non finisce con punteggiatura e continua in minuscolo è un paragrafo spezzato dalla stampa
const lines = [];
for (const l of righe0) {
  const p = lines[lines.length - 1];
  const isMeta = x => /^(# |@@URL@@|_{3}|\[)/.test(x) || /^\d{2}\/\d{2}\/\d{2}, /.test(x);
  if (p && !isMeta(p) && !isMeta(l) && p.length >= 60 && !/[.!?»”:]$/.test(p) && /^[a-zà-ù]/.test(l)) lines[lines.length - 1] = `${p} ${l}`;
  else lines.push(l);
}

// ---------- 2. Regole ----------
const NOISE_LINE = [
  /^_{3,}$/, /^\d{2}\/\d{2}\/\d{2}, \d{2}:\d{2}$/, /^\[Continua in basso\]$/i, /^\[page\d+\]$/i,
  /^Iscriviti$/i, /^Se vuoi ricevere gratuitamente/i, /^lascia il tuo indirizzo/i,
  /^(TELEVISIONE|PIÙ LETTI|NUOVO NEGOZIO|DI REDAZIONE|Ti potrebbe interessare\.*|Continua a leggere|alla N|Cookie Policy.*)$/i,
  /^TAG /i, /^Tutti gli articoli/i, /^\d{1,2}$/, /^: il$/, /^scaric…$/,
];
const KICKER = /^# [A-ZÀ-Ù' ]{4,30}$/; // "# I LAVORI", "# POLEMICA POLITICA"...
const PERTINENTE = /parghelia|comun[ea]|consigli|sindac|landro|opposizion|minoranz|maggioranz|guardare al futuro|bilanci|\bcis\b|soprintendenz|bardano|acqua|fogn|assessor|delibera|vallone|cutuli|\bmuro|torrente|costa dei monaci|arpacal|\basp\b|prefettur|antimafia|\btari\b|pnrr|finanziament|cimiter|litorale|balneazione|dimission|appalt|regolament|statuto|1905|bedarida|michelino/i;
const ESTRANEO = /Volpe|Diaco|Lucarelli|Bonus Tetto|idraulic|Fuugu|cucchiaio|spaccio|accoltell|tentato omicidio|ladri in casa|Pronto soccorso/i;
const CORROTTO = /CRONACA|ATTUALITÀ|CCRoa|[a-zà-ù]{1,3}[A-ZÀ-Ù]{3,}[a-zà-ù]/; // colonne di pagina fuse
const INCOLLATO = /[a-zà-ù]{22,}/;                                              // parole attaccate dal PDF

const norm = s => s.toLowerCase().replace(/[^a-zà-ù0-9]+/g, " ").trim();
const repara = s => s
  .replace(/([a-zà-ù]{2})([A-ZÀ-Ù][a-zà-ù])/g, "$1 $2")
  .replace(/([a-zà-ù]{2})([,;:])([A-Za-zÀ-Ùà-ù«“"])/g, "$1$2 $3")
  .replace(/([a-zà-ù]{2})\.([A-ZÀ-Ù«“])/g, "$1. $2");

// ---------- 3. Segmentazione in articoli ----------
const isStart = l => /^# /.test(l) && l.length > 55 && /parghelia/i.test(l) && !/CRONACA/.test(l) && !/^# Parghelia[^,]*\bTAG/.test(l);
const articoli = new Map(); // titoloNorm -> {titolo, righe[], urls[]}
let cur = null;
for (const l of lines) {
  if (isStart(l)) {
    const titolo = l.slice(2).trim();
    const k = norm(titolo);
    if (!articoli.has(k)) articoli.set(k, { titolo, righe: [], urls: [], dup: 0 });
    else articoli.get(k).dup++;
    cur = articoli.get(k);
    continue;
  }
  if (!cur) continue;
  if (l.startsWith("@@URL@@")) { cur.urls.push(l.slice(8)); continue; }
  cur.righe.push(l);
}

// ---------- 4. Pulizia per articolo ----------
const scartati = []; // {art, motivo, testo}
const visti = new Set();
const statistiche = [];
fs.mkdirSync(OUT, { recursive: true });

for (const a of articoli.values()) {
  let data = null;
  const corpo = [];
  let incollati = 0, tenuti = 0, scartatiN = 0;
  const scarta = (motivo, testo) => { scartatiN++; scartati.push({ art: a.titolo, motivo, testo }); };

  for (const l0 of a.righe) {
    const m = l0.match(new RegExp(`^(\\d{1,2}) (${MESI.join("|")}) (20\\d\\d)`, "i"));
    if (m) { data ??= `${m[3]}-${String(MESI.indexOf(m[2].toLowerCase()) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`; continue; }
    if (NOISE_LINE.some(r => r.test(l0)) || KICKER.test(l0)) continue;
    if (norm(l0) === norm(a.titolo)) continue; // intestazione ripetuta dalla stampa

    const isH = l0.startsWith("# ");
    const l = repara(isH ? l0.slice(2) : l0);
    if (!isH && l.length < 40) { scarta("frammento", l); continue; }
    if (ESTRANEO.test(l) && !/parghelia|sindac|consiglio comunale/i.test(l)) { scarta("estraneo/pubblicità", l); continue; }
    if (CORROTTO.test(l)) { scarta("testo corrotto (colonne fuse)", l); continue; }
    if (!PERTINENTE.test(l) && !PERTINENTE.test(l.replace(/\s/g, "")) && l.length < 160) { scarta("non pertinente", l); continue; }
    const k = norm(l);
    if (visti.has(k)) { scarta("duplicato", l); continue; }
    visti.add(k);
    if (INCOLLATO.test(l)) incollati++;
    tenuti++;
    corpo.push(isH ? `## ${l}` : (INCOLLATO.test(l) ? `${l} <!-- RIVEDERE: parole attaccate -->` : l));
  }

  const url = a.urls.sort((x, y) => y.length - x.length)[0] ?? "";
  const qualita = tenuti === 0 ? "vuoto" : incollati / tenuti > 0.25 ? "da_rivedere" : "ok";
  const slug = norm(a.titolo).split(" ").slice(0, 8).join("-");
  const file = `${data ?? "senza-data"}-${slug}.md`;
  const fm = [
    "---", `titolo: "${a.titolo.replace(/"/g, "'")}"`, "fonte: Il Vibonese", `url: ${url || "n.d."}`, `data: ${data ?? "n.d."}`,
    "categoria: rassegna-stampa", "classificazione: stampa-locale (non ufficiale)",
    "contiene_posizioni_di_parte: true", `qualita_testo: ${qualita}`, "---", "",
  ].join("\n");
  if (tenuti > 0) fs.writeFileSync(path.join(OUT, file), `${fm}# ${a.titolo}\n\n${corpo.join("\n\n")}\n`);
  statistiche.push({ titolo: a.titolo, file, data, tenuti, scartatiN, incollati, qualita, dup: a.dup, url: !!url });
}

// ---------- 5. Scarti e report ----------
const perMotivo = {};
for (const s of scartati) (perMotivo[s.motivo] ??= []).push(s);
let sc = "# Contenuti scartati (da rivedere a mano)\n";
for (const [m, arr] of Object.entries(perMotivo)) {
  sc += `\n## ${m} (${arr.length})\n`;
  for (const s of arr) sc += `- [${s.art.slice(0, 40)}…] ${s.testo.slice(0, 220)}\n`;
}
fs.writeFileSync(path.join(OUT, "_scartati.md"), sc);

const pulito = fs.readdirSync(OUT).filter(f => /^\d|^senza/.test(f)).map(f => fs.readFileSync(path.join(OUT, f), "utf8")).join("\n");
const COPERTURA = ["1905", "Meligrana", "Bedarida", "Michelino", "Fitili", "Costa dei Monaci", "Statuto", "Soprintendenza", "CIS", "Bardano", "TARI"];
let rep = `# Report bonifica\n\n- Input: ${IN} (${raw.length} caratteri, ${raw.split("\n").length} righe)\n- Articoli distinti: ${statistiche.length} (copie duplicate scartate: ${statistiche.reduce((n, s) => n + s.dup, 0)})\n- Testo pulito: ${pulito.length} caratteri\n\n`;
rep += "| Data | Articolo | Par. tenuti | Scartati | Qualità | URL |\n|---|---|---|---|---|---|\n";
for (const s of statistiche) rep += `| ${s.data ?? "n.d."} | ${s.titolo.slice(0, 70)} | ${s.tenuti} | ${s.scartatiN} | ${s.qualita} | ${s.url ? "sì" : "no"} |\n`;
rep += "\n## Scarti per motivo\n" + Object.entries(perMotivo).map(([m, a]) => `- ${m}: ${a.length}`).join("\n");
rep += "\n\n## Copertura tematica nel testo pulito\n" + COPERTURA.map(k => `- ${k}: ${(pulito.match(new RegExp(k, "gi")) ?? []).length} occorrenze`).join("\n") + "\n";
fs.writeFileSync(path.join(OUT, "_report.md"), rep);
console.log(rep);
