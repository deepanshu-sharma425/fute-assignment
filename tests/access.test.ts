import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as approvedRoute from '@/app/api/changes/approved/route.ts';
import * as decisionRoute from '@/app/api/changes/[id]/decision/route.ts';
import * as comparisonRoute from '@/app/api/comparisons/[id]/route.ts';
import * as runRoute from '@/app/api/comparisons/[id]/run/route.ts';
import * as comparisonsRoute from '@/app/api/comparisons/route.ts';
import * as projectRoute from '@/app/api/projects/[id]/route.ts';
import * as versionsRoute from '@/app/api/projects/[id]/versions/route.ts';
import * as projectsRoute from '@/app/api/projects/route.ts';
import * as originalRoute from '@/app/api/versions/[id]/original/route.ts';
import { login } from '@/lib/auth.ts';
import { withOrg, withSystem } from '@/lib/db.ts';
import { projectId, sample, signIn, startDatabase, type Person } from './helpers.ts';

let stop: () => Promise<void>;
let designer: Person, reviewer: Person, marketing: Person, betaReviewer: Person;
let alpha: string, comparison: string, change: string, version: string;

beforeAll(async () => {
  stop = await startDatabase();
  [designer, reviewer, marketing, betaReviewer] = await Promise.all(
    ['designer@alpha.example', 'reviewer@alpha.example', 'marketing@alpha.example', 'reviewer@beta.example'].map(signIn),
  ) as [Person, Person, Person, Person];
  alpha = await projectId('A');
  await designer(versionsRoute.POST, alpha, { file: sample('alpha-project-a-v1.txt') });
  const upload = await designer(versionsRoute.POST, alpha, { file: sample('alpha-project-a-v2.txt') });
  ({ comparisonId: comparison, versionId: version } = upload.body);
  await designer(runRoute.POST, comparison, { json: {} });
  change = (await reviewer(comparisonRoute.GET, comparison)).body.changes[0].id;
});
afterAll(() => stop?.());

describe('organisation isolation', () => {
  it('hides every Alpha record from the Beta reviewer, even with the exact id', async () => {
    const attempts = [
      await betaReviewer(projectRoute.GET, alpha),
      await betaReviewer(versionsRoute.GET, alpha),
      await betaReviewer(originalRoute.GET, version),
      await betaReviewer(comparisonRoute.GET, comparison),
      await betaReviewer(runRoute.POST, comparison, { json: {} }),
      await betaReviewer(decisionRoute.POST, change, { json: { decision: 'approved', comment: 'mine now' } }),
    ];
    expect(attempts.map((a) => a.status)).toEqual([404, 404, 404, 404, 404, 404]);
    expect((await betaReviewer(projectsRoute.GET)).body.map((p: { name: string }) => p.name)).toEqual(['Maple Court']);
    expect((await reviewer(comparisonRoute.GET, comparison)).body.changes[0].status).toBe('pending');
  });

  it('is enforced by the database when a query forgets its organisation filter', async () => {
    const { rows } = await withSystem((tx) => tx.query<{ id: string; slug: string }>('SELECT id, slug FROM organisations'));
    const beta = rows.find((o) => o.slug === 'beta')!.id;
    const alphaOrg = rows.find((o) => o.slug === 'alpha')!.id;
    const seen = await withOrg(beta, (tx) => tx.query<{ org_id: string }>('SELECT org_id FROM document_versions'));
    expect(seen.rows).toEqual([{ org_id: beta }]);
    await expect(
      withOrg(beta, (tx) => tx.query("INSERT INTO alert_reads (org_id, alert_id, user_id) VALUES ($1, gen_random_uuid(), gen_random_uuid())", [alphaOrg])),
    ).rejects.toThrow(/row-level security/);
  });
});

describe('roles', () => {
  it('stops anyone but a reviewer from deciding', async () => {
    for (const person of [designer, marketing]) {
      const response = await person(decisionRoute.POST, change, { json: { decision: 'approved' } });
      expect(response).toMatchObject({ status: 403, body: { error: { message: 'Only reviewers can approve or reject a change.' } } });
    }
  });

  it('stops reviewers and marketing from uploading', async () => {
    for (const person of [reviewer, marketing]) {
      expect((await person(versionsRoute.POST, alpha, { file: sample('alpha-project-a-v1.txt') })).status).toBe(403);
    }
  });

  it('keeps unapproved work away from marketing', async () => {
    expect((await marketing(comparisonsRoute.GET)).status).toBe(403);
    expect((await marketing(comparisonRoute.GET, comparison)).status).toBe(403);
    expect((await marketing(versionsRoute.GET, alpha)).status).toBe(403);
    expect((await marketing(approvedRoute.GET)).body).toEqual([]);
    const facts = (await marketing(projectRoute.GET, alpha)).body.facts;
    expect(facts.find((f: { key: string }) => f.key === 'entrance_facade').value).toBe('limestone');
  });

  it('has a database guard against approving without a reviewer decision', async () => {
    const approve = "UPDATE changes SET status = 'approved' WHERE id = $1";
    await expect(withSystem((tx) => tx.query(approve, [change]))).rejects.toThrow(/needs a reviewer decision/);
  });

  it('does not let the application rewrite stored versions or decisions', async () => {
    const { rows } = await withSystem((tx) => tx.query<{ id: string }>("SELECT id FROM organisations WHERE slug = 'alpha'"));
    for (const sql of ["UPDATE document_versions SET text_content = 'x'", 'DELETE FROM document_versions', 'DELETE FROM decisions']) {
      await expect(withOrg(rows[0]!.id, (tx) => tx.query(sql))).rejects.toThrow(/permission denied/);
    }
  });
});

describe('sign-in', () => {
  it('rejects requests without a valid session', async () => {
    const response = await projectsRoute.GET(new Request('http://localhost/api', { headers: { cookie: 'pcd_session=forged' } }), { params: Promise.resolve({}) });
    expect(response.status).toBe(401);
  });

  it('gives one message for a wrong password and an unknown email, then locks out', async () => {
    const message = 'That email and password do not match.';
    await expect(login('nobody@alpha.example', 'wrong')).rejects.toThrow(message);
    for (let i = 0; i < 10; i++) await expect(login('sales@alpha.example', 'wrong')).rejects.toThrow(message);
    await expect(login('sales@alpha.example', process.env.SEED_PASSWORD)).rejects.toMatchObject({ status: 429 });
  });

  it('refuses a cross-site request', async () => {
    const request = new Request('http://localhost/api', { method: 'POST', headers: { origin: 'https://evil.example' }, body: '{}' });
    expect((await decisionRoute.POST(request, { params: Promise.resolve({ id: change }) })).status).toBe(403);
  });
});
