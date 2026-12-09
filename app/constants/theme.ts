import type { ViewStyle } from 'react-native';

export interface ThemeColors {
  primary: string;
  primaryLight: string;
  secondary: string;
  background: string;
  surface: string;
  surfaceElevated: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  border: string;
  borderLight: string;
  error: string;
  success: string;
  warning: string;
  white: string;
  black: string;
  overlay: string;

  claude: string;
  claudeBg: string;
  chatgpt: string;
  chatgptBg: string;
  gemini: string;
  geminiBg: string;
  grok: string;
  grokBg: string;

  funny: string;
  smart: string;
  god: string;

  inputBackground: string;
  skeleton: string;
  tabBarBackground: string;
  headerBackground: string;
}

/** Shared by bottom tabs and screens that temporarily hide the tab bar (e.g. chat thread). */
export function tabBarOuterStyle(_colors: ThemeColors): ViewStyle {
  return {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'transparent',
    borderTopWidth: 0,
    elevation: 0,
    shadowOpacity: 0,
    height: undefined,
    paddingBottom: 0,
    paddingTop: 0,
  };
}

export const LightColors: ThemeColors = {
  primary: '#6C5CE7',
  primaryLight: '#A29BFE',
  secondary: '#00CEC9',
  background: '#F8F9FA',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  text: '#1A1A2E',
  textSecondary: '#6B7280',
  textTertiary: '#9CA3AF',
  border: '#E5E7EB',
  borderLight: '#F3F4F6',
  error: '#EF4444',
  success: '#10B981',
  warning: '#F59E0B',
  white: '#FFFFFF',
  black: '#000000',
  overlay: 'rgba(0, 0, 0, 0.5)',

  claude: '#D97706',
  claudeBg: '#FEF3C7',
  chatgpt: '#10A37F',
  chatgptBg: '#D1FAE5',
  gemini: '#4285F4',
  geminiBg: '#DBEAFE',
  grok: '#1D1D1F',
  grokBg: '#F3F4F6',

  funny: '#FBBF24',
  smart: '#8B5CF6',
  god: '#EF4444',

  inputBackground: '#FFFFFF',
  skeleton: '#E5E7EB',
  tabBarBackground: '#FFFFFF',
  headerBackground: '#FFFFFF',
};

export const DarkColors: ThemeColors = {
  primary: '#A29BFE',
  primaryLight: '#6C5CE7',
  secondary: '#00CEC9',
  background: '#0F0F14',
  surface: '#1A1A24',
  surfaceElevated: '#22222E',
  text: '#F0F0F5',
  textSecondary: '#9CA3AF',
  textTertiary: '#6B7280',
  border: '#2D2D3A',
  borderLight: '#1F1F2A',
  error: '#F87171',
  success: '#34D399',
  warning: '#FBBF24',
  white: '#FFFFFF',
  black: '#000000',
  overlay: 'rgba(0, 0, 0, 0.7)',

  claude: '#F59E0B',
  claudeBg: '#422006',
  chatgpt: '#34D399',
  chatgptBg: '#064E3B',
  gemini: '#60A5FA',
  geminiBg: '#1E3A5F',
  grok: '#E5E7EB',
  grokBg: '#27272A',

  funny: '#FBBF24',
  smart: '#A78BFA',
  god: '#F87171',

  inputBackground: '#1F1F2A',
  skeleton: '#2D2D3A',
  tabBarBackground: '#141420',
  headerBackground: '#141420',
};

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
};

export const FontSize = {
  xs: 11,
  sm: 13,
  md: 15,
  lg: 17,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  title: 28,
};

export const BorderRadius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  full: 9999,
};
