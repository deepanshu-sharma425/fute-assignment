import type { Certainty, ProviderName } from '../ai/types.ts';
import type { Fact } from '../brief.ts';
import { withOrg, type Tx } from '../db.ts';
import { conflict, invalid, notFound } from '../errors.ts';
import { requireCan, type SessionUser } from '../permissions.ts';
import { approvedFacts, lockProject, requireId, type ProjectRow } from './projects.ts';

export interface Impact {
  department: string;
  impact: string;
  certainty: Certainty;
  suggestedAction: string;
}

export interface Change {
  id: string;
  comparisonId: string;
  projectId: string;
  projectName: string;
  fromVersion: number;
  toVersion: number;
  provider: ProviderName;
  field: string;
  fieldKey: string;
  oldValue: string | null;
  newValue: string | null;
  oldEvidence: string | null;
  newEvidence: string | null;
  evidenceVerified: boolean;
  evidenceProblem: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'superseded';
  reviewer: string | null;
  comment: string | null;
  decidedAt: Date | null;
  impacts: Impact[];
}

const CHANGE_SQL = `
  SELECT ch.id, ch.comparison_id AS "comparisonId", c.project_id AS "projectId", p.name AS "projectName",
         vf.version_no AS "fromVersion", vt.version_no AS "toVersion", c.provider,
         ch.field, ch.field_key AS "fieldKey", ch.old_value AS "oldValue", ch.new_value AS "newValue",
         ch.old_evidence AS "oldEvidence", ch.new_evidence AS "newEvidence",
         ch.evidence_verified AS "evidenceVerified", ch.evidence_problem AS "evidenceProblem", ch.status,
         u.name AS reviewer, d.comment, d.decided_at AS "decidedAt",
         COALESCE((SELECT json_agg(json_build_object('department', i.department, 'impact', i.impact,
             'certainty', i.certainty, 'suggestedAction', i.suggested_action) ORDER BY i.department)
           FROM change_impacts i WHERE i.change_id = ch.id), '[]') AS impacts
  FROM changes ch
  JOIN comparisons c ON c.id = ch.comparison_id
  JOIN projects p ON p.id = c.project_id
  JOIN document_versions vf ON vf.id = c.from_version_id
  JOIN document_versions vt ON vt.id = c.to_version_id
  LEFT JOIN decisions d ON d.change_id = ch.id
  LEFT JOIN users u ON u.id = d.reviewer_id
  WHERE ch.org_id = $1`;

/** Comparisons that still need someone: waiting for the AI, failed, or with undecided changes. */
export async function listOpenComparisons(user: SessionUser) {
  requireCan(user, 'viewUnapproved');
  return withOrg(user.orgId, async (tx) => {
    const { rows } = await tx.query<{
      id: string; projectName: string; toVersion: number; uploadedBy: string; uploadedAt: Date;
      status: 'queued' | 'analysing' | 'failed' | 'ready'; errorMessage: string | null; pending: number; fields: string[];
    }>(
      `SELECT c.id, p.name AS "projectName", v.version_no AS "toVersion", u.name AS "uploadedBy", v.uploaded_at AS "uploadedAt",
              c.status, c.error_message AS "errorMessage",
              (SELECT count(*)::int FROM changes ch WHERE ch.comparison_id = c.id AND ch.status = 'pending') AS pending,
              ARRAY(SELECT ch.field FROM changes ch WHERE ch.comparison_id = c.id AND ch.status = 'pending' ORDER BY ch.position) AS fields
       FROM comparisons c JOIN projects p ON p.id = c.project_id
       JOIN document_versions v ON v.id = c.to_version_id JOIN users u ON u.id = v.uploaded_by
       WHERE c.org_id = $1 AND (
         EXISTS (SELECT 1 FROM changes ch WHERE ch.comparison_id = c.id AND ch.status = 'pending')
         OR (c.status <> 'ready' AND NOT EXISTS (
           SELECT 1 FROM comparisons n JOIN document_versions nv ON nv.id = n.to_version_id
           WHERE n.project_id = c.project_id AND n.status = 'ready' AND nv.version_no > v.version_no)))
       ORDER BY v.uploaded_at DESC`,
      [user.orgId],
    );
    return rows;
  });
}

export async function getComparison(user: SessionUser, comparisonId: string) {
  requireCan(user, 'viewUnapproved');
  return withOrg(user.orgId, async (tx) => {
    const { rows } = await tx.query<{
      id: string; projectId: string; projectName: string; modelConfig: ProjectRow['modelConfig'];
      fromVersion: number; toVersion: number; fromVersionId: string; toVersionId: string;
      status: 'queued' | 'analysing' | 'failed' | 'ready'; attempts: number; errorMessage: string | null;
      provider: ProviderName | null; model: string | null; warnings: string[]; stale: boolean;
    }>(
      `SELECT c.id, c.project_id AS "projectId", p.name AS "projectName", p.model_config AS "modelConfig",
              vf.version_no AS "fromVersion", vt.version_no AS "toVersion", vf.id AS "fromVersionId", vt.id AS "toVersionId",
              c.status, c.attempts, c.error_message AS "errorMessage", c.provider, c.model, c.warnings,
              (c.status = 'analysing' AND c.started_at < now() - interval '2 minutes') AS stale
       FROM comparisons c JOIN projects p ON p.id = c.project_id
       JOIN document_versions vf ON vf.id = c.from_version_id JOIN document_versions vt ON vt.id = c.to_version_id
       WHERE c.org_id = $1 AND c.id = $2`,
      [user.orgId, requireId(comparisonId, 'That comparison')],
    );
    const comparison = rows[0];
    if (!comparison) throw notFound('That comparison');
    const changes = await tx.query<Change>(`${CHANGE_SQL} AND ch.comparison_id = $2 ORDER BY ch.position`, [user.orgId, comparisonId]);
    const runs = await tx.query<{ ms: number; inputTokens: number; outputTokens: number; costUsd: number }>(
      `SELECT latency_ms AS ms, input_tokens AS "inputTokens", output_tokens AS "outputTokens", cost_usd::float8 AS "costUsd"
       FROM ai_calls WHERE org_id = $1 AND comparison_id = $2 AND outcome = 'ok' ORDER BY created_at DESC LIMIT 1`,
      [user.orgId, comparisonId],
    );
    const approved: Fact[] = await approvedFacts(tx, user.orgId, comparison.projectId);
    return { ...comparison, changes: changes.rows, approved, run: runs.rows[0] ?? null };
  });
}

