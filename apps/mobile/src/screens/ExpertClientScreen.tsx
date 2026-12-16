import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar, G, Tag } from '../components/Agenda';
import { type ActivityItem, loadActivity } from '../lib/activity';
import { type Appt, agoText, fmtWhen, loadAppointments } from '../lib/appointments';
import { useMode } from '../lib/mode';
import { supabase } from '../lib/supabase';
import { type Theme, useTheme } from '../theme';
import { List, Row } from './ExpertHomeScreen';

interface Point {
  at: string;
  total: number;
}

/** Uzman için danışan sayfası (onaylı tasarım). */
export function ExpertClientScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me, staffWs, messagesOn } = useMode();
  const [name, setName] = useState('');
  const [program, setProgram] = useState<string | null>(null);
  const [next, setNext] = useState<Appt | null>(null);
  const [acts, setActs] = useState<ActivityItem[]>([]);
  const [chart, setChart] = useState<{ name: string; points: Point[] } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!me || !staffWs || !id) return;
    setRefreshing(true);
    try {
      const [p, list, en, rs] = await Promise.all([
        supabase.from('profiles').select('display_name').eq('id', id).maybeSingle(),
        loadAppointments({ as: 'expert', me, clientId: id, limit: 300 }),
        supabase
          .from('enrollments')
          .select('id, status, program_version:program_versions(program:programs(name))')
          .eq('workspace_id', staffWs)
          .eq('client_id', id)
          .in('status', ['active', 'completed'])
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('assessment_responses')
          .select('instrument_id, submitted_at, scores, instrument:instruments(name, purpose)')
          .eq('client_id', id)
          .eq('shared', true)
          .order('submitted_at', { ascending: false })
          .limit(60),
      ]);
      setName((p.data as { display_name?: string } | null)?.display_name || 'Danışan');
      const now = Date.now();
      setNext(
        list.find(
          (a) =>
            a.status === 'scheduled' &&
            new Date(a.starts_at).getTime() + a.duration_min * 60_000 > now,
        ) ?? null,
      );
      const e = en.data as unknown as {
        id: string;
        status: string;
        program_version: { program: { name: string } | null } | null;
      } | null;
      if (e) {
        const wk = await supabase
          .from('enrollment_weeks')
          .select('seq')
          .eq('enrollment_id', e.id)
          .eq('state', 'open')
          .order('seq', { ascending: false })
          .limit(1)
          .maybeSingle();
        const seq = (wk.data as { seq: number } | null)?.seq;
        setProgram(
          `${e.program_version?.program?.name ?? 'Program'}${e.status === 'completed' ? ' · tamamlandı' : seq ? ` · ${seq}. hafta` : ''}`,
        );
      } else setProgram(null);
      const rows = (rs.data ?? []) as unknown as {
        instrument_id: string;
        submitted_at: string;
        scores: { total?: number } | null;
        instrument: { name: string; purpose: string } | null;
      }[];
      const scale = rows.filter(
        (r) => r.instrument?.purpose === 'assessment' && typeof r.scores?.total === 'number',
      );
      const first = scale[0];
      setChart(
        first
          ? {
              name: first.instrument?.name ?? 'Ölçek',
              points: scale
                .filter((r) => r.instrument_id === first.instrument_id)
                .slice(0, 6)
                .reverse()
                .map((r) => ({ at: r.submitted_at, total: r.scores?.total as number })),
            }
          : null,
      );
      const last = [...list].reverse().find((a) => a.status === 'completed');
      const since = last ? new Date(last.starts_at) : new Date(now - 30 * 86_400_000);
      setActs(await loadActivity({ workspaceId: staffWs, clientId: id, since, limit: 30 }));
    } finally {
      setRefreshing(false);
    }
  }, [me, staffWs, id]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const btn = { flex: 1, borderRadius: 13, padding: 11, alignItems: 'center' as const };
  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={{
        padding: 16,
        paddingTop: insets.top + 12,
        gap: 11,
        paddingBottom: 32,
      }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load()} />}
    >
      <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={12}>
        <Text style={{ color: G, fontSize: 16 }}>‹ Geri</Text>
      </Pressable>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Avatar name={name || '?'} size={54} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: t.text, fontSize: 25, fontWeight: '800' }}>{name}</Text>
          <Text style={{ color: t.muted, fontSize: 14 }}>
            {program ?? 'Programa kayıtlı değil'}
          </Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 9 }}>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/randevu-ver', params: { client: id } })}
          style={[btn, { backgroundColor: G }]}
        >
          <Text style={{ color: '#fff', fontWeight: '700', fontSize: 15 }}>Randevu ver</Text>
        </Pressable>
        {messagesOn && staffWs && (
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.push({ pathname: '/mesaj/[id]', params: { id, ws: staffWs, ad: name } })
            }
            style={[btn, { backgroundColor: t.surface, borderWidth: 1.5, borderColor: G }]}
          >
            <Text style={{ color: G, fontWeight: '700', fontSize: 15 }}>Mesaj yaz</Text>
          </Pressable>
        )}
      </View>

      <Text style={{ color: t.text, fontSize: 16, fontWeight: '700', marginTop: 4 }}>
        Son görüşmeden beri gelenler
      </Text>
      <List t={t} empty="Paylaşılmış yeni bir şey yok.">
        {acts.map((x) => {
          const mood = x.kind === 'mood';
          const emoji = mood
            ? x.title.split(' ')[0]
            : x.kind === 'assessment'
              ? '▥'
              : x.kind === 'alert'
                ? '!'
                : '✎';
          return (
            <Row
              key={x.key}
              t={t}
              name={mood ? x.title.split(' ').slice(1).join(' ') || 'Duygu notu' : x.title}
              detail={`${agoText(x.at)} · ${mood ? (x.detail ? x.detail : 'paylaşılan not') : x.kind === 'assessment' ? 'ölçek, öncekiyle karşılaştır' : x.kind === 'alert' ? 'uyarı' : 'ödev'}`}
              icon={<Icon glyph={emoji ?? '•'} emoji={mood} alert={x.kind === 'alert'} />}
              onPress={(() => {
                const rid = x.responseId;
                return rid
                  ? () => router.push({ pathname: '/yanit/[id]', params: { id: rid } })
                  : undefined;
              })()}
              right={
                x.responseId ? <Text style={{ color: t.muted, fontSize: 18 }}>›</Text> : undefined
              }
            />
          );
        })}
      </List>

      {chart && chart.points.length > 0 && (
        <ScoreChart t={t} name={chart.name} points={chart.points} />
      )}

      <View style={{ backgroundColor: G, borderRadius: 15, padding: 14 }}>
        <Text style={{ color: '#dbe9e1', fontSize: 14 }}>Sıradaki görüşme</Text>
        <Text style={{ color: '#fff', fontSize: 18, fontWeight: '700' }}>
          {next ? `${fmtWhen(next.starts_at)} · ${next.duration_min} dk` : 'Planlı görüşme yok'}
        </Text>
      </View>
    </ScrollView>
  );
}

