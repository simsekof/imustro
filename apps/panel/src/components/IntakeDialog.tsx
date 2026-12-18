import { useEffect, useRef, useState } from 'react';
import { type IntakeItem, intakePrompt, loadInstrumentChoices } from '../lib/intake';
import { supabase } from '../lib/supabase';

/**
 * İlk randevudan sonra: "Görüşmeden önce bilgi formu göndermek ister misiniz?"
 * Açılıp açılmayacağına sunucu karar verir (ilk randevu + "Sor" ayarı); gerekmiyorsa
 * hiçbir şey çizmeden kapanır. Uzmanın listesi seçili gelir, başka form eklenebilir.
 */
export function IntakeDialog({
  appointmentId,
  workspaceId,
  clientName,
  when,
  onClose,
  forDesk = false,
}: {
  appointmentId: string;
  workspaceId: string;
  clientName: string;
  when: string;
  onClose: (sent: number) => void;
  /** Sekreter: yalnız uzmanın listesi gönderilir, başka form eklenmez. */
  forDesk?: boolean;
}) {
  const [items, setItems] = useState<IntakeItem[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [choices, setChoices] = useState<IntakeItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    void intakePrompt(appointmentId).then((p) => {
      if (!p?.show) return closeRef.current(0);
      setItems(p.items);
      setPicked(new Set(p.items.map((i) => i.versionId)));
    });
  }, [appointmentId]);

  if (!items) return null;
  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  async function send() {
    setBusy(true);
    const { data, error: e } = await supabase.rpc('send_intake', {
      p_appointment_id: appointmentId,
      p_version_ids: [...picked],
    });
    setBusy(false);
    if (e) return setError(e.message);
    onClose(Number(data ?? 0));
  }

  const shown = items;
  const extra = (choices ?? []).filter((c) => !shown.some((s) => s.versionId === c.versionId));
  return (
    <div className="dialog-backdrop">
      <dialog
        open
        className="dialog card stack"
        aria-label="Bilgi formu gönder"
        onKeyDown={(e) => e.key === 'Escape' && onClose(0)}
      >
        <span className="chip">Randevu verildi · {when}</span>
        <h2>{clientName} adlı danışana görüşmeden önce bilgi formu göndermek ister misiniz?</h2>
        <p className="muted" style={{ margin: 0 }}>
          {forDesk
            ? 'Bu, danışanın bu uzmanla ilk randevusu. Uzmanın listesindeki formlar gönderilir; yanıtları yalnız uzman görür.'
            : 'Bu, danışanla ilk randevun. Danışan formu telefonundan doldurur; yanıtları görüşmeden önce okursun.'}
        </p>
        <div className="pick-list">
          {shown.map((i) => (
            <label key={i.versionId} className="check">
              <input
                type="checkbox"
                checked={picked.has(i.versionId)}
                onChange={() => toggle(i.versionId)}
              />
              {i.name}{' '}
              <span className="muted">· {i.purpose === 'exercise' ? 'Form' : 'Ölçek'}</span>
            </label>
          ))}
          {shown.length === 0 && (
            <p className="muted">
              {forDesk ? 'Uzmanın listesi boş.' : 'Listen boş. Aşağıdan ekleyebilirsin.'}
            </p>
          )}
        </div>
        {forDesk ? null : choices === null ? (
          <button
            type="button"
            className="link"
            onClick={() => void loadInstrumentChoices(workspaceId).then(setChoices)}
          >
            + Başka form ya da ölçek ekle
          </button>
        ) : (
          <select
            aria-label="Form ya da ölçek ekle"
            value=""
            onChange={(e) => {
              const c = extra.find((x) => x.versionId === e.target.value);
              if (!c) return;
              setItems([...shown, c]);
              setPicked((s) => new Set(s).add(c.versionId));
            }}
          >
            <option value="">Form ya da ölçek seç…</option>
            {extra.map((c) => (
              <option key={c.versionId} value={c.versionId}>
                {c.name} ({c.purpose === 'exercise' ? 'form' : 'ölçek'})
              </option>
            ))}
          </select>
        )}
        {!forDesk && (
          <p className="muted" style={{ margin: 0 }}>
            Her seferinde sorulmasın mı? Ayarlarım'dan "Kendiliğinden gönder" seçebilirsin.
          </p>
        )}
        {error && <p className="error">{error}</p>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="secondary" onClick={() => onClose(0)}>
            Şimdi değil
          </button>
          <button type="button" disabled={busy || picked.size === 0} onClick={() => void send()}>
            {picked.size} form gönder
          </button>
        </div>
      </dialog>
    </div>
  );
}
