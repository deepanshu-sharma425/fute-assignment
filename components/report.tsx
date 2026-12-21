import { written, type Measure } from '@/lib/model/measure.ts';
import type { Change } from '@/lib/services/changes.ts';

const list = new Intl.ListFormat('en-GB');
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const names = (changes: Pick<Change, 'impacts'>[]) => [...new Set(changes.flatMap((c) => c.impacts.map((i) => i.department)))].sort();
export const listNames = (items: string[]) => list.format(items);

/** The headline figures for one comparison. Everything here is counted by our code, not written by the AI. */
export function ReportSummary({ changes }: { changes: Change[] }) {
  const quotes = changes.flatMap((c) => [c.oldValue && c.oldEvidence, c.newValue && c.newEvidence]).filter(Boolean).length;
  const doubtful = changes.filter((c) => !c.evidenceVerified).length;
  const departments = names(changes);
  return (
    <dl className="figures">
      <div><dt>Found</dt><dd>{count(changes.length, 'change')}</dd><dd>{changes.map((c) => c.field).join(', ')}</dd></div>
      <div><dt>Affects</dt><dd>{count(departments.length, 'department')}</dd><dd>{departments.join(', ') || 'None listed'}</dd></div>
      <div><dt>Evidence</dt><dd>{doubtful ? `${doubtful} not proven` : 'All found'}</dd><dd>{doubtful ? 'Unproven changes cannot be approved' : `${count(quotes, 'quote')} matched to the stored files`}</dd></div>
    </dl>
  );
}

/** How far a measurement moved, in words short enough for a table. */
export function movement({ before, after, unit }: Pick<Measure, 'before' | 'after' | 'unit'>): string {
  if (before === after) return 'Same';
  if (before === null) return 'Added';
  if (after === null) return 'Removed';
  if (typeof before !== 'number' || typeof after !== 'number') return 'Changed';
  const change = after - before;
  const sign = change > 0 ? '+' : '−';
  const share = before ? ` (${sign}${Math.abs(((after - before) / before) * 100).toLocaleString('en-GB', { maximumFractionDigits: 1 })}%)` : '';
  return `${sign}${written(Math.abs(change), unit)}${share}`;
}

/** Both designs measured side by side. The figures come from our own code, not from the AI. */
export function ModelAnalysis({ measures }: { measures: Measure[] }) {
  const star = <abbr title="Not in the brief">*</abbr>;
  return (
    <section className="stack analysis">
      <h2>The two designs, measured</h2>
      <div className="scroll">
        <table>
          <thead><tr><th scope="col">Measurement</th><th scope="col">Approved now</th><th scope="col">If all are approved</th><th scope="col">Difference</th></tr></thead>
          <tbody>
            {measures.map((m) => {
              const largest = typeof m.before === 'number' && typeof m.after === 'number' ? Math.max(m.before, m.after) : 0;
              const cell = (side: 'before' | 'after') => (
                <td className={side}>
                  {written(m[side], m.unit)}{m.assumed[side] ? star : null}
                  {largest ? <i style={{ width: `${(Number(m[side]) / largest) * 100}%` }} aria-hidden="true" /> : null}
                </td>
              );
              return (
                <tr key={m.name} className={m.before === m.after ? 'same' : undefined}>
                  <th scope="row">{m.name}<span>{m.source === 'model' ? 'From the model' : m.assumed.before && m.assumed.after ? 'Not in the brief' : 'From the brief'}</span></th>
                  {cell('before')}
                  {cell('after')}
                  <td>{movement(m)}{m.before !== m.after && (m.assumed.before || m.assumed.after) ? star : null}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function Progress({ changes }: { changes: Change[] }) {
  const decided = changes.filter((c) => c.status !== 'pending').length;
  return (
    <div className="progress">
      <p>{decided === changes.length ? 'Every change has been decided' : `${decided} of ${changes.length} decided`}</p>
      <ol aria-hidden="true">{changes.map((c) => <li key={c.id} className={c.status} />)}</ol>
    </div>
  );
}
