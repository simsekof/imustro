import { useColorScheme } from 'react-native';

/** Sakin, nötr palet; açık ve koyu tema. Ana ekranda klinik dil yok. */
const light = {
  bg: '#f7f7f5',
  surface: '#ffffff',
  text: '#1d1d1b',
  muted: '#6b6b66',
  line: '#e3e3de',
  accent: '#3d6b5a',
  accentSoft: '#eef4f1',
  accentDeep: '#2f5747',
  error: '#b3261e',
};
const dark = {
  bg: '#161615',
  surface: '#1f1f1d',
  text: '#ececea',
  muted: '#a3a39c',
  line: '#33332f',
  accent: '#7fb59f',
  accentSoft: '#22302a',
  accentDeep: '#2f5747',
  error: '#f2b8b5',
};
export type Theme = typeof light;
export const useTheme = (): Theme => (useColorScheme() === 'dark' ? dark : light);
