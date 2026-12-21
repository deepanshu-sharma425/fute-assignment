import { forbidden } from './errors.ts';

export type Role = 'designer' | 'reviewer' | 'viewer';

export interface SessionUser {
  id: string;
  orgId: string;
  name: string;
  email: string;
  role: Role;
  department: string;
}

/** The whole permission model. Services call `requireCan`; the UI uses `can` only to hide controls. */
const rules = {
  uploadVersion: ['designer'],
  runComparison: ['designer', 'reviewer'],
  viewUnapproved: ['designer', 'reviewer'], // versions, comparisons and pending changes
  decideChange: ['reviewer'],
  startDesign: ['reviewer'],
} as const satisfies Record<string, readonly Role[]>;

export type Action = keyof typeof rules;

const denied: Record<Action, string> = {
  uploadVersion: 'Only designers can upload a brief.',
  runComparison: 'Only designers and reviewers can run a comparison.',
  viewUnapproved: 'You can only see approved changes.',
  decideChange: 'Only reviewers can approve or reject a change.',
  startDesign: 'Only reviewers can start a new design.',
};

export function can(user: Pick<SessionUser, 'role'>, action: Action): boolean {
  return (rules[action] as readonly Role[]).includes(user.role);
}

export function requireCan(user: SessionUser, action: Action): void {
  if (!can(user, action)) throw forbidden(denied[action]);
}
