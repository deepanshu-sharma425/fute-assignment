import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { parseFacts } from '@/lib/brief.ts';
import { describeDelta } from '@/lib/delta.ts';
import { movement } from '@/components/report.tsx';
import { buildModel, changedParts, clubhousePlan, partFor, parts, pieces, viewpoints } from '@/lib/model/build.ts';
import { BUILT, createEffects } from '@/lib/model/effects.ts';
import { compareModels, sizeLabels } from '@/lib/model/measure.ts';
import { modelSpec, type ModelSpec } from '@/lib/model/spec.ts';

const spec = (brief: string) => modelSpec(parseFacts(readFileSync(`samples/${brief}.txt`, 'utf8')), {});

it.each([
  ['1,200 sqm', '1,350 sqm', '150 sqm more (+12.5%)'],
  ['1,350 sqm', '1,200 sqm', '150 sqm less (−11.1%)'],
  ['15 March 2027', '22 March 2027', '7 days later'],
  ['1 March 2027', '28 February 2027', '1 day earlier'],
])('describes %s to %s', (from, to, text) => expect(describeDelta(from, to)?.text).toBe(text));

it.each([
  ['limestone', 'terracotta'], ['1,200 sqm', '1,350 sqft'], ['2 and 3 BHK', '3 and 4 BHK'], [null, '1,200 sqm'], ['31 February 2027', '1 March 2027'],
])('claims nothing for %s to %s', (from, to) => expect(describeDelta(from, to)).toBeNull());

it('sizes the clubhouse so its floors add up to the area in the brief', () => {
  for (const area of [300, 800, 1200, 1350, 2500, 5000]) {
    const { floors, width, depth } = clubhousePlan(area)!;
    expect(floors * width * depth).toBeCloseTo(area);
  }
  expect(clubhousePlan(null)).toBeNull();
});

it('draws a larger clubhouse on a site that always contains it', () => {
  const box = (sqm: number, part: string) => new THREE.Box3().setFromObject(buildModel({ ...spec('alpha-project-a-v1'), clubhouseSqm: sqm }).getObjectByName(part)!);
  expect(box(1350, 'Clubhouse').max.x - box(1200, 'Clubhouse').max.x).toBeCloseTo(3.75);
  for (const sqm of [300, 1700, 6000]) expect(box(sqm, 'Site').max.x).toBeGreaterThan(box(sqm, 'Clubhouse').max.x);
});

it('points each brief field at its part of the model', () => {
  expect(['entrance_facade', 'clubhouse_area', 'sales_gallery_opening', 'apartment_mix', 'residential_storeys', 'swimming_pool', 'clubhouse_roof', 'project'].map(partFor)).toEqual(['Entrance', 'Clubhouse', 'Sales gallery', 'Residences', 'Residences', 'Pool', 'Clubhouse', 'Overview']);
});

const size = (model: THREE.Group, piece: string) => new THREE.Box3().setFromObject(model.getObjectByName(piece)!).getSize(new THREE.Vector3());

it('draws storeys and pool length from the brief, and keeps its own defaults when the brief is silent', () => {
  const [v2, v3] = [spec('alpha-project-a-v2'), spec('alpha-project-a-v3')];
  expect([v2.storeys, v2.poolLength, v2.roof]).toEqual([null, null, null]);
  expect([v3.storeys, v3.poolLength, v3.roof]).toEqual([18, 40, 'solar']);
  const [before, after] = [buildModel(v2), buildModel(v3)];
  expect(size(after, 'Tower A').y - size(before, 'Tower A').y).toBeCloseTo(4 * 3.3);
  expect(size(after, 'Pool').x - size(before, 'Pool').x).toBeCloseTo(40 - 22);
});

it.each([['none', 0], ['25 m', 25], ['33.5 metres', 33.5], ['250 sqm', null], ['heated', null]])('reads a pool written as "%s"', (text, length) =>
  expect(modelSpec(parseFacts(`Swimming pool: ${text}.`), {}).poolLength).toBe(length));

it('finishes building even the tallest block in time', () => {
  const model = buildModel({ ...spec('alpha-project-a-v1'), storeys: 30, roof: 'planted' }, createEffects());
  model.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const timing = o.geometry.getAttribute('aTiming') as THREE.BufferAttribute;
    for (let i = 0; i < timing.count; i++) expect(timing.getX(i) + 0.65).toBeLessThanOrEqual(BUILT + 1e-4);
  });
});

it('names the parts that two briefs draw differently', () => {
  const [v1, v2, v3] = ['v1', 'v2', 'v3'].map((v) => spec(`alpha-project-a-${v}`)) as [ModelSpec, ModelSpec, ModelSpec];
  expect(changedParts(v1, v1)).toEqual([]);
  expect(changedParts(v1, v2)).toEqual(['Entrance', 'Clubhouse']);
  expect(changedParts(v2, v3)).toEqual(['Entrance', 'Clubhouse', 'Residences', 'Pool']);
  for (const form of ['towers', 'court'] as const) {
    const names = buildModel({ ...v3, form }).children.map((g) => g.name);
    for (const part of parts) if (part !== 'Overview') expect(names).toContain(pieces[part].find((p) => names.includes(p)));
  }
});

it('measures both designs and says what is only assumed', () => {
  const rows = new Map(compareModels(spec('alpha-project-a-v2'), spec('alpha-project-a-v3')).map((m) => [m.name, m]));
  expect(rows.get('Clubhouse area')).toMatchObject({ before: 1350, after: 2100, source: 'brief' });
  expect(rows.get('Clubhouse floors')).toMatchObject({ before: 2, after: 3, source: 'model' });
  expect(rows.get('Storeys in the tallest block')).toMatchObject({ before: 14, after: 18, assumed: { before: true, after: false } });
  expect(movement(rows.get('Clubhouse area')!)).toBe('+750 sqm (+55.6%)');
  expect(movement({ before: null, after: 25, unit: 'm' })).toBe('Added');
  expect(sizeLabels([...rows.values()])).toContainEqual({ part: 'Pool', edge: 'length', now: '40 m', was: '22 m' });
});

it('works out percentages from exact sizes, not rounded ones', () => {
  const rows = compareModels(spec('alpha-project-a-v1'), spec('alpha-project-a-v2'));
  expect(movement(rows.find((m) => m.name === 'Clubhouse length')!)).toBe('+3.8 m (+12.5%)');
});

it('has no viewpoint for a part that is not in the design', () => {
  const places = viewpoints(buildModel({ ...spec('beta-project-b-v1'), form: 'court' }));
  expect(places.Pool).toBeUndefined();
  expect(places.Clubhouse).toBeDefined();
});
