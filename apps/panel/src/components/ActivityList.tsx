import { Link } from 'react-router';
import { ACTIVITY_LABEL, type ActivityItem } from '../lib/activity';
import { fmtDate } from '../lib/labels';
import { Avatar, IconBadge, type IconName } from './ui';

const KIND_ICON: Record<ActivityItem['kind'], { icon: IconName; tone: string; chip: string }> = {
  assessment: { icon: 'chart', tone: '#dbe7f8', chip: 'blue' },
  exercise: { icon: 'pen', tone: '#fbe3cf', chip: '' },
  mood: { icon: 'smile', tone: '#fdeeb9', chip: 'yellow' },
  alert: { icon: 'alert', tone: '#fde8e6', chip: 'red' },
};

/** Danışanlardan gelenler: avatar (ya da tür ikonu) + başlık + tarih, satır satır. */
export function ActivityList({
  items,
  showClient,
  newTab = false,
}: {
  items: ActivityItem[];
  showClient: boolean;
  /** Görüşme sırasında: bağlantılar yeni sekmede açılır, görüşmeden çıkılmaz. */
  newTab?: boolean;
}) {
  const tab = newTab ? { target: '_blank', rel: 'noreferrer' } : {};
  if (items.length === 0) return <p className="muted">Yeni bir şey yok.</p>;
  return (
    <div>
      {items.map((i) => {
        const k = KIND_ICON[i.kind];
        return (
          <div className="prow" key={i.key}>
            {showClient ? (
              <Avatar name={i.clientName} id={i.clientId} />
            ) : (
              <IconBadge name={k.icon} tone={k.tone} />
            )}
            <div>
              {showClient ? (
                <Link to={`/danisanlar/${i.clientId}`} {...tab}>
                  <b>{i.clientName}</b>
                </Link>
              ) : (
                <b>{i.title}</b>
              )}
              <span className="muted">
                {showClient && `${i.title} · `}
                {fmtDate(i.at)}
              </span>
              {i.detail ? <div className="pre-line muted">{i.detail}</div> : null}
            </div>
            {i.href ? (
              <Link to={i.href} className="chip" {...tab}>
                {ACTIVITY_LABEL[i.kind]} ›
              </Link>
            ) : (
              <span className={`chip ${k.chip}`}>{ACTIVITY_LABEL[i.kind]}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}
