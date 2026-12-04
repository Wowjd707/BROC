import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';
import { zipBombReason, MAX_UNCOMPRESSED_BYTES } from './zip-guard';

async function workbook(): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Data');
  ws.addRow(['site', 'quantity']);
  for (let i = 0; i < 200; i++) ws.addRow([`Plant ${i}`, i]);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

describe('the zip guard', () => {
  it('lets an ordinary workbook through', async () => {
    expect(zipBombReason(await workbook())).toBeNull();
  });

  it('refuses a small file that expands past the limit, without inflating it', async () => {
    const zip = new JSZip();
    // A few hundred kilobytes compressed; well over the limit inflated.
    zip.file('xl/worksheets/sheet1.xml', 'A'.repeat(MAX_UNCOMPRESSED_BYTES + 1024));
    const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 9 } });
    expect(bytes.length).toBeLessThan(2_000_000);
    expect(zipBombReason(bytes)).toMatch(/expands to more than 150 MB/);
  });

  it('refuses something that is not a zip at all', () => {
    expect(zipBombReason(new TextEncoder().encode('site,quantity\nPlant,1\n'))).toMatch(/not a valid \.xlsx/);
    expect(zipBombReason(new Uint8Array(0))).toMatch(/not a valid \.xlsx/);
  });

  it('refuses a truncated directory', async () => {
    const bytes = await workbook();
    expect(zipBombReason(bytes.slice(0, bytes.length - 200))).not.toBeNull();
  });
});
