import { CONSENT_LABEL, useClientPrivacy } from '../lib/privacy';

const fmt = (iso: string) =>
  new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });

/** Danışanın onay durumu ve varsa hesap silme talebi (yalnız özet, metin içeriği yok). */
export function ClientPrivacyCard({
  workspaceId,
  clientId,
}: {
  workspaceId: string;
  clientId: string;
}) {
  const p = useClientPrivacy(workspaceId, clientId);
  if (!p) return null;
  return (
    <div className="card">
      <div className="card-head">
        <h2>Onaylar</h2>
      </div>
      {p.deleted_at && (
        <p className="warn">
          Danışan hesabını sildi ({fmt(p.deleted_at)}). Kayıtlar saklama süresi boyunca tutulur.
        </p>
      )}
      {!p.deleted_at && p.deletion && (
        <p className="warn">
          Danışan hesabını silmek istedi. Vazgeçmezse hesap {fmt(p.deletion.scheduled_for)}{' '}
          tarihinde kapanır.
        </p>
      )}
      {p.consents.map((c) => (
        <div className="prow" key={c.kind}>
          <div>
            <b>{CONSENT_LABEL[c.kind]}</b>
            <span className="muted">
              {c.accepted_at
                ? `Onayladı · ${fmt(c.accepted_at)} · sürüm ${c.version}`
                : c.withdrawn_at
                  ? `Onayı geri çekti · ${fmt(c.withdrawn_at)}`
                  : 'Bekliyor (danışan uygulamayı açınca sorulur)'}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}
