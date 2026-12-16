import { moodOptions } from '@imustro/shared';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WidgetPreview } from '../components/WidgetPreview';
import { loadMe, loadSettings } from '../lib/clientData';
import {
  DEFAULT_WIDGET_PREFS,
  WIDGET_PART_LABEL,
  type WidgetPrefs,
  widgetSnapshot,
} from '../lib/home';
import { getPrefs, setPrefs } from '../lib/prefs';
import { lastAppt, lastCounts, pushWidget, widgetsAvailable } from '../lib/widget';
import { useTheme } from '../theme';

const PARTS = Object.keys(DEFAULT_WIDGET_PREFS) as (keyof WidgetPrefs)[];

const HINT: Record<keyof WidgetPrefs, string> = {
  mood: 'Dört yüz; dokununca yazma alanı açılır',
  program: 'Bugün kalan adım sayısı',
  exercises: 'Bu haftaki egzersiz sayısı',
  homework: 'Bugün bekleyen ödev sayısı',
  scales: 'Bekleyen ölçek sayısı',
  appointment: 'Yalnız gün ve saat; uzman adı görünmez',
};

/** Menü › Widget'ım: tek widget'ın içinde neyin görüneceğini danışan seçer. */
export function WidgetSettingsScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [prefs, setP] = useState<WidgetPrefs>(DEFAULT_WIDGET_PREFS);
  const [moods, setMoods] = useState<{ key: string; emoji: string }[]>([]);
  const [moodEnabled, setMoodEnabled] = useState(true);

  useEffect(() => {
    void (async () => {
      const [p, me] = await Promise.all([getPrefs(), loadMe()]);
      setP(p.widget);
      const get = await loadSettings(me.workspaceId);
      setMoods(moodOptions(get('client_app.moods')));
      setMoodEnabled(get('client_app.mood_enabled'));
    })();
  }, []);

  async function toggle(k: keyof WidgetPrefs, v: boolean) {
    const next = { ...prefs, [k]: v };
    setP(next);
    await setPrefs({ widget: next });
    void pushWidget(widgetSnapshot(next, moods, lastCounts, moodEnabled, lastAppt));
  }

  const snap = widgetSnapshot(prefs, moods, lastCounts, moodEnabled, lastAppt);
  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[
        styles.page,
        { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 },
      ]}
    >
      <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={12}>
        <Text style={{ color: t.accent, fontSize: 16 }}>‹ Menü</Text>
      </Pressable>
      <Text style={[styles.title, { color: t.text }]}>Widget'ım</Text>
      <Text style={{ color: t.muted, lineHeight: 20 }}>
        Telefonunun ana ekranında tek bir widget olur; seçtiklerinin hepsi onun içinde görünür.
        Widget'ta yalnız sayılar yazar: duygun, notların ya da içerik adları görünmez.
      </Text>
      <WidgetPreview s={snap} t={t} />
      <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.line }]}>
        {PARTS.filter((k) => k !== 'mood' || moodEnabled).map((k, i) => (
          <View
            key={k}
            style={[styles.row, i > 0 && { borderTopWidth: 1, borderTopColor: t.line }]}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.text, fontSize: 15, fontWeight: '600' }}>
                {WIDGET_PART_LABEL[k]}
              </Text>
              <Text style={{ color: t.muted, fontSize: 13 }}>{HINT[k]}</Text>
            </View>
            <Switch
              value={prefs[k]}
              onValueChange={(v) => void toggle(k, v)}
              trackColor={{ true: t.accent }}
              accessibilityLabel={WIDGET_PART_LABEL[k]}
            />
          </View>
        ))}
      </View>
      <Text style={{ color: t.muted, lineHeight: 20 }}>
        {widgetsAvailable
          ? Platform.OS === 'ios'
            ? 'Eklemek için: ana ekranda boş bir yere basılı tut › Düzenle › Widget Ekle › Imustro. Orta ya da büyük boyda her yüze ayrı dokunulabilir.'
            : 'Eklemek için: ana ekranda boş bir yere basılı tut › Widget’lar › Imustro.'
          : 'Bu önizlemedir. Gerçek widget, uygulama telefona kurulduğunda (Expo Go dışında) ana ekrana eklenebilir.'}
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 16, gap: 14 },
  title: { fontSize: 26, fontWeight: '800' },
  card: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 14 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, gap: 12 },
});
