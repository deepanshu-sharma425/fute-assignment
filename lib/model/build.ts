import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { addEffects, BUILT, createMaterial, type Effects, type Surface } from './effects.ts';
import type { ModelSpec } from './spec.ts';

/**
 * Builds an illustrative architectural model in metres (y up, entrance facing +z).
 * The clubhouse is drawn at true scale: its floors add up to the stated area, and the site grows to hold it.
 * Pass `effects` to get a model that can assemble itself, open up and light its windows (see effects.ts).
 * Without it the result is plain geometry, which is what the GLB export uses.
 */
export function buildModel(spec: ModelSpec, effects?: Effects): THREE.Group {
  const model = new THREE.Group();
  const club = clubhousePlan(spec.clubhouseSqm);
  const place: Place = (name, x, y, z, turn, draw) => {
    const part = new Part(Boolean(effects));
    part.at(x, y, z, turn, () => draw(part));
    model.add(part.finish(name, effects));
  };
  if (spec.form === 'court') court(place, spec, club);
  else towers(place, spec, club);
  return model;
}

type Place = (name: string, x: number, y: number, z: number, turn: number, draw: (part: Part) => void) => void;

const FLOOR = 3.3;
const CLUB_DEPTH = 20;

/** Turns the brief's area into a building: more area adds length, then another floor. */
export function clubhousePlan(sqm: number | null | undefined) {
  if (!sqm) return null;
  sqm = Math.min(sqm, 6000);
  const floors = sqm <= 450 ? 1 : sqm <= 1700 ? 2 : sqm <= 3200 ? 3 : 4;
  return { floors, depth: CLUB_DEPTH, width: Math.max(sqm / floors / CLUB_DEPTH, 5), sqmPerFloor: sqm / floors };
}
type Club = ReturnType<typeof clubhousePlan>;
export const CLUB_FLOOR = 4;

/** The storeys and pool that are drawn: from the brief where it says, otherwise what suits the layout. */
export function massing({ form, storeys, poolLength }: Pick<ModelSpec, 'form' | 'storeys' | 'poolLength'>) {
  const between = (n: number, min: number, max: number) => Math.min(Math.max(n, min), max);
  const tall = between(storeys ?? (form === 'towers' ? 14 : 6), 2, 30);
  const pool = poolLength ?? (form === 'towers' ? 22 : 0);
  return { storeys: tall, lower: Math.max(tall - (form === 'towers' ? 4 : 1), 1), height: tall * FLOOR, pool: pool && between(pool, 4, 50) };
}

const WHITE = '#F1EFEA';
const DARK = '#33393F';

type Vec = [number, number, number];

/** How a shape moves. Directions are relative to the part it belongs to. */
interface Motion {
  order: number; // seconds into the build when it arrives
  from: Vec; // where it arrives from
  explode: Vec; // how far it travels when the model is opened up
  sway: number; // how much it moves in the wind
  root?: Vec; // the point it grows from; its own centre if not given
}
const still: Motion = { order: 0, from: [0, 0, 0], explode: [0, 0, 0], sway: 0 };

/** Collects many small shapes and merges them into one mesh per surface, so the model draws quickly. */
class Part {
  motion: Motion = still;
  private shapes = new Map<Surface, THREE.BufferGeometry[]>();
  private frame = new THREE.Matrix4();
  private animated: boolean;

  constructor(animated: boolean) {
    this.animated = animated;
  }

  /** Everything added inside `draw` is placed relative to this position and rotation. */
  at(x: number, y: number, z: number, turn: number, draw: () => void) {
    const outer = this.frame.clone();
    this.frame.multiply(new THREE.Matrix4().makeRotationY(turn).setPosition(x, y, z));
    draw();
    this.frame = outer;
  }

  /** Sets how the shapes that follow will move. */
  move(motion: Partial<Motion>) {
    this.motion = { ...still, ...motion };
  }

