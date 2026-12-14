import { type Reminder, reminderText } from '@imustro/shared';
import { useState } from 'react';
import type { ProgramReminders, Unlock } from '../lib/programView';
import { supabase } from '../lib/supabase';
import { useReminderDefaults, useSetting } from '../lib/useSetting';
import { ReminderFields } from './ReminderFields';

interface Version {
  id: string;
  unlock?: Unlock;
  reminders?: ProgramReminders;
}

/**
 * Programın ayarları (taslak sürümde düzenlenir, yayınla birlikte donar).
 * Haftalık programda: haftaların açılışı ve programa özel bildirimler.
 * Egzersizde: egzersizin kendi hatırlatması (programa eklerken gösterilir).
 * Boş bırakılan her değer Ayarlar'daki genel değeri kullanır.
 */
export function ProgramSettings({
  version,
  kind,
  editing,
  workspaceId,
  onSaved,
}: {
  version: Version;
  kind: 'course' | 'exercise';
  editing: boolean;
  workspaceId: string;
  onSaved: () => Promise<void>;
}) {
  const [unlock, setUnlock] = useState<Unlock>(version.unlock ?? { mode: 'session' });
  const [rem, setRem] = useState<ProgramReminders>(version.reminders ?? {});
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const ctx = { workspaceId };
  const gNewWeek = useSetting('reminders.program_new_week', ctx);
  const gInactive = useSetting('reminders.inactivity_days', ctx);
  const gTime = useSetting('reminders.program_time', ctx);
  const gAlert = useSetting('reminders.expert_alert_day', ctx);
  const gEvery = useSetting('enrollment.calendar_every_days', ctx) ?? 7;
  const defaults = useReminderDefaults(workspaceId);

  const dirty =
    JSON.stringify(unlock) !== JSON.stringify(version.unlock ?? { mode: 'session' }) ||
    JSON.stringify(rem) !== JSON.stringify(version.reminders ?? {});
  const patch = (k: keyof ProgramReminders, v: unknown) =>
    setRem((r) => {
      const n = { ...r } as Record<string, unknown>;
      if (v === undefined || v === '') delete n[k];
      else n[k] = v;
      return n as ProgramReminders;
    });

  async function save() {
    setBusy(true);
    setMsg(null);
    const { error } = await supabase.rpc('set_version_settings', {
      p_version_id: version.id,
      p_unlock: unlock,
      p_reminders: rem,
    });
    setBusy(false);
    if (error) return setMsg({ kind: 'error', text: error.message });
    setMsg({ kind: 'ok', text: 'Kaydedildi' });
    await onSaved();
  }

  const num = (k: 'inactivityDays' | 'expertAlertDay', min: number, max: number, def?: number) => (
    <input
      type="number"
      className="num"
      min={min}
      max={max}
      placeholder={def === undefined ? '' : String(def)}
      value={rem[k] ?? ''}
      disabled={!editing}
      onChange={(e) =>
        patch(
          k,
          e.target.value === '' ? undefined : Math.max(min, Math.min(max, Number(e.target.value))),
        )
      }
    />
  );

  return (
    <details className="card stack program-settings">
      <summary>
        <strong>
          {kind === 'course' ? 'Program ayarları: açılış ve bildirimler' : 'Hatırlatma'}
        </strong>{' '}
        <small className="muted">
          {kind === 'course'
            ? unlock.mode === 'calendar'
              ? `Takvime göre, her ${unlock.everyDays} günde bir hafta`
              : 'Seansa bağlı'
            : reminderText(rem.reminder ?? defaults.exercise)}
        </small>
      </summary>

      {kind === 'course' && (
        <>
          <fieldset className="plain stack tight">
            <legend>Haftalar nasıl açılsın?</legend>
            <div className="two-col">
              <button
                type="button"
                className={unlock.mode === 'session' ? 'choice-card on' : 'choice-card'}
                aria-pressed={unlock.mode === 'session'}
                disabled={!editing}
                onClick={() => setUnlock({ mode: 'session' })}
              >
                <strong>Uzmanla seansa bağlı</strong>
                <small>Uzman seansı tamamlayınca sonraki hafta açılır.</small>
              </button>
              <button
                type="button"
                className={unlock.mode === 'calendar' ? 'choice-card on' : 'choice-card'}
                aria-pressed={unlock.mode === 'calendar'}
                disabled={!editing}
                onClick={() => setUnlock({ mode: 'calendar', everyDays: gEvery })}
              >
                <strong>Takvime göre, seanstan bağımsız</strong>
                <small>Yeni hafta belirli aralıkla kendiliğinden açılır.</small>
              </button>
            </div>
            {unlock.mode === 'calendar' && (
              <label className="row tight">
                Yeni hafta her
                <input
                  type="number"
                  className="num"
                  min={1}
                  max={30}
                  value={unlock.everyDays}
                  disabled={!editing}
                  onChange={(e) =>
                    setUnlock({
                      mode: 'calendar',
                      everyDays: Math.max(1, Math.min(30, Number(e.target.value) || 1)),
                    })
                  }
                />
                günde bir açılsın
              </label>
            )}
          </fieldset>

          <fieldset className="plain stack tight">
            <legend>Bu programın bildirimleri</legend>
            <small className="muted">Boş bırakılanlar Ayarlar'daki genel değeri kullanır.</small>
            <div className="settings-grid">
              <span>Yeni hafta açılınca haber ver</span>
              <select
                value={rem.newWeek === undefined ? '' : String(rem.newWeek)}
                disabled={!editing}
                onChange={(e) =>
                  patch('newWeek', e.target.value === '' ? undefined : e.target.value === 'true')
                }
              >
                <option value="">Genel ayar ({gNewWeek === false ? 'kapalı' : 'açık'})</option>
                <option value="true">Açık</option>
                <option value="false">Kapalı</option>
              </select>
              <span>Danışan uygulamaya kaç gün girmezse hatırlatılsın</span>
              <span className="row tight">{num('inactivityDays', 1, 30, gInactive)} gün</span>
              <span>Hatırlatma saati</span>
              <span className="row tight">
                <input
                  type="time"
                  value={rem.time ?? ''}
                  disabled={!editing}
                  onChange={(e) => patch('time', e.target.value || undefined)}
                />
                <small className="muted">genel: {gTime ?? '…'}</small>
              </span>
              {unlock.mode === 'session' && (
                <>
                  <span>Egzersiz yapılmazsa uzmana uyarı (seanstan sonraki gün)</span>
                  <span className="row tight">{num('expertAlertDay', 2, 14, gAlert)}. gün</span>
                </>
              )}
            </div>
          </fieldset>
        </>
      )}

      {kind === 'exercise' && (
        <div className="stack tight">
          <label className="check">
            <input
              type="checkbox"
              checked={!!rem.reminder}
              disabled={!editing}
              onChange={(e) =>
                patch(
                  'reminder',
                  e.target.checked ? ({ ...defaults.exercise } as Reminder) : undefined,
                )
              }
            />
            Bu egzersizin kendi hatırlatması olsun
          </label>
          {rem.reminder ? (
            <ReminderFields
              value={rem.reminder}
              onChange={(r) => patch('reminder', r)}
              disabled={!editing}
            />
          ) : (
            <small className="muted">Genel varsayılan: {reminderText(defaults.exercise)}</small>
          )}
          <small className="muted">
            Bir programa eklerken bu ayar gösterilir; istenirse yalnız o programa özel değiştirilir.
          </small>
        </div>
      )}

      {editing && (
        <div className="row">
          <button type="button" disabled={busy || !dirty} onClick={() => void save()}>
            Kaydet
          </button>
          {msg && <span className={msg.kind === 'error' ? 'error' : 'ok'}>{msg.text}</span>}
        </div>
      )}
      {!editing && <small className="muted">Yayındaki sürümün ayarları değişmez.</small>}
    </details>
  );
}
