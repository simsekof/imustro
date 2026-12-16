import { Link } from 'react-router';
import { ACTIVITY_LABEL, type ActivityItem } from '../lib/activity';
import { fmtDate } from '../lib/labels';

export function ActivityList({
  items,
  showClient,
}: {
  items: ActivityItem[];
  showClient: boolean;
}) {
  if (items.length === 0) return <p className="muted">Yeni bir şey yok.</p>;
  return (
    <ul className="entry-list">
      {items.map((i) => (
        <li key={i.key}>
          <span className={`pill pill-${i.kind}`}>{ACTIVITY_LABEL[i.kind]}</span>{' '}
          {showClient && (
            <>
              <Link to={`/danisanlar/${i.clientId}`}>{i.clientName}</Link>
              {' · '}
            </>
          )}
          {i.href ? <Link to={i.href}>{i.title}</Link> : <strong>{i.title}</strong>}{' '}
          <small className="muted">{fmtDate(i.at)}</small>
          {i.detail ? <div className="pre-line">{i.detail}</div> : null}
        </li>
      ))}
    </ul>
  );
}
