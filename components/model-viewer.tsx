'use client';

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { buildModel, viewpoints } from '@/lib/model/build.ts';
import { toGlb } from '@/lib/model/export.ts';
import type { ModelSpec } from '@/lib/model/spec.ts';

type View = 'Overview' | 'Entrance' | 'Clubhouse';
const views: View[] = ['Overview', 'Entrance', 'Clubhouse'];

interface Props {
  models: { label: string; spec: ModelSpec }[]; // one, or two to compare with a shared camera
  filename: string;
  description: string;
}

export function ModelViewer({ models, filename, description }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<ReturnType<typeof createScene> | null>(null);
  const [failed, setFailed] = useState(false);
  const [stacked, setStacked] = useState(false);
  const [view, setView] = useState<View | null>('Overview');
  const lastView = useRef<View>('Overview'); // kept when a decision rebuilds the model
  const key = JSON.stringify(models.map((m) => m.spec)); // rebuild only when the brief's values change

  useEffect(() => {
    try {
      scene.current = createScene(canvas.current!, JSON.parse(key) as ModelSpec[], setStacked, () => setView(null));
      scene.current.lookAt(lastView.current, false);
      setView(lastView.current);
    } catch (error) {
      console.error('3D view failed', error);
      setFailed(true);
    }
    return () => scene.current?.dispose();
  }, [key]);

  const go = (next: View) => {
    setView(next);
    lastView.current = next;
    scene.current?.lookAt(next);
  };
  const download = async () => {
    const model = scene.current?.models.at(-1);
    if (!model) return;
    const url = URL.createObjectURL(new Blob([await toGlb(model)], { type: 'model/gltf-binary' }));
    Object.assign(document.createElement('a'), { href: url, download: `${filename}.glb` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const compare = models.length > 1;
  return (
    <figure className="viewer">
      <div className="stage">
        {failed ? <p className="fallback">The 3D view needs WebGL, which this browser has turned off. The values are listed on this page.</p>
          : <canvas ref={canvas} role="img" aria-label={description} />}
        {compare && !failed ? (
          <>
            <span className="tag" style={{ left: '0.75rem' }}>{models[0]!.label}</span>
            <span className="tag" style={stacked ? { left: '0.75rem', top: 'calc(50% + 0.75rem)' } : { left: 'calc(50% + 0.75rem)' }}>{models[1]!.label}</span>
            <span className="divider" style={stacked ? { left: 0, right: 0, top: '50%', height: 2 } : { top: 0, bottom: 0, left: '50%', width: 2 }} />
          </>
        ) : null}
      </div>
      {failed ? null : (
        <div className="viewer-controls">
          {views.filter((v) => v !== 'Clubhouse' || models.some((m) => m.spec.clubhouseSqm)).map((v) => (
            <button key={v} type="button" className="plain" aria-pressed={view === v} onClick={() => go(v)}>{v}</button>
          ))}
          <button type="button" className="link" onClick={() => void download()}>Download 3D model</button>
        </div>
      )}
      <figcaption className="muted small">
        Illustration only. The facade, clubhouse size and apartment widths follow the brief. Storeys, layout and planting do not.
        {models.some((m) => m.spec.facade.name && !m.spec.facade.known) ? ' There is no preset for this facade material, so it is shown in grey.' : ''}
        {models.some((m) => m.spec.previousClubhouseSqm) ? ' The red outline marks the clubhouse extent approved now.' : ''}
      </figcaption>
    </figure>
  );
}

function createScene(canvas: HTMLCanvasElement, specs: ModelSpec[], onLayout: (stacked: boolean) => void, onDrag: () => void) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.autoClear = false;

  const models = specs.map(buildModel);
  const scenes = models.map((model) => {
    const scene = new THREE.Scene();
    const sun = new THREE.DirectionalLight('#fff3e0', 2.9);
    sun.position.set(-55, 85, 70);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 80, bottom: -70, near: 10, far: 260 });
    sun.shadow.normalBias = 0.12;
    scene.add(model, sun, new THREE.HemisphereLight('#e6f0f7', '#a89f90', 1.7));
    return scene;
  });

  // Both halves share the camera and the first model's viewpoints, so differences are easy to see.
  const places = viewpoints(models[0]!);
  const camera = new THREE.PerspectiveCamera(32, 1, 1, 800);
  const controls = new OrbitControls(camera, canvas);
  controls.enableZoom = false; // so the page still scrolls over the model
  controls.maxPolarAngle = Math.PI * 0.485;
  controls.enablePan = false;
  canvas.style.touchAction = 'pan-y';

  let frame = 0;
  const draw = () => void (frame ||= requestAnimationFrame(render));
  function render() {
    frame = 0;
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    const split = scenes.length > 1;
    const stacked = split && width < 640;
    const w = split && !stacked ? width / 2 : width;
    const h = stacked ? height / 2 : height;
    camera.aspect = w / h;
    // Narrow views widen the angle so the whole site still fits.
    camera.fov = THREE.MathUtils.clamp(32 * Math.max(1, 1.45 / camera.aspect), 32, 62);
    camera.updateProjectionMatrix();
    renderer.setScissorTest(false);
    renderer.clear();
    renderer.setScissorTest(true);
    scenes.forEach((scene, i) => {
      const x = stacked ? 0 : i * w;
      const y = stacked ? (1 - i) * h : 0;
      renderer.setViewport(x, y, w, h);
      renderer.setScissor(x, y, w, h);
      renderer.render(scene, camera);
    });
  }

  let move = 0;
  function lookAt(name: View, animate: boolean) {
    cancelAnimationFrame(move);
    const { from, to } = places[name];
    const startFrom = camera.position.clone();
    const startTo = controls.target.clone();
    const begin = performance.now();
    const step = (now: number) => {
      const t = animate ? Math.min(1, Math.max(0, now - begin) / 700) : 1;
      const eased = 1 - (1 - t) ** 3;
      camera.position.lerpVectors(startFrom, from, eased);
      controls.target.lerpVectors(startTo, to, eased);
      controls.update();
      draw();
      if (t < 1) move = requestAnimationFrame(step);
    };
    step(begin);
  }

  controls.addEventListener('change', draw);
  controls.addEventListener('start', () => {
    cancelAnimationFrame(move);
    onDrag();
  });
  const observer = new ResizeObserver(() => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    onLayout(canvas.clientWidth < 640);
    draw();
  });
  observer.observe(canvas);
  return {
    models,
    lookAt: (name: View, animate = !matchMedia('(prefers-reduced-motion: reduce)').matches) => lookAt(name, animate),
    dispose() {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(move);
      observer.disconnect();
      controls.dispose();
      for (const model of models) model.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      renderer.dispose();
    },
  };
}
