import { formSections, type InstrumentItem, type Reminder, reminderText } from '@imustro/shared';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { resetReminderThrottle } from '../lib/clientData';
import {
  type AnswerMap,
  type AssignmentRow,
  entrySummary,
  fmtDueDay,
  isCheckbox,
  isTaskDue,
  localDay,
  missingRequired,
  relativeDay,
  showsChips,
  type Task,
  toPayload,
  toTasks,
} from '../lib/forms';
import { chunkedSecureStorage } from '../lib/secureStorage';
import { supabase } from '../lib/supabase';
import { type Theme, useTheme } from '../theme';
import { ReminderEditor } from './ReminderEditor';

export const TASK_SELECT =
  'id, reminder, share_with_expert, schedule, next_due, done_count, appointment_id, instrument_version:instrument_versions(id, definition, instrument:instruments!instrument_versions_instrument_id_fkey(id, name, purpose, expert_only))';

interface Entry {
  id: string;
  submitted_at: string;
  answers: Record<string, unknown>;
}

/**
 * Atanan egzersiz formunu ya da ölçeği doldurma ekranı. Kayıt sunucuda
 * doğrulanır ve danışanın hesabına eklenir; ölçek puanı yalnız uzman izin
 * verdiyse gösterilir. Egzersizlerde önceki kayıtlar ve hatırlatma altta.
 */
