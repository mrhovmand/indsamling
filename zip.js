/* Indsamling – zip uden bibliotek (store-metoden: filerne pakkes uden komprimering).
 * PDF'er og JPEG'er er allerede komprimerede, så der er intet at hente ved at pakke dem hårdere. */
"use strict";
const CRC_TABEL = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(u8) {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC_TABEL[(c ^ u8[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
/** entries: [{ name: "mappe/fil.pdf", blob: Blob }] → Blob (application/zip) */
async function lavZip(entries, onProgress) {
  const enc = new TextEncoder();
  const d = new Date();
  const tid = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const dato = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const dele = [], central = [];
  let offset = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const navn = enc.encode(e.name);
    const data = new Uint8Array(await e.blob.arrayBuffer());
    const crc = crc32(data);
    if (offset + data.length > 0xfff00000) throw new Error("Pakken er over 4 GB og kan ikke samles i én zip.");
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, tid, true); lh.setUint16(12, dato, true); lh.setUint32(14, crc, true);
    lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, navn.length, true); lh.setUint16(28, 0, true);
    dele.push(lh.buffer, navn, e.blob);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
    ch.setUint16(12, tid, true); ch.setUint16(14, dato, true); ch.setUint32(16, crc, true);
    ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, navn.length, true);
    ch.setUint32(42, offset, true);
    central.push(ch.buffer, navn);
    offset += 30 + navn.length + data.length;
    if (onProgress) onProgress(i + 1, entries.length);
  }
  const cdSize = central.reduce((s, p) => s + (p.byteLength ?? p.length), 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...dele, ...central, end.buffer], { type: "application/zip" });
}
