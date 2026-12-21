import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import * as decisionRoute from '@/app/api/changes/[id]/decision/route.ts';
import * as comparisonRoute from '@/app/api/comparisons/[id]/route.ts';
import * as runRoute from '@/app/api/comparisons/[id]/run/route.ts';
import * as versionsRoute from '@/app/api/projects/[id]/versions/route.ts';
import { withSystem } from '@/lib/db.ts';
import { projectId, sample, signIn, startDatabase, type Person } from './helpers.ts';

// The real OpenAI SDK and our real provider, talking to a stub server that can misbehave.
let stop: () => Promise<void>;
let stub: Server;
let reply: 'hang' | number | object;
let lastRequest: Record<string, any>;
let designer: Person, reviewer: Person, comparison: string;

const facade = {
  field: 'Entrance facade', old_value: 'limestone', new_value: 'terracotta',
  old_evidence: 'Entrance facade: limestone', new_evidence: 'Entrance facade: terracotta',
  impacts: [{ department: 'Marketing', impact: 'Renders are out of date.', certainty: 'inferred', suggested_action: 'Update renders.' }],
};

beforeAll(async () => {
  stub = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    lastRequest = JSON.parse(body);
    if (reply === 'hang') return;
    if (typeof reply === 'number') return void res.writeHead(reply, { 'content-type': 'application/json' }).end('{"error":{"message":"stub"}}');
    const text = 'raw' in reply ? String(reply.raw) : JSON.stringify(reply);
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
      id: 'resp_1', object: 'response', status: 'completed', model: 'stub', usage: { input_tokens: 1000, output_tokens: 500, total_tokens: 1500 },
      output: [{ id: 'msg_1', type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] }],
    }));
  }).listen(0);
  Object.assign(process.env, {
    AI_PROVIDER: 'openai', OPENAI_API_KEY: 'stub-key', OPENAI_TIMEOUT_MS: '200',
    OPENAI_BASE_URL: `http://127.0.0.1:${(stub.address() as AddressInfo).port}`,
  });
  stop = await startDatabase();
  designer = await signIn('designer@alpha.example');
  reviewer = await signIn('reviewer@alpha.example');
  const project = await projectId('A');
  await designer(versionsRoute.POST, project, { file: sample('alpha-project-a-v1.txt') });
  comparison = (await designer(versionsRoute.POST, project, { file: sample('alpha-project-a-v2.txt') })).body.comparisonId;
});
afterAll(async () => {
  stub.closeAllConnections();
  stub.close();
  await stop?.();
});
beforeEach(() => void (process.env.OPENAI_API_KEY = 'stub-key'));

const run = () => designer(runRoute.POST, comparison, { json: {} });
const state = async () => (await reviewer(comparisonRoute.GET, comparison)).body;

it.each([
  ['a timeout', 'hang' as const, 504, 'timeout'],
  ['an outage', 500, 502, 'unavailable'],
  ['a rate limit', 429, 503, 'rate_limited'],
  ['a bad key', 401, 503, 'not_configured'],
  ['broken JSON', { raw: '{"changes": [' }, 502, 'bad_output'],
  ['a wrong shape', { changes: [{ field: 'x' }] }, 502, 'bad_output'],
])('survives %s and stays retryable', async (_name, behaviour, status, code) => {
  reply = behaviour;
  expect(await run()).toMatchObject({ status, body: { error: { code } } });
  expect(await state()).toMatchObject({ status: 'failed', changes: [] });
});

it('explains a missing key without calling OpenAI', async () => {
  process.env.OPENAI_API_KEY = '';
  expect(await run()).toMatchObject({ status: 503, body: { error: { code: 'not_configured' } } });
});

it('succeeds on retry, blocks an invented change and reports what the AI missed', async () => {
  reply = { changes: [facade, { ...facade, field: 'Parking spaces', old_value: '100', new_value: '80', old_evidence: 'Parking spaces: 100', new_evidence: 'Parking spaces: 80' }] };
  expect((await run()).status).toBe(200);
  const { status, changes, warnings, provider } = await state();
  expect({ status, provider }).toEqual({ status: 'ready', provider: 'openai' });
  expect(warnings).toHaveLength(2); // clubhouse area and opening date
  expect(changes.map((c: any) => c.evidenceVerified)).toEqual([true, false]);

  const approve = (id: string) => reviewer(decisionRoute.POST, id, { json: { decision: 'approved' } });
  expect((await approve(changes[1].id)).status).toBe(409);
  // Even with a decision row in place, the database itself refuses.
  await expect(withSystem(async (tx) => {
    await tx.query("INSERT INTO decisions (org_id, change_id, reviewer_id, decision) SELECT org_id, $1, id, 'approved' FROM users WHERE email = 'reviewer@alpha.example'", [changes[1].id]);
    await tx.query("UPDATE changes SET status = 'approved' WHERE id = $1", [changes[1].id]);
  })).rejects.toThrow(/unverified evidence/);
});

it('keeps the earlier result when a re-run fails', async () => {
  reply = 'hang';
  expect((await run()).status).toBe(504);
  expect(await state()).toMatchObject({ status: 'ready', changes: [{ field: 'Entrance facade' }, {}], errorMessage: expect.stringContaining('too long') });
});

it('asks for strict structured output, limits departments to the organisation, and records cost', async () => {
  expect(lastRequest).toMatchObject({ model: 'gpt-4.1-mini', store: false, text: { format: { type: 'json_schema', strict: true } } });
  expect(JSON.stringify(lastRequest.text.format.schema)).toContain('["Marketing","Sales","Design"]');
  const { rows } = await withSystem((tx) => tx.query<{ outcome: string; cost: string }>("SELECT outcome, cost_usd AS cost FROM ai_calls WHERE outcome = 'ok'"));
  expect(Number(rows[0]!.cost)).toBeCloseTo(0.0012); // 1000 x $0.40/M + 500 x $1.60/M
});
