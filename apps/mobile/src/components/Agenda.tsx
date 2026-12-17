/**
 * Uzman ajandası (onaylı tasarım): haftalık gün şeridi + doluluk çubuğu ve
 * seçili günün saat çizelgesi. Ajanda sekmesi ve "Randevu ver"/erteleme aynı
 * çizelgeyi kullanır. Veri: haftanın randevuları + haftalık uygun saatler
 * (iki küçük sorgu); doluluk telefonda hesaplanır.
 */

import {
  type FreeRange,
  freeRanges,
  gridHours,
  hhmmToMin,
  minOfDay,
  offRanges,
  pickSlot,
  weekStart,
} from '@imustro/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { type GestureResponderEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  type Appt,
  type AvailRow,
  type DayLoad,
  dayKey,
  dayLoad,
  fmtTime,
  initials,
  isoWeekday,
  loadAppointments,
  nextDays,
} from '../lib/appointments';
import { supabase } from '../lib/supabase';
import type { Theme } from '../theme';

export const G = '#2f5a48';
const ORANGE = '#e08a3c';

const TINTS = ['#dcebe2', '#fbe3cf', '#dbe7f8', '#efe2f7', '#fdeeb9'] as const;

export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: TINTS[h % TINTS.length],
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ color: '#1d3a2e', fontWeight: '700', fontSize: size * 0.35 }}>
        {initials(name)}
      </Text>
    </View>
  );
}

export function Tag({
  label,
  kind = 'ok',
  small = false,
}: {
  label: string;
  kind?: 'ok' | 'alert' | 'warn' | 'onDark';
  small?: boolean;
}) {
  const [bg, fg] =
    kind === 'alert'
      ? ['#fde8e6', '#a3201a']
      : kind === 'warn'
        ? ['#fff0cf', '#6b4700']
        : kind === 'onDark'
          ? ['rgba(255,255,255,0.16)', '#fff']
          : ['#ebf2ee', G];
  return (
    <View
      style={{
        backgroundColor: bg,
        borderRadius: 99,
        paddingHorizontal: small ? 8 : 10,
        paddingVertical: small ? 3 : 4,
      }}
    >
      <Text style={{ color: fg, fontSize: small ? 12 : 13, fontWeight: '700' }} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export { freeRanges, weekStart };

const rangeFmt = (a: Date, b: Date) =>
  a.getMonth() === b.getMonth()
    ? `${a.getDate()}–${b.getDate()} ${b.toLocaleDateString('tr-TR', { month: 'long' })}`
    : `${a.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })} – ${b.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })}`;

/** Bir haftanın randevuları ve uzmanın uygun saatleri; hafta değişince yeniden okunur. */
export function useWeek(me: string, ws: string | null, initial?: Date) {
  const [start, setStart] = useState(() => weekStart(initial ?? new Date()));
  const [appts, setAppts] = useState<Appt[]>([]);
  const [avail, setAvail] = useState<AvailRow[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!me || !ws) return;
    void supabase
      .from('expert_availability')
      .select('weekday, start_time, end_time')
      .eq('workspace_id', ws)
      .eq('expert_id', me)
      .then(({ data }) =>
        setAvail(
          ((data ?? []) as { weekday: number; start_time: string; end_time: string }[]).map(
            (r) => ({
              weekday: r.weekday,
              start: r.start_time.slice(0, 5),
              end: r.end_time.slice(0, 5),
            }),
          ),
        ),
      );
  }, [me, ws]);

  const reload = useCallback(async () => {
    if (!me) return;
    const to = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
    setAppts(await loadAppointments({ as: 'expert', me, from: start, to, limit: 300 }));
    setLoaded(true);
  }, [me, start]);
  useEffect(() => {
    void reload();
  }, [reload]);

  const days = useMemo(() => nextDays(start, 7), [start]);
  const loads = useMemo(() => days.map((d) => dayLoad(d, appts, avail)), [days, appts, avail]);
  const label = rangeFmt(days[0] as Date, days[6] as Date);
  const move = useCallback(
    (n: number) => setStart((x) => new Date(x.getFullYear(), x.getMonth(), x.getDate() + 7 * n)),
    [],
  );
  const isThisWeek = start.getTime() === weekStart(new Date()).getTime();
  return { start, days, appts, avail, loads, loaded, reload, label, move, isThisWeek };
}

