import type { Fact } from '../brief.ts';

/** What the 3D model needs to know. Everything comes from the brief except `form` and `trees`, which are layout choices. */
export interface ModelSpec {
  form: 'towers' | 'court';
  trees: 'conifer' | 'broadleaf';
  facade: { name: string | null; pattern: 'slab' | 'baguette' | 'brick'; colors: string[]; known: boolean };
  clubhouseSqm: number | null;
  previousClubhouseSqm?: number | null; // draws the approved footprint on the ground for comparison
  apartments: number[]; // e.g. [2, 3] for "2 and 3 BHK"; empty when not stated
}

const facades: [RegExp, ModelSpec['facade']['pattern'], string[]][] = [
  [/terracotta/i, 'baguette', ['#B5532F', '#A94A29', '#C0603A']],
  [/brick/i, 'brick', ['#94493A', '#A45544', '#82402F', '#9C5040']],
  [/limestone/i, 'slab', ['#D8C9A6', '#D1C19C', '#DFD2B3']],
  [/sandstone/i, 'slab', ['#C99F6A', '#C1965F', '#D1AA78']],
  [/slate/i, 'slab', ['#4D5761', '#56616B', '#454E57']],
  [/marble/i, 'slab', ['#E9E7E2', '#DEDCD6', '#F1EFEB']],
  [/granite|concrete/i, 'slab', ['#8D8F90', '#97999A', '#838586']],
  [/timber|wood/i, 'baguette', ['#A87845', '#9B6D3C', '#B38450']],
  [/glass/i, 'slab', ['#8FB3C4', '#9BBDCD', '#84A9BB']],
];

/** Colours and pattern for a material named in a brief; plain grey if we have no preset for it. */
export function facadeStyle(name: string | null): Omit<ModelSpec['facade'], 'name'> {
  const match = name ? facades.find(([pattern]) => pattern.test(name)) : undefined;
  return { pattern: match?.[1] ?? 'slab', colors: match?.[2] ?? ['#BDBDB8', '#B5B5B0'], known: Boolean(match) };
}

export function modelSpec(facts: Fact[], config: { form?: ModelSpec['form']; trees?: ModelSpec['trees'] }): ModelSpec {
  const value = (pattern: RegExp) => facts.find((f) => pattern.test(f.key))?.value ?? null;
  const facade = value(/facade/);
  const area = value(/clubhouse_area/)?.match(/\d[\d,]*(\.\d+)?/)?.[0].replaceAll(',', '');
  return {
    form: config.form ?? 'towers',
    trees: config.trees ?? 'conifer',
    facade: { name: facade, ...facadeStyle(facade) },
    clubhouseSqm: area ? Math.min(Number(area), 6000) : null,
    apartments: [...new Set(value(/apartment_mix/)?.match(/\d+/g)?.map(Number) ?? [])].slice(0, 4),
  };
}

/** The approved facts with a set of changes applied: what the project would become if they were all approved. */
export function applyChanges(facts: Fact[], changes: { fieldKey: string; field: string; newValue: string | null }[]): Fact[] {
  const next = new Map(facts.map((f) => [f.key, f]));
  for (const { fieldKey, field, newValue } of changes) {
    if (newValue === null) next.delete(fieldKey);
    else next.set(fieldKey, { key: fieldKey, label: field, value: newValue });
  }
  return [...next.values()];
}
