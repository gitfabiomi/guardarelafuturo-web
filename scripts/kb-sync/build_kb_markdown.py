"""Pipeline batch locale (Opzione B incrementale) per costruire la KB curata di Guardare al Futuro.

Flusso:
  1. Legge file selezionati (PDF / DOCX / MD / TXT) da una cartella locale o singolo file.
  2. Esclude sempre cartelle/file PEC (10_PEC_Legalmail, *.eml, daticert.xml, pec_metadati.json).
  3. Per i PDF privi di testo selezionabile esegue OCRmyPDF (-l ita --skip-text).
  4. Converte in Markdown strutturato con Docling (se installato nel venv).
  5. Scrive frontmatter YAML obbligatorio (id, titolo, tipo, anno, data, ufficio, protocollo, drive_url, sha256, stato: verificato)
     e deduplica per SHA-256.
  6. Opzionalmente genera un file SQL (--sql-out) o fa upsert diretto in D1 kb_chunks (--upload-d1),
     preservando sempre url_fonte e i metadati.

Uso di esempio:
  python3 scripts/kb-sync/build_kb_markdown.py --input ./atti_selezionati --output ./docs/kb_pronti --sql-out ./scripts/seed_kb_chunks.sql
  python3 scripts/kb-sync/build_kb_markdown.py --input ./atto.pdf --output ./docs/kb_pronti --drive-url "https://drive.google.com/file/d/.../view" --tipo "Delibera C.C." --upload-d1
"""

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

ESTENSIONI_AMMESSE = {".pdf", ".docx", ".md", ".txt"}
ESCLUSIONI_PATH = ("10_pec_legalmail", "kb_chatbot", "/_indice/", "da_sistemare")
ESCLUSIONI_FILE = ("daticert.xml", "pec_metadati.json")


def is_escluso(file_path):
    p = str(file_path).lower().replace("\\", "/")
    name = file_path.name.lower()
    if any(tok in p for tok in ESCLUSIONI_PATH):
        return True
    if name in ESCLUSIONI_FILE or name.endswith(".eml") or name.endswith("_metadati.json"):
        return True
    return False


def slugify(text):
    s = re.sub(r"[^a-zA-Z0-9]+", "-", text.lower()).strip("-")
    return s[:80] or "documento"