  add(geometry: THREE.BufferGeometry, color: string, x: number, y: number, z: number, surface: Surface = 'solid') {
    geometry.deleteAttribute('uv');
    const c = new THREE.Color(color);
    const count = geometry.getAttribute('position').count;
    const rgba = new Uint8Array(count * 4);
    for (let i = 0; i < count; i++) rgba.set([c.r * 255, c.g * 255, c.b * 255, 255], i * 4);
    geometry.setAttribute('color', new THREE.BufferAttribute(rgba, 4, true));
    geometry.translate(x, y, z).applyMatrix4(this.frame);

    if (this.animated) {
      const { order, from, explode, sway, root } = this.motion;
      const turn = new THREE.Matrix3().setFromMatrix4(this.frame);
      const pivot = new THREE.Vector3(...(root ?? [x, y, z])).applyMatrix4(this.frame);
      const fill = (name: string, values: number[]) => {
        const data = new Float32Array(count * values.length);
        for (let i = 0; i < count; i++) data.set(values, i * values.length);
        geometry.setAttribute(name, new THREE.BufferAttribute(data, values.length));
      };
      fill('aPivot', pivot.toArray());
      fill('aFrom', new THREE.Vector3(...from).applyMatrix3(turn).toArray());
      fill('aExplode', new THREE.Vector3(...explode).applyMatrix3(turn).toArray());
      fill('aTiming', [order, sway]);
    }
    const list = this.shapes.get(surface) ?? [];
    list.push(geometry);
    this.shapes.set(surface, list);
  }

  /** A box centred on x and z, standing on y. */
  box(w: number, h: number, d: number, color: string, x: number, y: number, z: number, surface: Surface = 'solid') {
    this.add(new THREE.BoxGeometry(w, h, d), color, x, y + h / 2, z, surface);
  }

  finish(name: string, effects?: Effects): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    const build = { value: BUILT };
    const changed = { value: 1 };
    Object.assign(group.userData, { build, changed });
    for (const [surface, shapes] of this.shapes) {
      const mesh = new THREE.Mesh(mergeGeometries(shapes), createMaterial(surface));
      mesh.name = `${name} ${surface}`;
      mesh.castShadow = surface !== 'rail' && surface !== 'water';
      mesh.receiveShadow = true;
      if (effects) addEffects(mesh, surface, effects, build, changed);
      group.add(mesh);
    }
    return group;
  }
}

