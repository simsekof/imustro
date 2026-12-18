/**
 * Danışanın haftası, görevleri ve ayarları: ana ekran ve Programım sekmesi
 * aynı yükleyicileri kullanır.
 */
import {
  type Reminder,
  resolveSetting,
  type SettingKey,
  type SettingRecord,
  type SettingValue,
  typeDefaultReminder,
} from '@imustro/shared';
import { type AssignmentRow, isTaskDue, localDay, type Task, toTasks } from './forms';
import { syncReminders } from './notifications';
import { daysLater, type OneOff, type PlanInput, planReminders } from './reminderPlan';
import { supabase } from './supabase';
import { buildWeekItems, type PageRow, type WeekItem } from './week';

export interface WeekState {
  id: string;
  title: string;
  seq: number;
  /** Açık hafta mı (değilse geçmiş hafta: yalnız okunur). */
  open: boolean;
  items: WeekItem[];
  /** Bu hafta denemesinde tamamlanan ekranlar. */
  done: Set<string>;
  past: { id: string; seq: number; title: string }[];
  openedAt: Date | null;
  unlock: { mode: 'session' | 'calendar'; everyDays?: number };
  /** Programa özel hatırlatma ayarları (program_versions.reminders). */
  progReminders: { newWeek?: boolean; inactivityDays?: number; time?: string };
  /** Programdaki uzman: egzersiz hatırlatma varsayılanı onun ayarından. */
  expertId: string | null;
  /** Bu haftadaki egzersiz kartları (programa özel hatırlatmalarıyla). */
  practices: { versionId: string; reminder: Reminder | null }[];
  /** Danışanın kliniği: uygulama içi markalama (tek uygulama, klinik adı ve rengi). */
  brand: { name: string; color: string } | null;
}

interface Brand {
  display_name: string;
  primary_color: string;
}

/**
 * Az ağ turu: hafta + sayfaları + bloklar tek gömülü sorguda; olaylar ve
 * geçmiş haftalar iki küçük sorguda (paralel). Yalnız gereken sütunlar.
 * `weekId` verilirse o hafta (geçmiş) gösterilir; yoksa açık hafta.
 */
export async function loadWeek(weekId?: string): Promise<WeekState | null> {
  let q = supabase
    .from('enrollment_weeks')
    .select(
      'id, enrollment_id, seq, state, opened_at, enrollment:enrollments(expert_id, program_version:program_versions(unlock, reminders), workspace:workspaces(workspace_branding(display_name, primary_color))), week:weeks(title, pages(id, title, position, required, hidden_by_default, day:days(position, offset_days), blocks(type, position, props)))',
    );
  q = weekId
    ? q.eq('id', weekId)
    : q.eq('state', 'open').order('seq', { ascending: false }).limit(1);
  const { data, error } = await q.maybeSingle();
  if (error) throw error;
  if (!data?.week) return null;
  const week = data.week as unknown as { title: string; pages: PageRow[] };
  const [ev, past] = await Promise.all([
    supabase
      .from('journey_events')
      .select('type, payload')
      .eq('enrollment_id', data.enrollment_id as string)
      .in('type', ['page.completed', 'page.shown', 'page.skipped']),
    supabase
      .from('enrollment_weeks')
      .select('id, seq, week:weeks(title)')
      .eq('enrollment_id', data.enrollment_id as string)
      .in('state', ['goals_met', 'repeat', 'session_done'])
      .order('seq'),
  ]);
  const ids = (type: string, ewOnly = false) =>
    new Set(
      ((ev.data ?? []) as { type: string; payload: { pageId?: string; ewId?: string } }[])
        .filter((r) => r.type === type && (!ewOnly || r.payload.ewId === data.id))
        .map((r) => String(r.payload.pageId)),
    );
  const en = data.enrollment as unknown as {
    expert_id: string | null;
    workspace: { workspace_branding: Brand | null } | null;
    program_version: { unlock: WeekState['unlock']; reminders: WeekState['progReminders'] } | null;
  } | null;
  const b = en?.workspace?.workspace_branding;
  const practices = new Map<string, Reminder | null>();
  for (const p of week.pages)
    for (const bl of p.blocks)
      if (bl.type === 'practice' && typeof bl.props.programVersionId === 'string')
        practices.set(
          bl.props.programVersionId,
          (bl.props.reminder as Reminder | undefined) ?? null,
        );
  const open = data.state === 'open';
  return {
    id: data.id as string,
    title: week.title,
    seq: data.seq as number,
    open,
    items: buildWeekItems(week.pages, ids('page.shown'), {
      openedAt: open && data.opened_at ? new Date(data.opened_at as string) : null,
      skipped: ids('page.skipped'),
    }),
    done: ids('page.completed', true),
    past: (
      (past.data ?? []) as unknown as { id: string; seq: number; week: { title: string } | null }[]
    )
      .filter((w) => w.id !== data.id)
      .map((w) => ({ id: w.id, seq: w.seq, title: w.week?.title ?? '' })),
    brand: b ? { name: b.display_name, color: b.primary_color } : null,
    openedAt: data.opened_at ? new Date(data.opened_at as string) : null,
    unlock: en?.program_version?.unlock ?? { mode: 'session' },
    progReminders: en?.program_version?.reminders ?? {},
    expertId: en?.expert_id ?? null,
    practices: [...practices].map(([versionId, reminder]) => ({ versionId, reminder })),
  };
}

