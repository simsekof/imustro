import { StyleSheet, Text, View } from 'react-native';
import type { WidgetSnapshot } from '../lib/home';
import type { Theme } from '../theme';

/** Widget'ın uygulama içi önizlemesi: gerçek widget'la aynı veriyi, aynı düzende çizer. */
export function WidgetPreview({ s, t }: { s: WidgetSnapshot; t: Theme }) {
  const empty = s.moods.length === 0 && s.rows.length === 0;
  return (
    <View style={[styles.box, { backgroundColor: t.bg, borderColor: t.line }]}>
      <Text style={[styles.title, { color: t.text }]}>{s.title}</Text>
      {s.moods.length > 0 && (
        <View style={styles.moods}>
          {s.moods.map((m) => (
            <Text key={m.key} style={{ fontSize: 32 }}>
              {m.emoji}
            </Text>
          ))}
        </View>
      )}
      {s.rows.map((r) => (
        <View key={r.key} style={styles.row}>
          <Text style={{ color: t.text, fontSize: 14 }}>{r.label}</Text>
          <Text style={{ color: t.accent, fontSize: 15, fontWeight: '700' }}>{r.value}</Text>
        </View>
      ))}
      {empty && (
        <Text style={{ color: t.muted }}>Widget'ta görünmesini istediğin en az bir şey seç.</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderWidth: 1,
    borderRadius: 24,
    padding: 16,
    gap: 10,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  title: { fontSize: 15, fontWeight: '700' },
  moods: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
});
