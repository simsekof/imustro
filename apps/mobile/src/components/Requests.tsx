/**
 * Randevu istekleri (danışan ↔ uzman) ve randevudan sonra açılan
 * "Görüşme öncesi bilgi formu gönderilsin mi?" penceresi.
 */
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { fmtWhen } from '../lib/appointments';
import { refreshApptReminders } from '../lib/apptReminders';
import {
  type ApptRequest,
  expiresText,
  type IntakeItem,
  intakePrompt,
  respondRequest,
  sendIntake,
  withdrawRequest,
} from '../lib/booking';
import type { Theme } from '../theme';
import { NoteSheet, Sheet } from './Appointments';
import { Btn, Card, Pill, ui } from './ui';

/** Bekleyen tek istek; ne yapılabileceği kimin istediğine ve bakan tarafa göre değişir. */
export function RequestCard({
  r,
  as,
  t,
  onChanged,
  onAccepted,
}: {
  r: ApptRequest;
  as: 'client' | 'expert';
  t: Theme;
  onChanged: () => void;
  /** Uzman kabul edince oluşan randevu (bilgi formu penceresi için). */
  onAccepted?: (appointmentId: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [decline, setDecline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mine = r.requested_by === as;
  const other =
    as === 'client' ? r.expert?.display_name || 'Uzmanın' : r.client?.display_name || 'Danışan';

  async function run(f: () => Promise<unknown>) {
    setBusy(true);
    try {
      await f();
      setError(null);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function accept() {
    await run(async () => {
      const id = await respondRequest(r.id, true);
      void refreshApptReminders();
      if (id && as === 'expert') onAccepted?.(id);
    });
  }

  return (
    <Card t={t} highlight={!mine}>
      <View style={[ui.row, { justifyContent: 'space-between' }]}>
        <Pill
          kind={mine ? 'muted' : 'assessment'}
          label={
            mine
              ? as === 'client'
                ? 'Onay bekliyor'
                : 'Önerin, yanıt bekliyor'
              : as === 'client'
                ? 'Uzmanın yeni saat önerdi'
                : 'Randevu isteği'
          }
        />
        <Text style={{ color: t.muted, fontSize: 12 }}>{expiresText(r.expires_at)}</Text>
      </View>
      <Text style={{ color: t.text, fontSize: 16, fontWeight: '700' }}>
        {fmtWhen(r.starts_at)} · {r.duration_min} dk
      </Text>
      <Text style={{ color: t.muted }}>{other}</Text>
      {!!r.note && <Text style={{ color: t.text }}>“{r.note}”</Text>}
      {error && <Text style={{ color: t.error }}>{error}</Text>}
      <View style={ui.row}>
        {mine ? (
          <Btn
            t={t}
            kind="secondary"
            label="Geri çek"
            disabled={busy}
            onPress={() => void run(() => withdrawRequest(r.id))}
          />
        ) : (
          <>
            <Btn
              t={t}
              label={as === 'client' ? 'Kabul et' : 'Onayla'}
              disabled={busy}
              onPress={() => void accept()}
            />
            {as === 'expert' ? (
              <Btn
                t={t}
                kind="secondary"
                label="Başka saat öner"
                disabled={busy}
                onPress={() => router.push({ pathname: '/randevu-ver', params: { istek: r.id } })}
              />
            ) : (
              <Btn
                t={t}
                kind="secondary"
                label="Başka saat seç"
                disabled={busy}
                onPress={() =>
                  void run(async () => {
                    await respondRequest(r.id, false);
                    router.push({ pathname: '/randevu-al', params: { uzman: r.expert_id } });
                  })
                }
              />
            )}
            <Btn
              t={t}
              kind="danger"
              label="Reddet"
              disabled={busy}
              onPress={() => setDecline(true)}
            />
          </>
        )}
      </View>
      <NoteSheet
        open={decline}
        title="İsteği reddet"
        hint="İstersen kısa bir not yaz; karşı taraf görür."
        confirm="Reddet"
        danger
        t={t}
        onClose={() => setDecline(false)}
        onConfirm={async (note) => {
          try {
            await respondRequest(r.id, false, note);
          } catch (e) {
            return (e as Error).message;
          }
          setDecline(false);
          onChanged();
          return null;
        }}
      />
    </Card>
  );
}

/**
 * Uzman randevu verince / isteği onaylayınca: ilk randevuysa ve uzman "her seferinde sor"
 * seçtiyse listeyi gösterir; aksi halde hiç açılmaz (karar sunucuda).
 */
export function IntakeSheet({
  appointmentId,
  t,
  onDone,
}: {
  appointmentId: string | null;
  t: Theme;
  onDone: () => void;
}) {
  const [items, setItems] = useState<IntakeItem[] | null>(null);
  const [on, setOn] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    setItems(null);
    if (!appointmentId) return;
    void intakePrompt(appointmentId).then((p) => {
      if (!p?.show || p.items.length === 0) return done.current();
      setItems(p.items);
      setOn(new Set(p.items.map((i) => i.versionId)));
    });
  }, [appointmentId]);

  async function send() {
    if (!appointmentId) return;
    setBusy(true);
    try {
      await sendIntake(appointmentId, [...on]);
      done.current();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={!!appointmentId && !!items} onClose={onDone} t={t}>
      <Text style={{ color: t.text, fontSize: 18, fontWeight: '800' }}>
        Görüşme öncesi bilgi formu gönderilsin mi?
      </Text>
      <Text style={{ color: t.muted }}>
        Bu danışanla ilk görüşmen. Seçtiklerin danışanın uygulamasına düşer; yanıtları yalnız sen
        görürsün.
      </Text>
      {(items ?? []).map((i) => {
        const sel = on.has(i.versionId);
        return (
          <Pressable
            key={i.versionId}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: sel }}
            onPress={() =>
              setOn((s) => {
                const n = new Set(s);
                if (sel) n.delete(i.versionId);
                else n.add(i.versionId);
                return n;
              })
            }
            style={[
              ui.row,
              {
                borderWidth: sel ? 2 : 1,
                borderColor: sel ? t.accent : t.line,
                backgroundColor: sel ? t.accentSoft : t.surface,
                borderRadius: 12,
                padding: 12,
              },
            ]}
          >
            <Text style={{ color: t.text, fontSize: 16 }}>{sel ? '☑' : '☐'}</Text>
            <Text style={{ color: t.text, flex: 1, fontWeight: '600' }}>{i.name}</Text>
            <Text style={{ color: t.muted, fontSize: 12 }}>
              {i.purpose === 'assessment' ? 'Ölçek' : 'Form'}
            </Text>
          </Pressable>
        );
      })}
      <Text style={{ color: t.muted, fontSize: 13 }}>
        Listeyi panelde Ayarlarım › İlk görüşme öncesi bilgi formu’ndan değiştirebilirsin.
      </Text>
      {error && <Text style={{ color: t.error }}>{error}</Text>}
      <View style={ui.row}>
        <Btn
          t={t}
          label={on.size ? `${on.size} form gönder` : 'Form seç'}
          disabled={!on.size || busy}
          onPress={() => void send()}
        />
        <Btn t={t} kind="secondary" label="Şimdi değil" onPress={onDone} />
      </View>
    </Sheet>
  );
}
