import { useState } from 'react';
import { Link } from 'react-router';
import { type Appt, endsAt, fmtWhen, localInput, STATUS_LABEL } from '../lib/appointments';
import type { IntakeStatus } from '../lib/intake';
import type { NoteRow } from '../lib/sessionNotes';
import { supabase } from '../lib/supabase';
import { PaymentRow, ReminderButton, SharedNote } from './ApptExtras';
import { AppointmentNote } from './SessionNote';

const EVENT_LABEL = {
  created: 'Randevu verildi',
  rescheduled: 'Ertelendi',
  cancelled: 'İptal edildi',
  completed: 'Yapıldı olarak kapatıldı',
  no_show: 'Gelmedi olarak kapatıldı',
} as const;

/**
 * Bir randevu: zaman, kişi, notlu geçmiş ve işlemler (ertele, iptal, kapat).
 * Erteleme ve iptal onay beklemez; not karşı tarafa görünür.
 */
export function AppointmentCard({
  a,
  me,
  showClient = true,
  onChanged,
  onMove,
  withNote = false,
  sessionNote,
  onNoteChanged,
}: {
  a: Appt;
  me: string;
  showClient?: boolean;
  onChanged: () => void;
  /** Verilirse "Ertele" ajandada boş yer seçtirir. */
  onMove?: (a: Appt) => void;
  /** Görüşme notu bölümü (yalnız randevunun uzmanına, iptal edilmemişse). */
  withNote?: boolean;
  /** Önceden yüklenmiş not (yoksa kart açılınca yüklenir). */
  sessionNote?: NoteRow | null;
  onNoteChanged?: (appointmentId: string, hasContent: boolean) => void;
}) {
  const [mode, setMode] = useState<null | 'move' | 'cancel' | 'link'>(null);
  const [link, setLink] = useState('');
  const [when, setWhen] = useState(localInput(new Date(a.starts_at)));
  const [note, setNote] = useState('');
  const [wholeSeries, setWholeSeries] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const future = new Date(a.starts_at) > new Date();
  const started = new Date(a.starts_at) <= new Date();
  // Kesin pencereyi sunucu denetler (ayar: kaç dakika önce); burada geniş tutulur.
  const joinable =
    a.mode === 'online' &&
    a.expert_id === me &&
    Date.now() > new Date(a.starts_at).getTime() - 60 * 60_000 &&
    Date.now() < endsAt(a).getTime() + 2 * 60 * 60_000;

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true);
    setError(null);
    const { error } = await fn();
    setBusy(false);
    if (error) return setError(error.message);
    setMode(null);
    setNote('');
    onChanged();
  }

  const notes = a.events
    .filter((e) => e.note)
    .sort((x, y) => x.created_at.localeCompare(y.created_at));
  return (
    <div className={`card stack appt appt-${a.status}`}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <strong>
            {fmtWhen(a.starts_at)}–
            {endsAt(a).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
          </strong>{' '}
          <span className="muted">· {a.duration_min} dk</span>
          {showClient && (
            <>
              {' · '}
              <Link to={`/danisanlar/${a.client_id}`}>{a.client?.display_name || 'Danışan'}</Link>
            </>
          )}
          {a.expert_id !== me && <span className="muted"> · Uzman: {a.expert?.display_name}</span>}
        </div>
        <span className="row">
          {a.mode === 'in_person' && <span className="pill">Yüz yüze</span>}
          {a.mode === 'online' && a.onsite === true && <span className="pill">Klinikten</span>}
          {a.room && <span className="pill">{a.room.name}</span>}
          {a.series_id && <span className="pill">Tekrarlı</span>}
          <span className={`pill pill-${a.status}`}>{STATUS_LABEL[a.status]}</span>
        </span>
      </div>
      {notes.map((e) => (
        <small key={e.created_at} className="muted">
          {EVENT_LABEL[e.kind]} ·{' '}
          {e.actor_id === a.client_id ? 'danışan' : e.actor_id === a.expert_id ? 'uzman' : 'klinik'}{' '}
          notu: “{e.note}”
        </small>
      ))}
      {a.status === 'scheduled' && (
        <div className="row">
          {joinable && (
            <Link className="button" to={`/gorusme/${a.id}`}>
              Görüşmeye katıl
            </Link>
          )}
          {future && a.expert_id === me && (
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() =>
                void run(() =>
                  supabase.rpc('set_appointment_mode', {
                    p_id: a.id,
                    p_mode: a.mode === 'online' ? 'in_person' : 'online',
                  }),
                )
              }
            >
              {a.mode === 'online' ? 'Yüz yüze yap' : 'Çevrim içi yap'}
            </button>
          )}
          {future && a.expert_id === me && a.mode === 'online' && (
            <button
              type="button"
              className="secondary"
              onClick={async () => {
                if (mode === 'link') return setMode(null);
                const { data } = await supabase.rpc('appointment_link', { p_id: a.id });
                setLink((data as string | null) ?? '');
                setMode('link');
              }}
            >
              Bu görüşmeye özel bağlantı
            </button>
          )}
          {future && <ReminderButton a={a} onDone={onChanged} />}
          {future && (
            <>
              <button
                type="button"
                className="secondary"
                onClick={() => (onMove ? onMove(a) : setMode(mode === 'move' ? null : 'move'))}
              >
                Ertele
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => setMode(mode === 'cancel' ? null : 'cancel')}
              >
                İptal et
              </button>
            </>
          )}
          {started && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(() =>
                    supabase.rpc('close_appointment', { p_id: a.id, p_status: 'completed' }),
                  )
                }
              >
                Görüşme yapıldı
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() =>
                  void run(() =>
                    supabase.rpc('close_appointment', { p_id: a.id, p_status: 'no_show' }),
                  )
                }
              >
                Gelmedi
              </button>
            </>
          )}
        </div>
      )}
      {mode === 'link' && (
        <div className="stack">
          <label>
            Zoom/Meet/Teams bağlantısı (boş bırakırsan Profilim'deki yöntem kullanılır)
            <input
              value={link}
              maxLength={500}
              placeholder="https://meet.google.com/…"
              onChange={(e) => setLink(e.target.value)}
            />
          </label>
          <small className="muted">Danışan bağlantıyı yalnız görüşme saatinde görür.</small>
          <div className="row">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(() => supabase.rpc('set_appointment_link', { p_id: a.id, p_url: link }))
              }
            >
              Kaydet
            </button>
            <button type="button" className="secondary" onClick={() => setMode(null)}>
              Vazgeç
            </button>
          </div>
        </div>
      )}
      {(mode === 'move' || mode === 'cancel') && (
        <div className="stack">
          {mode === 'move' && (
            <label>
              Yeni zaman
              <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
            </label>
          )}
          {mode === 'cancel' && a.series_id && (
            <label className="row tight">
              <input
                type="checkbox"
                checked={wholeSeries}
                onChange={(e) => setWholeSeries(e.target.checked)}
              />
              Serinin bundan sonraki randevularını da iptal et
            </label>
          )}
          <label>
            Not (danışan görür, isteğe bağlı)
            <input value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
          </label>
          <div className="row">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(() =>
                  mode === 'move'
                    ? supabase.rpc('reschedule_appointment', {
                        p_id: a.id,
                        p_starts_at: new Date(when).toISOString(),
                        p_note: note,
                      })
                    : wholeSeries && a.series_id
                      ? supabase.rpc('cancel_series', {
                          p_series_id: a.series_id,
                          p_from: a.starts_at,
                          p_note: note,
                        })
                      : supabase.rpc('cancel_appointment', { p_id: a.id, p_note: note }),
                )
              }
            >
              {mode === 'move' ? 'Ertelemeyi kaydet' : 'Randevuyu iptal et'}
            </button>
            <button type="button" className="secondary" onClick={() => setMode(null)}>
              Vazgeç
            </button>
          </div>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {a.status !== 'cancelled' && <PaymentRow a={a} onChanged={onChanged} />}
      {a.status !== 'cancelled' && <IntakeRows a={a} me={me} />}
      {withNote && a.expert_id !== me && sessionNote && (
        <SharedNote note={sessionNote} expertName={a.expert?.display_name} />
      )}
      {withNote && a.expert_id === me && a.status !== 'cancelled' && (
        <AppointmentNote
          key={a.id}
          appointmentId={a.id}
          workspaceId={a.workspace_id}
          me={me}
          {...(sessionNote !== undefined ? { initial: sessionNote } : {})}
          onChanged={(has) => onNoteChanged?.(a.id, has)}
        />
      )}
    </div>
  );
}

