import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { buildModel, changedParts, pieces, viewpoints, type PartName, type Viewpoint } from './build.ts';
import { BUILT, createEffects } from './effects.ts';
import { frames, type Frames } from './frames.ts';
import type { ModelSpec } from './spec.ts';

export type Layout = 'single' | 'slide' | 'beside';

export interface StageOptions {
  calm: boolean; // the visitor prefers reduced motion: everything jumps straight to its end state
  hero: boolean; // a heading is laid over the picture, so leave room for it
  onDrag: () => void;
  onLayout: (stacked: boolean) => void;
  /** Called for each drawn frame with where each part is on screen. Parts out of view are left out. */
  placeLabels: (spots: Spots, sizes: Sizes) => void;
}

/** Where the length and height of each changed part can be written, next to its frame. */
export type Sizes = Partial<Record<PartName, Record<'length' | 'height', { x: number; y: number } | undefined>>>;

/** Screen positions in CSS pixels. `side` is which side of the divider the part is on. */
export type Spots = Partial<Record<PartName, { x: number; y: number; side: 0 | 1 }>>;

const easeOut = (t: number) => 1 - (1 - t) ** 3;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const AMBIENT_MS = 5000; // wind and water settle this long after the last interaction

/** Owns the canvas: scenes, camera, light and animation. React only tells it what to show. */
export function createStage(canvas: HTMLCanvasElement, options: StageOptions) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.autoClear = false;

  const effects = createEffects();
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 900);
  const controls = new OrbitControls(camera, canvas);
  controls.enableZoom = false; // so the page still scrolls over the model
  controls.enablePan = false;
  controls.enableDamping = !options.calm;
  controls.maxPolarAngle = Math.PI * 0.485;
  canvas.style.touchAction = 'pan-y';

  let panes: { spec: ModelSpec; key: string; model: THREE.Group; scene: THREE.Scene; sun: THREE.DirectionalLight; sky: THREE.HemisphereLight; lamps: THREE.PointLight[]; frames?: Frames }[] = [];
  let places: Partial<Record<PartName, Viewpoint>> = {};
  let framed = true; // false once the visitor has turned the model by hand
  let layout: Layout = 'single';
  let split = 0.5;
  let part: PartName = 'Overview';
  let visible = true;
  let opened = false;
  let changes: PartName[] = [];
  let accent = '#c8192f';

  // --- Animation loop: runs only while something is moving -------------------------------
  const tweens = new Map<string, { begin: number; ms: number; step: (t: number) => void }>();
  let frame = 0;
  let last = 0;
  let ambientUntil = 0;
  let breeze = 0;
  let shadowsDirty = true;

  function tween(name: string, ms: number, step: (t: number) => void) {
    if (options.calm || ms === 0) {
      tweens.delete(name);
      step(1);
    } else tweens.set(name, { begin: performance.now(), ms, step });
    wake();
  }
  const wake = () => void (frame ||= requestAnimationFrame(tick));
  const stir = () => {
    if (!options.calm) ambientUntil = performance.now() + AMBIENT_MS;
    wake();
  };

  function tick(now: number) {
    frame = 0;
    const seconds = Math.min((now - last) / 1000, 0.05);
    last = now;
    for (const [name, t] of tweens) {
      const progress = Math.min(1, Math.max(0, now - t.begin) / t.ms);
      if (progress === 1) tweens.delete(name);
      t.step(progress);
    }
    breeze += ((now < ambientUntil ? 1 : 0) - breeze) * Math.min(1, seconds * 1.5);
    effects.time.value += seconds * breeze;
    const drifting = controls.update();
    if (visible) render();
    if (tweens.size || drifting || breeze > 0.01) wake();
  }

  /** The size of one picture, and the share of each side kept clear for text and controls. */
  function view() {
    const { clientWidth: width, clientHeight: height } = canvas;
    const mode = panes.length > 1 ? layout : 'single';
    const stacked = mode === 'beside' && width < 640;
    const w = mode === 'beside' && !stacked ? width / 2 : width;
    const h = stacked ? height / 2 : height;
    const pad = !options.hero ? { left: 0.03, right: 0.03, top: 0.09, bottom: 0.05 }
      : width > 900 ? { left: 0.2, right: 0.02, top: 0.13, bottom: 0.12 } : { left: 0.02, right: 0.02, top: 0.2, bottom: 0.14 };
    return { mode, stacked, w, h, pad };
  }

  /** Finds the distance and centre at which every corner of a part just fits the free space, whatever its size. */
  function fit(place: Viewpoint, open: boolean) {
    const { w, h, pad } = view();
    const up = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const limitX = up * (w / h) * (1 - pad.left - pad.right) * 0.97;
    const limitY = up * (1 - pad.top - pad.bottom) * 0.97;
    const right = new THREE.Vector3(0, 1, 0).cross(place.from).normalize();
    const top = place.from.clone().cross(right);
    const target = place.centre.clone();
    // Floors rise when the model is opened up, so make room for them.
    const corners = open ? place.corners.map((c) => c.clone().setY(c.y * 1.5)) : place.corners;
    let distance = 100;
    for (let pass = 0; pass < 6; pass++) {
      distance = 0;
      const points = corners.map((c) => {
        const p = c.clone().sub(target);
        return { x: p.dot(right), y: p.dot(top), z: p.dot(place.from) };
      });
      for (const { x, y, z } of points) distance = Math.max(distance, Math.abs(x) / limitX + z, Math.abs(y) / limitY + z);
      const across = points.map(({ x, z }) => x / (distance - z));
      const tall = points.map(({ y, z }) => y / (distance - z));
      target.addScaledVector(right, ((Math.min(...across) + Math.max(...across)) / 2) * distance * 0.8);
      target.addScaledVector(top, ((Math.min(...tall) + Math.max(...tall)) / 2) * distance * 0.8);
    }
    return { target, orbit: new THREE.Spherical().setFromVector3(place.from.clone().multiplyScalar(distance / place.fill)) };
  }

  // --- Drawing ------------------------------------------------------------------------------
  function render() {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height || !panes.length) return;
    const { mode, stacked, w, h, pad } = view();
    camera.aspect = w / h;
    // Shift the picture so the model is centred in the space the heading and controls leave free.
    camera.setViewOffset(w, h, (-(pad.left - pad.right) / 2) * w, (-(pad.top - pad.bottom) / 2) * h, w, h);
    camera.updateProjectionMatrix();

    renderer.setScissorTest(false);
    renderer.clear();
    renderer.setScissorTest(true);
    panes.forEach(({ scene }, i) => {
      if (mode === 'slide') {
        const cut = Math.round(width * split);
        renderer.setViewport(0, 0, width, height);
        renderer.setScissor(i ? cut : 0, 0, i ? width - cut : cut, height);
      } else {
        const x = mode === 'beside' && !stacked ? i * w : 0;
        const y = stacked ? (1 - i) * h : 0;
        renderer.setViewport(x, y, w, h);
        renderer.setScissor(x, y, w, h);
      }
      renderer.shadowMap.needsUpdate = shadowsDirty;
      renderer.render(scene, camera);
    });
    shadowsDirty = false;

    const spots: Spots = {};
    for (const [name, place] of Object.entries(places) as [PartName, Viewpoint | undefined][]) {
      if (!place) continue; // not every design has every part
      const at = place.pin.clone().project(camera);
      const x = ((at.x + 1) / 2) * width;
      const y = ((1 - at.y) / 2) * height;
      const inside = at.z < 1 && x > 8 && x < width - 8 && y > 84 && y < height - 60;
      if (inside && mode !== 'beside' && effects.explode.value < 0.02) spots[name] = { x, y, side: mode === 'slide' && x > width * split ? 1 : 0 };
    }
    const sizes: Sizes = {};
    if (mode !== 'beside' && frameOpacity() > 0.5) {
      for (const [name, at] of panes[0]!.frames?.edges ?? []) {
        const [length, tall] = [at.length, at.height].map((point) => {
          const p = point.clone().project(camera);
          const spot = { x: ((p.x + 1) / 2) * width, y: ((1 - p.y) / 2) * height };
          return p.z < 1 && spot.x > 30 && spot.x < width - 30 && spot.y > 50 && spot.y < height - 16 ? spot : undefined;
        });
        sizes[name] = { length, height: tall };
      }
    }
    options.placeLabels(spots, sizes);
  }

  // --- What is shown ------------------------------------------------------------------------
  const allowShadows = () => void (shadowsDirty = true);

  function setBuild(groups: THREE.Object3D[], value: number) {
    for (const group of groups) group.userData.build.value = value;
    allowShadows();
  }
  function assemble(groups: THREE.Object3D[], from = 0, ms = 3800) {
    if (!options.calm) setBuild(groups, from);
    tween(`build ${groups[0]?.id}`, ms, (t) => setBuild(groups, from + (BUILT - from) * t));
  }

  // --- Differences ----------------------------------------------------------------------------
  const frameOpacity = () => effects.mark.value * Math.max(0, 1 - effects.explode.value * 4); // frames fit the closed model only
  function showFrames() {
    for (const pane of panes) {
      pane.frames?.show(frameOpacity(), effects.night.value);
      const line = pane.model.getObjectByName('Approved clubhouse extent');
      if (line) line.visible = effects.mark.value < 0.5; // the frames say the same thing
    }
  }
  /** Tells each piece whether it changes, and draws both sizes around those that do. */
  function markChanges() {
    const [before, after] = panes;
    const marked = after ? changes : [];
    const names = marked.flatMap((name) => pieces[name]);
    for (const pane of panes) {
      for (const group of pane.model.children) group.userData.changed.value = !after || names.includes(group.name) ? 1 : 0;
      pane.frames?.dispose();
      pane.frames = after && frames(before!.model, after.model, marked, accent);
      if (pane.frames) pane.scene.add(pane.frames.group);
    }
    showFrames();
  }

  function light(night: number) {
    effects.night.value = night;
    showFrames();
    for (const { sun, sky, lamps } of panes) {
      const low = Math.sin(night * Math.PI); // a golden moment on the way to dusk
      sun.position.set(-55 - 50 * night, 85 - 45 * low, 70 - 30 * night);
      sun.intensity = 2.9 * (1 - night) + 0.45 * night + low * 0.8;
      sun.color.set('#fff3e0').lerp(new THREE.Color('#ff9a4d'), low * 0.9).lerp(new THREE.Color('#b3b0c8'), night ** 3);
      sky.intensity = 1.7 - 1.05 * night;
      sky.color.set('#e6f0f7').lerp(new THREE.Color('#8f8a96'), night);
      sky.groundColor.set('#a89f90').lerp(new THREE.Color('#4d4038'), night);
      for (const lamp of lamps) lamp.intensity = lamp.userData.power * night;
    }
    allowShadows();
  }

  function createPane(spec: ModelSpec, key: string) {
    const model = buildModel(spec, effects);
    const scene = new THREE.Scene();
    const sun = new THREE.DirectionalLight();
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 85, bottom: -75, near: 10, far: 280 });
    sun.shadow.normalBias = 0.12;
    const sky = new THREE.HemisphereLight();
    const spots = viewpoints(model);
    const lamps = ([['Entrance', 900, 15], ['Clubhouse', 1100, 17], ['Sales gallery', 500, 8]] as const).flatMap(([name, power, ahead]) => {
      const at = spots[name]?.centre;
      if (!at) return [];
      const lamp = new THREE.PointLight('#ffb870', 0, 60);
      lamp.position.set(at.x, 5, at.z + ahead);
      lamp.userData.power = power;
      return [lamp];
    });
    scene.add(model, sun, sky, ...lamps);
    return { spec, key, model, scene, sun, sky, lamps };
  }

  function disposePane({ model, sun, frames }: (typeof panes)[number]) {
    frames?.dispose();
    sun.shadow.dispose();
    model.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
      o.customDepthMaterial?.dispose();
    });
  }

  /** Shows these models. A different building goes up only after the old one has come down. */
  function setModels(specs: ModelSpec[], intro: boolean, changed: PartName[] = [], color = accent) {
    changes = changed;
    accent = color;
    const standing = panes.flatMap((pane) => pane.model.children);
    const height = standing[0]?.userData.build.value as number;
    const interrupted = tweens.delete('leave');
    if (panes.length && panes[0]!.spec.form !== specs[0]!.form && !options.calm) {
      for (const name of tweens.keys()) if (name.startsWith('build')) tweens.delete(name);
      tween('leave', 750, (t) => {
        setBuild(standing, height * (1 - easeInOut(t)));
        if (t === 1) showModels(specs, intro);
      });
      return;
    }
    showModels(specs, intro);
    if (interrupted) assemble(panes.flatMap((pane) => pane.model.children), height, 2200); // changed back halfway through
  }

  /** After an approval, only the parts that changed are rebuilt before your eyes. */
  function showModels(specs: ModelSpec[], intro: boolean) {
    const first = panes.length === 0;
    const before = panes;
    const moved = !first && before[0]!.spec.form !== specs[0]!.form;
    panes = specs.map((spec, i) => {
      const key = JSON.stringify(spec);
      return before[i]?.key === key ? before[i] : createPane(spec, key);
    });
    panes.forEach((pane, i) => {
      const old = before[i];
      if (old === pane) return;
      const names = old && !moved ? changedParts(old.spec, pane.spec).flatMap((name) => pieces[name]) : null;
      const changed = pane.model.children.filter((group) => (names ? names.includes(group.name) : moved || intro));
      if (changed.length) assemble(changed, old && !moved ? 0.7 : 0, old ? 3000 : 3800);
    });
    before.filter((pane) => !panes.includes(pane)).forEach(disposePane);
    places = viewpoints(...panes.map((pane) => pane.model));
    markChanges();
    light(effects.night.value);
    if (first) go(part, intro ? 3400 : 0, intro);
    else if (framed || moved) go(part, 1200);
    stir();
  }

  // --- Camera -------------------------------------------------------------------------------
  function go(name: PartName, ms = 1100, intro = false) {
    const place = places[name] ?? places.Overview;
    if (!place) return;
    part = name;
    framed = true;
    const { target, orbit: end } = fit(place, opened);
    const fromTarget = intro ? target.clone().setY(target.y - 5) : controls.target.clone();
    const start = intro ? new THREE.Spherical(end.radius * 1.25, end.phi + 0.22, end.theta - 0.9) : new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    // Turn the short way round.
    const turn = THREE.MathUtils.euclideanModulo(end.theta - start.theta + Math.PI, 2 * Math.PI) - Math.PI;
    tween('camera', ms, (t) => {
      const e = intro ? easeOut(t) : easeInOut(t);
      controls.target.lerpVectors(fromTarget, target, e);
      const at = new THREE.Spherical(THREE.MathUtils.lerp(start.radius, end.radius, e), THREE.MathUtils.lerp(start.phi, end.phi, e), start.theta + turn * e);
      camera.position.setFromSpherical(at).add(controls.target);
    });
  }

  const slide = (value: number, ms: number) => {
    const from = split;
    tween('split', ms, (t) => {
      split = from + (value - from) * easeInOut(t);
      onSplit(split);
    });
  };
  let onSplit = (_value: number) => {};

  // --- Wiring -------------------------------------------------------------------------------
  controls.addEventListener('change', wake);
  controls.addEventListener('start', () => {
    tweens.delete('camera');
    stir();
    framed = false;
    options.onDrag();
  });
  canvas.addEventListener('pointermove', stir);
  const size = new ResizeObserver(() => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    options.onLayout(canvas.clientWidth < 640);
    if (!panes.length) return;
    if (framed && !tweens.has('camera')) go(part, 0);
    render(); // draw at once: resizing clears the canvas
  });
  size.observe(canvas);
  const seen = new IntersectionObserver(([entry]) => {
    visible = entry!.isIntersecting;
    if (visible) wake();
  });
  seen.observe(canvas);

  return {
    setModels,
    go,
    replay: () => panes.forEach((pane) => assemble(pane.model.children)),
    setNight(on: boolean, ms = 2600) {
      const from = effects.night.value;
      tween('night', ms, (t) => light(from + ((on ? 1 : 0) - from) * easeInOut(t)));
      stir();
    },
    setExplode(on: boolean) {
      opened = on;
      const from = effects.explode.value;
      tween('explode', 1500, (t) => {
        effects.explode.value = from + ((on ? 1 : 0) - from) * easeInOut(t);
        showFrames();
        allowShadows();
      });
      go(part, 1500);
    },
    /** Greys out whatever stays the same and frames whatever changes. */
    setDifferences(on: boolean, ms = 900) {
      const from = effects.mark.value;
      tween('mark', ms, (t) => {
        effects.mark.value = from + ((on ? 1 : 0) - from) * easeInOut(t);
        showFrames();
      });
    },
    setLayout(next: Layout) {
      layout = next;
      if (framed && panes.length) go(part, 0);
      wake();
    },
    /** Divider position from 0 to 1. `onChange` keeps the handle on the page in step with it. */
    setSplit(value: number, ms = 0) {
      if (!ms) tweens.delete('split');
      slide(value, ms);
    },
    onSplit(listener: (value: number) => void) {
      onSplit = listener;
    },
    dispose() {
      cancelAnimationFrame(frame);
      tweens.clear();
      size.disconnect();
      seen.disconnect();
      controls.dispose();
      canvas.removeEventListener('pointermove', stir);
      panes.forEach(disposePane);
      renderer.dispose();
    },
  };
}

export type Stage = ReturnType<typeof createStage>;
