import { compareAnswers, type InstrumentDefinition, type Scores } from '@imustro/shared';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Back, Card, Pill, Title, ui } from '../components/ui';
import { fmtDay } from '../lib/appointments';
import { supabase } from '../lib/supabase';
import { useTheme } from '../theme';

interface Row {
  id: string;
  instrument_id: string;
  instrument_name: string;
  submitted_at: string;
  visible: boolean;
  scores: Scores | null;
  answers: Record<string, unknown> | null;
  definition: InstrumentDefinition | null;
}

/**
 * Ölçeklerim: doldurduğu tarihler her zaman görünür. Puan ve yanıtlar yalnız
 * uzman izin verdiyse gelir (sunucu izin yoksa bu alanları hiç göndermez).
 */
export function ScalesScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    const { data } = await supabase.rpc('my_assessment_history');
    setRows((data ?? []) as Row[]);
    setRefreshing(false);
  }, []);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[ui.page, { paddingTop: insets.top + 12 }]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load()} />}
    >
      <Back t={t} label="Geri" />
      <Title t={t} text="Ölçeklerim" />
      <Text style={{ color: t.muted }}>
        Doldurduğun ölçekler. Sonuçları uzmanın seninle görüşmede değerlendirir; uzmanın açtıysa
        puanını ve yanıtlarını burada da görebilirsin.
      </Text>
      {rows && rows.length === 0 && (
        <Text style={{ color: t.muted }}>Henüz doldurduğun ölçek yok.</Text>
      )}
      {rows?.map((r, i) => {
        const prev = rows
          .slice(i + 1)
          .find(
            (p) => p.instrument_id === r.instrument_id && p.visible && p.definition && p.answers,
          );
        const detail =
          open === r.id && r.definition && r.answers
            ? compareAnswers(
                r.definition,
                r.answers,
                prev?.definition && prev.answers
                  ? { def: prev.definition, answers: prev.answers }
                  : null,
              )
            : null;
        const total = typeof r.scores?.total === 'number' ? r.scores.total : null;
        return (
          <Card
            key={r.id}
            t={t}
            {...(r.visible ? { onPress: () => setOpen(open === r.id ? null : r.id) } : {})}
          >
            <View style={[ui.row, { justifyContent: 'space-between' }]}>
              <Text style={{ color: t.text, fontWeight: '700', fontSize: 16, flex: 1 }}>
                {r.instrument_name}
              </Text>
              {r.visible && total !== null && <Pill label={`Puan ${total}`} kind="assessment" />}
            </View>
            <Text style={{ color: t.muted }}>{fmtDay(r.submitted_at)}</Text>
            {r.visible ? (
              <Text style={{ color: t.accent, fontSize: 13 }}>
                {open === r.id ? 'Yanıtları gizle' : 'Yanıtlarımı gör ›'}
              </Text>
            ) : (
              <Text style={{ color: t.muted, fontSize: 13 }}>
                Sonucu uzmanınla birlikte konuşacaksınız.
              </Text>
            )}
            {detail?.map((d) => (
              <View
                key={d.id}
                style={{ borderTopWidth: 1, borderColor: t.line, paddingTop: 6, marginTop: 6 }}
              >
                <Text style={{ color: t.text }}>{d.text}</Text>
                <Text style={{ color: t.text, fontWeight: '700' }}>{d.now}</Text>
                {d.before !== undefined && d.changed && (
                  <Text style={{ color: t.muted, fontSize: 12 }}>
                    Önceki ({prev ? fmtDay(prev.submitted_at) : ''}): {d.before}
                  </Text>
                )}
              </View>
            ))}
          </Card>
        );
      })}
    </ScrollView>
  );
}
