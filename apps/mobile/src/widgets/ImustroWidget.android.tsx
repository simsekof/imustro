import { Column, Row, Text } from '@expo/ui/jetpack-compose';
import {
  background,
  fillMaxSize,
  fillMaxWidth,
  openURL,
  paddingAll,
} from '@expo/ui/jetpack-compose/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import type { WidgetSnapshot } from '../lib/home';

/**
 * Tek parça widget (Android). Yalnız widget'larda desteklenen bileşenler:
 * Column, Row, Text ve background/padding/fillMax/openURL düzenleyicileri.
 */
const ImustroWidget = (props: WidgetSnapshot, environment: WidgetEnvironment) => {
  'widget';
  const dark = environment.colorScheme === 'dark';
  const bg = dark ? '#1f1f1d' : '#f7f7f5';
  const ink = dark ? '#ececea' : '#1d1d1b';
  const accent = dark ? '#7fb59f' : '#3d6b5a';
  return (
    <Column
      verticalArrangement={{ spacedBy: 8 }}
      modifiers={[fillMaxSize(), background(bg), paddingAll(14), openURL(props.url)]}
    >
      <Text color={ink} style={{ fontSize: 15, fontWeight: 'bold' }}>
        {props.title}
      </Text>
      {props.moods.length > 0 ? (
        <Row horizontalArrangement="spaceBetween" modifiers={[fillMaxWidth()]}>
          {props.moods.map((m) => (
            <Text key={m.key} style={{ fontSize: 30 }} modifiers={[openURL(m.url)]}>
              {m.emoji}
            </Text>
          ))}
        </Row>
      ) : null}
      {props.rows.map((r) => (
        <Row
          key={r.key}
          horizontalArrangement="spaceBetween"
          modifiers={[fillMaxWidth(), openURL(r.url)]}
        >
          <Text color={ink} style={{ fontSize: 14 }}>
            {r.label}
          </Text>
          <Text color={accent} style={{ fontSize: 15, fontWeight: 'bold' }}>
            {r.value}
          </Text>
        </Row>
      ))}
    </Column>
  );
};

export default createWidget('ImustroWidget', ImustroWidget, {
  title: 'Bugün nasılsın?',
  moods: [
    { key: 'happy', emoji: '😊', url: 'imustro://?duygu=happy' },
    { key: 'angry', emoji: '😠', url: 'imustro://?duygu=angry' },
    { key: 'sad', emoji: '😢', url: 'imustro://?duygu=sad' },
    { key: 'anxious', emoji: '😟', url: 'imustro://?duygu=anxious' },
  ],
  rows: [],
  url: 'imustro://',
});
