import { parseFacts, type Fact } from '../brief.ts';
import { withOrg, type Tx } from '../db.ts';
import { conflict, invalid, notFound } from '../errors.ts';
import type { BriefFile } from '../files.ts';
import { requireCan, type SessionUser } from '../permissions.ts';

export interface ProjectRow {
  id: string;
  code: string;
  name: string;
  briefName: string; // the project name its briefs carry, shared by all its designs
  designNo: number;
  modelConfig: { form?: 'towers' | 'court'; trees?: 'conifer' | 'broadleaf' };
}

export interface VersionRow {
  id: string;
  versionNo: number;
  filename: string;
  mimeType: string;
  uploadedBy: string;
  uploadedAt: Date;
  comparisonId: string | null;
  comparisonStatus: 'queued' | 'analysing' | 'failed' | 'ready' | null; // null for version 1
  pending: number;
  approved: number;
  rejected: number;
  superseded: number;
}

const PROJECT_SQL = `
  SELECT p.id, p.code, p.name, p.model_config AS "modelConfig", COALESCE(o.name, p.name) AS "briefName", p.design_no AS "designNo"
  FROM projects p LEFT JOIN projects o ON o.id = p.design_of`;

const isUuid = (id: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

/** Every route that names a project, version, comparison or change goes through this first. */
export function requireId(id: string, what: string): string {
  if (!isUuid(id)) throw notFound(what);
  return id;
}

export interface Organisation {
  name: string;
  accentColor: string;
  departments: string[];
  commentRequired: 'on_reject' | 'always';
}

export function getOrganisation(user: SessionUser): Promise<Organisation> {
  return withOrg(user.orgId, async (tx) => {
    const { rows } = await tx.query<Organisation>(
      `SELECT name, accent_color AS "accentColor", departments, comment_required AS "commentRequired"
       FROM organisations WHERE id = $1`,
      [user.orgId],
    );
    return rows[0]!;
  });
}

export function listProjects(user: SessionUser): Promise<(ProjectRow & { facts: Fact[] })[]> {
  return withOrg(user.orgId, async (tx) => {
    const { rows } = await tx.query<ProjectRow>(
      `${PROJECT_SQL} WHERE p.org_id = $1 ORDER BY COALESCE(o.code, p.code), p.design_no`,
      [user.orgId],
    );
    const projects = [];
    for (const row of rows) projects.push({ ...row, facts: await approvedFacts(tx, user.orgId, row.id) });
    return projects;
  });
}

export interface Design {
  id: string;
  designNo: number;
  started: boolean; // its first brief has been uploaded
}

export function getProject(user: SessionUser, projectId: string): Promise<ProjectRow & { facts: Fact[]; designs: Design[] }> {
  return withOrg(user.orgId, async (tx) => {
    const project = await findProject(tx, user.orgId, projectId);
    return { ...project, facts: await approvedFacts(tx, user.orgId, projectId), designs: await listDesigns(tx, user.orgId, projectId) };
  });
}

/** All designs of the project that this one belongs to, oldest first. */
async function listDesigns(tx: Tx, orgId: string, projectId: string): Promise<Design[]> {
  const { rows } = await tx.query<Design>(
    `SELECT p.id, p.design_no AS "designNo", EXISTS (SELECT 1 FROM document_versions v WHERE v.project_id = p.id) AS started
     FROM projects p, projects this
     WHERE p.org_id = $1 AND this.org_id = $1 AND this.id = $2 AND COALESCE(p.design_of, p.id) = COALESCE(this.design_of, this.id)
     ORDER BY p.design_no`,
    [orgId, projectId],
  );
  return rows;
}

/**
 * Saves a brief as the baseline of another design of the same project. What is approved for the other designs
 * stays as it is. A brief that cannot be used creates nothing.
 */
export async function addDesign(user: SessionUser, projectId: string, file: BriefFile) {
  requireCan(user, 'uploadVersion');
  return withOrg(user.orgId, async (tx) => {
    await findProject(tx, user.orgId, projectId);
    const first = await findProject(tx, user.orgId, (await listDesigns(tx, user.orgId, projectId))[0]!.id);
    await lockProject(tx, first.id);
    const designs = await listDesigns(tx, user.orgId, first.id); // read after the lock: someone may have just added one
    const same = await tx.query<{ designNo: number }>(
      `SELECT p.design_no AS "designNo" FROM document_versions v JOIN projects p ON p.id = v.project_id
       WHERE v.org_id = $1 AND v.version_no = 1 AND v.sha256 = $2 AND p.id = ANY($3)`,
      [user.orgId, file.sha256, designs.map((d) => d.id)],
    );
    if (same.rows[0]) throw conflict(`This file is already the first version of design ${same.rows[0].designNo}. Nothing was saved.`);

    const latest = designs.at(-1)!;
    const designNo = latest.started ? latest.designNo + 1 : latest.designNo; // use an empty design before adding another
    const id = latest.started ? await insertDesign(tx, user.orgId, first, designNo) : latest.id;
    await saveVersion(tx, user, id, file);
    return { id, designNo };
  });
}

async function insertDesign(tx: Tx, orgId: string, first: ProjectRow, designNo: number): Promise<string> {
  // Every other design is drawn with the other layout, so that they are easy to tell apart.
  const forms = first.modelConfig.form === 'court' ? (['court', 'towers'] as const) : (['towers', 'court'] as const);
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO projects (org_id, code, name, model_config, design_of, design_no) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [orgId, `${first.code}-${designNo}`, `${first.name}, design ${designNo}`, JSON.stringify({ ...first.modelConfig, form: forms[(designNo - 1) % 2] }), first.id, designNo],
  );
  return rows[0]!.id;
}