/** Atanan formlar/ölçekler ve egzersizlerin son kayıt zamanı (iki küçük sorgu, paralel). */
export async function loadTasks(): Promise<{
  tasks: Task[];
  last: Record<string, string>;
  workspaceId: string | null;
  /** Atamanın uzmanı: hatırlatma varsayılanı o uzmanın ayarından. */
  expertOf: Record<string, string | null>;
}> {
  const { data: u } = await supabase.auth.getUser();
  const [a, e] = await Promise.all([
    supabase
      .from('assignments')
      .select(
        'id, workspace_id, expert_id, reminder, share_with_expert, schedule, next_due, done_count, appointment_id, instrument_version:instrument_versions(id, definition, instrument:instruments!instrument_versions_instrument_id_fkey(id, name, purpose, expert_only))',
      )
      .eq('status', 'active')
      .eq('client_id', u.user?.id ?? '')
      .not('instrument_version_id', 'is', null),
    supabase.rpc('my_exercise_entries'),
  ]);
  if (a.error) throw a.error;
  const last: Record<string, string> = {};
  for (const r of (e.data ?? []) as { assignment_id: string | null; submitted_at: string }[])
    if (r.assignment_id && !last[r.assignment_id]) last[r.assignment_id] = r.submitted_at;
  const rows = (a.data ?? []) as unknown as (AssignmentRow & { workspace_id: string })[];
  const expertOf: Record<string, string | null> = {};
  for (const r of rows as unknown as { id: string; expert_id: string | null }[])
    expertOf[r.id] = r.expert_id;
  return { tasks: toTasks(rows), last, workspaceId: rows[0]?.workspace_id ?? null, expertOf };
}

export type Get = <K extends SettingKey>(k: K) => SettingValue<K>;

/**
 * Hatırlatma, bildirim ve uygulama ayarları (genel > klinik > ilgili uzman) tek sorguda.
 * Dönen fonksiyon her uzman için ayrı okuyucu verir: danışanın birden çok uzmanı
 * varsa her atama/randevu kendi uzmanının (izinli ve kurumca kilitlenmemiş) ayarını kullanır.
 */
export async function loadSettingsFor(
  workspaceId: string | null,
): Promise<(expertId?: string | null) => Get> {
  const { data } = await supabase
    .from('settings')
    .select('key, scope, workspace_id, scope_ref, value, valid_from, valid_to')
    .or(
      'key.like.reminders.%,key.like.notifications.%,key.like.client_app.%,key.like.sessions.%,key.like.messages.%,key.like.security.%,key.eq.team.expert_locked',
    );
  const records: SettingRecord[] = (
    (data ?? []) as {
      key: string;
      scope: SettingRecord['scope'];
      workspace_id: string | null;
      scope_ref: string | null;
      value: unknown;
      valid_from: string;
      valid_to: string | null;
    }[]
  ).map((r) => ({
    key: r.key,
    scope: r.scope,
    workspaceId: r.workspace_id,
    scopeId: r.scope_ref,
    value: r.value,
    validFrom: r.valid_from,
    validTo: r.valid_to,
  }));
  const at = new Date();
  return (expertId = null) =>
    (k) =>
      resolveSetting(k, records, { at, workspaceId, expertId }).value;
}

/** Tek bağlam için okuyucu (uzman verilmezse yalnız klinik ve genel). */
export async function loadSettings(
  workspaceId: string | null,
  expertId: string | null = null,
): Promise<Get> {
  return (await loadSettingsFor(workspaceId))(expertId);
}

/**
 * Telefondaki yerel hatırlatmaları kurar (sunucu maliyeti yok):
 * formlar/ölçekler/egzersizler (programa özel > kendi ayarı > tür varsayılanı),
 * takvimle açılan yeni hafta, uzun süre girilmezse nazik hatırlatma ve
 * seanstan N gün sonra egzersiz yapılmadıysa hatırlatma.
 */
