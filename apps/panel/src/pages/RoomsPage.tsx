import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { ClinicHoursCard } from '../components/ClinicHoursCard';
import { ConfirmButton } from '../components/ConfirmButton';
import { Avatar, IconBadge } from '../components/ui';
import { type BoardHome, hoursText, loadBoardHome, type Room } from '../lib/secretary';
import { supabase } from '../lib/supabase';

const DAYS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];

interface Draft {
  id: string | null;
  name: string;
  note: string;
  days: number[];
  start: string;
  end: string;
  always: boolean;
  active: boolean;
}

const toDraft = (r: Room | null): Draft => {
  const first = r?.hours[0];
  return {
    id: r?.id ?? null,
    name: r?.name ?? '',
    note: r?.note ?? '',
    days: r ? r.hours.map((h) => h.weekday) : [1, 2, 3, 4, 5],
    start: first?.start ?? '09:00',
    end: first?.end ?? '19:00',
    always: !!r && r.hours.length === 0,
    active: r?.active ?? true,
  };
};

/**
 * Klinik: görüşme odaları ve uzmanların oda alışkanlıkları. Hiç aktif oda yoksa
 * randevularda oda sorulmaz (tek uzmanlı alanlar için kapalı kalır).
 */
export function RoomsPage() {
  const { current } = useAuth();
  const ws = current?.id ?? null;
  const [home, setHome] = useState<BoardHome | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (ws) void loadBoardHome(ws).then(setHome);
  }, [ws]);
  useEffect(load, [load]);

  if (!ws) return null;
  if (!home) return <p className="muted">Yükleniyor…</p>;
  const activeRooms = home.rooms.filter((r) => r.active);

  async function save() {
    if (!draft || !ws) return;
    if (!draft.always && draft.end <= draft.start)
      return setMsg({ ok: false, text: 'Kapanış saati açılıştan sonra olmalı.' });
    setBusy(true);
    const { data, error } = await supabase.rpc('save_room', {
      p_workspace_id: ws,
      p_id: draft.id,
      p_name: draft.name,
      p_note: draft.note,
      p_hours: draft.always
        ? []
        : [...draft.days]
            .sort((a, b) => a - b)
            .map((weekday) => ({ weekday, start: draft.start, end: draft.end })),
      p_active: draft.active,
      p_sort: draft.id
        ? (home?.rooms.findIndex((r) => r.id === draft.id) ?? 0)
        : (home?.rooms.length ?? 0),
    });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: error.message });
    const future = (data as { future: number }).future;
    setMsg({
      ok: true,
      text:
        !draft.active && future > 0
          ? `Kaydedildi. Bu odada ${future} ileri tarihli randevu var; onlar yerinde kalır, yeni randevu verilmez.`
          : 'Kaydedildi.',
    });
    setDraft(null);
    load();
  }

  async function remove(id: string) {
    const { data, error } = await supabase.rpc('delete_room', { p_id: id });
    if (error) return setMsg({ ok: false, text: error.message });
    setMsg({
      ok: true,
      text:
        data === 'deactivated'
          ? 'Bu odada geçmiş randevular olduğu için silinmedi, kullanım dışı bırakıldı.'
          : 'Oda silindi.',
    });
    setDraft(null);
    load();
  }

  async function setPref(expertId: string, roomId: string | null, onsite: boolean) {
    const { error } = await supabase.rpc('set_expert_room_prefs', {
      p_workspace_id: ws,
      p_expert_id: expertId,
      p_room_id: roomId,
      p_online_onsite: onsite,
    });
    if (error) return setMsg({ ok: false, text: error.message });
    load();
  }

  return (
    <section className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1 style={{ margin: 0 }}>Çalışma saatleri ve odalar</h1>
        {!draft && (
          <button type="button" onClick={() => setDraft(toDraft(null))}>
            + Oda ekle
          </button>
        )}
      </div>
      <p className="muted" style={{ margin: 0 }}>
        Yüz yüze görüşmeler her zaman oda alır. Çevrim içi görüşmede uzman klinikten bağlanıyorsa o
        da oda alır. Hiç oda eklenmezse randevularda oda sorulmaz.
      </p>
      {msg && <p className={msg.ok ? 'ok' : 'error'}>{msg.text}</p>}

      <ClinicHoursCard workspaceId={ws} />

      {draft && (
        <div className="card stack">
          <strong>{draft.id ? 'Odayı düzenle' : 'Yeni oda'}</strong>
          <label>
            Ad
            <input
              value={draft.name}
              maxLength={80}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder="Örn. Oda 1, Oyun odası"
            />
          </label>
          <label>
            Not (isteğe bağlı)
            <input
              value={draft.note}
              maxLength={200}
              onChange={(e) => setDraft({ ...draft, note: e.target.value })}
            />
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={draft.always}
              onChange={(e) => setDraft({ ...draft, always: e.target.checked })}
            />
            Her zaman açık
          </label>
          {!draft.always && (
            <>
              <div className="row">
                {DAYS.map((d, i) => {
                  const wd = i + 1;
                  const on = draft.days.includes(wd);
                  return (
                    <button
                      key={d}
                      type="button"
                      className={on ? '' : 'secondary'}
                      aria-pressed={on}
                      onClick={() =>
                        setDraft({
                          ...draft,
                          days: on ? draft.days.filter((x) => x !== wd) : [...draft.days, wd],
                        })
                      }
                    >
                      {d}
                    </button>
                  );
                })}
              </div>
              <div className="row">
                <label>
                  Açılış
                  <input
                    type="time"
                    value={draft.start}
                    onChange={(e) => setDraft({ ...draft, start: e.target.value })}
                  />
                </label>
                <label>
                  Kapanış
                  <input
                    type="time"
                    value={draft.end}
                    onChange={(e) => setDraft({ ...draft, end: e.target.value })}
                  />
                </label>
              </div>
            </>
          )}
          {draft.id && (
            <label className="check">
              <input
                type="checkbox"
                checked={draft.active}
                onChange={(e) => setDraft({ ...draft, active: e.target.checked })}
              />
              Kullanımda (kapalıysa yeni randevu verilmez)
            </label>
          )}
          <div className="row">
            <button
              type="button"
              disabled={busy || !draft.name.trim() || (!draft.always && !draft.days.length)}
              onClick={() => void save()}
            >
              Kaydet
            </button>
            <button type="button" className="secondary" onClick={() => setDraft(null)}>
              Vazgeç
            </button>
            {draft.id && <ConfirmButton label="Sil" onConfirm={() => remove(draft.id ?? '')} />}
          </div>
        </div>
      )}

      <div className="two-col">
        <div className="card stack">
          <strong>Odalar</strong>
          {home.rooms.length === 0 && <p className="muted">Henüz oda yok.</p>}
          {home.rooms.map((r) => (
            <div key={r.id} className="row list-row">
              <IconBadge name="team" />
              <div className="grow">
                <b>{r.name}</b>
                <div className="muted">
                  {hoursText(r.hours)}
                  {r.note ? ` · ${r.note}` : ''}
                </div>
              </div>
              {!r.active && <span className="chip grey">Kullanım dışı</span>}
              <button type="button" className="link" onClick={() => setDraft(toDraft(r))}>
                Düzenle
              </button>
            </div>
          ))}
          <div className="row list-row">
            <div className="grow">
              <b>Görüşmeler arası boşluk</b>
              <div className="muted">Havalandırma ve hazırlık için</div>
            </div>
            <span className="chip">{home.buffer} dakika</span>
            <Link to="/ayarlar" className="link">
              Değiştir
            </Link>
          </div>
        </div>
        <div className="card stack">
          <strong>Uzmanların alışkanlıkları</strong>
          {activeRooms.length === 0 && (
            <p className="muted">Oda ekleyince burada her uzmanın tercihini seçebilirsiniz.</p>
          )}
          {activeRooms.length > 0 &&
            home.experts.map((e) => (
              <div key={e.id} className="row list-row">
                <Avatar name={e.name} id={e.id} size="sm" />
                <b className="grow">{e.name}</b>
                <select
                  aria-label={`${e.name}: tercih edilen oda`}
                  value={e.roomId ?? ''}
                  onChange={(x) => void setPref(e.id, x.target.value || null, e.onsite)}
                >
                  <option value="">Boş olan oda</option>
                  {activeRooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      Hep {r.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={`${e.name}: çevrim içinde nereden bağlanır`}
                  value={e.onsite ? 'in' : 'out'}
                  onChange={(x) => void setPref(e.id, e.roomId, x.target.value === 'in')}
                >
                  <option value="in">Çevrim içi: klinikten</option>
                  <option value="out">Çevrim içi: dışarıdan (oda gerekmez)</option>
                </select>
              </div>
            ))}
          <p className="muted" style={{ margin: 0 }}>
            Bu yalnız varsayılandır; her randevuda ayrıca değiştirilebilir.
          </p>
        </div>
      </div>
    </section>
  );
}
