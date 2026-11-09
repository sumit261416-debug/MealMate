import type { ViewStyle } from 'react-native';

/** MealMate brand palette: forest green and saffron from the logo, on a warm cream base. */
export const colors = {
  brand: '#0f7a4c',
  brandDark: '#0b3b27',
  brandSoft: '#e2f3e9',
  accent: '#d97706',
  accentBright: '#f59e0b',
  accentSoft: '#fff3d6',
  bg: '#f7f3ec',
  card: '#ffffff',
  text: '#16211b',
  muted: '#6f7c73',
  line: '#ebe4d6',
  danger: '#dc2626',
  dangerSoft: '#fdecec',
  info: '#2563eb',
  infoSoft: '#e8efff',
  violet: '#7c3aed',
  violetSoft: '#f1eafe',
  onDark: '#ffffff',
  onDarkMuted: '#a9cdb9',
};

export const radius = { sm: 10, md: 14, lg: 20, pill: 999 };

export const shadow: ViewStyle = {
  shadowColor: '#3b2f1a',
  shadowOpacity: 0.08,
  shadowRadius: 14,
  shadowOffset: { width: 0, height: 6 },
  elevation: 3,
};
