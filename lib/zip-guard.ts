/**
 * Refuse a zip (an .xlsx is one) that would expand to far more than its size
 * before anything decompresses it.
 *
 * The import routes cap the upload at a few megabytes, but that caps the
 * compressed bytes. A workbook of a few megabytes can declare gigabytes of
 * XML; ExcelJS inflates all of it in memory, and the server process runs out.
 * The sizes are read from the zip's own central directory, so checking costs
 * nothing and inflates nothing.
 *
 * Pure: takes the bytes, returns a reason or null.
 */

/** Generous: a full template-sized workbook inflates to a few megabytes. */
export const MAX_UNCOMPRESSED_BYTES = 150 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 5000;

const EOCD_SIG = 0x06054b50;
const CDH_SIG = 0x02014b50;

export function zipBombReason(buf: Uint8Array): string | null {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  // The end-of-central-directory record is the last 22 bytes, plus up to 64 KB of comment.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === EOCD_SIG) { eocd = i; break; }
  }
  if (eocd < 0) return 'This is not a valid .xlsx file.';

  const entries = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  // ZIP64 marks its fields 0xFFFF / 0xFFFFFFFF; no spreadsheet a person
  // uploads needs it, and a file that uses it is not one we can size cheaply.
  if (entries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    return 'This workbook is too large to import. Save a smaller one, or import it as CSV.';
  }
  if (entries > MAX_ZIP_ENTRIES) return 'This workbook has too many parts to import.';
  if (cdOffset + cdSize > buf.length) return 'This is not a valid .xlsx file.';

  let total = 0;
  let p = cdOffset;
  for (let n = 0; n < entries; n++) {
    if (p + 46 > buf.length || view.getUint32(p, true) !== CDH_SIG) return 'This is not a valid .xlsx file.';
    const uncompressed = view.getUint32(p + 24, true);
    if (uncompressed === 0xffffffff) return 'This workbook is too large to import. Save a smaller one, or import it as CSV.';
    total += uncompressed;
    if (total > MAX_UNCOMPRESSED_BYTES) {
      return 'This workbook expands to more than 150 MB, which is too large to import. Save a smaller one, or import it as CSV.';
    }
    p += 46 + view.getUint16(p + 28, true) + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
  }
  return null;
}