export function FormScreen({ assignmentId }: { assignmentId: string }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [task, setTask] = useState<Task | null>(null);
  const [answers, setAnswers] = useState<AnswerMap>({});
  const [entries, setEntries] = useState<Entry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [editingReminder, setEditingReminder] = useState(false);
  // Bölümlü formda sayfa; taslak yalnız bu telefonda (şifreli depoda) durur, uzman görmez.
  const [page, setPage] = useState(0);
  const draftKey = `draft.${assignmentId}`;
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const saveDraft = useCallback(() => {
    const a = answersRef.current;
    if (Object.keys(a).length) void chunkedSecureStorage.setItem(draftKey, JSON.stringify(a));
  }, [draftKey]);
  // Ekrandan çıkarken taslağı sakla (her tuşta değil).
  useEffect(() => {
    return saveDraft;
  }, [saveDraft]);

  const loadEntries = useCallback(async (instrumentId: string) => {
    const { data } = await supabase.rpc('my_exercise_entries', { p_instrument_id: instrumentId });
    setEntries(((data ?? []) as Entry[]).slice(0, 20));
  }, []);

  useEffect(() => {
    void (async () => {
      const { data, error: e } = await supabase
        .from('assignments')
        .select(TASK_SELECT)
        .eq('id', assignmentId)
        .maybeSingle();
      const tk = data ? toTasks([data as unknown as AssignmentRow])[0] : undefined;
      if (e || !tk) return setError('Bu form artık açık değil.');
      if (!isTaskDue(tk, localDay(new Date())))
        return setError(
          `Bu ölçeğin sırası ${fmtDueDay(tk.nextDue as string)} tarihinde gelecek. O gün sana hatırlatacağız.`,
        );
      setTask(tk);
      const draft = await chunkedSecureStorage.getItem(`draft.${assignmentId}`).catch(() => null);
      if (draft) {
        try {
          setAnswers(JSON.parse(draft) as AnswerMap);
        } catch {
          /* bozuk taslak yok sayılır */
        }
      }
      if (tk.purpose === 'exercise') await loadEntries(tk.instrumentId);
    })();
  }, [assignmentId, loadEntries]);

  if (error)
    return (
      <View style={[styles.center, { backgroundColor: t.bg }]}>
        <Text style={{ color: t.text }}>{error}</Text>
        <Pressable onPress={() => router.back()} accessibilityRole="button">
          <Text style={[styles.link, { color: t.accent }]}>Geri dön</Text>
        </Pressable>
      </View>
    );
  if (!task)
    return (
      <View style={[styles.center, { backgroundColor: t.bg }]}>
        <ActivityIndicator />
      </View>
    );

  const def = task.definition;
  const isExercise = task.purpose === 'exercise';
  const sections = formSections(def.items);
  const paged = sections.length > 1;
  const sec = sections[Math.min(page, sections.length - 1)] ?? { title: null, items: def.items };
  const last = !paged || page >= sections.length - 1;
  const shownItems = paged ? sec.items : def.items;

  function next() {
    const ids = new Set(sec.items.map((i) => i.id));
    const m = missingRequired(def, answers).filter((id) => ids.has(id));
    setMissing(m);
    if (m.length) return;
    saveDraft();
    setPage(page + 1);
  }
  const set = (id: string, a: AnswerMap[string]) => {
    setAnswers({ ...answers, [id]: a });
    if (missing.includes(id)) setMissing(missing.filter((m) => m !== id));
  };

  async function submit() {
    if (!task) return;
    const m = missingRequired(def, answers);
    setMissing(m);
    if (m.length) return setError(null);
    setBusy(true);
    const { data, error: e } = await supabase.rpc('submit_assessment', {
      p_instrument_version_id: task.versionId,
      p_answers: toPayload(def, answers),
      p_assignment_id: task.assignmentId,
    });
    setBusy(false);
    if (e)
      return setError(
        e.message?.includes('sırası')
          ? e.message
          : 'Kaydedilemedi. Bağlantını kontrol edip yeniden dene.',
      );
    const r = data as { scoresVisible?: boolean; scores?: { total?: number | null } } | null;
    setAnswers({});
    answersRef.current = {};
    setPage(0);
    void chunkedSecureStorage.removeItem(draftKey);
    // Sonraki ölçüm günü değişti: ana ekrana dönünce hatırlatmalar yeniden kurulsun.
    resetReminderThrottle();
    if (task.appointmentId) {
      setDone('Teşekkürler, yanıtların uzmanına iletildi.');
      setTimeout(() => router.back(), 1200);
      return;
    }
    setDone(
      isExercise
        ? 'Kaydedildi. İstediğin zaman yeniden doldurabilirsin.'
        : r?.scoresVisible && r.scores?.total != null
          ? `Teşekkürler. Toplam puanın: ${r.scores.total}`
          : 'Teşekkürler, yanıtların uzmanına iletildi.',
    );
    if (isExercise) await loadEntries(task.instrumentId);
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: t.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.body,
          { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 32 },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={12}>
          <Text style={[styles.link, { color: t.accent }]}>‹ Geri</Text>
        </Pressable>
        <Text style={[styles.kicker, { color: t.muted }]}>
          {isExercise ? 'Egzersiz' : 'Kısa test'}
        </Text>
        <Text style={[styles.title, { color: t.text }]}>{task.name}</Text>
        {!!def.instructions?.trim() && (
          <Text style={[styles.instructions, { color: t.text }]}>{def.instructions}</Text>
        )}

        {done && (
          <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.accent }]}>
            <Text style={{ color: t.text }}>{done}</Text>
          </View>
        )}

        {paged && (
          <View style={{ gap: 6 }}>
            <Text style={[styles.small, { color: t.muted }]}>
              Bölüm {page + 1} / {sections.length}
            </Text>
            <View style={[styles.bar, { backgroundColor: t.line }]}>
              <View
                style={[
                  styles.barFill,
                  { backgroundColor: t.accent, width: `${((page + 1) / sections.length) * 100}%` },
                ]}
              />
            </View>
            {sec.title && <Text style={[styles.sectionTitle, { color: t.text }]}>{sec.title}</Text>}
          </View>
        )}

        {shownItems.map((item) => (
          <Field
            key={item.id}
            item={item}
            value={answers[item.id]}
            missing={missing.includes(item.id)}
            onChange={(a) => {
              setDone(null);
              set(item.id, a);
            }}
            t={t}
          />
        ))}

        {missing.length > 0 && (
          <Text style={{ color: t.error }}>İşaretli alanları doldurman gerekiyor.</Text>
        )}
        {error && <Text style={{ color: t.error }}>{error}</Text>}
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => (last ? void submit() : next())}
          style={[styles.primary, { backgroundColor: t.accent, opacity: busy ? 0.6 : 1 }]}
        >
          <Text style={styles.primaryText}>
            {busy ? 'Kaydediliyor…' : last ? (paged ? 'Gönder' : 'Kaydet') : 'Devam'}
          </Text>
        </Pressable>
        {paged && page > 0 && (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              saveDraft();
              setPage(page - 1);
            }}
            style={[styles.primary, styles.secondary, { borderColor: t.line }]}
          >
            <Text style={[styles.primaryText, { color: t.accent }]}>Önceki bölüm</Text>
          </Pressable>
        )}
        {paged && !last && (
          <Text style={[styles.small, { color: t.muted, textAlign: 'center' }]}>
            Yarıda bırakıp sonra kaldığın yerden devam edebilirsin.
          </Text>
        )}
        <Text style={[styles.small, { color: t.muted }]}>
          {task.expertOnly
            ? 'Yanıtların yalnız uzmanına gider.'
            : isExercise
              ? task.shared
                ? 'Hesabına kaydedilir ve uzmanınla paylaşılır.'
                : 'Hesabına kaydedilir; uzmanın yalnız doldurduğunu görür.'
              : 'Yanıtların uzmanına iletilir.'}
        </Text>

        {isExercise && task.reminder && (
          <ReminderRow
            reminder={task.reminder}
            editing={editingReminder}
            onEdit={() => setEditingReminder(true)}
            onSaved={(r) => {
              setTask({ ...task, reminder: r });
              setEditingReminder(false);
            }}
            assignmentId={task.assignmentId}
            t={t}
          />
        )}

        {isExercise && entries.length > 0 && (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: t.text }]}>Önceki kayıtlarım</Text>
            {entries.map((e) => (
              <View
                key={e.id}
                style={[styles.card, { backgroundColor: t.surface, borderColor: t.line }]}
              >
                <Text style={[styles.small, { color: t.muted }]}>
                  {relativeDay(e.submitted_at)}
                </Text>
                <Text style={{ color: t.text }} numberOfLines={2}>
                  {entrySummary(def, e.answers)}
                </Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function ReminderRow({
  reminder,
  editing,
  onEdit,
  onSaved,
  assignmentId,
  t,
}: {
  reminder: Reminder;
  editing: boolean;
  onEdit: () => void;
  onSaved: (r: Reminder) => void;
  assignmentId: string;
  t: Theme;
}) {
  const canChange = reminder.clientCanChange !== false;
  return (
    <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.line }]}>
      <Text style={[styles.small, { color: t.muted }]}>Hatırlatma</Text>
      {editing ? (
        <ReminderEditor assignmentId={assignmentId} reminder={reminder} onSaved={onSaved} />
      ) : (
        <>
          <Text style={{ color: t.text }}>
            {reminderText(reminder).replace(
              'danışan istediği zaman doldurur',
              'istediğin zaman doldurabilirsin',
            )}
          </Text>
          {canChange && (
            <Pressable onPress={onEdit} accessibilityRole="button" hitSlop={8}>
              <Text style={[styles.link, { color: t.accent }]}>Değiştir</Text>
            </Pressable>
          )}
        </>
      )}
    </View>
  );
}

