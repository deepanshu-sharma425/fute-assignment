import { changedFields, collapse, parseFacts } from '../brief.ts';
import type { CompareInput, Provider, Summary } from './types.ts';

/**
 * A rule-based stand-in for local demos without an OpenAI key. It is NOT AI, is only used
 * when AI_PROVIDER=offline, and every screen that shows its output says so.
 */
export function offlineProvider(): Provider {
  return {
    name: 'offline',
    model: 'rules',
    compare: async (input) => ({ summary: compare(input), inputTokens: 0, outputTokens: 0 }),
  };
}

function compare({ before, after, departments }: CompareInput): Summary {
  const old = new Map(parseFacts(before).map((f) => [f.key, f]));
  const now = new Map(parseFacts(after).map((f) => [f.key, f]));
  return {
    changes: changedFields([...old.values()], [...now.values()]).map(({ key, label }) => {
      const a = old.get(key);
      const b = now.get(key);
      return {
        field: label,
        old_value: a?.value ?? null,
        new_value: b?.value ?? null,
        old_evidence: a ? quote(before, a.label, a.value) : null,
        new_evidence: b ? quote(after, b.label, b.value) : null,
        impacts: impacts(label).filter((i) => departments.includes(i.department)),
      };
    }),
  };
}

const quote = (text: string, label: string, value: string) => {
  const flat = collapse(text);
  const start = flat.indexOf(`${label}:`);
  return flat.slice(start, flat.indexOf(value, start) + value.length);
};

type Impact = Summary['changes'][number]['impacts'][number];

function impacts(label: string): Impact[] {
  if (/facade|material|finish|roof/i.test(label)) {
    return [
      { department: 'Marketing', impact: 'Renders and brochure images may show the old finish.', certainty: 'inferred', suggested_action: 'Update the visuals that show it.' },
      { department: 'Design', impact: 'Drawings and samples may need to match the new finish.', certainty: 'inferred', suggested_action: 'Check the material schedule.' },
    ];
  }
  if (/opening|date|launch/i.test(label)) {
    return [
      { department: 'Sales', impact: 'Visits planned around the old date may need to move.', certainty: 'inferred', suggested_action: 'Rebook any visits planned for the old date.' },
      { department: 'Marketing', impact: 'Launch material may carry the old date.', certainty: 'inferred', suggested_action: 'Correct the date in launch material.' },
    ];
  }
  if (/area|mix|size|storeys|pool/i.test(label)) {
    return [
      { department: 'Sales', impact: 'Fact sheets may quote the old figure.', certainty: 'inferred', suggested_action: 'Correct the figure in sales fact sheets.' },
      { department: 'Marketing', impact: 'Published figures might be out of date.', certainty: 'uncertain', suggested_action: 'Check whether this figure has been published.' },
    ];
  }
  return [{ department: 'Marketing', impact: 'Published material might mention this.', certainty: 'uncertain', suggested_action: 'Check whether this has been published.' }];
}
