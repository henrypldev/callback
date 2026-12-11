import type { ReactNode } from 'react'
import type { ColorValue } from 'react-native'
import Svg, { Circle, Path, Rect } from 'react-native-svg'

// Line glyphs from the Callback design system: 24px grid, round caps.

interface IconProps {
  color: ColorValue
  size?: number
}

function Glyph({
  color,
  size = 20,
  strokeWidth = 2,
  children,
}: IconProps & { strokeWidth?: number; children: ReactNode }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </Svg>
  )
}

export const SendIcon = (p: IconProps) => (
  <Glyph {...p}>
    <Path d="M21 3L10 14" />
    <Path d="M21 3l-7 18-4-7-7-4z" />
  </Glyph>
)
export const VideoIcon = (p: IconProps) => (
  <Glyph {...p}>
    <Rect x="3" y="6" width="13" height="12" rx="2" />
    <Path d="M16 10l5-3v10l-5-3" />
  </Glyph>
)
export const CheckIcon = (p: IconProps) => (
  <Glyph strokeWidth={2.4} {...p}>
    <Path d="M5 12.5l4.5 4.5L19 7" />
  </Glyph>
)
export const CrossIcon = (p: IconProps) => (
  <Glyph strokeWidth={2.4} {...p}>
    <Path d="M6 6l12 12M18 6L6 18" />
  </Glyph>
)
export const UndoIcon = (p: IconProps) => (
  <Glyph {...p}>
    <Path d="M9 14L4 9l5-5" />
    <Path d="M4 9h10a6 6 0 0 1 0 12h-3" />
  </Glyph>
)
export const MailIcon = (p: IconProps) => (
  <Glyph {...p}>
    <Rect x="3" y="5" width="18" height="14" rx="2" />
    <Path d="M3 7l9 6 9-6" />
  </Glyph>
)
export const InboxIcon = (p: IconProps) => (
  <Glyph strokeWidth={1.8} {...p}>
    <Path d="M4 13l2-8h12l2 8v6H4z" />
    <Path d="M4 13h5l1 2h4l1-2h5" />
  </Glyph>
)
export const HomeIcon = (p: IconProps) => (
  <Glyph strokeWidth={1.8} {...p}>
    <Path d="M4 11l8-7 8 7v9H4z" />
    <Path d="M10 20v-5h4v5" />
  </Glyph>
)
export const ListIcon = (p: IconProps) => (
  <Glyph strokeWidth={1.8} {...p}>
    <Path d="M8 6h12M8 12h12M8 18h12" />
    <Circle cx="4" cy="6" r="0.6" />
    <Circle cx="4" cy="12" r="0.6" />
    <Circle cx="4" cy="18" r="0.6" />
  </Glyph>
)
export const PlusIcon = (p: IconProps) => (
  <Glyph strokeWidth={1.8} {...p}>
    <Path d="M12 5v14M5 12h14" />
  </Glyph>
)
export const GearIcon = (p: IconProps) => (
  <Glyph strokeWidth={1.8} {...p}>
    <Circle cx="12" cy="12" r="3" />
    <Path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </Glyph>
)
export const LockIcon = (p: IconProps) => (
  <Glyph {...p}>
    <Rect x="5" y="11" width="14" height="10" rx="2" />
    <Path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </Glyph>
)
export const SearchIcon = (p: IconProps) => (
  <Glyph {...p}>
    <Circle cx="11" cy="11" r="7" />
    <Path d="M20 20l-3.5-3.5" />
  </Glyph>
)
export const PlugIcon = (p: IconProps) => (
  <Glyph strokeWidth={1.8} {...p}>
    <Path d="M9 7V4M15 7V4M7 7h10v5a5 5 0 0 1-10 0zM12 17v3" />
  </Glyph>
)
