/**
 * Uzman ajandası: iki haftalık gün şeridi (doluluk çubuğuyla) ve seçili günün
 * saat saat görünümü. Randevu sekmesi ve "Randevu ver" aynı parçaları kullanır.
 * Veri: 14 günün randevuları + haftalık uygun saatler (iki küçük sorgu).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  type Appt,
  type AvailRow,
  type DayLoad,
  dayKey,
  dayLoad,
  fmtDuration,
  fmtTime,
  hourBuckets,
  initials,
  type LoadLevel,
  loadAppointments,
  nextDays,
} from '../lib/appointments';
import { supabase } from '../lib/supabase';
import type { Theme } from '../theme';

const dowFmt = new Intl.DateTimeFormat('tr-TR', { weekday: 'short' });

export const LEVEL: Record<LoadLevel, { color: string; label: string; fill: number }> = {
  free: { color: '#9bbfae', label: 'Boş', fill: 0 },
  light: { color: '#3d6b5a', label: 'Sakin', fill: 0.35 },
  busy: { color: '#c98a2e', label: 'Yoğun', fill: 0.7 },
  full: { color: '#b3261e', label: 'Dolu', fill: 1 },
};

const TINTS = [
  ['#e3eee8', '#2f5747'],
  ['#fdecdf', '#b5653a'],
  ['#f3ead0', '#8a6d1c'],
  ['#e2eaf5', '#3f6290'],
  ['#efe6f5', '#6b4a8a'],
] as const;

export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [bg, fg] = TINTS[h % TINTS.length] ?? TINTS[0];
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: bg,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ color: fg, fontWeight: '800', fontSize: size * 0.38 }}>{initials(name)}</Text>
    </View>
  );
}

export function useAgenda(me: string, ws: string | null, days = 14) {
  const [appts, setAppts] = useState<Appt[]>([]);
  const [avail, setAvail] = useState<AvailRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(async () => {
    if (!me || !ws) return;
    const from = new Date();
    from.setHours(0, 0, 0, 0);
    const to = new Date(from.getTime() + days * 86_400_000);
    const [a, v] = await Promise.all([
      loadAppointments({ as: 'expert', me, from, to, limit: 300 }),
      supabase
        .from('expert_availability')
        .select('weekday, start_time, end_time')
        .eq('workspace_id', ws)
        .eq('expert_id', me),
    ]);
    setAppts(a);
    setAvail(
      ((v.data ?? []) as { weekday: number; start_time: string; end_time: string }[]).map((r) => ({
        weekday: r.weekday,
        start: r.start_time.slice(0, 5),
        end: r.end_time.slice(0, 5),
      })),
    );
    setLoaded(true);
  }, [me, ws, days]);
  useEffect(() => {
    void reload();
  }, [reload]);
  const loads = useMemo(
    () => nextDays(new Date(), days).map((d) => dayLoad(d, appts, avail)),
    [appts, avail, days],
  );
  return { appts, avail, loads, loaded, reload };
}

/** Gün şeridi: gün adı, tarih, görüşme sayısı ve doluluk çubuğu. */
export function WeekStrip({
  loads,
  selected,
  onSelect,
  t,
  badge,
}: {
  loads: readonly DayLoad[];
  selected: string;
  onSelect: (key: string) => void;
  t: Theme;
  /** Gün başına ek bilgi (ör. boş saat sayısı). */
  badge?: (key: string) => string | null;
}) {
  return (
    <View style={{ gap: 8 }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8 }}
      >
        {loads.map((l, i) => {
          const on = l.key === selected;
          const lv = LEVEL[l.level];
          const extra = badge?.(l.key);
          return (
            <Pressable
              key={l.key}
              accessibilityRole="button"
              accessibilityLabel={`${l.date.toLocaleDateString('tr-TR')} ${lv.label}`}
              onPress={() => onSelect(l.key)}
              style={[
                s.day,
                {
                  backgroundColor: on ? t.accent : t.surface,
                  borderColor: on ? t.accent : t.line,
                },
              ]}
            >
              <Text style={{ color: on ? '#fff' : t.muted, fontSize: 12, fontWeight: '600' }}>
                {i === 0 ? 'Bugün' : dowFmt.format(l.date)}
              </Text>
              <Text style={{ color: on ? '#fff' : t.text, fontSize: 20, fontWeight: '800' }}>
                {l.date.getDate()}
              </Text>
              <View style={[s.bar, { backgroundColor: on ? 'rgba(255,255,255,0.3)' : t.line }]}>
                <View
                  style={{
                    width: `${Math.max(lv.fill, l.count ? 0.15 : 0) * 100}%`,
                    height: '100%',
                    borderRadius: 3,
                    backgroundColor: on ? '#fff' : lv.color,
                  }}
                />
              </View>
              <Text style={{ color: on ? '#fff' : t.muted, fontSize: 11 }}>
                {extra ?? (l.count ? `${l.count} görüşme` : 'boş')}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={[s.legend]}>
        {(['light', 'busy', 'full'] as const).map((k) => (
          <View key={k} style={s.legendItem}>
            <View style={[s.dot, { backgroundColor: LEVEL[k].color }]} />
            <Text style={{ color: t.muted, fontSize: 11 }}>{LEVEL[k].label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Seçili günün özeti: "3 görüşme · 2 sa 10 dk dolu · uygun 6 sa". */
export function DaySummary({ l, t }: { l: DayLoad | undefined; t: Theme }) {
  if (!l) return null;
  const lv = LEVEL[l.level];
  return (
    <View style={[s.summary, { backgroundColor: t.surface, borderColor: t.line }]}>
      <Text style={{ color: t.text, fontWeight: '800', fontSize: 16 }}>
        {l.date.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })}
      </Text>
      <View style={[s.pill, { backgroundColor: `${lv.color}22` }]}>
        <Text style={{ color: lv.color, fontWeight: '700', fontSize: 12 }}>{lv.label}</Text>
      </View>
      <Text style={{ color: t.muted, width: '100%' }}>
        {l.count ? `${l.count} görüşme · ${fmtDuration(l.bookedMin)} dolu` : 'Görüşme yok'}
        {l.capacityMin ? ` · uygun ${fmtDuration(l.capacityMin)}` : ' · uygun saat girilmemiş'}
      </Text>
    </View>
  );
}

/**
 * Saat saat gün: solda saat, sağda o saatteki görüşmeler (dolu blok) ve
 * seçilebilir boş başlangıç saatleri.
 */
export function DayTimeline({
  appts,
  slots,
  value,
  onPick,
  onOpen,
  openId,
  t,
  renderOpen,
}: {
  appts: readonly Appt[];
  slots?: readonly string[];
  value?: string | null;
  onPick?: (iso: string) => void;
  onOpen?: (a: Appt) => void;
  openId?: string | null;
  t: Theme;
  renderOpen?: (a: Appt) => React.ReactNode;
}) {
  const buckets = hourBuckets(
    appts.filter((a) => a.status !== 'cancelled'),
    slots ?? [],
  );
  if (buckets.length === 0)
    return (
      <Text style={{ color: t.muted, paddingVertical: 8 }}>
        {slots ? 'Bu gün için boş saat yok.' : 'Bu gün görüşme yok.'}
      </Text>
    );
  return (
    <View>
      {buckets.map((b) => (
        <View key={b.hour} style={s.hourRow}>
          <Text style={[s.hour, { color: t.muted }]}>{String(b.hour).padStart(2, '0')}:00</Text>
          <View style={[s.hourBody, { borderColor: t.line }]}>
            {b.appts.map((a) => {
              const end = new Date(new Date(a.starts_at).getTime() + a.duration_min * 60_000);
              const name = a.client?.display_name || 'Danışan';
              const done = a.status !== 'scheduled';
              return (
                <View key={a.id}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={onOpen ? () => onOpen(a) : undefined}
                    style={[
                      s.block,
                      {
                        backgroundColor: done ? t.bg : t.accentSoft,
                        borderLeftColor: done ? t.muted : t.accent,
                      },
                    ]}
                  >
                    <Avatar name={name} size={30} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: t.text, fontWeight: '700' }}>{name}</Text>
                      <Text style={{ color: t.muted, fontSize: 12 }}>
                        {fmtTime(a.starts_at)}–{fmtTime(end)} · {a.duration_min} dk
                        {done ? ` · ${a.status === 'completed' ? 'yapıldı' : 'gelmedi'}` : ''}
                      </Text>
                    </View>
                    {onOpen && (
                      <Text style={{ color: t.accent, fontSize: 18 }}>
                        {openId === a.id ? '⌃' : '›'}
                      </Text>
                    )}
                  </Pressable>
                  {openId === a.id && renderOpen?.(a)}
                </View>
              );
            })}
            {b.slots.length > 0 && (
              <View style={s.slots}>
                {b.slots.map((x) => {
                  const on = x === value;
                  return (
                    <Pressable
                      key={x}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      onPress={() => onPick?.(x)}
                      style={[
                        s.slot,
                        {
                          backgroundColor: on ? t.accent : t.surface,
                          borderColor: on ? t.accent : t.line,
                        },
                      ]}
                    >
                      <Text style={{ color: on ? '#fff' : t.text, fontWeight: '700' }}>
                        {fmtTime(x)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        </View>
      ))}
    </View>
  );
}

export const dayOf = (appts: readonly Appt[], key: string) =>
  appts.filter((a) => dayKey(a.starts_at) === key);

const s = StyleSheet.create({
  day: {
    width: 74,
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 10,
    alignItems: 'center',
    gap: 3,
  },
  bar: { width: 44, height: 6, borderRadius: 3, overflow: 'hidden', marginTop: 2 },
  legend: { flexDirection: 'row', gap: 14 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  summary: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  hourRow: { flexDirection: 'row', gap: 10 },
  hour: { width: 46, fontSize: 13, fontWeight: '600', paddingTop: 10 },
  hourBody: { flex: 1, borderTopWidth: 1, paddingVertical: 8, gap: 8 },
  block: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderLeftWidth: 4,
    borderRadius: 12,
    padding: 10,
  },
  slots: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  slot: { borderWidth: 1, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 14 },
});
