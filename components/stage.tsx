'use client';

import { createContext, useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { useDark } from '@/components/theme.tsx';
import { buildModel, parts, type PartName } from '@/lib/model/build.ts';
import { toGlb } from '@/lib/model/export.ts';
import type { ModelSpec } from '@/lib/model/spec.ts';
import type { sizeLabels } from '@/lib/model/measure.ts';
import { createStage, type Layout, type Sizes, type Spots, type Stage } from '@/lib/model/stage.ts';

/** Lets anything on the page point the model's camera at a part. */
const Focus = createContext<{ part: PartName | null; focus: (part: PartName | null) => void }>({ part: null, focus: () => {} });

const STEM = 28; // the line between a label and the thing it names
const GAP = 6;

interface Box { left: number; right: number; top: number; bottom: number }
const touches = (a: Box, b: Box) => a.left < b.right + GAP && a.right > b.left - GAP && a.top < b.bottom + GAP && a.bottom > b.top - GAP;

/** Puts each label above its spot, keeps it inside the frame, and lifts it when another label is in the way. */
function arrange(pins: Map<PartName, HTMLElement>, spots: Spots, width: number, corners: HTMLElement[]): Box[] {
  const placed: Box[] = [];
  // Nearest the viewer first, so the ones behind are the ones that move up.
  const order = [...pins].sort(([a], [b]) => (spots[b]?.y ?? 0) - (spots[a]?.y ?? 0));
  order.forEach(([name, pin], i) => {
    const at = spots[name];
    pin.toggleAttribute('hidden', !at);
    if (!at) return;
    pin.dataset.side = at.side ? 'next' : 'now';
    const { offsetWidth: w, offsetHeight: h } = pin.firstElementChild as HTMLElement;
    let middle = Math.min(Math.max(at.x, w / 2 + GAP), width - w / 2 - GAP);
    for (const { offsetLeft: left, offsetTop: top, offsetWidth, offsetHeight } of corners) { // step aside for the names of the two designs
      if (at.y - STEM - h > top + offsetHeight + GAP || middle - w / 2 > left + offsetWidth + GAP || middle + w / 2 < left - GAP) continue;
      const aside = left < width / 2 ? left + offsetWidth + GAP + w / 2 : left - GAP - w / 2;
      if (aside - w / 2 > 0 && aside + w / 2 < width) middle = aside;
    }
    const box = { left: middle - w / 2, right: middle + w / 2, top: at.y - STEM - h, bottom: at.y - STEM };
    if (w) {
      for (const other of placed) { // sorted from low to high, so one pass clears them all
        if (!touches(box, other)) continue;
        box.bottom = other.top - GAP;
        box.top = box.bottom - h;
      }
      placed.push(box);
      placed.sort((a, b) => b.bottom - a.bottom);
    }
    pin.toggleAttribute('hidden', box.top < 0);
    pin.style.transform = `translate(${at.x}px, ${at.y}px)`;
    pin.style.zIndex = String(order.length - i);
    pin.style.setProperty('--shift', `${middle - at.x}px`);
    pin.style.setProperty('--lift', `${at.y - box.bottom}px`);
  });
  return placed;
}

/** Writes each new length and height beside the frame it belongs to, wherever nothing else is in the way. */
function placeSizes(tags: Map<string, HTMLElement>, sizes: Sizes, taken: Box[]) {
  const used = [...taken];
  for (const [key, tag] of tags) {
    const [part, edge] = key.split(':') as [PartName, 'length' | 'height'];
    const at = sizes[part]?.[edge];
    tag.toggleAttribute('hidden', !at);
    if (!at) continue;
    const { offsetWidth: w, offsetHeight: h } = tag.firstElementChild as HTMLElement;
    const box = { left: at.x - w / 2, right: at.x + w / 2, top: at.y - h / 2, bottom: at.y + h / 2 };
    if (used.some((other) => touches(box, other))) tag.toggleAttribute('hidden', true);
    else used.push(box);
    tag.style.translate = `${at.x}px ${at.y}px`;
  }
}

export function StageProvider({ children }: { children: ReactNode }) {
  const [part, focus] = useState<PartName | null>('Overview');
  const value = useMemo(() => ({ part, focus }), [part]);
  return <Focus value={value}>{children}</Focus>;
}

export function FocusButton({ part, className, children }: { part: PartName; className?: string; children: ReactNode }) {
  const { part: current, focus } = useContext(Focus);
  return <button type="button" className={className} aria-pressed={current === part} onClick={() => focus(part)}>{children}</button>;
}

/** Moves the camera to a part when this block scrolls to the middle of the screen, or is used from the keyboard. */
export function FocusOnScroll({ part, id, className, children }: { part: PartName; id?: string; className?: string; children: ReactNode }) {
  const { focus } = useContext(Focus);
  const block = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let scrolled = false; // the opening overview stays until the visitor starts reading
    const onScroll = () => void (scrolled = true);
    const observer = new IntersectionObserver(([entry]) => entry!.isIntersecting && scrolled && focus(part), { rootMargin: '-48% 0px -48% 0px' });
    addEventListener('scroll', onScroll, { once: true, passive: true });
    observer.observe(block.current!);
    return () => {
      removeEventListener('scroll', onScroll);
      observer.disconnect();
    };
  }, [part, focus]);
  return <div ref={block} id={id} className={className} onFocusCapture={() => focus(part)}>{children}</div>;
}