function Field({
  item,
  value,
  missing,
  onChange,
  t,
}: {
  item: InstrumentItem;
  value: AnswerMap[string];
  missing: boolean;
  onChange: (a: AnswerMap[string]) => void;
  t: Theme;
}) {
  const border = missing ? t.error : t.line;
  if (isCheckbox(item)) {
    const on = value === 1;
    return (
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: on }}
        onPress={() => onChange(on ? 0 : 1)}
        style={[styles.card, styles.checkRow, { backgroundColor: t.surface, borderColor: border }]}
      >
        <View
          style={[
            styles.box,
            {
              borderColor: on ? t.accent : t.muted,
              backgroundColor: on ? t.accent : 'transparent',
            },
          ]}
        >
          {on && <Text style={styles.tick}>✓</Text>}
        </View>
        <Text style={[styles.label, { color: t.text, flex: 1 }]}>{item.text}</Text>
      </Pressable>
    );
  }
  return (
    <View style={[styles.card, { backgroundColor: t.surface, borderColor: border }]}>
      <Text style={[styles.label, { color: t.text }]}>
        {item.text}
        {item.required === false && <Text style={{ color: t.muted }}> (isteğe bağlı)</Text>}
      </Text>
      {item.type === 'text' && (
        <TextInput
          value={typeof value === 'string' ? value : ''}
          onChangeText={onChange}
          multiline={!!item.multiline}
          maxLength={4000}
          placeholder={item.multiline ? 'Aklından geçenleri yaz…' : ''}
          placeholderTextColor={t.muted}
          style={[
            styles.input,
            { color: t.text, borderColor: t.line },
            item.multiline && styles.tall,
          ]}
        />
      )}
      {item.type === 'number' &&
        (showsChips(item) ? (
          <View style={styles.chips}>
            {Array.from({ length: item.max - item.min + 1 }, (_, k) => item.min + k).map((n) => {
              const on = value === n;
              return (
                <Pressable
                  key={n}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  onPress={() => onChange(n)}
                  style={[
                    styles.chip,
                    {
                      borderColor: on ? t.accent : t.line,
                      backgroundColor: on ? t.accent : 'transparent',
                    },
                  ]}
                >
                  <Text style={{ color: on ? '#fff' : t.text, fontWeight: '600' }}>{n}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <TextInput
            keyboardType="numeric"
            value={typeof value === 'number' ? String(value) : ''}
            onChangeText={(s) => {
              const n = Number(s.replace(',', '.'));
              onChange(s.trim() === '' || Number.isNaN(n) ? undefined : n);
            }}
            placeholder={`${item.min}–${item.max}`}
            placeholderTextColor={t.muted}
            style={[styles.input, { color: t.text, borderColor: t.line }]}
          />
        ))}
      {(item.type === 'single_choice' || item.type === 'multi_choice') &&
        item.options.map((o) => {
          const multi = item.type === 'multi_choice';
          const list = Array.isArray(value) ? value : [];
          const on = multi ? list.includes(o.value) : value === o.value;
          return (
            <Pressable
              key={`${o.value}-${o.label}`}
              accessibilityRole={multi ? 'checkbox' : 'radio'}
              accessibilityState={multi ? { checked: on } : { selected: on }}
              onPress={() =>
                onChange(
                  multi ? (on ? list.filter((x) => x !== o.value) : [...list, o.value]) : o.value,
                )
              }
              style={[styles.option, { borderColor: on ? t.accent : t.line }]}
            >
              <Text style={{ color: t.text }}>
                {multi ? (on ? '☑' : '☐') : on ? '◉' : '○'} {o.label}
              </Text>
            </Pressable>
          );
        })}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12, padding: 24 },
  body: { paddingHorizontal: 16, gap: 12 },
  link: { fontSize: 16, fontWeight: '600' },
  kicker: { fontSize: 14, marginTop: 4 },
  title: { fontSize: 24, fontWeight: '600' },
  instructions: { fontSize: 16, lineHeight: 22 },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 8 },
  label: { fontSize: 16, fontWeight: '600' },
  input: { borderWidth: 1, borderRadius: 8, padding: 10, fontSize: 16 },
  tall: { minHeight: 110, textAlignVertical: 'top' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    minWidth: 40,
    height: 40,
    borderWidth: 1,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  option: { borderWidth: 1, borderRadius: 8, padding: 12 },
  checkRow: { flexDirection: 'row', alignItems: 'center' },
  box: {
    width: 24,
    height: 24,
    borderWidth: 2,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  tick: { color: '#fff', fontWeight: '700' },
  primary: { borderRadius: 12, padding: 14, alignItems: 'center', marginTop: 4 },
  primaryText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  small: { fontSize: 13 },
  secondary: { backgroundColor: 'transparent', borderWidth: 1 },
  bar: { height: 8, borderRadius: 8, overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 8 },
  section: { gap: 8, marginTop: 8 },
  sectionTitle: { fontSize: 18, fontWeight: '600' },
});
