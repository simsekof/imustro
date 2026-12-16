import { useMode } from '../../lib/mode';
import { ExpertHomeScreen } from '../../screens/ExpertHomeScreen';
import { HomeScreen } from '../../screens/HomeScreen';

export default function Today() {
  const { mode } = useMode();
  return mode === 'expert' ? <ExpertHomeScreen /> : <HomeScreen />;
}
