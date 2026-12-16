import { HStack, Link, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  containerBackground,
  font,
  foregroundStyle,
  padding,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import type { WidgetSnapshot } from '../lib/home';

/**
 * Tek parça widget: danışanın seçtiği her şey aynı widget'ta.
 * Not: 'widget' işlevi ayrı bir ortamda çalışır; dışarıdaki sabitlere erişemez.
 */
const ImustroWidget = (props: WidgetSnapshot, environment: WidgetEnvironment) => {
  'widget';
  const small = environment.widgetFamily === 'systemSmall';
  const dark = environment.colorScheme === 'dark';
  const bg = dark ? '#1f1f1d' : '#f7f7f5';
  const ink = dark ? '#ececea' : '#1d1d1b';
  const accent = dark ? '#7fb59f' : '#3d6b5a';
  const rows = small ? props.rows.slice(0, 2) : props.rows;
  return (
    <VStack
      alignment="leading"
      spacing={small ? 6 : 10}
      modifiers={[
        containerBackground(bg, 'widget'),
        // Küçük boyda tek dokunuş alanı vardır: uygulamayı ana ekranda açar.
        widgetURL(props.url),
      ]}
    >
      <Text modifiers={[font({ weight: 'bold', size: small ? 13 : 15 }), foregroundStyle(ink)]}>
        {props.title}
      </Text>
      {props.moods.length > 0 ? (
        <HStack spacing={small ? 4 : 12}>
          {props.moods.map((m) =>
            small ? (
              <Text key={m.key} modifiers={[font({ size: 24 })]}>
                {m.emoji}
              </Text>
            ) : (
              <Link key={m.key} destination={m.url}>
                <Text modifiers={[font({ size: 32 })]}>{m.emoji}</Text>
              </Link>
            ),
          )}
        </HStack>
      ) : null}
      {rows.map((r) =>
        small ? (
          <HStack key={r.key}>
            <Text modifiers={[font({ size: 12 }), foregroundStyle(ink)]}>{r.label}</Text>
            <Spacer />
            <Text modifiers={[font({ weight: 'bold', size: 13 }), foregroundStyle(accent)]}>
              {r.value}
            </Text>
          </HStack>
        ) : (
          <Link key={r.key} destination={r.url}>
            <HStack modifiers={[padding({ vertical: 2 })]}>
              <Text modifiers={[font({ size: 14 }), foregroundStyle(ink)]}>{r.label}</Text>
              <Spacer />
              <Text modifiers={[font({ weight: 'bold', size: 15 }), foregroundStyle(accent)]}>
                {r.value}
              </Text>
            </HStack>
          </Link>
        ),
      )}
    </VStack>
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
