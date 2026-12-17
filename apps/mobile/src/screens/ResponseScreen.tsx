import {
  compareAnswers,
  diffText,
  type InstrumentDefinition,
  isMeanScale,
  type Scores,
  scoreSummary,
} from '@imustro/shared';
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
  const def = cur?.version?.definition;
  const lines = cur && def ? scoreSummary(def, cur.scores, prev ? prev.scores : null) : [];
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
          {prev && ` · önceki doldurma ${fmtDay(prev.submitted_at)}`}
        </Text>
      )}
      {def &&
        lines.map((l) => {
          const d = diffText(l);
          const main = l.code === 'total';
          return (
            <Card key={l.code} t={t} highlight={main}>
              <Text style={{ color: t.muted, fontSize: 12 }}>
                {isMeanScale(def, l.code) ? `${l.name} (ortalama)` : l.name}
              </Text>
              <View style={[ui.row, { alignItems: 'baseline', gap: 8 }]}>
                <Text style={{ color: t.text, fontSize: main ? 30 : 22, fontWeight: '800' }}>
                  {l.value ?? '—'}
                  <Text style={{ color: t.muted, fontSize: 14, fontWeight: '400' }}>
                    {' '}
                    / {l.max}
                  </Text>
                </Text>
                {l.band && <Text style={{ color: t.accent, fontWeight: '700' }}>{l.band}</Text>}
              </View>
              {l.min !== 0 && (
                <Text style={{ color: t.muted, fontSize: 12 }}>
                  {l.min}–{l.max} arası
                </Text>
              )}
              {d && <Text style={{ color: t.muted, fontSize: 12 }}>{d}</Text>}
            </Card>
          );
        })}
      {cur && !prev && (
        <Text style={{ color: t.muted }}>Karşılaştırılacak önceki bir doldurma yok.</Text>
      )}
      {rows.map((r) => (
        <Card key={r.id} t={t} highlight={r.changed}>
          <Text style={{ color: t.text }}>{r.text}</Text>
          <View style={[ui.row, { alignItems: 'flex-start' }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.muted, fontSize: 11 }}>Bu doldurma</Text>
              <Text style={{ color: t.text, fontWeight: '700' }}>
                {r.now}
                {r.nowPoints !== null && ` · ${r.nowPoints} puan`}
                {r.reverse && ' (ters madde)'}
              </Text>
            </View>
            {prev && (
              <View style={{ flex: 1 }}>
                <Text style={{ color: t.muted, fontSize: 11 }}>Önceki</Text>
                <Text style={{ color: t.muted }}>
                  {r.before ?? '—'}
                  {typeof r.beforePoints === 'number' && ` · ${r.beforePoints} puan`}
                </Text>
              </View>
            )}
          </View>
        </Card>
      ))}
    </ScrollView>
  );
}
