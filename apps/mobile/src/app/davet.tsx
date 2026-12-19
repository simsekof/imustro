import { router } from 'expo-router';
import { JoinScreen } from '../screens/JoinScreen';

/** Menü › Davet kodu gir: başka bir klinikten gelen kod. */
export default function JoinRoute() {
  return <JoinScreen onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />;
}
