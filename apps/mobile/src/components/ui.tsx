/** Küçük, ortak görünüm parçaları (danışan ve uzman ekranları aynı dili konuşur). */
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Theme } from '../theme';

export function Back({ label, t }: { label: string; t: Theme }) {
  return (
    <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={12}>
      <Text style={{ color: t.accent, fontSize: 16 }}>‹ {label}</Text>
    </Pressable>
  );
}

export function Title({ text, t }: { text: string; t: Theme }) {
  return <Text style={[ui.title, { color: t.text }]}>{text}</Text>;
}

export function Section({ text, t }: { text: string; t: Theme }) {
  return <Text style={[ui.section, { color: t.text }]}>{text}</Text>;
}

export function Card({
  children,
  t,
  onPress,
  highlight,
}: {
  children: ReactNode;
  t: Theme;
  onPress?: () => void;
  highlight?: boolean;
}) {
  const style = [
    ui.card,
    {
      backgroundColor: t.surface,
      borderColor: highlight ? t.accent : t.line,
      borderWidth: highlight ? 2 : 1,
    },
  ];
  return onPress ? (
    <Pressable accessibilityRole="button" onPress={onPress} style={style}>
      {children}
    </Pressable>
  ) : (
    <View style={style}>{children}</View>
  );
}

const PILL = {
  assessment: ['#e2eaf5', '#3f6290'],
  exercise: ['#e3eee8', '#2f5747'],
  mood: ['#f3ead0', '#8a6d1c'],
  alert: ['#fde8e8', '#b3261e'],
  muted: ['#eef0ee', '#555'],
} as const;

export function Pill({ label, kind }: { label: string; kind: keyof typeof PILL }) {
  const [bg, fg] = PILL[kind];
  return (
    <View style={[ui.pill, { backgroundColor: bg }]}>
      <Text style={{ color: fg, fontSize: 11, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

export function Btn({
  label,
  onPress,
  t,
  kind = 'primary',
  disabled,
}: {
  label: string;
  onPress: () => void;
  t: Theme;
  kind?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
}) {
  const primary = kind === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[
        ui.btn,
        {
          backgroundColor: primary ? t.accent : t.surface,
          borderColor: primary ? t.accent : kind === 'danger' ? t.error : t.line,
          opacity: disabled ? 0.5 : 1,
        },
      ]}
    >
      <Text
        style={{
          color: primary ? '#fff' : kind === 'danger' ? t.error : t.text,
          fontWeight: '700',
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function Chip({
  label,
  on,
  onPress,
  t,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
  t: Theme;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={[
        ui.chip,
        {
          borderColor: on ? t.accent : t.line,
          backgroundColor: on ? t.accentSoft : t.surface,
          borderWidth: on ? 2 : 1,
        },
      ]}
    >
      <Text style={{ color: t.text, fontWeight: on ? '700' : '500' }}>{label}</Text>
    </Pressable>
  );
}

export const ui = StyleSheet.create({
  page: { paddingHorizontal: 16, paddingBottom: 32, gap: 12 },
  title: { fontSize: 26, fontWeight: '800' },
  section: { fontSize: 17, fontWeight: '700', marginTop: 6 },
  card: { borderRadius: 14, padding: 14, gap: 4 },
  pill: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  btn: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  chip: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
});