/** Görüşme öncesi formlar: "Bekliyor / Dolduruldu"; yanıtı yalnız danışanın uzmanı açar. */
export function IntakeRows({ a, me }: { a: Appt; me: string }) {
  return <IntakeList intake={a.intake ?? []} clientId={a.client_id} canRead={a.expert_id === me} />;
}

export function IntakeList({
  intake,
  clientId,
  canRead = true,
}: {
  intake: IntakeStatus[];
  clientId: string;
  canRead?: boolean;
}) {
  const rows = intake.filter((x) => x.status !== 'cancelled');
  if (!rows.length) return null;
  return (
    <div className="stack tight">
      <small className="muted">Görüşme öncesi formlar</small>
      {rows.map((x) => {
        const done = (x.done_count ?? 0) > 0;
        const rid = x.responses[0]?.id;
        return (
          <div key={x.id} className="intake-row">
            <span className="grow">{x.version?.instrument?.name ?? 'Form'}</span>
            <span className={done ? 'chip' : 'chip yellow'}>
              {done ? 'Dolduruldu' : 'Bekliyor'}
            </span>
            {done && rid && canRead && (
              <Link to={`/danisanlar/${clientId}/yanit/${rid}`} target="_blank">
                Oku
              </Link>
            )}
          </div>
        );
      })}
    </div>
  );
}
