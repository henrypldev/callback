import { Text as NativeText } from 'react-native'
import type { TextProps, TextStyle } from 'react-native'

import { FONT, useTheme } from './theme'
import type { Theme } from './theme'

// The type scale (tokens.json → type), scaled for a phone. Titles are
// medium weight with tight tracking.

const VARIANTS = {
  hero: { fontFamily: FONT.medium, fontSize: 36, lineHeight: 40, letterSpacing: -0.43 },
  title: { fontFamily: FONT.medium, fontSize: 32, lineHeight: 38, letterSpacing: -0.38 },
  greeting: { fontFamily: FONT.medium, fontSize: 34, lineHeight: 38, letterSpacing: -0.9 },
  appTitle: { fontFamily: FONT.medium, fontSize: 28, lineHeight: 32, letterSpacing: -0.28 },
  heading: { fontFamily: FONT.semibold, fontSize: 22, lineHeight: 28, letterSpacing: -0.07 },
  question: { fontFamily: FONT.medium, fontSize: 20, lineHeight: 25, letterSpacing: -0.12 },
  group: { fontFamily: FONT.semibold, fontSize: 17, lineHeight: 22 },
  pageTitle: { fontFamily: FONT.medium, fontSize: 28, lineHeight: 33, letterSpacing: -0.6 },
  detailTitle: { fontFamily: FONT.medium, fontSize: 24, lineHeight: 29, letterSpacing: -0.5 },
  section: { fontFamily: FONT.medium, fontSize: 20, lineHeight: 26, letterSpacing: -0.3 },
  cardTitle: { fontFamily: FONT.medium, fontSize: 17, lineHeight: 23, letterSpacing: -0.2 },
  lead: { fontFamily: FONT.regular, fontSize: 16, lineHeight: 24 },
  body: { fontFamily: FONT.regular, fontSize: 15, lineHeight: 22 },
  bodyMedium: { fontFamily: FONT.medium, fontSize: 15, lineHeight: 22 },
  meta: { fontFamily: FONT.regular, fontSize: 14, lineHeight: 20 },
  rowMeta: { fontFamily: FONT.regular, fontSize: 13, lineHeight: 18 },
  quote: { fontFamily: FONT.regular, fontSize: 14, lineHeight: 22 },
  small: { fontFamily: FONT.medium, fontSize: 13, lineHeight: 18 },
  eyebrow: { fontFamily: FONT.medium, fontSize: 12, lineHeight: 16, letterSpacing: 0.6, textTransform: 'uppercase' },
  mono: { fontFamily: 'Courier', fontSize: 13, lineHeight: 20 },
} satisfies Record<string, TextStyle>

export type Variant = keyof typeof VARIANTS
export type Tone = 'ink' | 'secondary' | 'body2' | 'accent' | 'warning' | 'count' | 'onAccent'

const color = (t: Theme, tone: Tone) =>
  ({
    ink: t.ink,
    secondary: t.secondary,
    body2: t.body2,
    accent: t.accentText,
    warning: t.warningText,
    count: t.count,
    onAccent: t.onAccent,
  })[tone]

export function Text({
  variant = 'body',
  tone = 'ink',
  style,
  ...props
}: TextProps & { variant?: Variant; tone?: Tone }) {
  const theme = useTheme()
  return <NativeText {...props} style={[VARIANTS[variant], { color: color(theme, tone) }, style]} />
}
