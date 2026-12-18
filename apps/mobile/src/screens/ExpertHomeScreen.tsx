import { router, useFocusEffect } from 'expo-router';
import { isValidElement, useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar, G, Tag } from '../components/Agenda';
import { JoinButton } from '../components/CallCard';
import { PrevNote } from '../components/PrevNote';
import { IntakeSheet, RequestCard } from '../components/Requests';
import { type ActivityItem, loadActivity, loadOverdue } from '../lib/activity';
import { type Appt, agoText, fmtTime, loadAppointments, untilText } from '../lib/appointments';
import { type ApptRequest, loadOpenRequests } from '../lib/booking';
import { callSoon } from '../lib/call';
import { useMode } from '../lib/mode';
import { type Theme, useTheme } from '../theme';

interface Todo {
  key: string;
  name: string;
  detail: string;
  tag: string;
  kind: 'alert' | 'warn';
  go: () => void;
}

/** Uzman "Bugün" (onaylı tasarım): sıradaki görüşme, ilgilenmen gerekenler, yeni gelenler. */
export function ExpertHomeScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { me, name, staffWs, refreshUnread } = useMode();
  const [todayCount, setTodayCount] = useState(0);
  const [next, setNext] = useState<Appt | null>(null);
  const [nextActs, setNextActs] = useState<ActivityItem[]>([]);
  const [todos, setTodos] = useState<Todo[]>([]);
  const [fresh, setFresh] = useState<ActivityItem[]>([]);
  const [requests, setRequests] = useState<ApptRequest[]>([]);
  const [intakeFor, setIntakeFor] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!me || !staffWs) return;
    setRefreshing(true);
    try {
      const now = new Date();
      const d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const d1 = new Date(d0.getTime() + 86_400_000);
      const [appts, acts, late, reqs] = await Promise.all([
        loadAppointments({
          as: 'expert',
          me,
          from: new Date(now.getTime() - 14 * 86_400_000),
          to: new Date(now.getTime() + 30 * 86_400_000),
          limit: 300,
        }),
        loadActivity({
          workspaceId: staffWs,
          since: new Date(now.getTime() - 7 * 86_400_000),
          limit: 30,
        }),
        loadOverdue(staffWs),
        loadOpenRequests('expert', me),
      ]);
      setRequests(reqs.filter((r) => r.workspace_id === staffWs));
      const live = appts.filter((a) => a.status !== 'cancelled');
      setTodayCount(
        live.filter((a) => new Date(a.starts_at) >= d0 && new Date(a.starts_at) < d1).length,
      );
      const nx =
        live.find(
          (a) =>
            a.status === 'scheduled' &&
            new Date(a.starts_at).getTime() + a.duration_min * 60_000 > now.getTime(),
        ) ?? null;
      setNext(nx);
      if (nx) {
        const last = [...appts]
          .reverse()
          .find((a) => a.client_id === nx.client_id && a.status === 'completed');
        const since = last ? new Date(last.starts_at) : new Date(now.getTime() - 30 * 86_400_000);
        setNextActs(
          await loadActivity({ workspaceId: staffWs, clientId: nx.client_id, since, limit: 50 }),
        );
      } else setNextActs([]);
      const unclosed = live.filter(
        (a) =>
          a.status === 'scheduled' &&
          new Date(a.starts_at).getTime() + a.duration_min * 60_000 < now.getTime(),
      );
      setTodos([
        ...acts
          .filter((x) => x.kind === 'alert')
          .map((x) => ({
            key: x.key,
            name: x.clientName,
            detail: x.title,
            tag: 'Uyarı',
            kind: 'alert' as const,
            go: () => {
              const rid = x.responseId;
              router.push(
                rid
                  ? { pathname: '/yanit/[id]', params: { id: rid } }
                  : { pathname: '/danisan/[id]', params: { id: x.clientId } },
              );
            },
          })),
        ...late.map((x) => ({
          key: `g${x.assignmentId}`,
          name: x.clientName,
          detail: `${x.instrumentName} ${x.daysLate} gündür doldurulmadı`,
          tag: 'Gecikti',
          kind: 'warn' as const,
          go: () => router.push({ pathname: '/danisan/[id]', params: { id: x.clientId } }),
        })),
        ...unclosed.map((a) => ({
          key: a.id,
          name: a.client?.display_name || 'Danışan',
          detail: `${new Date(a.starts_at).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })} ${fmtTime(a.starts_at)} görüşmesi kapatılmadı`,
          tag: 'Kapat',
          kind: 'warn' as const,
          go: () => router.push('/randevu'),
        })),
      ]);
      setFresh(acts.filter((x) => x.kind !== 'alert').slice(0, 8));
      setError(null);
      refreshUnread();
    } catch {
      setError('Yüklenemedi. Aşağı çekerek yeniden dene.');
    } finally {
      setRefreshing(false);
    }
  }, [me, staffWs, refreshUnread]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const count = (k: ActivityItem['kind']) => nextActs.filter((x) => x.kind === k).length;
  const nextTags = [
    count('assessment') && `${count('assessment')} ölçek`,
    count('exercise') && `${count('exercise')} ödev`,
    count('mood') &&
      `${nextActs.find((x) => x.kind === 'mood')?.title.split(' ')[0] ?? ''} ${count('mood')} not`,
  ].filter(Boolean) as string[];

  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[st.page, { paddingTop: insets.top + 18 }]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load()} />}
    >
      <View style={[st.row, { alignItems: 'flex-start' }]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: t.muted, fontSize: 14 }}>
            {new Date().toLocaleDateString('tr-TR', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            })}
          </Text>
          <Text
            style={[st.h1, { color: t.text }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
          >
            {name ? `Merhaba ${name}` : 'Merhaba'}
          </Text>
        </View>
        <View style={{ paddingTop: 2 }}>
          <Tag small label={todayCount ? `Bugün ${todayCount} görüşme` : 'Görüşme yok'} />
        </View>
      </View>
      {error && <Text style={{ color: t.error }}>{error}</Text>}

      {next ? (
        <View style={[st.card, { backgroundColor: G, borderWidth: 0 }]}>
          <View style={st.row}>
            <Text style={{ color: '#dbe9e1', fontSize: 14, flex: 1 }}>
              Sıradaki · {untilText(next.starts_at)}
            </Text>
            <Text style={{ color: '#dbe9e1', fontSize: 14 }}>{next.duration_min} dk</Text>
          </View>
          <Text style={{ color: '#fff', fontSize: 21, fontWeight: '700', marginTop: 2 }}>
            {fmtTime(next.starts_at)} · {next.client?.display_name || 'Danışan'}
          </Text>
          {nextTags.length > 0 && (
            <View style={[st.row, { gap: 6, marginTop: 9, flexWrap: 'wrap' }]}>
              {nextTags.map((x) => (
                <Tag key={x} label={x} kind="onDark" />
              ))}
            </View>
          )}
          <PrevNote clientId={next.client_id} before={next.starts_at} inCall={callSoon(next)} />
          <JoinButton appt={next} showDesktop={false} />
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.push({ pathname: '/danisan/[id]', params: { id: next.client_id } })
            }
            style={callSoon(next) ? st.ghostBtn : st.whiteBtn}
          >
            <Text style={{ color: callSoon(next) ? '#fff' : G, fontWeight: '700', fontSize: 16 }}>
              Görüşmeden önce göz at
            </Text>
          </Pressable>
        </View>
      ) : (
        <View style={[st.card, { backgroundColor: t.surface, borderColor: t.line }]}>
          <Text style={{ color: t.muted }}>Planlanmış görüşmen yok.</Text>
          <Pressable accessibilityRole="button" onPress={() => router.push('/randevu-ver')}>
            <Text style={{ color: G, fontWeight: '700', marginTop: 4 }}>+ Randevu ver</Text>
          </Pressable>
        </View>
      )}

      {requests.length > 0 && (
        <>
          <Text style={[st.h2, { color: t.text }]}>Bekleyen randevu istekleri</Text>
          {requests.map((r) => (
            <RequestCard
              key={r.id}
              r={r}
              as="expert"
              t={t}
              onChanged={() => void load()}
              onAccepted={setIntakeFor}
            />
          ))}
        </>
      )}

      <Text style={[st.h2, { color: t.text }]}>İlgilenmen gerekenler</Text>
      <List t={t} empty="Şu an bekleyen bir şey yok.">
        {todos.map((x) => (
          <Row
            key={x.key}
            t={t}
            name={x.name}
            detail={x.detail}
            onPress={x.go}
            right={<Tag label={x.tag} kind={x.kind} />}
          />
        ))}
      </List>

      <Text style={[st.h2, { color: t.text }]}>Yeni gelenler</Text>
      <List t={t} empty="Son 7 günde paylaşılan yeni bir şey yok.">
        {fresh.map((x) => (
          <Row
            key={x.key}
            t={t}
            name={x.clientName}
            detail={`${x.kind === 'mood' ? `Duygu notu ${x.title.split(' ')[0]}` : x.title} · ${agoText(x.at)}`}
            onPress={() =>
              router.push(
                x.responseId
                  ? { pathname: '/yanit/[id]', params: { id: x.responseId } }
                  : { pathname: '/danisan/[id]', params: { id: x.clientId } },
              )
            }
            right={<Text style={{ color: t.muted, fontSize: 18 }}>›</Text>}
          />
        ))}
      </List>
      <IntakeSheet appointmentId={intakeFor} t={t} onDone={() => setIntakeFor(null)} />
    </ScrollView>
  );
}

