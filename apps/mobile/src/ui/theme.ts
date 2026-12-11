import { useColorScheme } from 'react-native'

// Callback design tokens (apps/web/src/styles.css): a neutral frame and
// sheet, one action blue, colour only in the icon tiles. Light first, dark
// follows the system. Rejections and withdrawals use calm grey, never red.

const light = {
  frame: '#f2f2f1',
  sheet: '#ffffff',
  subtle: '#f5f5f4',
  hover: '#f7f7f6',
  ink: '#111113',
  secondary: '#696969',
  body2: '#52525b',
  count: '#757573',
  border: '#e4e4e2',
  borderGroup: '#e8e8e6',
  divider: '#f0f0ee',
  accent: '#1d6ff2',
  accentText: '#1554c7',
  accentTint: '#eef4ff',
  accentTintBorder: '#c9dbff',
  live: '#22a355',
  successText: '#157a3d',
  successTint: '#edf8f1',
  purple: '#8e5cf7',
  purpleText: '#6b3fd4',
  purpleTint: '#f4efff',
  warningText: '#b45309',
  warningTint: '#fff4e5',
  onAccent: '#ffffff',
  tabbar: 'rgba(236, 236, 234, 0.92)',
  tabbarOn: '#ffffff',
  tabbarOff: '#6b6b69',
  sky: '#cfe2fb',
  skyMid: '#e6eefa',
  chipOn: '#111113',
  chipOnText: '#ffffff',
  chipOnCount: '#a1a1aa',
  hit: '#dce8ff',
  backdrop: 'rgba(17, 17, 19, 0.32)',
  switchOff: '#dcdcda',
  grabber: '#dcdcda',
}

const dark: Theme = {
  frame: '#0e0e10',
  sheet: '#18181b',
  subtle: '#1f1f23',
  hover: '#222227',
  ink: '#f4f4f5',
  secondary: '#a1a1aa',
  body2: '#c4c4cc',
  count: '#8c8c93',
  border: '#2c2c31',
  borderGroup: '#26262b',
  divider: '#232328',
  accent: '#1d6ff2',
  accentText: '#8ab4ff',
  accentTint: '#152340',
  accentTintBorder: '#24406e',
  live: '#34c46a',
  successText: '#5fd38c',
  successTint: '#12291c',
  purple: '#a47dff',
  purpleText: '#c3a8ff',
  purpleTint: '#231a3a',
  warningText: '#f5a35b',
  warningTint: '#2e1f0e',
  onAccent: '#ffffff',
  tabbar: 'rgba(44, 44, 47, 0.92)',
  tabbarOn: '#48484c',
  tabbarOff: '#a1a1a6',
  sky: '#13233d',
  skyMid: '#121a28',
  chipOn: '#f4f4f5',
  chipOnText: '#111113',
  chipOnCount: '#52525b',
  hit: '#1c3463',
  backdrop: 'rgba(0, 0, 0, 0.5)',
  switchOff: '#3a3a3d',
  grabber: '#3a3a3d',
}

export type Theme = typeof light

export const useTheme = (): Theme => (useColorScheme() === 'dark' ? dark : light)

/** Two-stop gradients of the icon tiles. */
export const TILE_GRADIENTS = {
  applied: ['#a97bff', '#8350f0'],
  interview: ['#4b92ff', '#1d6ff2'],
  offer: ['#3cc273', '#1f9d50'],
  closed: ['#9a9a98', '#767674'],
  needs: ['#ff9a4d', '#f2711c'],
  ask: ['#ffc24d', '#f5a30f'],
  workspace: ['#3b8bff', '#1d6ff2'],
  agent: ['#e58a5e', '#d4683a'],
  dark: ['#3a3a3c', '#1c1c1e'],
} as const

export type TileKind = keyof typeof TILE_GRADIENTS

export const RADIUS = { control: 10, card: 20, group: 20, tile: 11, sheet: 28, pill: 999 } as const

export const FONT = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
} as const
