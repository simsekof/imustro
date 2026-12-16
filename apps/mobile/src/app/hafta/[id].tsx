import { useLocalSearchParams } from 'expo-router';
import { ThisWeekScreen } from '../../screens/ThisWeekScreen';

export default function PastWeekRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ThisWeekScreen weekId={String(id)} />;
}
