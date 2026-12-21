import * as THREE from 'three';
import { pieces, type PartName } from './build.ts';

const LINE = 0.22; // metres

/** Twelve thin bars along the edges of a box, `margin` metres outside it. */
function edgesOf(box: THREE.Box3, margin: number, material: THREE.Material): THREE.Mesh[] {
  const { min, max } = box.clone().expandByScalar(margin);
  min.y = Math.max(min.y, 0.1);
  const [size, middle] = [max.clone().sub(min), max.clone().add(min).multiplyScalar(0.5)];
  const bar = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    return mesh;
  };
  const bars: THREE.Mesh[] = [];
  for (const a of [min, max]) for (const b of [min, max]) {
    bars.push(bar(size.x + LINE, LINE, LINE, middle.x, a.y, b.z), bar(LINE, size.y, LINE, a.x, middle.y, b.z), bar(LINE, LINE, size.z, a.x, b.y, middle.z));
  }
  return bars;
}

/**
 * Outlines every part that changes: the proposed size in the organisation's colour and, where the size differs,
 * the approved size in ink. Both sides of the divider get the same outlines, so they read straight across it.
 */
export function frames(before: THREE.Group, after: THREE.Group, changed: PartName[], accent: string) {
  const paint = (color: string) => new THREE.MeshBasicMaterial({ color, transparent: true, toneMapped: false });
  const [proposed, approved] = [paint(accent), paint('#151513')];
  const group = new THREE.Group();
  const edges = new Map<PartName, Record<'length' | 'height', THREE.Vector3>>();
  const boxOf = (model: THREE.Group, name: string) => {
    const piece = model.getObjectByName(name);
    return piece && new THREE.Box3().setFromObject(piece);
  };
  for (const part of changed) for (const name of pieces[part]) {
    const [was, now] = [boxOf(before, name), boxOf(after, name)];
    if (now) {
      group.add(...edgesOf(now, 0.5, proposed));
      if (!edges.has(part)) edges.set(part, { length: new THREE.Vector3((now.min.x + now.max.x) / 2, 0, now.max.z + 1), height: new THREE.Vector3(now.max.x + 1, (now.min.y + now.max.y) / 2, now.max.z) });
    }
    if (was && !(now && was.min.distanceTo(now.min) < 0.1 && was.max.distanceTo(now.max) < 0.1)) group.add(...edgesOf(was, 0.15, approved));
  }
  return {
    group,
    edges,
    show(opacity: number, night: number) {
      group.visible = opacity > 0.01;
      proposed.opacity = approved.opacity = opacity;
      approved.color.set('#151513').lerp(new THREE.Color('#fbfaf7'), night); // stays visible at dusk
    },
    dispose() {
      group.removeFromParent();
      for (const mesh of group.children) (mesh as THREE.Mesh).geometry.dispose();
      proposed.dispose();
      approved.dispose();
    },
  };
}
export type Frames = ReturnType<typeof frames>;