export function List({
  t,
  empty,
  children,
}: {
  t: Theme;
  empty: string;
  children: React.ReactNode[];
}) {
  return (
    <View
      style={[
        st.card,
        { backgroundColor: t.surface, borderColor: t.line, paddingVertical: 2, overflow: 'hidden' },
      ]}
    >
      {children.length ? (
        // Ayırıcı çizgi satırların ARASINDA; son satırın altında çizgi yok.
        children.map((c, i) => (
          <View
            key={isValidElement(c) && c.key != null ? c.key : `row-${String(i)}`}
            style={i > 0 ? { borderTopWidth: 1, borderColor: t.line } : undefined}
          >
            {c}
          </View>
        ))
      ) : (
        <Text style={{ color: t.muted, paddingVertical: 10 }}>{empty}</Text>
      )}
    </View>
  );
}

export function Row({
  t,
  name,
  detail,
  right,
  onPress,
  icon,
}: {
  t: Theme;
  name: string;
  detail: string;
  right?: React.ReactNode;
  onPress?: () => void;
  icon?: React.ReactNode;
}) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={st.item}>
      {icon ?? <Avatar name={name} />}
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.text, fontWeight: '700', fontSize: 15.5 }}>{name}</Text>
        <Text style={{ color: t.muted, fontSize: 14 }} numberOfLines={2}>
          {detail}
        </Text>
      </View>
      {right}
    </Pressable>
  );
}

const st = StyleSheet.create({
  page: { paddingHorizontal: 16, paddingBottom: 32, gap: 11 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  h1: { fontSize: 25, fontWeight: '800', lineHeight: 30 },
  h2: { fontSize: 16, fontWeight: '700', marginTop: 4 },
  card: { borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, paddingVertical: 13 },
  whiteBtn: {
    backgroundColor: '#fff',
    borderRadius: 13,
    padding: 10,
    alignItems: 'center',
    marginTop: 11,
  },
  ghostBtn: {
    borderColor: '#ffffff80',
    borderWidth: 1,
    borderRadius: 13,
    padding: 10,
    alignItems: 'center',
    marginTop: 8,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 10,
  },
});
