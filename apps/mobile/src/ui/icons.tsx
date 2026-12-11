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
    <Path d="M4 9h11a5 5 0 0 1 0 10h-3" />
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
export const HomeIcon = (p: IconProps & { strokeWidth?: number }) => (
  <Glyph strokeWidth={1.8} {...p}>
    <Path d="M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" />
  </Glyph>
)
export const GridIcon = (p: IconProps & { strokeWidth?: number }) => (
  <Glyph strokeWidth={1.8} {...p}>
    <Rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
    <Rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
    <Rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
    <Rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
  </Glyph>
)
export const PulseIcon = (p: IconProps & { strokeWidth?: number }) => (
  <Glyph strokeWidth={1.8} {...p}>
    <Path d="M3 12h4l3-7 4 14 3-7h4" />
  </Glyph>
)
export const CalendarIcon = (p: IconProps) => (
  <Glyph strokeWidth={2.1} {...p}>
    <Rect x="4" y="5" width="16" height="15" rx="3" />
    <Path d="M4 10h16M9 3v4M15 3v4" />
  </Glyph>
)
export const CloseIcon = (p: IconProps) => (
  <Glyph strokeWidth={2.2} {...p}>
    <Path d="M7 7l10 10M17 7L7 17" />
  </Glyph>
)
export const StarIcon = (p: IconProps) => (
  <Glyph strokeWidth={2.1} {...p}>
    <Path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z" />
  </Glyph>
)
export const DocIcon = (p: IconProps) => (
  <Glyph strokeWidth={2.1} {...p}>
    <Path d="M6 4h9l3 3v13H6zM9 11h6M9 15h4" />
  </Glyph>
)
export const TickIcon = (p: IconProps) => (
  <Glyph strokeWidth={2.1} {...p}>
    <Path d="M5 12.5l4.5 4.5L19 7.5" />
  </Glyph>
)
export const QuestionIcon = (p: IconProps) => (
  <Glyph strokeWidth={2.2} {...p}>
    <Path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01" />
  </Glyph>
)
export const PersonIcon = (p: IconProps) => (
  <Glyph strokeWidth={2.1} {...p}>
    <Circle cx="12" cy="8" r="4" />
    <Path d="M5 20a7 7 0 0 1 14 0" />
  </Glyph>
)
export const SparkIcon = (p: IconProps) => (
  <Glyph strokeWidth={2.1} {...p}>
    <Path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6" />
  </Glyph>
)
export const BellIcon = (p: IconProps) => (
  <Glyph strokeWidth={1.8} {...p}>
    <Path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0" />
  </Glyph>
)
export const BackIcon = (p: IconProps) => (
  <Glyph strokeWidth={2.2} {...p}>
    <Path d="M15 5l-7 7 7 7" />
  </Glyph>
)
export const MoreIcon = (p: IconProps) => (
  <Glyph strokeWidth={1.9} {...p}>
    <Circle cx="5" cy="12" r="1" />
    <Circle cx="12" cy="12" r="1" />
    <Circle cx="19" cy="12" r="1" />
  </Glyph>
)
export const CopyIcon = (p: IconProps) => (
  <Glyph {...p}>
    <Rect x="8" y="8" width="12" height="12" rx="2.5" />
    <Path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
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
export const PlugIcon = (p: IconProps & { strokeWidth?: number }) => (
  <Glyph strokeWidth={1.8} {...p}>
    <Path d="M9 7V4M15 7V4M7 7h10v5a5 5 0 0 1-10 0zM12 17v3" />
  </Glyph>
)
