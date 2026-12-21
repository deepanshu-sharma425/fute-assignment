import type { CSSProperties } from 'react';
import type { Delta } from '@/lib/delta.ts';
import { facadeStyle } from '@/lib/model/spec.ts';

/** A small sample of a facade material, in the same colours as the 3D model. */
export function Swatch({ material }: { material: string }) {
  const { pattern, colors } = facadeStyle(material);
  return <span className={`swatch ${pattern}`} style={{ '--a': colors[0], '--b': colors[1] } as CSSProperties} aria-hidden="true" />;
}

const month = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' });
const Day = ({ date }: { date: Date }) => <span className="day"><span>{month.format(date)}</span>{date.getUTCDate()}</span>;

/** A picture of the change where one helps: materials, sizes to scale, or dates. */
export function ChangeVisual({ fieldKey, from, to, delta }: { fieldKey: string; from: string | null; to: string | null; delta: Delta | null }) {
  if (/facade/.test(fieldKey) && from && to) return <div className="visual"><Swatch material={from} /><Swatch material={to} /></div>;
  if (delta?.kind === 'date') return <div className="visual"><Day date={delta.from} /><Day date={delta.to} /></div>;
  if (delta?.kind === 'number' && /area/.test(fieldKey)) {
    const largest = Math.sqrt(Math.max(delta.from, delta.to));
    const side = (n: number) => `${(Math.sqrt(n) / largest) * 100}%`;
    return <div className="visual area" aria-hidden="true"><span className="after" style={{ width: side(delta.to), height: side(delta.to) }} /><span className="before" style={{ width: side(delta.from), height: side(delta.from) }} /></div>;
  }
  if (delta?.kind === 'number' && /storeys|pool/.test(fieldKey)) {
    const share = (n: number) => `${(n / Math.max(delta.from, delta.to)) * 100}%`;
    return <div className={`visual bars${/pool/.test(fieldKey) ? ' lying' : ''}`} style={{ '--from': share(delta.from), '--to': share(delta.to) } as CSSProperties} aria-hidden="true"><span className="before" /><span className="after" /></div>;
  }
  return null;
}
