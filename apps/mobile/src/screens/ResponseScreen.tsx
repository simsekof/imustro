import { compareAnswers, type InstrumentDefinition, type Scores } from '@imustro/shared';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Back, Card, Title, ui } from '../components/ui';
import { fmtDay } from '../lib/appointments';
import { supabase } from '../lib/supabase';
import { useTheme } from '../theme';

interface Row {
  id: string;
  client_id: string;
  instrument_id: string;
  submitted_at: string;
  answers: Record<string, unknown>;
  scores: Scores;
  version: { definition: InstrumentDefinition } | null;
  instrument: { name: string } | null;
}
const COLS =
  'id, client_id, instrument_id, submitted_at, answers, scores, version:instrument_versions(definition), instrument:instruments(name)';

/** Uzman: bir doldurmanın yanıtları, önceki paylaşılmış doldurmayla yan yana. */
export function ResponseScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [cur, setCur] = useState<Row | null>(null);
  const [prev, setPrev] = useState<Row | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    void (async () => {
      const { data } = await supabase
        .from('assessment_responses')
        .select(COLS)
        .eq('id', id)
        .maybeSingle();
      if (!data) return setError('Yanıt bulunamadı ya da paylaşılmamış.');
      const r = data as unknown as Row;
      setCur(r);
      const p = await supabase
        .from('assessment_responses')
        .select(COLS)
        .eq('client_id', r.client_id)
        .eq('instrument_id', r.instrument_id)
        .eq('shared', true)
        .lt('submitted_at', r.submitted_at)
        .order('submitted_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      setPrev((p.data as unknown as Row | null) ?? null);
    })();
  }, [id]);

  const rows = cur?.version
    ? compareAnswers(
        cur.version.definition,
        cur.answers,
        prev?.version ? { def: prev.version.definition, answers: prev.answers } : null,
      )
    : [];
  const total = (r: Row | null) => (typeof r?.scores.total === 'number' ? r.scores.total : null);
  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[ui.page, { paddingTop: insets.top + 12 }]}
    >
      <Back t={t} label="Geri" />
      <Title t={t} text={cur?.instrument?.name ?? 'Yanıtlar'} />
      {error && <Text style={{ color: t.error }}>{error}</Text>}
      {cur && (
        <Text style={{ color: t.muted }}>
          {fmtDay(cur.submitted_at)}
          {total(cur) !== null && ` · toplam ${total(cur)}`}
          {prev && total(prev) !== null && ` (önceki ${fmtDay(prev.submitted_at)}: ${total(prev)})`}
        </Text>
      )}
      {cur && !prev && (
        <Text style={{ color: t.muted }}>Karşılaştırılacak önceki bir doldurma yok.</Text>
      )}
      {rows.map((r) => (
        <Card key={r.id} t={t} highlight={r.changed}>
          <Text style={{ color: t.text }}>{r.text}</Text>
          <View style={[ui.row, { alignItems: 'flex-start' }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.muted, fontSize: 11 }}>Bu doldurma</Text>
              <Text style={{ color: t.text, fontWeight: '700' }}>{r.now}</Text>
            </View>
            {prev && (
              <View style={{ flex: 1 }}>
                <Text style={{ color: t.muted, fontSize: 11 }}>Önceki</Text>
                <Text style={{ color: t.muted }}>{r.before ?? '—'}</Text>
              </View>
            )}
          </View>
        </Card>
      ))}
    </ScrollView>
  );
}
