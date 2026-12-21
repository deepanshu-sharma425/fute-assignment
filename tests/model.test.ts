import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { parseFacts } from '@/lib/brief.ts';
import { describeDelta } from '@/lib/delta.ts';
import { buildModel, clubhousePlan, partFor } from '@/lib/model/build.ts';
import { modelSpec } from '@/lib/model/spec.ts';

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
  expect(['entrance_facade', 'clubhouse_area', 'sales_gallery_opening', 'apartment_mix', 'project'].map(partFor)).toEqual(['Entrance', 'Clubhouse', 'Sales gallery', 'Residences', 'Overview']);
});
