import { router } from 'expo-router';
import { Text, View } from 'react-native';
import { ACTIVITY_LABEL, type ActivityItem } from '../lib/activity';
import { fmtWhen } from '../lib/appointments';
import type { Theme } from '../theme';
import { Card, Pill, ui } from './ui';

/** Danışandan gelen paylaşılmış bir kayıt; dokununca yanıtlar ya da danışan açılır. */
export function ActivityRow({
  x,
  t,
  showName = true,
}: {
  x: ActivityItem;
  t: Theme;
  showName?: boolean;
}) {
  return (
    <Card
      t={t}
      onPress={() =>
        router.push(
          x.responseId
            ? { pathname: '/yanit/[id]', params: { id: x.responseId } }
            : { pathname: '/danisan/[id]', params: { id: x.clientId } },
        )
      }
    >
      <View style={[ui.row, { justifyContent: 'space-between' }]}>
        <Pill label={ACTIVITY_LABEL[x.kind]} kind={x.kind} />
        <Text style={{ color: t.muted, fontSize: 12 }}>{fmtWhen(x.at)}</Text>
      </View>
      <Text style={{ color: t.text, fontWeight: '700' }}>
        {showName ? `${x.clientName} · ` : ''}
        {x.title}
      </Text>
      {!!x.detail && (
        <Text style={{ color: t.muted }} numberOfLines={3}>
          {x.detail}
        </Text>
      )}
    </Card>
  );
}
