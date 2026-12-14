import { slugCode } from '@imustro/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { DEFAULT_DAY_OFFSETS, dayLabel, splitWeeks } from '../lib/programView';
import { supabase } from '../lib/supabase';
import { useSetting } from '../lib/useSetting';

const WEEK_CHOICES = [4, 6, 8, 12];
const DAY_CHOICES = [0, 1, 2, 3, 4, 5, 6];

/** Programı oluşturur (kod çakışırsa sonuna sayı ekler) ve ilk taslak sürümü açar. */
export async function createProgram(
  workspaceId: string,
  name: string,
  kind: 'course' | 'exercise',
  description = '',
): Promise<{ programId: string; versionId: string }> {
  let code = slugCode(name);
  for (let k = 2; k < 20; k++) {
    const { data, error } = await supabase
      .from('programs')
      .insert({ workspace_id: workspaceId, code, name, description, kind })
      .select('id')
      .single();
    if (data) {
      const { data: v, error: e2 } = await supabase.rpc('new_program_draft', {
        p_program_id: data.id,
      });
      if (e2) throw new Error(e2.message);
      return { programId: data.id, versionId: v as string };
    }
    if (error?.code !== '23505') throw new Error(error?.message ?? 'Oluşturulamadı');
    code = `${slugCode(name).slice(0, 58)}_${k}`;
  }
  throw new Error('Oluşturulamadı');
}

/**
 * Yeni haftalık program: üç kısa soru (ad, kaç hafta, günlere bölünsün mü),
 * sonra bölüm/hafta/gün iskeleti tek seferde kurulur. Her şey sonradan değişir.
 */
