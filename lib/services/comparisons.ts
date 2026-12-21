import { estimateCost, getProvider } from '../ai/index.ts';
import { AiError, type CompareResult } from '../ai/types.ts';
import { verifySummary, type VerifiedChange } from '../ai/verify.ts';
import { withOrg, type Tx } from '../db.ts';
import { AppError, conflict, notFound } from '../errors.ts';
import { requireCan, type SessionUser } from '../permissions.ts';
import { approvedFacts, lockProject, requireId } from './projects.ts';

interface Job {
  id: string;
  projectId: string;
  attempt: number;
  callId: string;
  before: string;
  after: string;
  departments: string[];
}

/**
 * Runs the AI comparison in three steps so no transaction is open while we wait on the AI:
 *   claim (saved) -> call the AI -> save the result, or save the failure so it can be retried.
 */
export async function runComparison(user: SessionUser, comparisonId: string): Promise<{ changes: number; warnings: number }> {
  requireCan(user, 'runComparison');
  requireId(comparisonId, 'That comparison');
  const provider = getProvider();
  const job = await withOrg(user.orgId, (tx) => claim(tx, user.orgId, comparisonId, provider));

  const startedAt = Date.now();
  let result: CompareResult | undefined;
  try {
    result = await provider.compare(job);
    const answer = result.summary;
    return await withOrg(user.orgId, async (tx) => {
      const approved = await approvedFacts(tx, user.orgId, job.projectId);
      const { changes, warnings } = verifySummary(answer, { ...job, approved });
      await save(tx, user.orgId, job, changes, warnings);
      await logCall(tx, job, 'ok', startedAt, result);
      return { changes: changes.length, warnings: warnings.length };
    });
  } catch (error) {
    if (error instanceof AppError) throw error; // e.g. a newer attempt already finished
    const failure = error instanceof AiError ? error : new AiError('unavailable', 'The comparison failed. Your upload is saved; try again.');
    console.error('[comparison] failed', { comparisonId, attempt: job.attempt, code: failure.code, reason: String(error) });
    await withOrg(user.orgId, async (tx) => {
      // A failed re-run keeps the earlier result; a failed first run is marked failed and can be retried.
      await tx.query(
        `UPDATE comparisons c SET error_code = $3, error_message = $4,
           status = CASE WHEN EXISTS (SELECT 1 FROM changes ch WHERE ch.comparison_id = c.id) THEN 'ready' ELSE 'failed' END
         WHERE org_id = $1 AND id = $2 AND status = 'analysing' AND attempts = $5`,
        [user.orgId, comparisonId, failure.code, failure.message, job.attempt],
      );
      await logCall(tx, job, failure.code, startedAt, result);
    });
    const status = { timeout: 504, rate_limited: 503, not_configured: 503, unavailable: 502, bad_output: 502 }[failure.code];
    throw new AppError(status, failure.code, failure.message);
  }
}

