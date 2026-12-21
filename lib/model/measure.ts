import { CLUB_FLOOR, clubhousePlan, massing, type PartName } from './build.ts';
import type { ModelSpec } from './spec.ts';

/** One line of the comparison. Numbers are worked out in plain code; no AI is involved. */
export interface Measure {
  part: PartName;
  name: string;
  unit: string;
  before: number | string | null;
  after: number | string | null;
  /** `brief`: written in it. `model`: follows from how we draw it, so it is a guide and not a design figure. */
  source: 'brief' | 'model';
  /** Sides on which the brief is silent and the drawing uses a default. */
  assumed: { before: boolean; after: boolean };
}

interface Reading extends Pick<Measure, 'part' | 'name' | 'unit' | 'source'> {
  value: number | string | null;
  assumed?: boolean;
}

function read(spec: ModelSpec): Reading[] {
  const club = clubhousePlan(spec.clubhouseSqm);
  const { storeys, height, pool } = massing(spec);
  const rooms = spec.apartments;
  return [
    { part: 'Entrance', name: 'Entrance facade', unit: '', source: 'brief', value: spec.facade.name },
    { part: 'Clubhouse', name: 'Clubhouse area', unit: 'sqm', source: 'brief', value: spec.clubhouseSqm },
    { part: 'Clubhouse', name: 'Clubhouse floors', unit: '', source: 'model', value: club && club.floors },
    { part: 'Clubhouse', name: 'Clubhouse length', unit: 'm', source: 'model', value: club && club.width },
    { part: 'Clubhouse', name: 'Clubhouse height', unit: 'm', source: 'model', value: club && club.floors * CLUB_FLOOR },
    { part: 'Clubhouse', name: 'Clubhouse ground area', unit: 'sqm', source: 'model', value: club && club.sqmPerFloor },
    { part: 'Clubhouse', name: 'Clubhouse outside walls', unit: 'sqm', source: 'model', value: club && 2 * (club.width + club.depth) * club.floors * CLUB_FLOOR },
    { part: 'Clubhouse', name: 'Clubhouse roof', unit: '', source: 'brief', value: club && { timber: 'Timber', planted: 'Planted', solar: 'Solar panels' }[spec.roof ?? 'timber'], assumed: !spec.roof },
    { part: 'Residences', name: 'Storeys in the tallest block', unit: '', source: 'brief', value: spec.storeys ?? storeys, assumed: spec.storeys === null },
    { part: 'Residences', name: 'Height of the tallest block', unit: 'm', source: 'model', value: height, assumed: spec.storeys === null },
    { part: 'Residences', name: 'Apartment mix', unit: '', source: 'brief', value: rooms.length ? `${new Intl.ListFormat('en-GB').format(rooms.map(String))} BHK` : null },
    { part: 'Pool', name: 'Pool length', unit: 'm', source: 'brief', value: (spec.poolLength ?? pool) || null, assumed: spec.poolLength === null && pool > 0 },
  ];
}

/** Every measurement of two briefs side by side, leaving out what neither of them has. */
export function compareModels(before: ModelSpec, after: ModelSpec): Measure[] {
  const now = read(after);
  return read(before)
    .map(({ value, assumed, ...rest }, i) => ({ ...rest, before: value, after: now[i]!.value, assumed: { before: Boolean(assumed), after: Boolean(now[i]!.assumed) } }))
    .filter((m) => m.before !== null || m.after !== null);
}

/** A value as people read it, to one decimal at most. Rounding happens only here, so percentages stay exact. */
export const written = (value: Measure['before'], unit: string) =>
  value === null ? 'None' : typeof value === 'number' ? `${value.toLocaleString('en-GB', { maximumFractionDigits: 1 })}${unit ? ` ${unit}` : ''}` : value;

/** Short texts for the frames in the 3D view, for sizes that change. */
export function sizeLabels(measures: Measure[]): { part: PartName; edge: 'length' | 'height'; now: string; was: string | null }[] {
  return measures.flatMap(({ part, name, before, after }) => {
    const edge = /length/.test(name) ? ('length' as const) : /height/i.test(name) ? ('height' as const) : null;
    if (!edge || after === null || before === after) return [];
    return [{ part, edge, now: written(after, 'm'), was: before === null ? null : written(before, 'm') }];
  });
}