export async function findProject(tx: Tx, orgId: string, projectId: string): Promise<ProjectRow> {
  const { rows } = await tx.query<ProjectRow>(
    `${PROJECT_SQL} WHERE p.org_id = $1 AND p.id = $2`,
    [orgId, requireId(projectId, 'That project')],
  );
  if (!rows[0]) throw notFound('That project');
  return rows[0];
}

export async function approvedFacts(tx: Tx, orgId: string, projectId: string): Promise<Fact[]> {
  const { rows } = await tx.query<Fact>(
    'SELECT field_key AS key, label, value FROM project_facts WHERE org_id = $1 AND project_id = $2 ORDER BY label',
    [orgId, projectId],
  );
  return rows;
}

export async function listVersions(user: SessionUser, projectId: string): Promise<VersionRow[]> {
  requireCan(user, 'viewUnapproved');
  return withOrg(user.orgId, async (tx) => {
    await findProject(tx, user.orgId, projectId);
    const { rows } = await tx.query<VersionRow>(
      `SELECT v.id, v.version_no AS "versionNo", v.filename, v.mime_type AS "mimeType",
              u.name AS "uploadedBy", v.uploaded_at AS "uploadedAt",
              c.id AS "comparisonId", c.status AS "comparisonStatus",
              count(ch.id) FILTER (WHERE ch.status = 'pending')::int    AS pending,
              count(ch.id) FILTER (WHERE ch.status = 'approved')::int   AS approved,
              count(ch.id) FILTER (WHERE ch.status = 'rejected')::int   AS rejected,
              count(ch.id) FILTER (WHERE ch.status = 'superseded')::int AS superseded
       FROM document_versions v
       JOIN users u ON u.id = v.uploaded_by
       LEFT JOIN comparisons c ON c.to_version_id = v.id
       LEFT JOIN changes ch ON ch.comparison_id = c.id
       WHERE v.org_id = $1 AND v.project_id = $2
       GROUP BY v.id, u.name, c.id
       ORDER BY v.version_no DESC`,
      [user.orgId, projectId],
    );
    return rows;
  });
}

