import { useLocalSearchParams } from 'expo-router';
import { type ListKind, TaskListScreen } from '../../screens/TaskListScreen';

const KINDS: readonly ListKind[] = ['egzersiz', 'odev', 'olcek'];

export default function List() {
  const { tur } = useLocalSearchParams<{ tur: string }>();
  const kind = KINDS.find((k) => k === tur) ?? 'odev';
  return <TaskListScreen key={kind} kind={kind} />;
}
