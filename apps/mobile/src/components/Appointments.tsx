/**
 * Randevu parçaları: kart (ertele / iptal / yapıldı), boş saat seçici ve not
 * penceresi. Danışan ve uzman aynı kartı kullanır; yetki kontrolü veritabanında.
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  type Appt,
  fmtTime,
  fmtWhen,
  groupByDay,
  loadSlots,
  STATUS_LABEL,
} from '../lib/appointments';
import { refreshApptReminders } from '../lib/apptReminders';
import { supabase } from '../lib/supabase';
import type { Theme } from '../theme';
import { Btn, Card, Chip, Pill, ui } from './ui';

const EVENT_LABEL = {
  created: 'Randevu',
  rescheduled: 'Ertelendi',
  cancelled: 'İptal',
  completed: 'Yapıldı',
  no_show: 'Gelmedi',
} as const;

export function ApptCard({
  a,
  as,
  me,
  t,
  onChanged,
  onOpenClient,
}: {
  a: Appt;
  as: 'client' | 'expert';
  me: string;
  t: Theme;
  onChanged: () => void;
  onOpenClient?: (id: string) => void;
}) {
  const [sheet, setSheet] = useState<'move' | 'cancel' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const start = new Date(a.starts_at).getTime();
  const future = start > Date.now();
  const other =
    as === 'client' ? a.expert?.display_name || 'Uzmanın' : a.client?.display_name || 'Danışan';
  const notes = a.events
    .filter((e) => e.note.trim())
    .sort((x, y) => x.created_at.localeCompare(y.created_at));

  async function close(status: 'completed' | 'no_show') {
    const { error } = await supabase.rpc('close_appointment', { p_id: a.id, p_status: status });
    if (error) setError(error.message);
    else {
      void refreshApptReminders();
      onChanged();
    }
  }

  return (
    <Card t={t} highlight={a.status === 'scheduled' && future && start - Date.now() < 86_400_000}>
      <View style={[ui.row, { justifyContent: 'space-between' }]}>
        <Text style={{ color: t.text, fontSize: 16, fontWeight: '700' }}>
          {fmtWhen(a.starts_at)}
        </Text>
        {a.status !== 'scheduled' && (
          <Pill
            label={STATUS_LABEL[a.status]}
            kind={a.status === 'cancelled' ? 'alert' : 'muted'}
          />
        )}
      </View>
      <Text
        style={{ color: t.muted }}
        onPress={as === 'expert' && onOpenClient ? () => onOpenClient(a.client_id) : undefined}
      >
        {a.duration_min} dk · {other}
        {a.mode === 'in_person' ? ` · Yüz yüze${a.room ? `, ${a.room.name}` : ''}` : ''}
        {as === 'expert' && onOpenClient ? ' ›' : ''}
      </Text>
      {notes.map((e) => (
        <Text key={e.created_at} style={{ color: t.text, fontSize: 13 }}>
          <Text style={{ fontWeight: '700' }}>
            {EVENT_LABEL[e.kind]} ·{' '}
            {e.actor_id === me
              ? 'Sen'
              : e.actor_id === a.expert_id
                ? 'Uzman'
                : e.actor_id === a.client_id
                  ? 'Danışan'
                  : 'Klinik'}
            :
          </Text>{' '}
          {e.note}
        </Text>
      ))}
      {error && <Text style={{ color: t.error }}>{error}</Text>}
      {a.status === 'scheduled' && (
        <View style={[ui.row, { marginTop: 6 }]}>
          {future && (
            <Btn
              t={t}
              kind="secondary"
              label="Ertele"
              onPress={() =>
                as === 'expert'
                  ? router.push({ pathname: '/randevu-ver', params: { move: a.id } })
                  : setSheet('move')
              }
            />
          )}
          {future && (
            <Btn t={t} kind="danger" label="İptal et" onPress={() => setSheet('cancel')} />
          )}
          {as === 'expert' && !future && (
            <>
              <Btn t={t} label="Görüşme yapıldı" onPress={() => void close('completed')} />
              <Btn t={t} kind="secondary" label="Gelmedi" onPress={() => void close('no_show')} />
            </>
          )}
        </View>
      )}
      <MoveSheet
        open={sheet === 'move'}
        a={a}
        any={as === 'expert'}
        t={t}
        onClose={(ok) => {
          setSheet(null);
          if (ok) onChanged();
        }}
      />
      <NoteSheet
        open={sheet === 'cancel'}
        title="Randevu iptal edilsin mi?"
        hint={`${fmtWhen(a.starts_at)} · ${other}. İstersen kısa bir gerekçe yaz; karşı taraf randevu kartında görür.`}
        confirm="İptal et"
        danger
        t={t}
        onClose={() => setSheet(null)}
        onConfirm={async (note) => {
          const { error } = await supabase.rpc('cancel_appointment', { p_id: a.id, p_note: note });
          if (error) return error.message;
          void refreshApptReminders();
          setSheet(null);
          onChanged();
          return null;
        }}
      />
    </Card>
  );
}

export function Sheet({
  open,
  onClose,
  t,
  children,
}: {
  open: boolean;
  onClose: () => void;
  t: Theme;
  children: React.ReactNode;
}) {
  return (
    <Modal visible={open} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' }}
      >
        <View
          style={{
            backgroundColor: t.bg,
            borderTopLeftRadius: 20,
            borderTopRightRadius: 20,
            padding: 16,
            paddingBottom: 32,
            gap: 12,
            maxHeight: '88%',
          }}
        >
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function NoteSheet({
  open,
  title,
  hint,
  confirm,
  danger,
  t,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  hint: string;
  confirm: string;
  danger?: boolean;
  t: Theme;
  onClose: () => void;
  onConfirm: (note: string) => Promise<string | null>;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet open={open} onClose={onClose} t={t}>
      <Text style={{ color: t.text, fontSize: 18, fontWeight: '800' }}>{title}</Text>
      <Text style={{ color: t.muted }}>{hint}</Text>
      <NoteInput value={note} onChange={setNote} t={t} />
      {error && <Text style={{ color: t.error }}>{error}</Text>}
      <View style={ui.row}>
        <Btn
          t={t}
          kind={danger ? 'danger' : 'primary'}
          label={confirm}
          disabled={busy}
          onPress={async () => {
            setBusy(true);
            const e = await onConfirm(note.trim());
            setBusy(false);
            setError(e);
            if (!e) setNote('');
          }}
        />
        <Btn t={t} kind="secondary" label="Vazgeç" onPress={onClose} />
      </View>
    </Sheet>
  );
}

export function NoteInput({
  value,
  onChange,
  t,
}: {
  value: string;
  onChange: (v: string) => void;
  t: Theme;
}) {
  return (
    <TextInput
      value={value}
      onChangeText={onChange}
      placeholder="Kısa not / gerekçe (isteğe bağlı, karşı taraf görür)"
      placeholderTextColor={t.muted}
      multiline
      maxLength={1000}
      style={{
        minHeight: 70,
        borderWidth: 1,
        borderColor: t.line,
        borderRadius: 12,
        padding: 10,
        color: t.text,
        backgroundColor: t.surface,
        textAlignVertical: 'top',
      }}
    />
  );
}

function MoveSheet({
  open,
  a,
  any,
  t,
  onClose,
}: {
  open: boolean;
  a: Appt;
  any: boolean;
  t: Theme;
  onClose: (ok: boolean) => void;
}) {
  const [slot, setSlot] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    if (!slot) return;
    setBusy(true);
    const { error } = await supabase.rpc('reschedule_appointment', {
      p_id: a.id,
      p_starts_at: slot,
      p_note: note.trim(),
    });
    setBusy(false);
    if (error) return setError(error.message);
    void refreshApptReminders();
    setSlot(null);
    setNote('');
    onClose(true);
  }
  return (
    <Sheet open={open} onClose={() => onClose(false)} t={t}>
      <Text style={{ color: t.text, fontSize: 18, fontWeight: '800' }}>Yeni zaman seç</Text>
      <Text style={{ color: t.muted }}>
        Şu an: {fmtWhen(a.starts_at)} · {a.duration_min} dk.{' '}
        {any ? 'Boş saatlerin gösteriliyor.' : 'Uzmanının uygun ve boş saatleri gösteriliyor.'}
      </Text>
      {open && (
        <SlotPicker
          expertId={a.expert_id}
          workspaceId={a.workspace_id}
          duration={a.duration_min}
          except={a.id}
          any={any}
          {...(any || !a.mode ? {} : { mode: a.mode, onsite: a.onsite ?? null })}
          value={slot}
          onChange={setSlot}
          t={t}
        />
      )}
      <NoteInput value={note} onChange={setNote} t={t} />
      {error && <Text style={{ color: t.error }}>{error}</Text>}
      <View style={ui.row}>
        <Btn t={t} label="Ertele" disabled={!slot || busy} onPress={() => void save()} />
        <Btn t={t} kind="secondary" label="Vazgeç" onPress={() => onClose(false)} />
      </View>
    </Sheet>
  );
}

/** Önümüzdeki günlerin (varsayılan iki hafta) boş saatleri: önce gün, sonra saat. */
export function SlotPicker({
  expertId,
  workspaceId,
  duration,
  except,
  any,
  value,
  onChange,
  t,
  days: span,
  minHours = 0,
  empty,
  mode,
  onsite,
}: {
  expertId: string;
  workspaceId: string;
  duration: number;
  except?: string;
  any: boolean;
  value: string | null;
  onChange: (iso: string | null) => void;
  t: Theme;
  /** Kaç gün ileriye bakılsın (varsayılan 14). */
  days?: number;
  /** Şu andan en az bu kadar saat sonrası gösterilir. */
  minHours?: number;
  /** Boş saat yokken gösterilecek metin. */
  empty?: string;
  /** Görüşme türü (oda gerekiyorsa yalnız boş oda olan saatler gelir). */
  mode?: 'online' | 'in_person';
  /** Ertelemede randevunun kayıtlı "uzman klinikte" değeri. */
  onsite?: boolean | null;
}) {
  const [days, setDays] = useState<ReturnType<typeof groupByDay> | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDays(null);
    onChange(null);
    loadSlots({
      expertId,
      workspaceId,
      duration,
      from: new Date(),
      any,
      ...(span ? { days: span } : {}),
      ...(except ? { except } : {}),
      ...(mode ? { mode, onsite: onsite ?? null } : {}),
    })
      .then((s) => {
        const earliest = Date.now() + minHours * 3_600_000;
        const g = groupByDay(s.filter((x) => new Date(x).getTime() >= earliest));
        setDays(g);
        setDay(g[0]?.day ?? null);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [expertId, workspaceId, duration, except, any, onChange, span, minHours, mode, onsite]);

  if (error) return <Text style={{ color: t.error }}>{error}</Text>;
  if (!days) return <ActivityIndicator />;
  if (days.length === 0)
    return (
      <Text style={{ color: t.muted }}>
        {empty ??
          (any
            ? 'Önümüzdeki iki haftada boş saat yok.'
            : 'Uzmanının önümüzdeki iki haftada boş saati görünmüyor. Mesajla yazabilirsin.')}
      </Text>
    );
  const cur = days.find((d) => d.day === day) ?? days[0];
  return (
    <View style={{ gap: 10 }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8 }}
      >
        {days.map((d) => (
          <Chip
            key={d.day}
            t={t}
            label={d.label}
            on={d.day === cur?.day}
            onPress={() => setDay(d.day)}
          />
        ))}
      </ScrollView>
      <View style={ui.row}>
        {cur?.slots.map((s) => (
          <Chip key={s} t={t} label={fmtTime(s)} on={s === value} onPress={() => onChange(s)} />
        ))}
      </View>
    </View>
  );
}