/** Everyone in the organisation may read this: it contains approved changes only. */
export function listApprovedChanges(user: SessionUser): Promise<Change[]> {
  return withOrg(user.orgId, async (tx) => {
    const { rows } = await tx.query<Change>(`${CHANGE_SQL} AND ch.status = 'approved' ORDER BY d.decided_at DESC LIMIT 100`, [user.orgId]);
    return rows;
  });
}

export async function listDecisions(user: SessionUser): Promise<Change[]> {
  requireCan(user, 'viewUnapproved');
  return withOrg(user.orgId, async (tx) => {
    const { rows } = await tx.query<Change>(`${CHANGE_SQL} AND d.id IS NOT NULL ORDER BY d.decided_at DESC LIMIT 100`, [user.orgId]);
    return rows;
  });
}

/** The only code path that decides a change. Everything here commits together or not at all. */
export async function decideChange(user: SessionUser, changeId: string, input: { decision?: unknown; comment?: unknown }) {
  requireCan(user, 'decideChange');
  const { decision } = input;
  if (decision !== 'approved' && decision !== 'rejected') throw invalid('Choose approve or reject.');
  const comment = typeof input.comment === 'string' ? input.comment.trim() : '';
  if (comment.length > 1000) throw invalid('Keep the comment under 1,000 characters.');

  return withOrg(user.orgId, async (tx) => {
    const change = await lockChange(tx, user.orgId, requireId(changeId, 'That change'));
    if (change.comparisonStatus !== 'ready') throw conflict('This comparison is being re-run. Wait for it to finish.');
    if (change.status !== 'pending') throw conflict(`This change is already ${change.status}.`);
    if (!comment && (decision === 'rejected' || change.commentRequired === 'always')) {
      throw invalid(decision === 'rejected' ? 'Add a comment to say why you are rejecting this.' : 'Your organisation requires a comment on every decision.');
    }
    if (decision === 'approved' && !change.verified) {
      throw conflict('This change cannot be approved because its evidence was not found in the documents.');
    }

    await tx.query('INSERT INTO decisions (org_id, change_id, reviewer_id, decision, comment) VALUES ($1, $2, $3, $4, $5)', [
      user.orgId, changeId, user.id, decision, comment || null,
    ]);
    await tx.query('UPDATE changes SET status = $3 WHERE org_id = $1 AND id = $2', [user.orgId, changeId, decision]);
    if (decision === 'approved') {
      await makeCurrent(tx, user.orgId, changeId, change);
      await tx.query(
        `INSERT INTO alerts (org_id, impact_id, change_id, department)
         SELECT org_id, id, change_id, department FROM change_impacts WHERE org_id = $1 AND change_id = $2`,
        [user.orgId, changeId],
      );
    }
    return { id: changeId, status: decision };
  });
}

interface LockedChange {
  projectId: string; status: string; comparisonStatus: string; verified: boolean;
  field: string; fieldKey: string; newValue: string | null; commentRequired: string;
}

async function lockChange(tx: Tx, orgId: string, changeId: string): Promise<LockedChange> {
  const project = await tx.query<{ id: string }>(
    'SELECT c.project_id AS id FROM changes ch JOIN comparisons c ON c.id = ch.comparison_id WHERE ch.org_id = $1 AND ch.id = $2',
    [orgId, changeId],
  );
  if (!project.rows[0]) throw notFound('That change');
  await lockProject(tx, project.rows[0].id);
  // Read again after the lock: another reviewer may have decided while we waited.
  const { rows } = await tx.query<LockedChange>(
    `SELECT c.project_id AS "projectId", ch.status, c.status AS "comparisonStatus", ch.evidence_verified AS verified,
            ch.field, ch.field_key AS "fieldKey", ch.new_value AS "newValue", o.comment_required AS "commentRequired"
     FROM changes ch JOIN comparisons c ON c.id = ch.comparison_id JOIN organisations o ON o.id = ch.org_id
     WHERE ch.org_id = $1 AND ch.id = $2`,
    [orgId, changeId],
  );
  if (!rows[0]) throw notFound('That change');
  return rows[0];
}

async function makeCurrent(tx: Tx, orgId: string, changeId: string, change: LockedChange): Promise<void> {
  if (change.newValue === null) {
    await tx.query('DELETE FROM project_facts WHERE org_id = $1 AND project_id = $2 AND field_key = $3', [orgId, change.projectId, change.fieldKey]);
    return;
  }
  await tx.query(
    `INSERT INTO project_facts (org_id, project_id, field_key, label, value, change_id) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (project_id, field_key) DO UPDATE SET value = EXCLUDED.value, change_id = EXCLUDED.change_id, updated_at = now()`,
    [orgId, change.projectId, change.fieldKey, change.field, change.newValue, changeId],
  );
}