export function ProgramWizard({
  workspaceId,
  onCancel,
}: {
  workspaceId: string;
  onCancel: () => void;
}) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [weeks, setWeeks] = useState(12);
  const [custom, setCustom] = useState(false);
  const [parts, setParts] = useState(2);
  const [partsCustom, setPartsCustom] = useState(false);
  const [partNames, setPartNames] = useState<string[]>(['Başlangıç', 'İleri düzey']);
  // Bölüm sayısı haftadan fazla olamaz; veritabanı sınırı 20 bölüm.
  const maxParts = Math.min(20, weeks);
  const partName = (i: number) => partNames[i] ?? `Bölüm ${i + 1}`;
  const [byDay, setByDay] = useState(true);
  const [calendar, setCalendar] = useState(false);
  const suggestedEvery = useSetting('enrollment.calendar_every_days', { workspaceId }) ?? 7;
  const [everyDays, setEveryDays] = useState<number | null>(null);
  const every = everyDays ?? suggestedEvery;
  const [days, setDays] = useState<number[]>([...DEFAULT_DAY_OFFSETS]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const split = splitWeeks(weeks, Math.min(parts, maxParts));
  const toggleDay = (d: number) =>
    setDays((x) => (x.includes(d) ? x.filter((y) => y !== d) : [...x, d].sort((a, b) => a - b)));

  async function create() {
    const n = name.trim();
    if (!n) return setError('Programa bir ad verin.');
    if (byDay && days.length === 0)
      return setError('En az bir gün seçin ya da "Hayır, tek liste" deyin.');
    setBusy(true);
    setError(null);
    try {
      const { programId, versionId } = await createProgram(workspaceId, n, 'course');
      const { error: e } = await supabase.rpc('build_program_skeleton', {
        p_version_id: versionId,
        p_modules: split.map((w, i) => ({
          title: split.length > 1 ? partName(i).trim() || `Bölüm ${i + 1}` : 'Program',
          weeks: w,
        })),
        p_day_offsets: byDay ? days : [],
      });
      if (e) throw new Error(e.message);
      if (calendar) {
        const { error: e2 } = await supabase.rpc('set_version_settings', {
          p_version_id: versionId,
          p_unlock: { mode: 'calendar', everyDays: every },
        });
        if (e2) throw new Error(e2.message);
      }
      navigate(`/kutuphane/${programId}`);
    } catch (e) {
      setBusy(false);
      setError((e as Error).message);
    }
  }

  return (
    <div className="card stack wizard">
      <div className="stack tight">
        <small className="muted strong">YENİ HAFTALIK PROGRAM · 4 KISA SORU</small>
        <h2>Programınızın iskeletini birlikte kuralım</h2>
        <p className="muted">
          Sonra her şeyi değiştirebilirsiniz. Boş haftalar oluşturulur, içini siz doldurursunuz.
        </p>
      </div>

      <label className="stack tight">
        <strong>1. Programın adı</strong>
        <input
          value={name}
          maxLength={200}
          placeholder="ör. Kaygıyla baş etme"
          onChange={(e) => setName(e.target.value)}
        />
      </label>

      <fieldset className="plain stack tight">
        <legend>
          <strong>2. Kaç hafta sürecek?</strong>
        </legend>
        <div className="row wrap">
          {WEEK_CHOICES.map((w) => (
            <button
              key={w}
              type="button"
              className={!custom && weeks === w ? 'choice-big on' : 'choice-big'}
              aria-pressed={!custom && weeks === w}
              onClick={() => {
                setCustom(false);
                setWeeks(w);
              }}
            >
              {w}
            </button>
          ))}
          <button
            type="button"
            className={custom ? 'choice-big on' : 'choice-big'}
            aria-pressed={custom}
            onClick={() => setCustom(true)}
          >
            Başka
          </button>
          {custom && (
            <label className="row tight">
              <input
                type="number"
                min={1}
                max={52}
                value={weeks}
                className="num"
                onChange={(e) => setWeeks(Math.max(1, Math.min(52, Number(e.target.value) || 1)))}
              />
              hafta
            </label>
          )}
        </div>
        <div className="row wrap tight">
          <span className="muted">Bölümlere ayır:</span>
          {[1, 2, 3, 4].map((p) => (
            <button
              key={p}
              type="button"
              className={!partsCustom && parts === p ? 'chip on' : 'chip'}
              aria-pressed={!partsCustom && parts === p}
              disabled={p > weeks}
              onClick={() => {
                setPartsCustom(false);
                setParts(p);
              }}
            >
              {p === 1 ? 'Ayırma' : `${p} bölüm`}
            </button>
          ))}
          <button
            type="button"
            className={partsCustom ? 'chip on' : 'chip'}
            aria-pressed={partsCustom}
            disabled={weeks < 5}
            onClick={() => {
              setPartsCustom(true);
              setParts((p) => Math.max(5, Math.min(p, maxParts)));
            }}
          >
            Başka
          </button>
          {partsCustom && (
            <label className="row tight">
              <input
                type="number"
                min={1}
                max={maxParts}
                value={Math.min(parts, maxParts)}
                className="num"
                onChange={(e) =>
                  setParts(Math.max(1, Math.min(maxParts, Number(e.target.value) || 1)))
                }
              />
              bölüm
            </label>
          )}
        </div>
        {split.length > 1 && (
          <div className="row wrap tight">
            {split.map((w, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: bölümler sıra numarasıyla tanınır
              <label key={i} className="row tight part-name">
                <input
                  value={partName(i)}
                  maxLength={80}
                  aria-label={`${i + 1}. bölümün adı`}
                  onChange={(e) =>
                    setPartNames((x) => {
                      const next = split.map((_, j) => x[j] ?? `Bölüm ${j + 1}`);
                      next[i] = e.target.value;
                      return next;
                    })
                  }
                />
                <small className="muted">{w} hafta</small>
              </label>
            ))}
          </div>
        )}
        <small className="muted">
          Bölüm, birkaç haftayı toplayan bir başlıktır; danışan için yalnız bir ara başlık olarak
          görünür.
        </small>
      </fieldset>

      <fieldset className="plain stack tight">
        <legend>
          <strong>3. Haftalar nasıl açılsın?</strong>
        </legend>
        <div className="two-col">
          <button
            type="button"
            className={!calendar ? 'choice-card on' : 'choice-card'}
            aria-pressed={!calendar}
            onClick={() => setCalendar(false)}
          >
            <strong>Uzmanla seansa bağlı</strong>
            <small>Uzman haftanın seansını tamamlayınca sonraki hafta açılır.</small>
          </button>
          <button
            type="button"
            className={calendar ? 'choice-card on' : 'choice-card'}
            aria-pressed={calendar}
            onClick={() => setCalendar(true)}
          >
            <strong>Takvime göre, seanstan bağımsız</strong>
            <small>Danışan başladıktan sonra yeni hafta kendiliğinden açılır.</small>
          </button>
        </div>
        {calendar && (
          <label className="row tight">
            Yeni hafta her
            <input
              type="number"
              className="num"
              min={1}
              max={30}
              value={every}
              onChange={(e) => setEveryDays(Math.max(1, Math.min(30, Number(e.target.value) || 1)))}
            />
            günde bir açılsın
          </label>
        )}
      </fieldset>

      <fieldset className="plain stack tight">
        <legend>
          <strong>4. Haftalar günlere ayrılsın mı?</strong>
        </legend>
        <div className="two-col">
          <button
            type="button"
            className={byDay ? 'choice-card on' : 'choice-card'}
            aria-pressed={byDay}
            onClick={() => setByDay(true)}
          >
            <strong>Evet, günlere göre</strong>
            <small>
              {calendar
                ? 'İçerik hafta açıldığı günden itibaren gün gün açılır.'
                : 'İçerik seans gününden itibaren gün gün açılır.'}
            </small>
          </button>
          <button
            type="button"
            className={!byDay ? 'choice-card on' : 'choice-card'}
            aria-pressed={!byDay}
            onClick={() => setByDay(false)}
          >
            <strong>Hayır, tek liste</strong>
            <small>Haftanın tüm ekranları birlikte açılır.</small>
          </button>
        </div>
        {byDay && (
          <div className="row wrap tight">
            <span className="muted">Hangi günler:</span>
            {DAY_CHOICES.map((d) => (
              <button
                key={d}
                type="button"
                className={days.includes(d) ? 'chip on' : 'chip'}
                aria-pressed={days.includes(d)}
                onClick={() => toggleDay(d)}
              >
                {dayLabel({ offset_days: d, position: 0, title: '' }, calendar)}
              </button>
            ))}
          </div>
        )}
      </fieldset>

      <p className="note">
        Oluşturulacak:{' '}
        <strong>
          {split.length > 1 ? `${split.length} bölüm · ` : ''}
          {weeks} hafta
          {byDay ? ` · her haftada ${days.length} gün` : ' · günlere bölünmeden'}
          {calendar ? ` · her ${every} günde yeni hafta` : ' · seansla açılır'}
        </strong>
      </p>
      {error && <p className="error">{error}</p>}
      <div className="row end">
        <button type="button" className="secondary" onClick={onCancel}>
          Vazgeç
        </button>
        <button type="button" disabled={busy} onClick={() => void create()}>
          {busy ? 'Kuruluyor…' : 'İskeleti oluştur →'}
        </button>
      </div>
    </div>
  );
}
