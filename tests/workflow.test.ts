import { afterAll, beforeAll, expect, it } from 'vitest';
import * as alertReadRoute from '@/app/api/alerts/[id]/read/route.ts';
import * as alertsRoute from '@/app/api/alerts/route.ts';
import * as approvedRoute from '@/app/api/changes/approved/route.ts';
import * as decisionRoute from '@/app/api/changes/[id]/decision/route.ts';
import * as comparisonRoute from '@/app/api/comparisons/[id]/route.ts';
import * as runRoute from '@/app/api/comparisons/[id]/run/route.ts';
import * as projectRoute from '@/app/api/projects/[id]/route.ts';
import * as versionsRoute from '@/app/api/projects/[id]/versions/route.ts';
import { withSystem } from '@/lib/db.ts';
import { projectId, sample, signIn, startDatabase, textFile, type Person } from './helpers.ts';

// One project's life, in order. Each step builds on the one before.
let stop: () => Promise<void>;
let designer: Person, reviewer: Person, marketing: Person, sales: Person;
let project: string, v2: string, v3: string;

type Change = { id: string; field: string; oldValue: string; newValue: string; status: string };
const changesOf = async (id: string): Promise<Change[]> => (await reviewer(comparisonRoute.GET, id)).body.changes;
const factsOf = async (person: Person) =>
  Object.fromEntries((await person(projectRoute.GET, project)).body.facts.map((f: { key: string; value: string }) => [f.key, f.value]));

beforeAll(async () => {
  stop = await startDatabase();
  [designer, reviewer, marketing, sales] = await Promise.all(['designer', 'reviewer', 'marketing', 'sales'].map((n) => signIn(`${n}@alpha.example`))) as [Person, Person, Person, Person];
  project = await projectId('A');
});
afterAll(() => stop?.());

it('stores both versions and finds the three real changes', async () => {
  const first = await designer(versionsRoute.POST, project, { file: sample('alpha-project-a-v1.txt') });
  expect(first.body).toMatchObject({ versionNo: 1, comparisonId: null });
  const second = await designer(versionsRoute.POST, project, { file: sample('alpha-project-a-v2.txt') });
  expect(second.body.versionNo).toBe(2);
  v2 = second.body.comparisonId;

  expect((await designer(runRoute.POST, v2, { json: {} })).body).toEqual({ changes: 3, warnings: 0 });
  expect((await changesOf(v2)).map((c) => [c.field, c.oldValue, c.newValue, c.status])).toEqual([
    ['Entrance facade', 'limestone', 'terracotta', 'pending'],
    ['Clubhouse area', '1,200 sqm', '1,350 sqm', 'pending'],
    ['Sales gallery opening', '15 March 2027', '22 March 2027', 'pending'],
  ]);
  const versions = (await designer(versionsRoute.GET, project)).body;
  expect(versions.map((v: { versionNo: number; uploadedBy: string }) => [v.versionNo, v.uploadedBy])).toEqual([[2, 'Alpha Designer'], [1, 'Alpha Designer']]);
});

it('makes only the approved change current, and alerts the affected departments', async () => {
  const [facade] = await changesOf(v2);
  expect((await marketing(alertsRoute.GET)).body).toEqual([]);
  expect((await reviewer(decisionRoute.POST, facade!.id, { json: { decision: 'approved', comment: 'Agreed' } })).status).toBe(200);

  expect(await factsOf(marketing)).toMatchObject({ entrance_facade: 'terracotta', clubhouse_area: '1,200 sqm' });
  expect((await marketing(approvedRoute.GET)).body).toMatchObject([{ field: 'Entrance facade', reviewer: 'Alpha Reviewer', comment: 'Agreed' }]);
  const alerts = (await marketing(alertsRoute.GET)).body;
  expect(alerts).toMatchObject([{ department: 'Marketing', field: 'Entrance facade', read: false }]);
  expect((await sales(alertsRoute.GET)).body).toEqual([]);
  expect((await sales(alertReadRoute.POST, alerts[0].id, { json: {} })).status).toBe(404);
  await marketing(alertReadRoute.POST, alerts[0].id, { json: {} });
  expect((await marketing(alertsRoute.GET)).body[0].read).toBe(true);
});

