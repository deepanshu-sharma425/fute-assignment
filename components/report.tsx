import { Certainty } from '@/components/changes.tsx';
import type { ProviderName } from '@/lib/ai/types.ts';
import type { Change } from '@/lib/services/changes.ts';

interface Run { ms: number; inputTokens: number; outputTokens: number; costUsd: number }

const list = new Intl.ListFormat('en-GB');
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const names = (changes: Pick<Change, 'impacts'>[]) => [...new Set(changes.flatMap((c) => c.impacts.map((i) => i.department)))].sort();
export const listNames = (items: string[]) => list.format(items);

/** The headline figures for one comparison. Everything here is counted by our code, not written by the AI. */
export function ReportSummary({ changes, run, provider, model }: { changes: Change[]; run: Run | null; provider: ProviderName | null; model: string | null }) {
  const quotes = changes.flatMap((c) => [c.oldValue && c.oldEvidence, c.newValue && c.newEvidence]).filter(Boolean).length;
  const doubtful = changes.filter((c) => !c.evidenceVerified).length;
  const departments = names(changes);
  const service = provider === 'groq' ? 'Groq' : 'OpenAI';
  return (
    <dl className="figures">
      <div><dt>Found</dt><dd>{count(changes.length, 'change')}</dd><dd>{changes.map((c) => c.field).join(', ')}</dd></div>
      <div><dt>Affects</dt><dd>{count(departments.length, 'department')}</dd><dd>{departments.join(', ') || 'None listed'}</dd></div>
      <div><dt>Evidence</dt><dd>{doubtful ? `${doubtful} not proven` : 'All found'}</dd><dd>{doubtful ? 'Unproven changes cannot be approved' : `${count(quotes, 'quote')} matched to the stored files`}</dd></div>
      <div>
        <dt>Compared by</dt>
        <dd>{provider === 'offline' ? 'Offline rules' : service}</dd>
        <dd>{provider === 'offline' ? 'Not AI' : model}{run && provider !== 'offline' ? `, ${(run.ms / 1000).toFixed(1)} s, $${run.costUsd.toFixed(4)}` : ''}</dd>
      </div>
    </dl>
  );
}

/** The same impacts as the cards, turned round: one list of actions for each department. */
export function DepartmentPlan({ changes, provider }: { changes: Change[]; provider: ProviderName | null }) {
  const live = changes.filter((c) => c.status === 'pending' || c.status === 'approved');
  const departments = names(live);
  if (!departments.length) return null;
  return (
    <section className="stack">
      <h2>What each department needs to do</h2>
      <div className="plan">
        {departments.map((department) => {
          const rows = live.flatMap((c) => c.impacts.filter((i) => i.department === department).map((i) => ({ ...i, change: c })));
          return (
            <section key={department}>
              <h3>{department}</h3>
              <ul>
                {rows.map(({ change, suggestedAction, certainty }) => (
                  <li key={change.id}>
                    <p><strong>{suggestedAction}</strong></p>
                    <p className="small muted"><a href={`#change-${change.id}`}>{change.field}</a>, {change.status === 'approved' ? 'alert sent' : 'waiting for approval'}</p>
                    <Certainty value={certainty} provider={provider} />
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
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
