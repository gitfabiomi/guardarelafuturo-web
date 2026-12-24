import hashlib
import json
import os
import re
import subprocess
import tempfile
from datetime import datetime, timezone
from pathlib import Path

import requests
from docx import Document
from pdf2image import convert_from_path
from pypdf import PdfReader
import pytesseract

CF_ACCOUNT_ID = os.environ["CF_ACCOUNT_ID"]
CF_API_TOKEN = os.environ["CF_API_TOKEN"]
CF_D1_DATABASE_ID = os.environ["CF_D1_DATABASE_ID"]

RCLONE_REMOTE = os.environ.get("RCLONE_REMOTE", "gdrive_kb")
RCLONE_PATH = os.environ.get("RCLONE_PATH", "").strip().lstrip("/")
SRC_FOLDER = f"{RCLONE_REMOTE}:{RCLONE_PATH}"
DST_FOLDER = f"{RCLONE_REMOTE}:KB_PRONTI"

# Perimetro esplicito per l'ingestione automatica del testo in kb_chunks.
# Le cartelle/file PEC (10_PEC_Legalmail, *.eml, daticert.xml, pec_metadati.json) sono SEMPRE escluse.
KB_INCLUDE_PREFIXES = tuple(
    p.strip().lower().strip("/")
    for p in os.environ.get("KB_INCLUDE_PREFIXES", "KB_PRONTI,KB_GREZZI").split(",")
    if p.strip()
)
KB_EXCLUDED_TOKENS = ("10_pec_legalmail", "kb_chatbot", "/_indice/", "da_sistemare")
KB_EXCLUDED_FILES = ("daticert.xml", "pec_metadati.json")

STATE_FILE = Path("state/processed_files.json")
ESTENSIONI_AMMESSE = {".pdf", ".docx", ".txt", ".md"}


def is_ammesso_in_kb(rel_path):
    p = str(rel_path or "").lower().replace("\\", "/")
    name = Path(p).name
    if any(tok in p for tok in KB_EXCLUDED_TOKENS):
        return False
    if name in KB_EXCLUDED_FILES or name.endswith(".eml") or name.endswith("_metadati.json"):
        return False
    if not KB_INCLUDE_PREFIXES:
        return True
    return any(p == pref or p.startswith(f"{pref}/") for pref in KB_INCLUDE_PREFIXES)


