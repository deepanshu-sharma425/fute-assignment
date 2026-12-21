import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { verifySummary } from '@/lib/ai/verify.ts';
import { parseFacts } from '@/lib/brief.ts';
import { readBrief } from '@/lib/files.ts';

const before = readFileSync('samples/alpha-project-a-v1.txt', 'utf8');
const after = readFileSync('samples/alpha-project-a-v2.txt', 'utf8');
const context = { before, after, departments: ['Marketing', 'Sales'], approved: parseFacts(before) };
const change = {
  field: 'Entrance facade', old_value: 'limestone', new_value: 'terracotta',
  old_evidence: 'Entrance facade: limestone', new_evidence: 'Entrance facade: terracotta', impacts: [] as object[],
};
const verifyOne = (patch: object) => verifySummary({ changes: [{ ...change, ...patch }] }, context).changes[0];

it('reads the sample brief', () => {
  expect(parseFacts(before).map((f) => [f.key, f.value])).toEqual([
    ['project', 'Cedar Heights (fictional)'], ['entrance_facade', 'limestone'], ['clubhouse_area', '1,200 sqm'],
    ['sales_gallery_opening', '15 March 2027'], ['apartment_mix', '2 and 3 BHK'],
  ]);
});

it('reads briefs with one field per line, and labels wrapped by a PDF', () => {
  expect(parseFacts('Entrance facade: brick\nClubhouse area: 800 sqm\n').map((f) => f.value)).toEqual(['brick', '800 sqm']);
  expect(parseFacts('Clubhouse area: 1,200 sqm. Sales gallery\nopening: 15 March\n2027.')[1]).toEqual({
    key: 'sales_gallery_opening', label: 'Sales gallery opening', value: '15 March 2027',
  });
});

it('accepts quotes that are in the documents, ignoring spacing and case', () => {
  expect(verifyOne({ new_evidence: 'entrance  facade:\nterracotta' })).toMatchObject({ evidence_problem: null, key: 'entrance_facade' });
});

it.each([
  ['an invented quote', { new_evidence: 'Entrance facade: marble', new_value: 'marble' }, /does not appear in the new version/],
  ['a value that is not in its quote', { new_value: 'glass' }, /does not contain the value/],
  ['a missing quote', { old_evidence: null }, /No quote was given from the old/],
  ['a change that is not one', { new_value: 'Limestone', new_evidence: 'Entrance facade: limestone' }, /are the same/],
  ['a false claim that a field was removed', { new_value: null, new_evidence: null }, /does have this field/],
])('flags %s', (_name, patch, problem) => {
  expect(verifyOne(patch)?.evidence_problem).toMatch(problem);
});

it('maps a shortened field name back to the label in the brief', () => {
  expect(verifyOne({ field: 'Facade' })).toMatchObject({ key: 'entrance_facade', field: 'Entrance facade' });
});

it('downgrades an impact the brief does not state', () => {
  const impacts = [{ department: 'Marketing', impact: 'x', certainty: 'stated', suggested_action: 'y' }];
  expect(verifyOne({ impacts })!.impacts[0]!.certainty).toBe('inferred');
  // The word "Sales" in the field's own name does not count as the brief mentioning the Sales department.
  const opening = {
    field: 'Sales gallery opening', old_value: '15 March 2027', new_value: '22 March 2027',
    old_evidence: 'Sales gallery opening: 15 March 2027', new_evidence: 'Sales gallery opening: 22 March 2027',
    impacts: [{ ...impacts[0], department: 'Sales' }],
  };
  expect(verifyOne(opening)!.impacts[0]!.certainty).toBe('inferred');
});

it('refuses a department the organisation does not have', () => {
  const impacts = [{ department: 'Legal', impact: 'x', certainty: 'stated', suggested_action: 'y' }];
  expect(() => verifyOne({ impacts })).toThrow(/missing required details/);
});

it('extracts text from a PDF', async () => {
  const content = 'BT /F1 12 Tf 40 700 Td (Entrance facade: terracotta. Clubhouse area: 1,350 sqm.) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((o, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const file = await readBrief('brief.pdf', new TextEncoder().encode(pdf));
  expect(file.mimeType).toBe('application/pdf');
  expect(parseFacts(file.text).map((f) => f.value)).toEqual(['terracotta', '1,350 sqm']);
});
