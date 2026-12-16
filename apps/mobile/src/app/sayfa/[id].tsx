import { useLocalSearchParams } from 'expo-router';
import { PageScreen } from '../../screens/PageScreen';

export default function PageRoute() {
  const { id, sira, salt } = useLocalSearchParams<{ id: string; sira?: string; salt?: string }>();
  return (
    <PageScreen
      pageId={String(id)}
      order={sira ? String(sira).split(',').filter(Boolean) : []}
      readOnly={salt === '1'}
    />
  );
}