async function claim(tx: Tx, orgId: string, id: string, provider: { name: string; model: string }): Promise<Job> {
  const found = await tx.query<{ projectId: string; versionNo: number; toVersionId: string }>(
    `SELECT c.project_id AS "projectId", v.version_no AS "versionNo", v.id AS "toVersionId"
     FROM comparisons c JOIN document_versions v ON v.id = c.to_version_id WHERE c.org_id = $1 AND c.id = $2`,
    [orgId, id],
  );
  const target = found.rows[0];
  if (!target) throw notFound('That comparison');
  await lockProject(tx, target.projectId);

  const newer = await tx.query(
    `SELECT 1 FROM comparisons c JOIN document_versions v ON v.id = c.to_version_id
     WHERE c.org_id = $1 AND c.project_id = $2 AND v.version_no > $3 AND c.status = 'ready'`,
    [orgId, target.projectId, target.versionNo],
  );
  if (newer.rows.length) throw conflict('A newer version has already been compared. Work from that one.');

  const usage = await tx.query<{ used: number; limit: number; departments: string[] }>(
    `SELECT (SELECT count(*)::int FROM ai_calls WHERE org_id = $1 AND created_at > now() - interval '1 day') AS used,
            ai_daily_limit AS limit, departments FROM organisations WHERE id = $1`,
    [orgId],
  );
  const { used, limit, departments } = usage.rows[0]!;
  if (used >= limit) throw new AppError(429, 'daily_limit', `Your organisation has used its ${limit} AI comparisons for today. Your upload is saved.`);

  // Compare with the last version that is fully approved, or version 1. That way a change
  // that was rejected comes up again if the next revision still contains it.
  const baseline = await tx.query<{ id: string; text: string }>(
    `SELECT v.id, v.text_content AS text FROM document_versions v
     LEFT JOIN comparisons c ON c.to_version_id = v.id
     WHERE v.org_id = $1 AND v.project_id = $2 AND v.version_no < $3
       AND (c.id IS NULL OR (c.status = 'ready' AND cardinality(c.warnings) = 0
            AND NOT EXISTS (SELECT 1 FROM changes ch WHERE ch.comparison_id = c.id AND ch.status <> 'approved')))
     ORDER BY v.version_no DESC LIMIT 1`,
    [orgId, target.projectId, target.versionNo],
  );

  // An "analysing" row older than two minutes means the server died mid-run; it can be claimed again.
  const claimed = await tx.query<{ attempts: number }>(
    `UPDATE comparisons c SET status = 'analysing', attempts = attempts + 1, started_at = now(), from_version_id = $3,
       provider = $4, model = $5, error_code = NULL, error_message = NULL
     WHERE org_id = $1 AND id = $2
       AND (status IN ('queued', 'failed')
         OR (status = 'analysing' AND started_at < now() - interval '2 minutes')
         OR (status = 'ready' AND NOT EXISTS (SELECT 1 FROM changes ch WHERE ch.comparison_id = c.id AND ch.status <> 'pending')))
     RETURNING attempts`,
    [orgId, id, baseline.rows[0]!.id, provider.name, provider.model],
  );
  if (!claimed.rows[0]) throw conflict('This comparison is already running, or its changes have been reviewed.');

  const after = await tx.query<{ text: string }>('SELECT text_content AS text FROM document_versions WHERE org_id = $1 AND id = $2', [orgId, target.toVersionId]);
  const call = await tx.query<{ id: string }>(
    'INSERT INTO ai_calls (org_id, comparison_id, provider, model) VALUES ($1, $2, $3, $4) RETURNING id',
    [orgId, id, provider.name, provider.model],
  );
  return {
    id,
    projectId: target.projectId,
    attempt: claimed.rows[0].attempts,
    callId: call.rows[0]!.id,
    before: baseline.rows[0]!.text,
    after: after.rows[0]!.text,
    departments,
  };
}

async function save(tx: Tx, orgId: string, job: Job, changes: VerifiedChange[], warnings: string[]): Promise<void> {
  await lockProject(tx, job.projectId);
  const done = await tx.query(
    `UPDATE comparisons SET status = 'ready', warnings = $4
     WHERE org_id = $1 AND id = $2 AND status = 'analysing' AND attempts = $3 RETURNING id`,
    [orgId, job.id, job.attempt, warnings],
  );
  if (!done.rows.length) throw conflict('A newer run of this comparison has replaced this one.');

  await tx.query('DELETE FROM changes WHERE org_id = $1 AND comparison_id = $2', [orgId, job.id]);
  for (const [position, c] of changes.entries()) {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO changes (org_id, comparison_id, position, field, field_key, old_value, new_value,
         old_evidence, new_evidence, evidence_verified, evidence_problem)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
      [orgId, job.id, position, c.field, c.key, c.old_value, c.new_value, c.old_evidence, c.new_evidence, !c.evidence_problem, c.evidence_problem],
    );
    for (const i of c.impacts) {
      await tx.query(
        'INSERT INTO change_impacts (org_id, change_id, department, impact, certainty, suggested_action) VALUES ($1, $2, $3, $4, $5, $6)',
        [orgId, rows[0]!.id, i.department, i.impact, i.certainty, i.suggested_action],
      );
    }
  }
  // Undecided changes from earlier revisions are out of date now. They stay in the history.
  await tx.query(
    `UPDATE changes SET status = 'superseded' WHERE org_id = $1 AND status = 'pending' AND comparison_id IN
       (SELECT id FROM comparisons WHERE org_id = $1 AND project_id = $2 AND id <> $3)`,
    [orgId, job.projectId, job.id],
  );
}

async function logCall(tx: Tx, job: Job, outcome: string, startedAt: number, result?: CompareResult): Promise<void> {
  const [input, output] = [result?.inputTokens ?? 0, result?.outputTokens ?? 0];
  await tx.query(
    'UPDATE ai_calls SET outcome = $2, latency_ms = $3, input_tokens = $4, output_tokens = $5, cost_usd = $6 WHERE id = $1',
    [job.callId, outcome, Date.now() - startedAt, input, output, estimateCost(input, output)],
  );
}
