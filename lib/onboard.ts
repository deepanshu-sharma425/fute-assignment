import { readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { withSystem } from './db.ts';
import { readBrief } from './files.ts';
import { hashPassword } from './passwords.ts';
import { saveVersion } from './services/projects.ts';

/** config/organisations/*.json. Adding a client organisation means adding one of these, not code. */
const configSchema = z.strictObject({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  departments: z.array(z.string().min(1)).min(1),
  commentRequired: z.enum(['on_reject', 'always']),
  aiDailyLimit: z.int().min(0),
  projects: z.array(
    z.strictObject({
      code: z.string().min(1),
      name: z.string().min(1),
      model: z.strictObject({ form: z.enum(['towers', 'court']), trees: z.enum(['conifer', 'broadleaf']) }),
      initialBrief: z.strictObject({ file: z.string(), uploadedBy: z.email() }).optional(),
    }),
  ),
  users: z.array(
    z.strictObject({
      email: z.email().toLowerCase(),
      name: z.string().min(1),
      role: z.enum(['designer', 'reviewer', 'viewer']),
      department: z.string().min(1),
    }),
  ),
});

/** Safe to run again: updates settings, adds what is new, and leaves passwords, versions and decisions alone. */
export async function onboard(file: string, password: string): Promise<{ name: string; users: string[] }> {
  if (password.length < 10) throw new Error('SEED_PASSWORD must be at least 10 characters.');
  const config = configSchema.parse(JSON.parse(readFileSync(path.resolve(file), 'utf8')));
  const passwordHash = await hashPassword(password);
  const briefs = new Map<string, Awaited<ReturnType<typeof readBrief>>>();
  for (const { code, initialBrief } of config.projects) {
    if (initialBrief) briefs.set(code, await readBrief(initialBrief.file, new Uint8Array(readFileSync(path.resolve(initialBrief.file)))));
  }

  await withSystem(async (tx) => {
    const org = await tx.query<{ id: string }>(
      `INSERT INTO organisations (slug, name, accent_color, departments, comment_required, ai_daily_limit)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, accent_color = EXCLUDED.accent_color,
         departments = EXCLUDED.departments, comment_required = EXCLUDED.comment_required, ai_daily_limit = EXCLUDED.ai_daily_limit
       RETURNING id`,
      [config.slug, config.name, config.accentColor, config.departments, config.commentRequired, config.aiDailyLimit],
    );
    const orgId = org.rows[0]!.id;

    const userIds = new Map<string, string>();
    for (const u of config.users) {
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO users (org_id, email, name, role, department, password_hash) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role, department = EXCLUDED.department
           WHERE users.org_id = EXCLUDED.org_id
         RETURNING id`,
        [orgId, u.email, u.name, u.role, u.department, passwordHash],
      );
      if (!rows[0]) throw new Error(`${u.email} already belongs to another organisation.`);
      userIds.set(u.email, rows[0].id);
    }

    for (const p of config.projects) {
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO projects (org_id, code, name, model_config) VALUES ($1, $2, $3, $4)
         ON CONFLICT (org_id, code) DO UPDATE SET name = EXCLUDED.name, model_config = EXCLUDED.model_config RETURNING id`,
        [orgId, p.code, p.name, JSON.stringify(p.model)],
      );
      const projectId = rows[0]!.id;
      const brief = briefs.get(p.code);
      const existing = await tx.query('SELECT 1 FROM document_versions WHERE project_id = $1 LIMIT 1', [projectId]);
      if (brief && p.initialBrief && existing.rows.length === 0) {
        const uploader = userIds.get(p.initialBrief.uploadedBy);
        if (!uploader) throw new Error(`${p.initialBrief.uploadedBy} is not in this organisation's users.`);
        await saveVersion(tx, { id: uploader, orgId }, projectId, brief);
      }
    }
  });
  return { name: config.name, users: config.users.map((u) => u.email) };
}
