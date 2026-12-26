export function rilevaTipoImmagineReale(bytes) {
  if (!bytes || bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  return null;
}

export function pulisciJpeg(rawBuffer) {
  const src = new Uint8Array(rawBuffer);
  if (src.length < 4 || src[0] !== 0xff || src[1] !== 0xd8) return null;

  const out = new Uint8Array(src.length);
  out[0] = 0xff;
  out[1] = 0xd8;
  let offset = 2;
  let i = 2;

  while (i < src.length) {
    if (src[i] !== 0xff) return null;
    while (i < src.length && src[i] === 0xff) i++;
    if (i >= src.length) break;

    const marker = src[i];
    i++;

    // Start of Scan (0xDA): da qui in poi ci sono i dati compressi fino a EOI (0xD9)
    if (marker === 0xda) {
      out[offset++] = 0xff;
      out[offset++] = 0xda;
      const tail = src.subarray(i);
      out.set(tail, offset);
      offset += tail.length;
      return out.subarray(0, offset);
    }

    if (marker === 0xd9) {
      out[offset++] = 0xff;
      out[offset++] = 0xd9;
      return out.subarray(0, offset);
    }

    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      out[offset++] = 0xff;
      out[offset++] = marker;
      continue;
    }

    if (i + 1 >= src.length) return null;
    const segLen = (src[i] << 8) | src[i + 1];
    if (segLen < 2 || i + segLen > src.length) return null;

    // Rimuove APP1..APP15 (EXIF, XMP, ICC, GPS) e COM (0xFE); mantiene APP0 (JFIF) e tabelle/SOF
    const isMetadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!isMetadata) {
      out[offset++] = 0xff;
      out[offset++] = marker;
      out.set(src.subarray(i, i + segLen), offset);
      offset += segLen;
    }

    i += segLen;
  }

  return out.subarray(0, offset);
}

export function pulisciPng(rawBuffer) {
  const src = new Uint8Array(rawBuffer);
  if (src.length < 8) return null;

  const view = new DataView(rawBuffer);
  const out = new Uint8Array(src.length);
  out.set(src.subarray(0, 8), 0);
  let offset = 8;

  const CHUNK_ESSENZIALI = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "sRGB"]);
  let i = 8;
  let vistoIend = false;

  while (i + 12 <= src.length) {
    const length = view.getUint32(i, false);
    const type = String.fromCharCode(src[i + 4], src[i + 5], src[i + 6], src[i + 7]);
    const totalChunk = 12 + length;
    if (i + totalChunk > src.length) return null;

    if (CHUNK_ESSENZIALI.has(type)) {
      out.set(src.subarray(i, i + totalChunk), offset);
      offset += totalChunk;
    }

    i += totalChunk;
    if (type === "IEND") {
      vistoIend = true;
      break;
    }
  }

  return vistoIend ? out.subarray(0, offset) : null;
}

export function pulisciWebp(rawBuffer) {
  const src = new Uint8Array(rawBuffer);
  if (src.length < 12) return null;

  const view = new DataView(rawBuffer);
  const chunks = [];
  let i = 12;

  while (i + 8 <= src.length) {
    const fourCC = String.fromCharCode(src[i], src[i + 1], src[i + 2], src[i + 3]);
    const size = view.getUint32(i + 4, true);
    const paddedSize = size + (size % 2);
    if (i + 8 + paddedSize > src.length) return null;

    // Rimuove EXIF, XMP e profili colore ICCP
    if (fourCC !== "EXIF" && fourCC !== "XMP " && fourCC !== "ICCP") {
      chunks.push(src.slice(i, i + 8 + paddedSize));
    }
    i += 8 + paddedSize;
  }

  if (chunks.length === 0) return null;
  const payloadLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(12 + payloadLen);
  out.set(src.slice(0, 4), 0); // "RIFF"
  new DataView(out.buffer).setUint32(4, 4 + payloadLen, true);
  out.set(src.slice(8, 12), 8); // "WEBP"

  let offset = 12;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out.buffer;
}

export function pulisciImmagine(rawBuffer, mimeType) {
  try {
    if (mimeType === "image/jpeg") return pulisciJpeg(rawBuffer);
    if (mimeType === "image/png") return pulisciPng(rawBuffer);
    if (mimeType === "image/webp") return pulisciWebp(rawBuffer);
    return null;
  } catch {
    return null;
  }
}