it('rejects only with a comment, and never decides twice', async () => {
  const [facade, clubhouse] = await changesOf(v2);
  expect((await reviewer(decisionRoute.POST, clubhouse!.id, { json: { decision: 'rejected' } })).status).toBe(422);
  expect((await reviewer(decisionRoute.POST, clubhouse!.id, { json: { decision: 'rejected', comment: 'Not costed' } })).status).toBe(200);
  expect((await reviewer(decisionRoute.POST, facade!.id, { json: { decision: 'rejected', comment: 'Changed my mind' } })).status).toBe(409);
  expect((await factsOf(marketing)).clubhouse_area).toBe('1,200 sqm');
  expect((await marketing(alertsRoute.GET)).body).toHaveLength(1);
});

it('lets one of two simultaneous decisions win', async () => {
  const opening = (await changesOf(v2))[2]!;
  const results = await Promise.all(
    ['approved', 'rejected'].map((decision) => reviewer(decisionRoute.POST, opening.id, { json: { decision, comment: 'race' } })),
  );
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
});

it('raises a rejected change again when the next revision still contains it', async () => {
  const text = 'Project: Cedar Heights (fictional). Entrance facade: terracotta. Clubhouse area: 1,350 sqm. Sales gallery opening: 29 March 2027. Apartment mix: 2 and 3 BHK.';
  v3 = (await designer(versionsRoute.POST, project, { file: textFile(text) })).body.comparisonId;
  await designer(runRoute.POST, v3, { json: {} });
  const changes = await changesOf(v3);
  expect(changes.map((c) => c.field)).toEqual(['Clubhouse area', 'Sales gallery opening']); // the facade is already approved
});

it('replaces undecided changes when a newer revision is compared, and blocks going back', async () => {
  const text = 'Project: Cedar Heights (fictional). Entrance facade: slate. Clubhouse area: 1,200 sqm. Apartment mix: 2 and 3 BHK.';
  const v4 = (await designer(versionsRoute.POST, project, { file: textFile(text) })).body.comparisonId;
  await designer(runRoute.POST, v4, { json: {} });
  expect((await changesOf(v3)).every((c) => c.status === 'superseded')).toBe(true);
  expect((await designer(runRoute.POST, v3, { json: {} })).status).toBe(409);
  const removed = (await changesOf(v4)).find((c) => c.field === 'Sales gallery opening')!;
  expect(removed.newValue).toBeNull();
  await reviewer(decisionRoute.POST, removed.id, { json: { decision: 'approved' } });
  expect(await factsOf(marketing)).not.toHaveProperty('sales_gallery_opening');
});

it('refuses unusable uploads and saves nothing', async () => {
  const before = (await designer(versionsRoute.GET, project)).body.length;
  const cases: [File | undefined, number, RegExp][] = [
    [textFile(''), 422, /empty/],
    [textFile('hello', 'brief.docx'), 422, /\.txt file or a text-based \.pdf/],
    [textFile('not really', 'brief.pdf'), 422, /not a PDF/],
    [textFile('%PDF-1.7 broken', 'brief.pdf'), 422, /could not be read|No text found/],
    [new File([new Uint8Array([0xff, 0xfe, 0x00])], 'brief.txt'), 422, /not readable text/],
    [new File([new Uint8Array(2 * 1024 * 1024 + 1).fill(97)], 'brief.txt'), 413, /2 MB/],
    [sample('beta-project-b-v1.txt'), 422, /Maple Court.*not Cedar Heights/],
    [textFile('Project: Cedar Heights (fictional). Entrance facade: slate. Clubhouse area: 1,200 sqm. Apartment mix: 2 and 3 BHK.'), 409, /identical to version 4/],
  ];
  for (const [file, status, message] of cases) {
    const response = await designer(versionsRoute.POST, project, { file });
    expect(response).toMatchObject({ status, body: { error: { message: expect.stringMatching(message) } } });
  }
  expect((await designer(versionsRoute.GET, project)).body).toHaveLength(before);
});

it('stops at the daily AI limit and keeps the upload waiting', async () => {
  const id = (await designer(versionsRoute.POST, project, { file: textFile('Project: Cedar Heights. Entrance facade: brick.') })).body.comparisonId;
  await withSystem((tx) => tx.query("UPDATE organisations SET ai_daily_limit = 1 WHERE slug = 'alpha'"));
  expect((await designer(runRoute.POST, id, { json: {} })).status).toBe(429);
  expect((await reviewer(comparisonRoute.GET, id)).body.status).toBe('queued');
});