/** Haftanın 7 günü: gün adı, tarih ve doluluk çubuğu (çok dolu turuncu, kapalı gün soluk). */
export function WeekStrip({
  loads,
  selected,
  onSelect,
  t,
}: {
  loads: readonly DayLoad[];
  selected: string;
  onSelect: (key: string) => void;
  t: Theme;
}) {
  const today = dayKey(new Date());
  return (
    <View style={s.week}>
      {loads.map((l) => {
        const on = l.key === selected;
        const ratio = l.capacityMin
          ? Math.min(1, l.bookedMin / l.capacityMin)
          : l.count
            ? Math.min(1, l.count / 6)
            : 0;
        const closed = l.capacityMin === 0 && l.count === 0;
        return (
          <Pressable
            key={l.key}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onSelect(l.key)}
            style={[
              s.day,
              {
                backgroundColor: on ? G : t.surface,
                borderColor: on || l.key === today ? G : t.line,
                opacity: closed && !on ? 0.6 : 1,
              },
            ]}
          >
            <Text style={{ color: on ? '#dbe9e1' : t.muted, fontSize: 12 }}>
              {l.date.toLocaleDateString('tr-TR', { weekday: 'short' })}
            </Text>
            <Text style={{ color: on ? '#fff' : t.text, fontSize: 17, fontWeight: '700' }}>
              {l.date.getDate()}
            </Text>
            <View style={[s.bar, { backgroundColor: on ? 'rgba(255,255,255,0.25)' : '#e4e7e4' }]}>
              <View
                style={{
                  width: `${ratio * 100}%`,
                  height: '100%',
                  backgroundColor: on ? '#fff' : ratio > 0.9 ? ORANGE : '#7fb397',
                }}
              />
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

export function WeekHeader({
  label,
  move,
  canBack,
  t,
}: {
  label: string;
  move: (n: number) => void;
  canBack: boolean;
  t: Theme;
}) {
  return (
    <View style={s.wh}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Önceki hafta"
        disabled={!canBack}
        onPress={() => move(-1)}
        hitSlop={12}
      >
        <Text style={{ color: canBack ? G : t.line, fontSize: 24 }}>‹</Text>
      </Pressable>
      <Text style={{ color: t.muted, fontSize: 14 }}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Sonraki hafta"
        onPress={() => move(1)}
        hitSlop={12}
      >
        <Text style={{ color: G, fontSize: 24 }}>›</Text>
      </Pressable>
    </View>
  );
}

const H = 56; // bir saatin yüksekliği
const LEFT = 54;
const mins = (d: Date) => minOfDay(d);
const hourList = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => a + i);

/**
 * Seçili günün saat çizelgesi. Bloklar süreyle orantılı; uygun olmayan saatler
 * gri, şimdiki zaman kırmızı çizgi. Randevu verirken boşluklar kesikli çizgili
 * ve dokunulan yere randevu oturur.
 */
export function TimeGrid({
  date,
  appts,
  avail,
  t,
  muted,
  free,
  picked,
  pickedLabel,
  duration = 50,
  hideId,
  onPick,
  onOpen,
}: {
  date: Date;
  appts: readonly Appt[];
  avail: readonly AvailRow[];
  t: Theme;
  /** Randevu verirken diğer görüşmeler gri. */
  muted?: boolean;
  free?: readonly FreeRange[];
  picked?: string | null;
  pickedLabel?: string;
  duration?: number;
  /** Ertelenen randevu eski yerinde gösterilmez. */
  hideId?: string;
  onPick?: (iso: string) => void;
  onOpen?: (a: Appt) => void;
}) {
  const day = appts.filter(
    (a) => a.status !== 'cancelled' && a.id !== hideId && dayKey(a.starts_at) === dayKey(date),
  );
  const wd = isoWeekday(date);
  const av = avail
    .filter((r) => r.weekday === wd)
    .map((r) => ({ s: hhmmToMin(r.start), e: hhmmToMin(r.end) }));
  const pts = [
    ...av.flatMap((r) => [r.s, r.e]),
    ...day.flatMap((a) => {
      const m = mins(new Date(a.starts_at));
      return [m, m + a.duration_min];
    }),
    ...(free ?? []).flatMap((f) => [f.start, f.end]),
  ];
  const { from, to } = gridHours(pts);
  const y = (m: number) => ((m - from * 60) / 60) * H + 8;
  const height = (to - from) * H + 16;

  // Uygun olmayan saatler (öğle arası gibi). Hiç uygun saat girilmemişse gölge yok.
  const off = offRanges(avail, wd, from * 60, to * 60).map((o) => ({ s: o.start, e: o.end }));

  const now = new Date();
  const isToday = dayKey(now) === dayKey(date);

  function tapFree(f: FreeRange, e: GestureResponderEvent) {
    onPick?.(pickSlot(f, f.start + (e.nativeEvent.locationY / H) * 60));
  }

  return (
    <View style={[s.grid, { height, backgroundColor: t.surface, borderColor: t.line }]}>
      {hourList(from, to + 1).map((h) => (
        <View key={h} style={[s.line, { top: (h - from) * H + 8 }]}>
          <Text style={{ color: t.muted, fontSize: 13, marginTop: -1 }}>
            {String(h).padStart(2, '0')}.00
          </Text>
        </View>
      ))}
      {off.map((o) => (
        <View
          key={`off${o.s}`}
          style={[s.block, s.off, { top: y(o.s) + 1, height: ((o.e - o.s) / 60) * H - 2 }]}
        >
          {o.e - o.s >= 30 && <Text style={{ color: t.muted, fontSize: 12 }}>Uygun değil</Text>}
        </View>
      ))}
      {free?.map((f) => (
        <Pressable
          key={`f${f.start}`}
          accessibilityRole="button"
          accessibilityLabel={`Boş, ${String(Math.floor(f.start / 60)).padStart(2, '0')}.${String(f.start % 60).padStart(2, '0')}`}
          onPress={(e) => tapFree(f, e)}
          style={[
            s.block,
            s.free,
            { top: y(f.start) + 1, height: ((f.end - f.start) / 60) * H - 2 },
          ]}
        >
          <Text style={{ color: G, fontWeight: '600' }}>Boş</Text>
        </Pressable>
      ))}
      {day.map((a) => {
        const m = mins(new Date(a.starts_at));
        const name = a.client?.display_name || 'Danışan';
        const grey = muted || a.status !== 'scheduled';
        return (
          <Pressable
            key={a.id}
            accessibilityRole="button"
            disabled={!onOpen}
            onPress={() => onOpen?.(a)}
            style={[
              s.block,
              s.appt,
              grey
                ? { backgroundColor: '#eceeeb', borderLeftColor: '#9aa39e' }
                : { backgroundColor: '#dcebe2', borderLeftColor: G },
              { top: y(m) + 1, height: Math.max(22, (a.duration_min / 60) * H - 2) },
            ]}
          >
            <Text
              numberOfLines={1}
              style={{ color: grey ? '#4c5450' : t.text, fontWeight: '700', flex: 1 }}
            >
              {name}
              {a.status === 'completed' ? ' ✓' : a.status === 'no_show' ? ' · gelmedi' : ''}
            </Text>
            <Text style={{ color: t.muted, fontSize: 13 }}>{a.duration_min} dk</Text>
          </Pressable>
        );
      })}
      {picked && (
        <View
          style={[
            s.block,
            s.appt,
            {
              backgroundColor: G,
              borderLeftColor: G,
              top: y(mins(new Date(picked))) + 1,
              height: (duration / 60) * H - 2,
            },
          ]}
        >
          <Text numberOfLines={1} style={{ color: '#fff', fontWeight: '700', flex: 1 }}>
            {pickedLabel ?? 'Yeni randevu'} · {fmtTime(picked)}–
            {fmtTime(new Date(new Date(picked).getTime() + duration * 60_000))}
          </Text>
        </View>
      )}
      {isToday && mins(now) >= from * 60 && mins(now) <= to * 60 && (
        <View style={[s.now, { top: y(mins(now)) }]}>
          <View style={s.nowDot} />
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  week: { flexDirection: 'row', gap: 5 },
  day: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 13,
    alignItems: 'center',
    paddingVertical: 7,
    paddingHorizontal: 2,
  },
  bar: {
    alignSelf: 'stretch',
    height: 6,
    borderRadius: 6,
    marginTop: 5,
    marginHorizontal: 4,
    overflow: 'hidden',
  },
  wh: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  grid: { borderWidth: 1, borderRadius: 15, overflow: 'hidden' },
  line: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopWidth: 1,
    borderColor: '#eceeeb',
    paddingLeft: 9,
  },
  block: {
    position: 'absolute',
    left: LEFT,
    right: 9,
    borderRadius: 9,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    overflow: 'hidden',
  },
  appt: { borderLeftWidth: 4 },
  off: { backgroundColor: '#f1f2ef' },
  free: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#9cc0ac',
    justifyContent: 'center',
  },
  now: { position: 'absolute', left: 46, right: 0, borderTopWidth: 2, borderColor: '#c8372d' },
  nowDot: {
    position: 'absolute',
    left: -4,
    top: -5.5,
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: '#c8372d',
  },
});