export async function getVersion(user: SessionUser, versionId: string) {
  requireCan(user, 'viewUnapproved');
  return withOrg(user.orgId, async (tx) => {
    const { rows } = await tx.query<{
      id: string; projectId: string; projectName: string; modelConfig: ProjectRow['modelConfig']; versionNo: number; filename: string; mimeType: string;
      text: string; original: Uint8Array; sha256: string; uploadedBy: string; uploadedAt: Date;
    }>(
      `SELECT v.id, v.project_id AS "projectId", p.name AS "projectName", p.model_config AS "modelConfig", v.version_no AS "versionNo", v.filename,
              v.mime_type AS "mimeType", v.text_content AS text, v.original, v.sha256,
              u.name AS "uploadedBy", v.uploaded_at AS "uploadedAt"
       FROM document_versions v JOIN projects p ON p.id = v.project_id JOIN users u ON u.id = v.uploaded_by
       WHERE v.org_id = $1 AND v.id = $2`,
      [user.orgId, requireId(versionId, 'That version')],
    );
    if (!rows[0]) throw notFound('That version');
    return rows[0];
  });
}

/** Saves a new version. Earlier versions are never changed; the database role cannot update them. */
export async function uploadVersion(user: SessionUser, projectId: string, file: BriefFile) {
  requireCan(user, 'uploadVersion');
  return withOrg(user.orgId, (tx) => saveVersion(tx, user, projectId, file));
}

export async function saveVersion(tx: Tx, user: Pick<SessionUser, 'id' | 'orgId'>, projectId: string, file: BriefFile) {
  const project = await findProject(tx, user.orgId, projectId);
  await lockProject(tx, projectId);

  const facts = parseFacts(file.text);
  const named = facts.find((f) => f.key === 'project')?.value;
  if (named && !named.toLowerCase().includes(project.briefName.toLowerCase())) {
    throw invalid(`This brief is for "${named}", not ${project.briefName}. Nothing was saved.`);
  }

  const { rows: latest } = await tx.query<{ id: string; versionNo: number; sha256: string }>(
    `SELECT id, version_no AS "versionNo", sha256 FROM document_versions
     WHERE org_id = $1 AND project_id = $2 ORDER BY version_no DESC LIMIT 1`,
    [user.orgId, projectId],
  );
  const previous = latest[0];
  if (previous?.sha256 === file.sha256) {
    throw conflict(`This file is identical to version ${previous.versionNo}. Nothing was saved.`);
  }
  if (!previous && facts.length === 0) {
    throw invalid('No fields were found. Write the first brief as "Label: value." sentences, such as "Entrance facade: brick."');
  }

  const versionNo = (previous?.versionNo ?? 0) + 1;
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO document_versions
       (org_id, project_id, version_no, filename, mime_type, original, text_content, sha256, uploaded_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [user.orgId, projectId, versionNo, file.filename, file.mimeType, file.bytes, file.text, file.sha256, user.id],
  );
  const versionId = rows[0]!.id;

  if (!previous) {
    // Version 1 has nothing to compare with: it is the baseline that later changes are approved against.
    for (const fact of facts) {
      await tx.query(
        'INSERT INTO project_facts (org_id, project_id, field_key, label, value) VALUES ($1, $2, $3, $4, $5)',
        [user.orgId, projectId, fact.key, fact.label, fact.value],
      );
    }
    return { versionId, versionNo, comparisonId: null };
  }
  const comparison = await tx.query<{ id: string }>(
    'INSERT INTO comparisons (org_id, project_id, from_version_id, to_version_id) VALUES ($1, $2, $3, $4) RETURNING id',
    [user.orgId, projectId, previous.id, versionId],
  );
  return { versionId, versionNo, comparisonId: comparison.rows[0]!.id };
}

/** Serialises uploads, analysis results and decisions for one project until the transaction ends. */
export async function lockProject(tx: Tx, projectId: string): Promise<void> {
  await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [projectId]);
}
