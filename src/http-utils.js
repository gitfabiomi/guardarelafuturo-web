export const MAX_JSON_BODY_BYTES = 64 * 1024; // 64 KB per richieste JSON
export const MAX_MULTIPART_BODY_BYTES = 5 * 1024 * 1024 + 32 * 1024; // ~5 MB per segnalazioni con foto

export function headerContentLengthEntroLimite(request, maxBytes) {
  const lenHeader = request.headers.get("Content-Length");
  if (!lenHeader) return true;
  const len = Number(lenHeader);
  if (!Number.isFinite(len) || len < 0) return false;
  return len <= maxBytes;
}

export async function leggiBufferEntroLimite(request, maxBytes) {
  if (!headerContentLengthEntroLimite(request, maxBytes)) {
    return { ok: false, status: 413, errore: "Richiesta troppo grande." };
  }

  if (!request.body) {
    return { ok: true, buffer: new ArrayBuffer(0) };
  }

  const reader = request.body.getReader();
  const chunks = [];
  let totale = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        totale += value.byteLength;
        if (totale > maxBytes) {
          await reader.cancel("Limite dimensione superato").catch(() => {});
          return { ok: false, status: 413, errore: "Richiesta troppo grande." };
        }
        chunks.push(value);
      }
    }
  } catch {
    return { ok: false, status: 400, errore: "Errore lettura corpo richiesta." };
  }

  const out = new Uint8Array(totale);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return { ok: true, buffer: out.buffer };
}

export async function leggiJsonEntroLimite(request, maxBytes = MAX_JSON_BODY_BYTES) {
  const res = await leggiBufferEntroLimite(request, maxBytes);
  if (!res.ok) return res;
  try {
    const testo = new TextDecoder().decode(res.buffer);
    return { ok: true, data: JSON.parse(testo) };
  } catch {
    return { ok: false, status: 400, errore: "Richiesta JSON non valida." };
  }
}

export function verificaStessaOrigine(request) {
  const expectedOrigin = new URL(request.url).origin;
  const origin = request.headers.get("Origin");
  if (origin) {
    return origin === expectedOrigin;
  }
  const referer = request.headers.get("Referer");
  if (referer) {
    try {
      return new URL(referer).origin === expectedOrigin;
    } catch {
      return false;
    }
  }
  return false;
}
