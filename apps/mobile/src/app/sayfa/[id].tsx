import { useLocalSearchParams } from 'expo-router';
import { PageScreen } from '../../screens/PageScreen';

export default function PageRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PageScreen pageId={String(id)} />;
}
