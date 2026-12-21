import type { Metadata } from 'next';
import Link from 'next/link';
import { MarkRead } from '@/components/actions.tsx';
import { ChangeVisual } from '@/components/change-visual.tsx';
import { Values } from '@/components/changes.tsx';
import { describeDelta } from '@/lib/delta.ts';
import { currentUser, when } from '@/lib/page.ts';
import { listAlerts } from '@/lib/services/alerts.ts';

export const metadata: Metadata = { title: 'Alerts' };

export default async function AlertsPage() {
  const user = await currentUser();
  const alerts = await listAlerts(user);
  const everyone = user.role === 'reviewer';
  return (
    <>
      <div className="stack">
        <h1>Alerts</h1>
        <p className="muted">{everyone ? 'Alerts sent to every department.' : `Approved changes that affect ${user.department}.`}</p>
      </div>
      {alerts.length ? (
        <ul className="sheet lines">
          {alerts.map((a) => {
            const delta = describeDelta(a.oldValue, a.newValue);
            return (
            <li key={a.id} className={`alert${a.read ? '' : ' unread'}`}>
              <ChangeVisual fieldKey={a.fieldKey} from={a.oldValue} to={a.newValue} delta={delta} />
              <div>
              <div className="row between">
                <h2>{a.field}</h2>
                {a.read ? <span className="status idle">Read</span> : <MarkRead alertId={a.id} />}
              </div>
              <Values from={a.oldValue} to={a.newValue} compact note={delta?.text} />
              <p><strong>{a.suggestedAction}</strong> {a.impact}{a.certainty !== 'stated' ? <span className="muted"> ({a.certainty === 'inferred' ? 'Inferred' : 'Uncertain, please check'})</span> : null}</p>
              <p className="muted small">{everyone ? `For ${a.department}. ` : ''}<Link href={`/projects/${a.projectId}`}>{a.projectName}</Link>, {when(a.createdAt)}</p>
              </div>
            </li>
            );
          })}
        </ul>
      ) : <p className="muted">No alerts yet. You will see one here when an approved change affects {everyone ? 'a department' : user.department}.</p>}
    </>
  );
}
