import { changedFields, collapse, fieldKey, parseFacts, sameValue, type Fact } from '../brief.ts';
import { AiError, summarySchema, type Summary } from './types.ts';

type AiChange = Summary['changes'][number];

export interface VerifiedChange extends AiChange {
  key: string;
  evidence_problem: string | null; // null means both quotes were found in the stored documents
}

interface Context {
  before: string;
  after: string;
  departments: string[];
  approved: Fact[]; // the project's current approved values
}

/**
 * Treats AI output as untrusted. All checks are plain code:
 *  1. the answer must match the schema;
 *  2. every quote must appear in the stored document and contain the claimed value.
 *     A change that fails is kept and shown to the reviewer, but cannot be approved;
 *  3. a simple field comparison warns about anything the AI left out.
 */
export function verifySummary(raw: unknown, { before, after, departments, approved }: Context) {
  const parsed = summarySchema(departments).safeParse(raw);
  if (!parsed.success) throw new AiError('bad_output', 'The AI answer was missing required details. Try again.');

  const oldFacts = parseFacts(before);
  const newFacts = parseFacts(after);
  const approvedValue = new Map(approved.map((f) => [f.key, f.value]));
  const changes: VerifiedChange[] = [];

  for (const change of parsed.data.changes) {
    const old_value = blankToNull(change.old_value);
    const new_value = blankToNull(change.new_value);
    if (!change.field.trim() || (!old_value && !new_value)) continue; // says nothing
    const { key, label } = canonicalField(change, [...newFacts, ...oldFacts]);
    if (changes.some((c) => c.key === key)) continue; // reported twice
    const evidence_problem =
      (sameValue(old_value, new_value) ? 'The old and new values are the same.' : null) ??
      problemWith('old', key, old_value, change.old_evidence, before, oldFacts) ??
      problemWith('new', key, new_value, change.new_evidence, after, newFacts);
    // Already approved through an earlier revision: nothing left to decide.
    if (!evidence_problem && approvedValue.has(key) && sameValue(approvedValue.get(key), new_value)) continue;
    changes.push({ ...change, key, field: label, old_value, new_value, evidence_problem, impacts: cleanImpacts(change, label) });
  }

  const reported = new Set(changes.map((c) => c.key));
  const warnings = changedFields(approved, newFacts)
    .filter((f) => !reported.has(f.key))
    .map((f) => `The AI did not report "${f.label}", but this version differs from the approved value. Check it by hand.`);
  return { changes, warnings };
}

const blankToNull = (value: string | null) => (value?.trim() ? collapse(value) : null);
const normal = (text: string) => collapse(text).toLowerCase();

/** The AI may shorten a label ("Facade"). Map it back to the label in the brief when the quote shows which one it is. */
function canonicalField(change: AiChange, facts: Fact[]): Pick<Fact, 'key' | 'label'> {
  const key = fieldKey(change.field);
  const quotes = normal(`${change.new_evidence ?? ''} ${change.old_evidence ?? ''}`);
  return (
    facts.find((f) => f.key === key) ??
    facts.find((f) => quotes.includes(`${normal(f.label)}:`) && [change.new_value, change.old_value].some((v) => sameValue(v, f.value))) ??
    { key, label: collapse(change.field) }
  );
}

function problemWith(side: 'old' | 'new', key: string, value: string | null, quote: string | null, document: string, facts: Fact[]) {
  if (!value) {
    return facts.some((f) => f.key === key) ? `The ${side} version does have this field, but no value was reported.` : null;
  }
  if (!quote?.trim()) return `No quote was given from the ${side} version.`;
  if (!normal(document).includes(normal(quote))) return `The quote does not appear in the ${side} version.`;
  if (!normal(quote).includes(normal(value))) return `The quote from the ${side} version does not contain the value.`;
  return null;
}

function cleanImpacts(change: AiChange, label: string): AiChange['impacts'] {
  // Leave out the field's own name: "Sales gallery opening" says nothing about the Sales department.
  const evidence = normal(`${change.old_evidence ?? ''} ${change.new_evidence ?? ''}`).replaceAll(normal(label), '');
  const byDepartment = new Map<string, AiChange['impacts'][number]>();
  for (const impact of change.impacts) {
    if (byDepartment.has(impact.department)) continue;
    // "stated" is only believable if the rest of the quote names the department.
    const unsupported = impact.certainty === 'stated' && !evidence.includes(impact.department.toLowerCase());
    byDepartment.set(impact.department, unsupported ? { ...impact, certainty: 'inferred' } : impact);
  }
  return [...byDepartment.values()];
}
