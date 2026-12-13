import { useLocalSearchParams } from 'expo-router';
import { FormScreen } from '../../screens/FormScreen';

export default function FormRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <FormScreen assignmentId={String(id)} />;
}