def calcola_sha256(file_path):
    h = hashlib.sha256()
    with open(file_path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def estrai_metadati_atto(rel_path):
    name = Path(rel_path).name
    lower = f"{rel_path}".lower()
    data_atto = ""
    m_iso = re.search(r"(?:^|\D)(20[12]\d)[-_/](0[1-9]|1[0-2])[-_/](0[1-9]|[12]\d|3[01])(?:\D|$)", name)
    if m_iso:
        data_atto = f"{m_iso.group(1)}-{m_iso.group(2)}-{m_iso.group(3)}"
    else:
        m_it = re.search(r"(?:^|\D)(0[1-9]|[12]\d|3[01])[-_/](0[1-9]|1[0-2])[-_/](20[12]\d)(?:\D|$)", name)
        if m_it:
            data_atto = f"{m_it.group(3)}-{m_it.group(2)}-{m_it.group(1)}"

    m_prot = re.search(r"_(\d{7,9})_|prot[^0-9]{0,5}(\d{3,9})", lower)
    protocollo = (m_prot.group(1) or m_prot.group(2)) if m_prot else ""

    tipo_atto = "Documento"
    if "delibera" in lower and ("c.c" in lower or "consiglio" in lower or "_cc_" in lower):
        tipo_atto = "Delibera C.C."
    elif "delibera" in lower and ("g.c" in lower or "g.m" in lower or "giunta" in lower or "_gc_" in lower):
        tipo_atto = "Delibera G.C."
    elif "determin" in lower:
        tipo_atto = "Determina"
    elif "bilanci" in lower or "rendicont" in lower or "variazion" in lower:
        tipo_atto = "Bilancio"
    elif "parere" in lower or "revisor" in lower:
        tipo_atto = "Parere Revisore"

    ufficio = "Non indicato"
    if re.search(r"finanziar|tribut|bilanci|ragioneri|revisor|fcde|movimentazion", lower):
        ufficio = "Area Finanziaria"
    elif re.search(r"tecnic|ll\.?pp|urbanist|edilizi|lavori|idric|fognar|ambiente|rifiut", lower):
        ufficio = "Area Tecnica"
    elif re.search(r"polizia|vigilanz|cerbero|sanzion", lower):
        ufficio = "Polizia Locale"
    elif re.search(r"amministrativ|anagraf|elettoral|protocoll|personale", lower):
        ufficio = "Area Amministrativa"

    return {
        "tipo_atto": tipo_atto,
        "data_atto": data_atto,
        "ufficio": ufficio,
        "protocollo": protocollo,
    }


def run_cmd(cmd):
    res = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if res.returncode != 0:
        raise RuntimeError(f"Comando fallito ({' '.join(cmd)}): {res.stderr.strip()}")
    return res.stdout


def load_state():
    if STATE_FILE.exists():
        return json.loads(STATE_FILE.read_text(encoding="utf-8"))
    return {}


def save_state(state):
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    STATE_FILE.write_text(json.dumps(state, indent=2, ensure_ascii=False), encoding="utf-8")


def slugify(text):
    s = re.sub(r"[^a-zA-Z0-9]+", "-", text.lower()).strip("-")
    return s[:80] or "documento"


def estrai_testo_pdf(pdf_path):
    reader = PdfReader(str(pdf_path))
    pagine_md = []
    for idx, page in enumerate(reader.pages, start=1):
        testo = (page.extract_text() or "").strip()
        if len(testo) < 40:
            immagini = convert_from_path(str(pdf_path), first_page=idx, last_page=idx, dpi=200)
            if immagini:
                testo_ocr = pytesseract.image_to_string(immagini[0], lang="ita").strip()
                if testo_ocr:
                    testo = testo_ocr
                else:
                    testo = "[Pagina scansionata non leggibile automaticamente - da rivedere]"
        pagine_md.append(f"<!-- Pagina {idx} -->\n{testo}")
    return "\n\n".join(pagine_md).strip()


def estrai_testo_docx(docx_path):
    doc = Document(str(docx_path))
    righe = []
    for p in doc.paragraphs:
        t = p.text.strip()
        if t:
            righe.append(t)
    for table in doc.tables:
        righe.append("")
        for r_idx, row in enumerate(table.rows):
            celle = [c.text.strip().replace("\n", " ") for c in row.cells]
            righe.append("| " + " | ".join(celle) + " |")
            if r_idx == 0:
                righe.append("| " + " | ".join(["---"] * len(celle)) + " |")
        righe.append("")
    return "\n".join(righe).strip()


def estrai_testo_fedele(file_path):
    ext = file_path.suffix.lower()
    if ext == ".pdf":
        return estrai_testo_pdf(file_path)
    if ext == ".docx":
        return estrai_testo_docx(file_path)
    return file_path.read_text(encoding="utf-8", errors="replace").strip()


def genera_metadati_ai(nome_file, categoria, testo_estratto):
    url = f"https://api.cloudflare.com/client/v4/accounts/{CF_ACCOUNT_ID}/ai/run/@cf/meta/llama-3.1-8b-instruct-fast"
    headers = {"Authorization": f"Bearer {CF_API_TOKEN}", "Content-Type": "application/json"}
    anteprima = testo_estratto[:3500]
    prompt = (
        "Analizza questo documento del Comune di Parghelia e restituisci SOLO un JSON valido con 3 chiavi:\n"
        '- "titolo": stringa chiara e sintetica (max 100 caratteri)\n'
        '- "parole_chiave": stringa con 8-12 parole chiave e sinonimi separati da virgola\n'
        '- "sintesi": riassunto neutro in massimo 2 righe (max 220 caratteri)\n\n'
        f"Categoria: {categoria}\nFile: {nome_file}\nEstratto:\n{anteprima}"
    )
    try:
        resp = requests.post(
            url,
            headers=headers,
            json={"messages": [{"role": "user", "content": prompt}], "max_tokens": 250, "temperature": 0.1},
            timeout=45,
        )
        data = resp.json()
        raw = data.get("result", {}).get("response", "")
        match = re.search(r"\{[\s\S]*\}", raw)
        if match:
            parsed = json.loads(match.group(0))
            return {
                "titolo": str(parsed.get("titolo") or nome_file).strip()[:140],
                "parole_chiave": str(parsed.get("parole_chiave") or "").strip()[:300],
                "sintesi": str(parsed.get("sintesi") or "").strip()[:300],
            }
    except Exception as exc:
        print(f"[WARN] Metadati AI fallback per {nome_file}: {exc}")

    return {"titolo": nome_file, "parole_chiave": categoria, "sintesi": ""}


def spezza_in_blocchi(testo, max_chars=1000, overlap=120):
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
                coda = corrente[-overlap:] if corrente else ""
                corrente = f"{coda}\n{p}".strip()
            else:
                for i in range(0, len(p), max_chars - overlap):
                    blocchi.append(p[i : i + max_chars].strip())
                corrente = ""
    if corrente:
        blocchi.append(corrente)
    return blocchi


def d1_query(sql, params=None):
    url = f"https://api.cloudflare.com/client/v4/accounts/{CF_ACCOUNT_ID}/d1/database/{CF_D1_DATABASE_ID}/query"
    headers = {"Authorization": f"Bearer {CF_API_TOKEN}", "Content-Type": "application/json"}
    payload = {"sql": sql, "params": params or []}
    resp = requests.post(url, headers=headers, json=payload, timeout=30)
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


def recupera_drive_url_esistente(rel_path, drive_file_id):
    if drive_file_id:
        return f"https://drive.google.com/file/d/{drive_file_id}/view"
    res = d1_query("SELECT drive_url FROM drive_files WHERE path = ? LIMIT 1", [rel_path])
    righe = res.get("result", [{}])[0].get("results", [])
    return (righe[0].get("drive_url") or "") if righe else ""


def carica_su_d1(doc_slug, categoria, titolo, fonte, parole_chiave, blocchi, url_fonte=None, drive_file_id="", meta_atto=None, sha256=""):
    assicura_colonne_kb_chunks()
    meta_atto = meta_atto or {}
    if sha256:
        dup = d1_query("SELECT doc_slug FROM kb_chunks WHERE sha256 = ? AND doc_slug != ? LIMIT 1", [sha256, doc_slug])
        righe_dup = dup.get("result", [{}])[0].get("results", [])
        if righe_dup:
            print(f"[SKIP] Duplicato SHA-256 già indicizzato in {righe_dup[0].get('doc_slug')}: {fonte}")
            return False

    adesso = datetime.now(timezone.utc).isoformat()
    d1_query("DELETE FROM kb_chunks WHERE doc_slug = ?", [doc_slug])
    for idx, blocco in enumerate(blocchi, start=1):
        titolo_blocco = f"{titolo} (parte {idx}/{len(blocchi)})" if len(blocchi) > 1 else titolo
        d1_query(
            """INSERT INTO kb_chunks
               (doc_slug, categoria, titolo, fonte, url_fonte, parole_chiave, contenuto, visibile, aggiornato_il,
                drive_file_id, tipo_atto, data_atto, ufficio, protocollo, sha256)
               VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)""",
            [
                doc_slug,
                categoria,
                titolo_blocco,
                fonte,
                url_fonte or None,
                parole_chiave,
                blocco,
                adesso,
                drive_file_id or "",
                meta_atto.get("tipo_atto", ""),
                meta_atto.get("data_atto", ""),
                meta_atto.get("ufficio", ""),
                meta_atto.get("protocollo", ""),
                sha256 or "",
            ],
        )
    return True


def assicura_tabella_drive_files():
    d1_query(
        """CREATE TABLE IF NOT EXISTS drive_files (
           id TEXT PRIMARY KEY,
           name TEXT NOT NULL,
           path TEXT NOT NULL,
           folder TEXT NOT NULL DEFAULT '',
           mime_type TEXT NOT NULL DEFAULT '',
           size INTEGER NOT NULL DEFAULT 0,
           mod_time TEXT NOT NULL DEFAULT '',
           drive_url TEXT DEFAULT '',
           updated_at TEXT NOT NULL
        )"""
    )
    d1_query("CREATE INDEX IF NOT EXISTS idx_drive_files_folder ON drive_files (folder)")
    d1_query("CREATE INDEX IF NOT EXISTS idx_drive_files_name ON drive_files (name)")


def sincronizza_drive_files_d1(files):
    assicura_tabella_drive_files()
    adesso = datetime.now(timezone.utc).isoformat()
    remote_ids = set()

    for item in files:
        rel_path = str(item.get("Path") or "").strip()
        if not rel_path:
            continue
        file_id = str(item.get("ID") or rel_path).strip()
        name = Path(rel_path).name
        parent = Path(rel_path).parent
        folder = str(parent) if str(parent) != "." else "Archivio"
        mime_type = str(item.get("MimeType") or "").strip()
        size = int(item.get("Size") or 0)
        mod_time = str(item.get("ModTime") or "").strip()
        drive_url = f"https://drive.google.com/file/d/{file_id}/view" if item.get("ID") else ""

        remote_ids.add(file_id)
        d1_query(
            """INSERT INTO drive_files
               (id, name, path, folder, mime_type, size, mod_time, drive_url, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 name = excluded.name,
                 path = excluded.path,
                 folder = excluded.folder,
                 mime_type = excluded.mime_type,
                 size = excluded.size,
                 mod_time = excluded.mod_time,
                 drive_url = excluded.drive_url,
                 updated_at = excluded.updated_at""",
            [file_id, name, rel_path, folder, mime_type, size, mod_time, drive_url, adesso],
        )

    esistenti = d1_query("SELECT id FROM drive_files")
    righe = esistenti.get("result", [{}])[0].get("results", [])
    da_rimuovere = [r["id"] for r in righe if r.get("id") and r["id"] not in remote_ids]
    for old_id in da_rimuovere:
        d1_query("DELETE FROM drive_files WHERE id = ?", [old_id])

    print(f"[DRIVE] Sincronizzati {len(remote_ids)} file su D1 (rimossi {len(da_rimuovere)}).")


def main():
    state = load_state()
    raw_list = run_cmd(["rclone", "lsjson", SRC_FOLDER, "--recursive", "--files-only"])
    files = json.loads(raw_list)
    sincronizza_drive_files_d1(files)

    aggiornati = 0
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_path = Path(tmpdir)
        for item in files:
            rel_path = item["Path"]
            ext = Path(rel_path).suffix.lower()
            if ext not in ESTENSIONI_AMMESSE:
                continue
            if not is_ammesso_in_kb(rel_path):
                continue

            md5 = item.get("Hashes", {}).get("md5") or f"{item.get('Size')}:{item.get('ModTime')}"
            if state.get(rel_path) == md5:
                continue

            print(f"[SYNC] Elaborazione: {rel_path}")
            local_src = tmp_path / rel_path
            local_src.parent.mkdir(parents=True, exist_ok=True)
            run_cmd(["rclone", "copyto", f"{SRC_FOLDER}/{rel_path}", str(local_src)])

            sha256 = calcola_sha256(local_src)
            drive_file_id = str(item.get("ID") or "").strip()
            drive_url = recupera_drive_url_esistente(rel_path, drive_file_id)
            meta_atto = estrai_metadati_atto(rel_path)

            parti = Path(rel_path).parts
            categoria = parti[0] if len(parti) > 1 else "Archivio"
            nome_originale = Path(rel_path).name
            doc_slug = slugify(f"{categoria}-{Path(rel_path).stem}")

            testo_fedele = estrai_testo_fedele(local_src)
            if not testo_fedele:
                print(f"[SKIP] Nessun testo estratto da {rel_path}")
                continue

            meta = genera_metadati_ai(nome_originale, categoria, testo_fedele)
            md_finale = (
                f"# {meta['titolo']}\n\n"
                f"- **Categoria:** {categoria}\n"
                f"- **Fonte originale:** {nome_originale}\n"
                f"- **Drive URL:** {drive_url}\n"
                f"- **SHA-256:** {sha256}\n"
                f"- **Parole chiave:** {meta['parole_chiave']}\n"
                f"- **Sintesi:** {meta['sintesi']}\n\n"
                f"---\n\n"
                f"{testo_fedele}\n"
            )

            rel_md = str(Path(rel_path).with_suffix(".md"))
            local_md = tmp_path / "pronti" / rel_md
            local_md.parent.mkdir(parents=True, exist_ok=True)
            local_md.write_text(md_finale, encoding="utf-8")
            run_cmd(["rclone", "copyto", str(local_md), f"{DST_FOLDER}/{rel_md}"])

            blocchi = spezza_in_blocchi(testo_fedele, max_chars=1000, overlap=120)
            caricato = carica_su_d1(
                doc_slug,
                categoria,
                meta["titolo"],
                nome_originale,
                meta["parole_chiave"],
                blocchi,
                url_fonte=drive_url or None,
                drive_file_id=drive_file_id,
                meta_atto=meta_atto,
                sha256=sha256,
            )

            state[rel_path] = md5
            if caricato:
                aggiornati += 1
                print(f"[OK] {rel_path} -> {len(blocchi)} blocchi caricati in D1")

    save_state(state)
    print(f"Completato. Documenti aggiornati: {aggiornati}")


if __name__ == "__main__":
    main()