/** Repeatable randomness, so the same brief always gives the same model. */
function seeded(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

interface Opening { x: number; y: number; w: number; h: number }

/** Clads a wall (centred on x=0, facing +z) piece by piece in the brief's facade material. */
function clad(part: Part, { facade }: ModelSpec, width: number, height: number, openings: Opening[] = [], delay = 1) {
  const [w, h, gap, depth] = { slab: [1.5, 0.8, 0.05, 0.2], baguette: [0.24, 1.6, 0.16, 0.34], brick: [0.78, 0.27, 0.05, 0.16] }[facade.pattern] as [number, number, number, number];
  const random = seeded(Math.round(width * 100 + height));
  const rows = Math.max(1, Math.round(height / (h + gap)));
  const rowH = height / rows;
  // Openings start and end on a row, so no strip of wall is left bare around them.
  const snap = (y: number) => Math.round(y / rowH) * rowH;
  openings = openings.map((o) => ({ ...o, y: snap(o.y), h: snap(o.y + o.h) - snap(o.y) }));

  // Tiles fly in from outside, starting at the middle. The whole skin slides forward when the model opens up.
  const outward: Vec = [0, 0, 7];
  part.move({ order: delay - 0.3, explode: outward });
  part.box(width, height, 0.1, facade.pattern === 'brick' ? '#C9BFB2' : '#6E6358', 0, 0, 0); // joints show this backing
  for (const o of openings) part.box(o.w, o.h, 0.16, '#5F7C8C', o.x, o.y, 0.02, 'glass');

  for (let row = 0; row < rows; row++) {
    const y = row * rowH;
    const spans = clear(-width / 2, width / 2, y, y + rowH, openings);
    for (const [from, to] of spans) {
      // Brick and slab rows are staggered; terracotta baguettes line up.
      const start = from - (facade.pattern !== 'baguette' && row % 2 ? (w + gap) / 2 : 0);
      for (let x = start; x < to - 0.02; x += w + gap) {
        const a = Math.max(x, from);
        const b = Math.min(x + w, to);
        if (b - a < 0.08) continue;
        const color = facade.colors[Math.floor(random() * facade.colors.length)]!;
        part.move({
          order: delay + (Math.abs(a + b) / width) * 0.8 + (y / height) * 0.35 + random() * 0.2,
          from: [(random() - 0.5) * 8, random() * 5, 9 + random() * 6],
          explode: outward,
        });
        part.box(b - a, rowH - gap, depth, color, (a + b) / 2, y, depth / 2);
      }
    }
  }
}

/** The stretches of a wall row that are not interrupted by an opening. */
function clear(from: number, to: number, y0: number, y1: number, openings: Opening[]): [number, number][] {
  let spans: [number, number][] = [[from, to]];
  for (const o of openings) {
    if (y1 <= o.y + 0.05 || y0 >= o.y + o.h - 0.05) continue;
    spans = spans.flatMap(([a, b]): [number, number][] => [[a, Math.min(b, o.x - o.w / 2)], [Math.max(a, o.x + o.w / 2), b]]).filter(([a, b]) => b - a > 0.05);
  }
  return spans;
}

/** Widths of the apartments along a facade: more bedrooms, wider bay. */
function bays(spec: ModelSpec, count: number): number[] {
  const sizes = spec.apartments.length ? spec.apartments.map((rooms) => 3.5 + rooms * 2.1) : [9];
  return Array.from({ length: count }, (_, i) => sizes[(sizes.length - 1 - (i % sizes.length))]!);
}
const total = (list: number[]) => list.reduce((a, b) => a + b, 0);

/** An apartment block centred on the origin, balconies on both long sides. */
function residences(part: Part, spec: ModelSpec, widths: number[], depth: number, floors: number) {
  const width = total(widths);
  const accent = spec.facade.colors[0]!;
  const pace = Math.min(0.09, 1.6 / floors); // a taller block must still be finished on time
  for (let f = 0; f < floors; f++) {
    const y = f * FLOOR;
    const order = 0.5 + f * pace;
    const explode: Vec = [0, (f + 1) * 1.7, 0];
    part.move({ order, from: [0, 9, 0], explode });
    part.box(width + 0.5, 0.35, depth + 0.5, WHITE, 0, y, 0);
    part.box(width - 0.5, FLOOR - 0.35, depth - 0.5, '#64808F', 0, y + 0.35, 0, 'glass');
    for (const side of [1, -1]) {
      part.move({ order: order + 0.1, from: [side * 7, 0, 0], explode });
      part.box(0.35, FLOOR - 0.35, depth, WHITE, (side * width) / 2, y + 0.35, 0);
      let x = -width / 2;
      widths.forEach((w, i) => {
        const z = (side * depth) / 2;
        part.move({ order: order + 0.15 + i * 0.05, from: [0, 0, side * 6], explode });
        part.box(0.45, FLOOR - 0.35, 0.5, accent, x, y + 0.35, z);
        for (let m = 1; m < Math.round(w / 1.7); m++) part.box(0.07, FLOOR - 0.35, 0.1, DARK, x + (m * w) / Math.round(w / 1.7), y + 0.35, z - side * 0.22);
        if (f > 0 && (f + i) % 2 === 0) {
          part.move({ order: order + 0.4 + i * 0.05, from: [0, 0, side * 8], explode: [0, explode[1], side * 2.5] });
          part.box(w * 0.62, 0.2, 1.6, WHITE, x + w / 2, y + 0.1, z + side * 1);
          part.box(w * 0.62, 1, 0.05, '#BFD3DB', x + w / 2, y + 0.3, z + side * 1.75, 'rail');
        }
        x += w;
      });
      part.move({ order: order + 0.3, from: [0, 0, side * 6], explode });
      part.box(0.45, FLOOR - 0.35, 0.5, accent, width / 2, y + 0.35, (side * depth) / 2);
    }
  }
  const top = floors * FLOOR;
  part.move({ order: 0.7 + floors * pace, from: [0, 14, 0], explode: [0, (floors + 1) * 1.7, 0] });
  part.box(width + 0.5, 0.9, depth + 0.5, WHITE, 0, top, 0);
  part.box(width * 0.35, 2.4, depth * 0.45, '#D9D6CF', 0, top + 0.9, 0);
}

/** The entrance building: the element the brief calls "Entrance facade". */
function entrance(part: Part, spec: ModelSpec, width: number, depth: number, height: number) {
  part.move({ order: 0.2, from: [0, -6, 0] });
  part.box(width - 0.2, height, depth - 0.2, '#DEDAD1', 0, 0, 0);
  part.box(width + 0.4, 0.5, depth + 0.4, WHITE, 0, height, 0);
  const door: Opening = { x: 0, y: 0, w: 7, h: height * 0.62 };
  const windows: Opening[] = [];
  for (let x = 7.5; x < width / 2 - 2; x += 5) for (const side of [1, -1]) windows.push({ x: side * x, y: 1.2, w: 2.2, h: height - 3 });
  part.at(0, 0, depth / 2, 0, () => {
    clad(part, spec, width, height, [door, ...windows]);
    part.move({ order: 2.1, from: [0, 7, 5], explode: [0, 0, 11] });
    part.box(10, 0.35, 4.2, DARK, 0, door.h, 2.1); // canopy
    for (const x of [-4.4, 4.4]) part.box(0.25, door.h, 0.25, DARK, x, 0, 3.8);
    for (const x of [-1.75, 0, 1.75]) part.box(0.1, door.h, 0.2, DARK, x, 0, 0.12);
  });
  for (const side of [1, -1]) part.at((side * width) / 2, 0, 0, (side * Math.PI) / 2, () => clad(part, spec, depth, height));
}

function clubhouse(part: Part, spec: ModelSpec, { width, floors }: NonNullable<Club>) {
  const h = CLUB_FLOOR;
  for (let level = 0; level < floors; level++) {
    const explode: Vec = [0, level * 5, 0];
    part.move({ order: 1 + level * 0.2, from: [0, 7, 0], explode });
    part.box(width, h - 0.4, CLUB_DEPTH, '#6F909F', 0, level * h, 0, 'glass');
    part.box(width + 0.3, 0.4, CLUB_DEPTH + 0.3, WHITE, 0, level * h + h - 0.4, 0);
    const posts = Math.round(width / 3);
    for (let i = 0; i <= posts; i++) for (const z of [1, -1]) {
      part.move({ order: 1.2 + level * 0.2 + (i / posts) * 0.5, from: [0, 6, z * 3], explode });
      part.box(0.22, h - 0.4, 0.22, WHITE, -width / 2 + (i * width) / posts, level * h, (z * CLUB_DEPTH) / 2);
    }
  }
  const lift: Vec = [0, floors * 5 + 2, 0];
  part.move({ order: 2, from: [0, 14, 0], explode: lift });
  part.box(width + 3, 0.35, CLUB_DEPTH + 4, (spec.roof ?? 'timber') === 'timber' ? '#C9A877' : WHITE, 0, floors * h, 0);
  if (spec.roof && spec.roof !== 'timber') roofCover(part, spec.roof, width, floors * h + 0.35, lift);
  part.at(-width / 2 + 2, 0, CLUB_DEPTH / 2 + 0.1, 0, () => clad(part, spec, 4, floors * h, [], 1.6));
}

/** Planting or solar panels, laid out over the whole clubhouse roof. */
function roofCover(part: Part, kind: 'planted' | 'solar', width: number, y: number, explode: Vec) {
  const random = seeded(5);
  if (kind === 'planted') {
    part.move({ order: 2.2, from: [0, 8, 0], explode });
    part.box(width + 1.8, 0.35, CLUB_DEPTH + 2.8, '#6F8A4F', 0, y, 0);
  }
  const step = kind === 'solar' ? 2.4 : 3;
  const columns = Math.max(1, Math.floor(width / step));
  for (let i = 0; i < columns; i++) for (let z = -8; z <= 8; z += 3.2) {
    const x = (i - (columns - 1) / 2) * step;
    part.move({ order: 2.3 + (i / columns) * 0.6, from: [0, 7, 0], explode });
    if (kind === 'solar') {
      part.add(new THREE.BoxGeometry(2.1, 0.1, 2.3).rotateX(0.35), '#1E3550', x, y + 0.6, z, 'glass');
      part.box(2.1, 0.7, 0.1, '#9AA0A5', x, y, z - 0.9);
    } else {
      const r = 0.6 + random() * 0.6;
      part.add(new THREE.SphereGeometry(r, 8, 6), ['#58763F', '#7B9757', '#8AA35F'][Math.floor(random() * 3)]!, x + random() - 0.5, y + 0.4, z + random() - 0.5);
    }
  }
}

/** `left` is the end nearest the entrance, so a longer pool grows away from it. */
function pool(place: Place, length: number, left: number, z: number) {
  if (!length) return;
  place('Pool', left + length / 2, 0, z, 0, (part) => {
    part.move({ from: [0, -4, 0] });
    part.box(length + 4, 0.12, 8, PAVING, 0, -0.05, 0);
    part.box(length, 0.1, 5, '#6FA6B5', 0, 0, 0, 'water');
  });
}

/** The pavilion where buyers are received. */
function salesGallery(part: Part) {
  part.move({ order: 1.3, from: [0, 5, 0] });
  part.box(13, 0.25, 9, WHITE, 0, 0, 0);
  part.box(11, 3.4, 7, '#83A5B3', 0, 0.25, 0, 'glass');
  part.move({ order: 1.7, from: [0, 9, 0], explode: [0, 4, 0] });
  part.box(13, 0.3, 9, DARK, 0, 3.65, 0);
  part.move({ order: 1.5, from: [0, 5, 0] });
  for (const x of [-5.5, -1.8, 1.8, 5.5]) for (const z of [-3.5, 3.5]) part.box(0.2, 3.4, 0.2, DARK, x, 0.25, z);
}

function tree(part: Part, kind: ModelSpec['trees'], x: number, z: number, random: () => number) {
  const s = 0.8 + random() * 0.6;
  part.move({ order: 1.7 + random() * 1.1, sway: 1, root: [x, 0, z] });
  part.add(new THREE.CylinderGeometry(0.14 * s, 0.2 * s, 2.4 * s, 6), '#6B5644', x, 1.2 * s, z);
  if (kind === 'conifer') {
    const color = ['#3F5B4A', '#48664F', '#385243'][Math.floor(random() * 3)]!;
    for (let i = 0; i < 4; i++) part.add(new THREE.ConeGeometry((2.1 - i * 0.45) * s, 2.3 * s, 9), color, x, (2.2 + i * 1.35) * s, z);
  } else {
    const color = ['#B8562F', '#C97B35', '#A6432C', '#7F8449'][Math.floor(random() * 4)]!;
    for (let i = 0; i < 4; i++) {
      const r = (1.2 + random() * 0.7) * s;
      part.add(new THREE.SphereGeometry(r, 9, 7), color, x + (random() - 0.5) * 1.8 * s, (3.3 + random() * 1.5) * s, z + (random() - 0.5) * 1.8 * s);
    }
  }
}

function person(part: Part, x: number, z: number) {
  part.move({ order: 2.8, root: [x, 0, z] });
  part.add(new THREE.CylinderGeometry(0.2, 0.26, 1.4, 8), DARK, x, 0.7, z);
  part.add(new THREE.SphereGeometry(0.19, 8, 6), DARK, x, 1.6, z);
}

/** The site reaches past the clubhouse and pool, in steps, so a small change does not move its edge. */
const siteEdge = (clubLeft: number, club: Club, poolEnd: number) => Math.max(62, Math.ceil((Math.max(clubLeft + (club?.width ?? 0), poolEnd) + 6) / 12) * 12);

const BASE = '#E4E1DA';
const LAWN = '#B9C2A5';
const PAVING = '#CFCBC2';

function ground(part: Part, left: number, right: number) {
  const middle = (left + right) / 2;
  part.move({ from: [0, -4, 0] });
  part.box(right - left + 4, 1.6, 84, BASE, middle, -1.66, 0);
  part.box(right - left, 0.06, 80, LAWN, middle, -0.06, 0);
}

/** Marks on the ground where today's clubhouse walls stand, when the revision changes its size. */
function previousFootprint(place: Place, spec: ModelSpec, left: number, z: number) {
  const before = clubhousePlan(spec.previousClubhouseSqm)?.width;
  if (!before || before === clubhousePlan(spec.clubhouseSqm)?.width) return;
  const color = '#C2321F';
  const front = z + CLUB_DEPTH / 2;
  place('Approved clubhouse extent', 0, 0, 0, 0, (part) => {
  part.move({ order: 2.4, from: [0, 3, 0] });
  part.box(before, 0.3, 0.4, color, left + before / 2, 0.02, front + 3.5);
  for (const x of [left, left + before]) part.box(0.4, 0.3, 3.5, color, x, 0.02, front + 1.75); // in line with the two end walls
  });
}

function towers(place: Place, spec: ModelSpec, club: Club) {
  const a = bays(spec, 3);
  const b = bays(spec, 2);
  const podium = total(a) + total(b) + 10;
  const left = -48;
  const centre = left + podium / 2;
  const clubLeft = left + podium + 9;
  const size = massing(spec);
  const edge = siteEdge(clubLeft, club, clubLeft + 5 + size.pool);

  place('Entrance', centre, 0, 2, 0, (p) => entrance(p, spec, podium, 20, 8));
  place('Tower A', left + 2 + total(a) / 2, 8.5, -0.5, 0, (p) => residences(p, spec, a, 14, size.storeys));
  place('Tower B', left + podium - 2 - total(b) / 2, 8.5, -0.5, 0, (p) => residences(p, spec, b, 14, size.lower));
  if (club) place('Clubhouse', clubLeft + club.width / 2, 0, -2, 0, (p) => clubhouse(p, spec, club));
  place('Sales gallery', left + 9, 0, 29, 0, salesGallery);
  pool(place, size.pool, clubLeft + 5, 25);
  previousFootprint(place, spec, clubLeft, -2);

  place('Site', 0, 0, 0, 0, (p) => {
    const random = seeded(7);
    ground(p, -55, edge);
    p.box(9, 0.08, 28, PAVING, centre, -0.04, 26);
    p.box(podium + 6, 0.08, 5, PAVING, centre, -0.04, 15);
    for (let x = -50; x <= edge - 4; x += 6.5) tree(p, spec.trees, x + random() * 2, -31 - random() * 6, random);
    for (const x of [-34, -27, 4, 11, 17]) tree(p, spec.trees, x, 27 + random() * 9, random);
    for (let x = 22; x <= edge - 3; x += 9.5) tree(p, spec.trees, x, 34 + random() * 3, random);
    for (const [x, z] of [[-1, 20], [1.4, 24], [2.2, 24.5], [-2.4, 32], [-18, 29]] as const) person(p, centre + x, z);
  });
}

function court(place: Place, spec: ModelSpec, club: Club) {
  const back = bays(spec, 6);
  const wing = bays(spec, 3);
  const width = total(back);
  const wingX = width / 2 - 7;
  const centre = -14;
  const clubLeft = centre + width / 2 + 9;
  const size = massing(spec);
  const edge = siteEdge(clubLeft, club, clubLeft + 2 + size.pool);
  const wingZ = -10 + total(wing) / 2;
  const front = wingZ + total(wing) / 2;

  place('Entrance', centre, 0, front - 5, 0, (p) => entrance(p, spec, width - 28.5, 9, 7));
  place('North range', centre, 0, -17, 0, (p) => residences(p, spec, back, 14, size.storeys));
  for (const side of [-1, 1]) {
    place(side < 0 ? 'West wing' : 'East wing', centre + side * wingX, 0, wingZ + 0.3, Math.PI / 2, (p) => residences(p, spec, wing, 14, size.lower));
    place(side < 0 ? 'West gable' : 'East gable', centre + side * wingX, 0, front + 0.75, 0, (p) =>
      clad(p, spec, 14, size.lower * FLOOR + 0.9, Array.from({ length: size.lower }, (_, f) => ({ x: 0, y: f * FLOOR + 1, w: 2.4, h: 1.7 }))),
    );
  }
  if (club) place('Clubhouse', clubLeft + club.width / 2, 0, -6, 0, (p) => clubhouse(p, spec, club));
  place('Sales gallery', clubLeft + 9, 0, 25, 0, salesGallery);
  pool(place, size.pool, clubLeft + 2, 13);
  previousFootprint(place, spec, clubLeft, -6);

  place('Site', 0, 0, 0, 0, (p) => {
    const random = seeded(11);
    ground(p, -53, edge);
    p.box(9, 0.08, 40 - front, PAVING, centre, -0.04, (40 + front) / 2);
    p.box(5, 0.08, front, PAVING, centre, -0.04, front / 2 - 9);
    for (const x of [-8, 8]) for (const z of [-4, 3]) tree(p, spec.trees, centre + x, z, random);
    for (let x = -48; x <= edge - 4; x += 6.5) tree(p, spec.trees, x + random() * 2, -30 - random() * 7, random);
    for (const x of [-44, -36, -28, -22, -4, 4, 12]) tree(p, spec.trees, x, front + 9 + random() * 6, random);
    for (const [x, z] of [[-1, 6], [1.6, 9], [2.3, 9.4], [-9, 6]] as const) person(p, centre + x, front + z);
  });
}

export const parts = ['Overview', 'Entrance', 'Clubhouse', 'Residences', 'Pool', 'Sales gallery'] as const;
export type PartName = (typeof parts)[number];

/** The pieces of the model that make up a part. The first one listed carries its measurements. */
export const pieces: Record<PartName, readonly string[]> = {
  Overview: [],
  Entrance: ['Entrance', 'West gable', 'East gable'],
  Clubhouse: ['Clubhouse'],
  Residences: ['Tower A', 'North range', 'Tower B', 'West wing', 'East wing'],
  Pool: ['Pool'],
  'Sales gallery': ['Sales gallery'],
};

/** The parts that are drawn differently for two briefs. */
export function changedParts(a: ModelSpec, b: ModelSpec): PartName[] {
  const differ = (...fields: (keyof ModelSpec)[]) => fields.some((f) => JSON.stringify(a[f]) !== JSON.stringify(b[f]));
  const list: [PartName, boolean][] = [
    ['Entrance', differ('facade')],
    ['Clubhouse', differ('clubhouseSqm', 'roof')],
    ['Residences', differ('apartments', 'storeys')],
    ['Pool', differ('poolLength')],
  ];
  return list.filter(([, changed]) => changed).map(([part]) => part);
}

/** The part of the model a brief field describes, so the camera can go there. */
export function partFor(fieldKey: string): PartName {
  if (/facade|entrance/.test(fieldKey)) return 'Entrance';
  if (/clubhouse/.test(fieldKey)) return 'Clubhouse';
  if (/pool/.test(fieldKey)) return 'Pool';
  if (/apartment|bhk|storeys/.test(fieldKey)) return 'Residences';
  if (/gallery/.test(fieldKey)) return 'Sales gallery';
  return 'Overview';
}

/**
 * For each part: the direction to look from, how much of the picture it fills, what must fit, and where a label is pinned.
 * Given two models it leaves room for the larger of each part, so neither is cropped.
 */
export function viewpoints(...models: THREE.Group[]) {
  const frame = (objects: THREE.Object3D[], from: Vec, fill: number, pinFront = false) => {
    const boxes = objects.map((o) => new THREE.Box3().setFromObject(o));
    if (!boxes.length) return undefined;
    const all = boxes.reduce((sum, box) => sum.union(box), new THREE.Box3());
    const centre = all.getCenter(new THREE.Vector3());
    const corners = boxes.flatMap(({ min, max }) => [min.x, max.x].flatMap((x) => [min.y, max.y].flatMap((y) => [min.z, max.z].map((z) => new THREE.Vector3(x, y, z)))));
    return { from: new THREE.Vector3(...from).normalize(), fill, corners, centre, pin: new THREE.Vector3(centre.x, all.max.y + 1, pinFront ? all.max.z : centre.z) };
  };
  const part = (...names: string[]) => models.flatMap((model) => names.flatMap((name) => model.getObjectByName(name) ?? []));
  return {
    Overview: frame(models.flatMap((model) => model.children), [0.44, 0.36, 0.84], 1),
    Entrance: frame(part('Entrance'), [0.24, 0.16, 0.95], 1.35, true),
    Clubhouse: frame(part('Clubhouse'), [0.42, 0.42, 0.8], 0.82),
    Residences: frame(part('Tower A', 'North range'), [0.5, 0.24, 0.84], 0.9),
    Pool: frame(part('Pool'), [0.4, 0.5, 0.77], 0.5),
    'Sales gallery': frame(part('Sales gallery'), [0.34, 0.3, 0.88], 0.62),
  } satisfies Record<PartName, unknown>;
}
export type Viewpoint = NonNullable<ReturnType<typeof viewpoints>[PartName]>;
