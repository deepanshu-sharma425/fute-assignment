import type { ProviderName } from '@/lib/ai/types.ts';
import type { Change, Impact } from '@/lib/services/changes.ts';

export function Revision({ no }: { no: number }) {
  return (
    <span className="rev">
      <svg viewBox="0 0 36 32" aria-hidden="true"><path d="M18 2 34 30H2Z" /></svg>
      <span className="visually-hidden">Version </span>{no}
    </span>
  );
}

export function Values({ from, to, compact, note }: { from: string | null; to: string | null; compact?: boolean; note?: string }) {
  return (
    <p className={`values${compact ? ' compact' : ''}`}>
      {from ? <del>{from}</del> : <span className="muted">Not in the earlier version</span>}
      <span aria-hidden="true">→</span><span className="visually-hidden">changes to</span>
      {to ? <ins>{to}</ins> : <span className="muted">Removed</span>}
      {note ? <span className="delta">{note}</span> : null}
    </p>
  );
}

const certaintyText = { stated: 'Stated in the brief', inferred: 'Inferred by the AI', uncertain: 'Uncertain, please check' };

export function Certainty({ value, provider }: { value: Impact['certainty']; provider?: ProviderName | null }) {
  const text = certaintyText[value];
  return <p className={`certainty ${value}`}>{provider === 'offline' ? text.replace('by the AI', 'by offline rules') : text}</p>;
}

export function Impacts({ impacts, provider }: { impacts: Impact[]; provider?: ProviderName }) {
  if (!impacts.length) return <p className="muted">No affected department was listed, so approving this sends no alert.</p>;
  return (
    <ul className="impacts">
      {impacts.map((i) => (
        <li key={i.department}>
          <strong>{i.department}</strong>
          <div>
            <p>{i.impact}</p>
            <p>{i.suggestedAction}</p>
            <Certainty value={i.certainty} provider={provider} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Shows a quote with the changed value highlighted. */
export function Quote({ title, quote, value }: { title: string; quote: string | null; value: string | null }) {
  const at = quote && value ? quote.toLowerCase().indexOf(value.toLowerCase()) : -1;
  return (
    <div>
      <p className="muted small">{title}</p>
      <blockquote>
        {!quote ? <span className="muted">No quote given</span> : at < 0 ? quote : (
          <>{quote.slice(0, at)}<mark>{quote.slice(at, at + value!.length)}</mark>{quote.slice(at + value!.length)}</>
        )}
      </blockquote>
    </div>
  );
}

const statusText: Record<Change['status'], [string, string]> = {
  pending: ['Waiting for review', 'wait'], approved: ['Approved', 'good'], rejected: ['Rejected', 'bad'], superseded: ['Replaced by a newer version', 'idle'],
};
export function ChangeStatus({ status }: { status: Change['status'] }) {
  const [text, tone] = statusText[status];
  return <span className={`status ${tone}`}>{text}</span>;
}
