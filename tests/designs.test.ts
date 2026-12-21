import { afterAll, beforeAll, expect, it } from 'vitest';
import * as runRoute from '@/app/api/comparisons/[id]/run/route.ts';
import * as designsRoute from '@/app/api/projects/[id]/designs/route.ts';
import * as projectRoute from '@/app/api/projects/[id]/route.ts';
import * as versionsRoute from '@/app/api/projects/[id]/versions/route.ts';
import { projectId, sample, signIn, startDatabase, textFile, type Person } from './helpers.ts';

let stop: () => Promise<void>;
let designer: Person, reviewer: Person, marketing: Person, betaDesigner: Person;
let first: string, second: string;
const brief = () => ({ file: sample('alpha-design-2-v1.txt') });
const designsOf = async (id: string) => (await marketing(projectRoute.GET, id)).body.designs;

beforeAll(async () => {
  stop = await startDatabase();
  [designer, reviewer, marketing, betaDesigner] = await Promise.all(['designer@alpha', 'reviewer@alpha', 'marketing@alpha', 'designer@beta'].map((n) => signIn(`${n}.example`))) as [Person, Person, Person, Person];
  first = await projectId('A');
  await designer(versionsRoute.POST, first, { file: sample('alpha-project-a-v1.txt') });
});
afterAll(() => stop?.());

it('lets only a designer of the same organisation add a design', async () => {
  expect((await reviewer(designsRoute.POST, first, brief())).status).toBe(403);
  expect((await marketing(designsRoute.POST, first, brief())).status).toBe(403);
  expect((await betaDesigner(designsRoute.POST, first, brief())).status).toBe(404);
});

it('creates nothing from a brief it cannot use', async () => {
  for (const file of [textFile(''), textFile('no fields here'), sample('beta-project-b-v1.txt')]) {
    expect((await designer(designsRoute.POST, first, { file })).status).toBe(422);
  }
  expect((await designer(designsRoute.POST, first, { file: sample('alpha-project-a-v1.txt') })).status).toBe(409); // already design 1
  expect(await designsOf(first)).toHaveLength(1);
});

it('adds one design when the same file is sent twice at once', async () => {
  const results = await Promise.all([designer(designsRoute.POST, first, brief()), designer(designsRoute.POST, first, brief())]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  second = results.find((r) => r.status === 200)!.body.id;
  expect((await marketing(projectRoute.GET, second)).body).toMatchObject({
    name: 'Cedar Heights, design 2', briefName: 'Cedar Heights', modelConfig: { form: 'court', trees: 'conifer' },
    designs: [{ designNo: 1, started: true }, { designNo: 2, started: true }],
  });
});

it('gives the new design its own versions, and leaves the first design alone', async () => {
  const revised = (await designer(versionsRoute.POST, second, { file: sample('alpha-design-2-v2.txt') })).body;
  expect(revised.versionNo).toBe(2);
  expect((await designer(runRoute.POST, revised.comparisonId, { json: {} })).body).toEqual({ changes: 7, warnings: 0 });

  const facade = async (id: string) => (await marketing(projectRoute.GET, id)).body.facts.find((f: { key: string }) => f.key === 'entrance_facade').value;
  expect([await facade(first), await facade(second)]).toEqual(['limestone', 'brick']);
  expect((await designer(versionsRoute.GET, first)).body).toHaveLength(1);
});

it('numbers the next design after the last one, wherever it is added from', async () => {
  const third = (await designer(designsRoute.POST, second, { file: sample('alpha-project-a-v3.txt') })).body;
  expect(third.designNo).toBe(3);
  expect((await marketing(projectRoute.GET, third.id)).body.modelConfig.form).toBe('towers');
});