export async function refreshReminders(
  t: Awaited<ReturnType<typeof loadTasks>>,
  w: WeekState | null,
) {
  const getFor = await loadSettingsFor(t.workspaceId);
  const get = getFor(w?.expertId ?? null);
  const now = new Date();
  const anchor = w?.open ? w.openedAt : null;
  const today = localDay(now);
  const extra: OneOff[] = [];
  // Tekrarlı ölçek: sırası gelmemişse günlük hatırlatma yok, yalnız sıra günü tek hatırlatma.
  for (const k of t.tasks)
    if (!isTaskDue(k, today) && k.nextDue) {
      const [y, m, d] = k.nextDue.split('-').map(Number);
      const time =
        k.reminder && 'time' in k.reminder
          ? k.reminder.time
          : getFor(t.expertOf[k.assignmentId])('reminders.assessment_time');
      extra.push({
        at: daysLater(new Date(y ?? 2000, (m ?? 1) - 1, d ?? 1), 0, time),
        body: 'Bugün sırası gelen bir ölçeğin var. Birkaç dakikanı alır.',
        far: true,
      });
    }
  const inputs: PlanInput[] = t.tasks
    .filter((k) => isTaskDue(k, today))
    .map((k) => ({
      assignmentId: k.assignmentId,
      reminder:
        k.reminder ??
        typeDefaultReminder(
          k.purpose === 'exercise' ? 'form' : 'assessment',
          getFor(t.expertOf[k.assignmentId]),
        ),
      lastEntry: t.last[k.assignmentId] ?? null,
      anchor,
    }));
  for (const p of w?.practices ?? [])
    inputs.push({
      assignmentId: `egzersiz-${p.versionId}`,
      reminder: p.reminder ?? typeDefaultReminder('exercise', get),
      lastEntry: null,
      anchor,
    });
  if (w?.open) {
    const time = w.progReminders.time ?? get('reminders.program_time');
    const newWeek = w.progReminders.newWeek ?? get('reminders.program_new_week');
    if (newWeek && w.unlock.mode === 'calendar' && w.openedAt)
      extra.push({
        at: daysLater(w.openedAt, w.unlock.everyDays ?? 7, time),
        body: 'Yeni haftan açıldı. Hazır olduğunda bakabilirsin.',
      });
    // Uygulama her açıldığında yeniden kurulur: yalnız gerçekten uzun süre girilmezse çalar.
    extra.push({
      at: daysLater(now, w.progReminders.inactivityDays ?? get('reminders.inactivity_days'), time),
      body: 'Bir süredir uğramadın. Bu haftanın küçük adımları seni bekliyor.',
    });
    const latest = Object.values(t.last).sort().at(-1);
    if (w.openedAt && (!latest || new Date(latest) < w.openedAt))
      extra.push({
        at: daysLater(w.openedAt, get('reminders.client_nudge_day'), time),
        body: 'Bu haftanın egzersizlerine göz atmak için iyi bir gün.',
      });
  }
  await syncReminders(
    planReminders(inputs, {
      now,
      maxPerDay: get('notifications.max_per_day'),
      quiet: { start: get('notifications.quiet_start'), end: get('notifications.quiet_end') },
      extra,
    }),
  );
}

const FIVE_MIN = 5 * 60 * 1000;
let lastSync = 0;
let lastRemind = 0;

/** Takvimle açılan haftayı açar; sık sekme değişiminde sunucuyu yormamak için 5 dakikada bir. */
export async function syncWeeks(force = false): Promise<void> {
  if (!force && Date.now() - lastSync < FIVE_MIN) return;
  lastSync = Date.now();
  await supabase.rpc('sync_weeks');
}

/** Yerel hatırlatmaları en çok 5 dakikada bir yeniden kurar. */
/** Hesap değişince: bir sonraki açılışta günlük hatırlatmalar hemen yeniden kurulsun. */
export function resetReminderThrottle(): void {
  lastRemind = 0;
}

export async function maybeRefreshReminders(
  t: Awaited<ReturnType<typeof loadTasks>>,
  w: WeekState | null,
): Promise<void> {
  if (Date.now() - lastRemind < FIVE_MIN) return;
  lastRemind = Date.now();
  await refreshReminders(t, w);
}

/** Danışanın adı ve kliniği (iki küçük sorgu, paralel). */
export async function loadMe(): Promise<{ name: string; workspaceId: string | null }> {
  const { data: u } = await supabase.auth.getUser();
  const id = u.user?.id ?? '';
  const [p, m] = await Promise.all([
    supabase.from('profiles').select('display_name').eq('id', id).maybeSingle(),
    supabase
      .from('workspace_members')
      .select('workspace_id')
      .eq('user_id', id)
      .eq('role', 'client')
      .eq('status', 'active')
      .order('joined_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const name = String((p.data as { display_name?: string } | null)?.display_name ?? '').trim();
  return {
    name: name.split(/\s+/)[0] ?? '',
    workspaceId: (m.data as { workspace_id?: string } | null)?.workspace_id ?? null,
  };
}