def calcola_sha256(file_path):
    h = hashlib.sha256()
    with open(file_path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def estrai_metadati_da_nome(file_path):
    name = file_path.name
    lower = name.lower()
    data = ""
    m_iso = re.search(r"(?:^|\D)(20[12]\d)[-_/](0[1-9]|1[0-2])[-_/](0[1-9]|[12]\d|3[01])(?:\D|$)", name)
    if m_iso:
        data = f"{m_iso.group(1)}-{m_iso.group(2)}-{m_iso.group(3)}"
    else:
        m_it = re.search(r"(?:^|\D)(0[1-9]|[12]\d|3[01])[-_/](0[1-9]|1[0-2])[-_/](20[12]\d)(?:\D|$)", name)
        if m_it:
            data = f"{m_it.group(3)}-{m_it.group(2)}-{m_it.group(1)}"

    anno = data[:4] if data else ""
    if not anno:
        m_anno = re.search(r"\b(20[12]\d)\b", name)
        anno = m_anno.group(1) if m_anno else ""

    m_prot = re.search(r"_(\d{7,9})_|prot[^0-9]{0,5}(\d{3,9})", lower)
    protocollo = (m_prot.group(1) or m_prot.group(2)) if m_prot else ""

    tipo = "Documento"
    if "delibera" in lower and ("c.c" in lower or "consiglio" in lower or "_cc_" in lower):
        tipo = "Delibera C.C."
    elif "delibera" in lower and ("g.c" in lower or "g.m" in lower or "giunta" in lower or "_gc_" in lower):
        tipo = "Delibera G.C."
    elif "determin" in lower:
        tipo = "Determina"
    elif "bilanci" in lower or "rendicont" in lower or "variazion" in lower:
        tipo = "Bilancio"
    elif "parere" in lower or "revisor" in lower:
        tipo = "Parere Revisore"
    elif "statut" in lower or "regolament" in lower:
        tipo = "Statuto/Regolamento"

    ufficio = "Non indicato"
    if re.search(r"finanziar|tribut|bilanci|ragioneri|revisor|fcde|movimentazion", lower):
        ufficio = "Area Finanziaria"
    elif re.search(r"tecnic|ll\.?pp|urbanist|edilizi|lavori|idric|fognar|ambiente|rifiut", lower):
        ufficio = "Area Tecnica"
    elif re.search(r"polizia|vigilanz|cerbero|sanzion", lower):
        ufficio = "Polizia Locale"
    elif re.search(r"amministrativ|anagraf|elettoral|protocoll|personale", lower):
        ufficio = "Area Amministrativa"

    titolo = re.sub(r"[-_]+", " ", file_path.stem).strip()[:160]
    return {"titolo": titolo, "tipo": tipo, "anno": anno, "data": data, "ufficio": ufficio, "protocollo": protocollo}


def pdf_ha_testo_selezionabile(pdf_path, min_chars=80):
    try:
        from pypdf import PdfReader
        reader = PdfReader(str(pdf_path))
        tot = 0
        for page in reader.pages[:5]:
            tot += len((page.extract_text() or "").strip())
            if tot >= min_chars:
                return True
        return False
    except Exception:
        if shutil.which("pdftotext"):
            res = subprocess.run(["pdftotext", "-l", "3", str(pdf_path), "-"], capture_output=True, text=True, check=False)
            return res.returncode == 0 and len(res.stdout.strip()) >= min_chars
        return False


def esegui_ocrmypdf_se_necessario(pdf_path, tmp_dir):
    if pdf_ha_testo_selezionabile(pdf_path):
        return pdf_path
    if not shutil.which("ocrmypdf"):
        raise RuntimeError(
            "PDF privo di testo selezionabile ma 'ocrmypdf' non è installato. "
            "Installa con: brew install ocrmypdf tesseract tesseract-lang poppler ghostscript"
        )
    out_pdf = Path(tmp_dir) / f"ocr_{pdf_path.name}"
    cmd = ["ocrmypdf", "-l", "ita", "--skip-text", str(pdf_path), str(out_pdf)]
    res = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if res.returncode != 0:
        raise RuntimeError(f"OCRmyPDF fallito su {pdf_path.name}: {res.stderr.strip()}")
    return out_pdf


def converti_in_markdown(file_path, tmp_dir, allow_fallback=False):
    ext = file_path.suffix.lower()
    if ext in {".md", ".txt"}:
        return file_path.read_text(encoding="utf-8", errors="replace").strip()

    sorgente = file_path
    if ext == ".pdf":
        sorgente = esegui_ocrmypdf_se_necessario(file_path, tmp_dir)

    try:
        from docling.document_converter import DocumentConverter
        converter = DocumentConverter()
        result = converter.convert(str(sorgente))
        return result.document.export_to_markdown().strip()
    except ImportError:
        if not allow_fallback:
            raise RuntimeError(
                "Modulo 'docling' non installato nel venv attivo. "
                "Installa con: pip install docling (oppure passa --allow-fallback per estrazione base pypdf/docx)."
            )
    except Exception as exc:
        if not allow_fallback:
            raise RuntimeError(f"Conversione Docling fallita su {file_path.name}: {exc}") from exc

    if ext == ".pdf":
        from pypdf import PdfReader
        reader = PdfReader(str(sorgente))
        return "\n\n".join((p.extract_text() or "").strip() for p in reader.pages).strip()
    if ext == ".docx":
        from docx import Document
        doc = Document(str(sorgente))
        return "\n\n".join(p.text.strip() for p in doc.paragraphs if p.text.strip()).strip()
    return ""


def yaml_escape(val):
    s = str(val or "").replace("\\", "\\\\").replace('"', '\\"').replace("\n", " ").strip()
    return f'"{s}"'


def carica_hash_esistenti(out_dir):
    hashes = set()
    if not out_dir.exists():
        return hashes
    for md_file in out_dir.glob("*.md"):
        try:
            testo = md_file.read_text(encoding="utf-8", errors="replace")[:1500]
            m = re.search(r'^sha256:\s*"?([0-9a-f]{64})"?', testo, re.MULTILINE | re.IGNORECASE)
            if m:
                hashes.add(m.group(1).lower())
        except Exception:
            continue
    return hashes


def spezza_in_blocchi(testo, max_chars=1100, overlap=120):
    paragrafi = [p.strip() for p in re.split(r"\n{2,}", testo) if p.strip()]
    blocchi = []
    corrente = ""
    for p in paragrafi:
        if len(corrente) + len(p) + 2 <= max_chars:
            corrente = f"{corrente}\n\n{p}".strip()
        else:
            if corrente:
                blocchi.append(corrente)
            if len(p) <= max_chars:
                coda = corrente[-overlap:] if (corrente and not p.startswith("|")) else ""
                corrente = f"{coda}\n{p}".strip()
            else:
                for i in range(0, len(p), max_chars - overlap):
                    blocchi.append(p[i : i + max_chars].strip())
                corrente = ""
    if corrente:
        blocchi.append(corrente)
    return blocchi


def sql_escape(val):
    if val is None:
        return "NULL"
    return "'" + str(val).replace("'", "''") + "'"


def estrai_drive_file_id(drive_url):
    m = re.search(r"/file/d/([A-Za-z0-9_-]{10,})", str(drive_url or ""))
    return m.group(1) if m else ""


def d1_query(sql, params=None):
    import requests
    account_id = os.environ["CF_ACCOUNT_ID"]
    api_token = os.environ["CF_API_TOKEN"]
    db_id = os.environ["CF_D1_DATABASE_ID"]
    url = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/d1/database/{db_id}/query"
    headers = {"Authorization": f"Bearer {api_token}", "Content-Type": "application/json"}
    resp = requests.post(url, headers=headers, json={"sql": sql, "params": params or []}, timeout=30)
    data = resp.json()
    if not resp.ok or not data.get("success"):
        raise RuntimeError(f"Errore D1: {data}")
    return data


def assicura_colonne_kb_chunks():
    info = d1_query("PRAGMA table_info(kb_chunks)")
    righe = info.get("result", [{}])[0].get("results", [])
    esistenti = {r.get("name") for r in righe}
    for col in ("drive_file_id", "tipo_atto", "data_atto", "ufficio", "protocollo", "sha256"):
        if col not in esistenti:
            d1_query(f"ALTER TABLE kb_chunks ADD COLUMN {col} TEXT DEFAULT ''")


def carica_chunks_d1(record, blocchi):
    assicura_colonne_kb_chunks()
    adesso = datetime.now(timezone.utc).isoformat()
    d1_query("DELETE FROM kb_chunks WHERE doc_slug = ?", [record["id"]])
    drive_file_id = estrai_drive_file_id(record["drive_url"])
    for idx, blocco in enumerate(blocchi, start=1):
        titolo_b = f"{record['titolo']} (parte {idx}/{len(blocchi)})" if len(blocchi) > 1 else record["titolo"]
        d1_query(
            """INSERT INTO kb_chunks
               (doc_slug, categoria, titolo, fonte, url_fonte, parole_chiave, contenuto, visibile, aggiornato_il,
                drive_file_id, tipo_atto, data_atto, ufficio, protocollo, sha256)
               VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)""",
            [
                record["id"],
                record["tipo"],
                titolo_b,
                record["fonte"],
                record["drive_url"] or None,
                record["parole_chiave"],
                blocco,
                adesso,
                drive_file_id,
                record["tipo"],
                record["data"],
                record["ufficio"],
                record["protocollo"],
                record["sha256"],
            ],
        )


def genera_sql_chunks(records_con_blocchi):
    adesso = datetime.now(timezone.utc).isoformat()
    righe = [
        "-- Seed idempotente generato da scripts/kb-sync/build_kb_markdown.py",
        "-- Prerequisito: colonne v2 in kb_chunks (scripts/schema_kb_chunks_v2.sql).",
        ""
    ]
    for record, blocchi in records_con_blocchi:
        righe.append(f"DELETE FROM kb_chunks WHERE doc_slug = {sql_escape(record['id'])};")
        drive_file_id = estrai_drive_file_id(record["drive_url"])
        for idx, blocco in enumerate(blocchi, start=1):
            titolo_b = f"{record['titolo']} (parte {idx}/{len(blocchi)})" if len(blocchi) > 1 else record["titolo"]
            righe.append(
                "INSERT INTO kb_chunks "
                "(doc_slug, categoria, titolo, fonte, url_fonte, parole_chiave, contenuto, visibile, aggiornato_il, "
                "drive_file_id, tipo_atto, data_atto, ufficio, protocollo, sha256) VALUES ("
                + ", ".join([
                    sql_escape(record["id"]),
                    sql_escape(record["tipo"]),
                    sql_escape(titolo_b),
                    sql_escape(record["fonte"]),
                    sql_escape(record["drive_url"] or None),
                    sql_escape(record["parole_chiave"]),
                    sql_escape(blocco),
                    "1",
                    sql_escape(adesso),
                    sql_escape(drive_file_id),
                    sql_escape(record["tipo"]),
                    sql_escape(record["data"]),
                    sql_escape(record["ufficio"]),
                    sql_escape(record["protocollo"]),
                    sql_escape(record["sha256"]),
                ])
                + ");"
            )
        righe.append("")
    return "\n".join(righe)


def main():
    parser = argparse.ArgumentParser(description="Pipeline batch OCRmyPDF + Docling -> Markdown YAML -> D1 kb_chunks")
    parser.add_argument("--input", required=True, help="File o cartella sorgente (PDF/DOCX/MD/TXT)")
    parser.add_argument("--output", default="docs/kb_pronti", help="Cartella output Markdown con frontmatter YAML")
    parser.add_argument("--sql-out", default="", help="Percorso file SQL seed opzionale per kb_chunks")
    parser.add_argument("--upload-d1", action="store_true", help="Carica direttamente in D1 via API Cloudflare")
    parser.add_argument("--drive-url", default="", help="URL Google Drive reale (usato se input è singolo file)")
    parser.add_argument("--tipo", default="", help="Override tipo atto (es. Delibera C.C., Bilancio)")
    parser.add_argument("--ufficio", default="", help="Override ufficio (es. Area Finanziaria)")
    parser.add_argument("--protocollo", default="", help="Override protocollo")
    parser.add_argument("--data", default="", help="Override data (YYYY-MM-DD)")
    parser.add_argument("--parole-chiave", default="", help="Parole chiave separate da virgola")
    parser.add_argument("--allow-fallback", action="store_true", help="Consenti fallback pypdf/docx se Docling non è installato")
    parser.add_argument("--force", action="store_true", help="Rielabora anche se lo SHA-256 esiste già in output")
    args = parser.parse_args()

    src = Path(args.input).resolve()
    out_dir = Path(args.output).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    if not src.exists():
        print(f"[ERRORE] Percorso non trovato: {src}", file=sys.stderr)
        sys.exit(1)

    candidati = [src] if src.is_file() else sorted(p for p in src.rglob("*") if p.is_file())
    file_validi = [p for p in candidati if p.suffix.lower() in ESTENSIONI_AMMESSE and not is_escluso(p)]

    if not file_validi:
        print("[INFO] Nessun file valido da elaborare (file PEC/esclusi saltati).")
        return

    hashes_visti = set() if args.force else carica_hash_esistenti(out_dir)
    records_sql = []
    elaborati = 0
    saltati = 0

    with tempfile.TemporaryDirectory() as tmp_dir:
        for file_path in file_validi:
            sha = calcola_sha256(file_path)
            if sha in hashes_visti:
                print(f"[SKIP] Duplicato SHA-256 già presente: {file_path.name} ({sha[:12]}...)")
                saltati += 1
                continue

            md_body = converti_in_markdown(file_path, tmp_dir, allow_fallback=args.allow_fallback)
            if not md_body:
                print(f"[SKIP] Nessun testo estratto: {file_path.name}")
                saltati += 1
                continue

            auto = estrai_metadati_da_nome(file_path)
            data_val = args.data or auto["data"]
            anno_val = data_val[:4] if data_val else auto["anno"]
            record = {
                "id": slugify(file_path.stem),
                "titolo": auto["titolo"],
                "tipo": args.tipo or auto["tipo"],
                "anno": anno_val,
                "data": data_val,
                "ufficio": args.ufficio or auto["ufficio"],
                "protocollo": args.protocollo or auto["protocollo"],
                "drive_url": args.drive_url if src.is_file() else "",
                "fonte": file_path.name,
                "parole_chiave": args.parole_chiave or auto["tipo"],
                "sha256": sha,
            }

            frontmatter = "\n".join([
                "---",
                f"id: {yaml_escape(record['id'])}",
                f"titolo: {yaml_escape(record['titolo'])}",
                f"tipo: {yaml_escape(record['tipo'])}",
                f"anno: {yaml_escape(record['anno'])}",
                f"data: {yaml_escape(record['data'])}",
                f"ufficio: {yaml_escape(record['ufficio'])}",
                f"protocollo: {yaml_escape(record['protocollo'])}",
                f"drive_url: {yaml_escape(record['drive_url'])}",
                f"sha256: {yaml_escape(record['sha256'])}",
                "stato: verificato",
                "---",
                ""
            ])

            out_file = out_dir / f"{record['id']}.md"
            out_file.write_text(f"{frontmatter}\n{md_body}\n", encoding="utf-8")
            hashes_visti.add(sha)

            blocchi = spezza_in_blocchi(md_body)
            records_sql.append((record, blocchi))

            if args.upload_d1:
                carica_chunks_d1(record, blocchi)
                print(f"[D1 OK] {record['id']} -> {len(blocchi)} chunk caricati")

            elaborati += 1
            print(f"[OK] {file_path.name} -> {out_file.name} ({len(blocchi)} chunk, sha256={sha[:12]})")

    if args.sql_out and records_sql:
        sql_path = Path(args.sql_out)
        sql_path.parent.mkdir(parents=True, exist_ok=True)
        sql_path.write_text(genera_sql_chunks(records_sql), encoding="utf-8")
        print(f"[SQL] Generato {sql_path} con {len(records_sql)} documenti.")

    print(f"Completato. Elaborati: {elaborati}, saltati/duplicati: {saltati}.")


if __name__ == "__main__":
    main()
