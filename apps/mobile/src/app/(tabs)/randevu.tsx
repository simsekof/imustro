import { useMode } from '../../lib/mode';
import { AppointmentsScreen } from '../../screens/AppointmentsScreen';
import { ExpertAgendaScreen } from '../../screens/ExpertAgendaScreen';

export default function Randevu() {
  const { mode } = useMode();
  return mode === 'expert' ? <ExpertAgendaScreen /> : <AppointmentsScreen />;
}
