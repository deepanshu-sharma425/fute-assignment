import { afterAll, beforeAll, expect, it } from 'vitest';
import * as runRoute from '@/app/api/comparisons/[id]/run/route.ts';
import * as designsRoute from '@/app/api/projects/[id]/designs/route.ts';
import * as projectRoute from '@/app/api/projects/[id]/route.ts';
import * as versionsRoute from '@/app/api/projects/[id]/versions/route.ts';
import { projectId, sample, signIn, startDatabase, type Person } from './helpers.ts';

let stop: () => Promise<void>;
let designer: Person, reviewer: Person, marketing: Person, beta: Person;
let first: string, second: string;
const court = { json: { form: 'court' } };

beforeAll(async () => {
  stop = await startDatabase();
  [designer, reviewer, marketing, beta] = await Promise.all(['designer@alpha', 'reviewer@alpha', 'marketing@alpha', 'reviewer@beta'].map((n) => signIn(`${n}.example`))) as [Person, Person, Person, Person];
  first = await projectId('A');
});
afterAll(() => stop?.());

it('waits for the first design to have a brief', async () => {
  expect((await reviewer(designsRoute.POST, first, court)).status).toBe(409);
  await designer(versionsRoute.POST, first, { file: sample('alpha-project-a-v1.txt') });
});

it('lets only a reviewer of the same organisation start a design', async () => {
  expect((await designer(designsRoute.POST, first, court)).status).toBe(403);
  expect((await marketing(designsRoute.POST, first, court)).status).toBe(403);
  expect((await beta(designsRoute.POST, first, court)).status).toBe(404);
  expect((await reviewer(designsRoute.POST, first, { json: { form: 'castle' } })).status).toBe(422);
});

it('starts one design even when two reviewers click at once', async () => {
  const results = await Promise.all([reviewer(designsRoute.POST, first, court), reviewer(designsRoute.POST, first, court)]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  second = results.find((r) => r.status === 200)!.body.id;
  expect((await marketing(projectRoute.GET, second)).body).toMatchObject({
    name: 'Cedar Heights, design 2', briefName: 'Cedar Heights', modelConfig: { form: 'court', trees: 'conifer' }, facts: [],
    designs: [{ designNo: 1, started: true }, { designNo: 2, started: false }],
  });
});

it('gives the new design its own baseline and versions, and leaves the first design alone', async () => {
  expect((await designer(versionsRoute.POST, second, { file: sample('beta-project-b-v1.txt') })).status).toBe(422); // another project's brief
  expect((await designer(versionsRoute.POST, second, { file: sample('alpha-design-2-v1.txt') })).body).toMatchObject({ versionNo: 1, comparisonId: null });
  const revised = (await designer(versionsRoute.POST, second, { file: sample('alpha-design-2-v2.txt') })).body;
  expect(revised.versionNo).toBe(2);
  expect((await designer(runRoute.POST, revised.comparisonId, { json: {} })).body).toEqual({ changes: 7, warnings: 0 });

  const facade = async (id: string) => (await marketing(projectRoute.GET, id)).body.facts.find((f: { key: string }) => f.key === 'entrance_facade').value;
  expect([await facade(first), await facade(second)]).toEqual(['limestone', 'brick']);
  expect((await designer(versionsRoute.GET, first)).body).toHaveLength(1);
});

it('numbers the next design after the last one, wherever it is started from', async () => {
  expect((await reviewer(designsRoute.POST, second, { json: { form: 'towers' } })).body.designNo).toBe(3);
});