export interface StageLabel {
  part: PartName;
  name: string;
  now: string;
  next?: string; // shown on the proposed side of the divider
}

interface Props {
  models: { label: string; spec: ModelSpec }[]; // one, or approved and proposed
  labels?: StageLabel[];
  changed?: PartName[]; // the parts "Differences" points out
  sizes?: ReturnType<typeof sizeLabels>;
  filename: string;
  description: string;
  variant: 'hero' | 'panel' | 'backdrop';
  children?: ReactNode;
}

export function ModelStage({ models, labels = [], changed = [], sizes = [], filename, description, variant, children }: Props) {
  const { part, focus } = useContext(Focus);
  const dark = useDark();
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const handle = useRef<HTMLDivElement>(null);
  const pins = useRef(new Map<PartName, HTMLElement>());
  const tags = useRef(new Map<string, HTMLElement>());
  const stage = useRef<Stage | null>(null);
  const [failed, setFailed] = useState(false);
  const [stacked, setStacked] = useState(false);
  const [layout, setLayout] = useState<Exclude<Layout, 'single'>>('slide');
  const [open, setOpen] = useState(false);
  const [differences, setDifferences] = useState(false);
  const key = JSON.stringify([models.map((m) => m.spec), changed]); // rebuild only when the brief's values change
  const compare = models.length > 1;

  // Read by the first effect without making it run again.
  const start = useRef({ dark, focus });
  start.current = { dark, focus };

  useEffect(() => {
    try {
      const created = createStage(canvas.current!, {
        calm: matchMedia('(prefers-reduced-motion: reduce)').matches,
        hero: variant !== 'panel',
        onDrag: () => start.current.focus(null),
        onLayout: setStacked,
        placeLabels: (spots, sizes) => {
          const names = [...frame.current!.querySelectorAll<HTMLElement>('.tag')];
          const taken = arrange(pins.current, spots, frame.current!.clientWidth, names);
          placeSizes(tags.current, sizes, [...taken, ...names.map((el) => ({ left: el.offsetLeft, right: el.offsetLeft + el.offsetWidth, top: el.offsetTop, bottom: el.offsetTop + el.offsetHeight }))]);
        },
      });
      created.onSplit((value) => {
        frame.current?.style.setProperty('--split', `${value * 100}%`);
        handle.current?.setAttribute('aria-valuenow', String(Math.round(value * 100)));
      });
      created.setNight(document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches, 0);
      stage.current = created;
      return () => {
        created.dispose();
        stage.current = null;
      };
    } catch (error) {
      console.error('3D view failed', error);
      setFailed(true);
    }
  }, [variant]);

  useEffect(() => {
    // The full build plays once per visit to a model; "Build again" replays it.
    const seen = `built:${filename}`;
    const intro = !sessionStorage.getItem(seen);
    sessionStorage.setItem(seen, '1');
    const [specs, changed] = JSON.parse(key) as [ModelSpec[], PartName[]];
    stage.current?.setModels(specs, intro, changed, getComputedStyle(frame.current!).getPropertyValue('--accent').trim());
    if (specs.length < 2) return;
    // Sweep from the approved design to the proposed one, to show what the divider does.
    stage.current?.setSplit(1);
    const sweep = setTimeout(() => stage.current?.setSplit(0.5, 1800), intro ? 3200 : 500);
    const point = setTimeout(() => setDifferences(true), intro ? 5200 : 2500);
    return () => {
      clearTimeout(sweep);
      clearTimeout(point);
    };
  }, [key, filename]);

  useEffect(() => stage.current?.setNight(dark), [dark]);
  useEffect(() => stage.current?.setLayout(compare ? layout : 'single'), [compare, layout, key]);
  useEffect(() => stage.current?.setDifferences(compare && differences), [compare, differences, key]);
  useEffect(() => {
    if (part) stage.current?.go(part);
  }, [part]);

  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.type === 'pointerdown') event.currentTarget.setPointerCapture(event.pointerId);
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const { left, width } = frame.current!.getBoundingClientRect();
    stage.current?.setSplit(Math.min(0.98, Math.max(0.02, (event.clientX - left) / width)));
  };
  const nudge = (event: KeyboardEvent<HTMLDivElement>) => {
    const now = Number(event.currentTarget.getAttribute('aria-valuenow'));
    const to = { ArrowLeft: now - 5, ArrowRight: now + 5, Home: 2, End: 98 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    stage.current?.setSplit(Math.min(0.98, Math.max(0.02, to / 100)), 150);
  };
  const download = async () => {
    const file = await toGlb(buildModel(models.at(-1)!.spec));
    const url = URL.createObjectURL(new Blob([file], { type: 'model/gltf-binary' }));
    Object.assign(document.createElement('a'), { href: url, download: `${filename}.glb` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const sliding = compare && layout === 'slide' && !failed;
  const has = (name: PartName) => models.some(({ spec }) => (name === 'Clubhouse' ? spec.clubhouseSqm : name === 'Pool' ? spec.poolLength : true));
  const pinned = Map.groupBy(labels, (l) => l.part); // one label for each part, however many of its values change
  return (
    <figure className={`stage ${variant}`}>
      <div className="view" ref={frame}>
        <div className="sky" aria-hidden="true" />
        {failed ? <p className="fallback">The 3D view needs WebGL, which this browser has turned off. The values are listed on this page.</p>
          : <canvas ref={canvas} role="img" aria-label={description} />}
        {[...pinned].map(([name, rows]) => (
          <span key={name} hidden className={`pin${part === name ? ' on' : ''}`} ref={(el) => void (el ? pins.current.set(name, el) : pins.current.delete(name))}>
            <button type="button" onClick={() => focus(name)}>
              {rows.map((l) => (
                <span key={l.name}>
                  {l.name}
                  <strong className="now">{l.now}</strong>
                  {l.next ? <strong className="next">{l.next}</strong> : null}
                </span>
              ))}
            </button>
          </span>
        ))}
        {compare ? sizes.map((s) => {
          const id = `${s.part}:${s.edge}`;
          return <span key={id} hidden className="size" ref={(el) => void (el ? tags.current.set(id, el) : tags.current.delete(id))}><span>{s.now}{s.was ? <del>{s.was}</del> : null}</span></span>;
        }) : null}
        {compare && !failed ? (
          <>
            <span className="tag" data-place="first">{models[0]!.label}</span>
            <span className="tag" data-place={sliding ? 'last' : stacked ? 'below' : 'half'}>{models[1]!.label}</span>
            {sliding ? (
              <div ref={handle} className="divider" role="slider" tabIndex={0} aria-label="Drag to compare the approved and proposed designs" aria-valuemin={2} aria-valuemax={98} aria-valuenow={50}
                onPointerDown={drag} onPointerMove={drag} onKeyDown={nudge}><span aria-hidden="true">‹ ›</span></div>
            ) : <span className={`rule${stacked ? ' across' : ''}`} />}
          </>
        ) : null}
        {children ? <div className="caption">{children}</div> : null}
      </div>
      {failed || variant === 'backdrop' ? null : (
        <div className="controls">
          <div className="segments" role="group" aria-label="Look at">
            {parts.filter((p) => has(p) && (variant === 'hero' || p === 'Overview')).map((p) => <button key={p} type="button" aria-pressed={part === p} onClick={() => focus(p)}>{p}</button>)}
          </div>
          {compare ? (
            <div className="segments" role="group" aria-label="Compare">
              {(['slide', 'beside'] as const).map((l) => <button key={l} type="button" aria-pressed={layout === l} onClick={() => setLayout(l)}>{l === 'slide' ? 'Slide' : 'Side by side'}</button>)}
            </div>
          ) : null}
          {compare ? (
            <div className="segments" role="group" aria-label="Show">
              <button type="button" aria-pressed={differences} onClick={() => setDifferences(!differences)}>Differences</button>
            </div>
          ) : null}
          <div className="segments" role="group" aria-label="Model">
            <button type="button" aria-pressed={open} onClick={() => { setOpen(!open); stage.current?.setExplode(!open); }}>Open up</button>
            <button type="button" onClick={() => stage.current?.replay()}>Build again</button>
            <button type="button" onClick={() => void download()}>Download</button>
          </div>
        </div>
      )}
    </figure>
  );
}
