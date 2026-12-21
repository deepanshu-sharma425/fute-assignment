import { withOrg } from '../db.ts';
import { notFound } from '../errors.ts';
import type { SessionUser } from '../permissions.ts';
import { requireId } from './projects.ts';
import type { Impact } from './changes.ts';

export interface Alert extends Impact {
  id: string;
  projectId: string;
  projectName: string;
  field: string;
  fieldKey: string;
  oldValue: string | null;
  newValue: string | null;
  createdAt: Date;
  read: boolean;
}

// People see alerts for their own department. Reviewers see every department, to check what an approval triggered.
const VISIBLE = `a.org_id = $1 AND ($3 = 'reviewer' OR a.department = $4)`;
const params = (user: SessionUser) => [user.orgId, user.id, user.role, user.department];

export function listAlerts(user: SessionUser): Promise<Alert[]> {
  return withOrg(user.orgId, async (tx) => {
    const { rows } = await tx.query<Alert>(
      `SELECT a.id, p.id AS "projectId", p.name AS "projectName", ch.field, ch.field_key AS "fieldKey", ch.old_value AS "oldValue", ch.new_value AS "newValue",
              i.department, i.impact, i.certainty, i.suggested_action AS "suggestedAction", a.created_at AS "createdAt",
              EXISTS (SELECT 1 FROM alert_reads r WHERE r.alert_id = a.id AND r.user_id = $2) AS read
       FROM alerts a JOIN change_impacts i ON i.id = a.impact_id JOIN changes ch ON ch.id = a.change_id
       JOIN comparisons c ON c.id = ch.comparison_id JOIN projects p ON p.id = c.project_id
       WHERE ${VISIBLE} ORDER BY a.created_at DESC, a.department LIMIT 100`,
      params(user),
    );
    return rows;
  });
}

export function countUnread(user: SessionUser): Promise<number> {
  return withOrg(user.orgId, async (tx) => {
    const { rows } = await tx.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM alerts a WHERE ${VISIBLE}
       AND NOT EXISTS (SELECT 1 FROM alert_reads r WHERE r.alert_id = a.id AND r.user_id = $2)`,
      params(user),
    );
    return rows[0]!.n;
  });
}

export function markRead(user: SessionUser, alertId: string): Promise<void> {
  return withOrg(user.orgId, async (tx) => {
    const visible = await tx.query(`SELECT 1 FROM alerts a WHERE ${VISIBLE} AND a.id = $5 AND $2::uuid IS NOT NULL`, [
      ...params(user),
      requireId(alertId, 'That alert'),
    ]);
    if (!visible.rows.length) throw notFound('That alert');
    await tx.query('INSERT INTO alert_reads (org_id, alert_id, user_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [user.orgId, alertId, user.id]);
  });
}