function Icon({ glyph, emoji, alert }: { glyph: string; emoji: boolean; alert: boolean }) {
  return (
    <View
      style={{
        width: 40,
        height: 40,
        borderRadius: 12,
        backgroundColor: alert ? '#fde8e6' : '#ebf2ee',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ fontSize: emoji ? 22 : 18, color: alert ? '#a3201a' : G, fontWeight: '700' }}>
        {glyph}
      </Text>
    </View>
  );
}

/** Basit puan grafiği (ek kütüphane yok): noktalar ve değerler. */
function ScoreChart({ t, name, points }: { t: Theme; name: string; points: Point[] }) {
  const max = Math.max(...points.map((p) => p.total), 1);
  const min = Math.min(...points.map((p) => p.total), 0);
  const first = points[0]?.total;
  const last = points[points.length - 1]?.total;
  return (
    <View
      style={{
        backgroundColor: t.surface,
        borderColor: t.line,
        borderWidth: 1,
        borderRadius: 15,
        padding: 14,
        gap: 8,
      }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ color: t.text, fontWeight: '700', fontSize: 16, flex: 1 }}>{name}</Text>
        {points.length > 1 && <Tag label={`${first} → ${last}`} />}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 96, gap: 6 }}>
        {points.map((p) => {
          const h = 14 + ((p.total - min) / (max - min || 1)) * 70;
          return (
            <View
              key={p.at}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 3 }}
            >
              <Text style={{ color: t.text, fontSize: 12, fontWeight: '700' }}>{p.total}</Text>
              <View style={{ width: 14, height: h, borderRadius: 7, backgroundColor: G }} />
            </View>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {points.map((p) => (
          <Text key={p.at} style={{ flex: 1, textAlign: 'center', color: t.muted, fontSize: 11 }}>
            {new Date(p.at).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })}
          </Text>
        ))}
      </View>
    </View>
  );
}
