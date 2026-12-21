/** Plain rules for reading a brief written as "Label: value." No AI involved. */

export interface Fact {
  key: string;
  label: string;
  value: string;
}

export const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();

export const fieldKey = (label: string) =>
  label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '');

// A label starts the text, a line, or a sentence: "Sales gallery opening: 15 March 2027."
const LABEL = /(?<=^|\n\s*|[.;]\s+)(\p{Lu}[\p{L}\p{N} \n/()&-]{1,48}?):\s+/gu;

export function parseFacts(text: string): Fact[] {
  const clean = text.replace(/\r\n?/g, '\n');
  const labels = [...clean.matchAll(LABEL)];
  const facts = new Map<string, Fact>();
  labels.forEach((match, i) => {
    const start = match.index + match[0].length;
    const value = collapse(clean.slice(start, labels[i + 1]?.index)).replace(/[.;]$/, '').trim();
    const label = collapse(match[1]!);
    const key = fieldKey(label);
    if (value && !facts.has(key)) facts.set(key, { key, label, value });
  });
  return [...facts.values()];
}

/** Fields whose value differs between two sets of facts, by simple comparison. Used to cross-check the AI. */
export function changedFields(before: Fact[], after: Fact[]): Fact[] {
  const a = new Map(before.map((f) => [f.key, f]));
  const b = new Map(after.map((f) => [f.key, f]));
  return [...new Map([...a, ...b])]
    .filter(([key]) => !sameValue(a.get(key)?.value, b.get(key)?.value))
    .map(([, fact]) => fact);
}

export function sameValue(a: string | null | undefined, b: string | null | undefined): boolean {
  return collapse(a ?? '').toLowerCase() === collapse(b ?? '').toLowerCase();
}
