import type { ReactNode, SVGProps } from 'react'

/** Line glyphs from the Callback design system: 24px grid, round caps, currentColor. */
function Glyph({ children, strokeWidth = 2, ...props }: SVGProps<SVGSVGElement> & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  )
}

type P = SVGProps<SVGSVGElement>

export const SendIcon = (p: P) => (
  <Glyph {...p}>
    <path d="M21 3L10 14" />
    <path d="M21 3l-7 18-4-7-7-4z" />
  </Glyph>
)
export const VideoIcon = (p: P) => (
  <Glyph {...p}>
    <rect x="3" y="6" width="13" height="12" rx="2" />
    <path d="M16 10l5-3v10l-5-3" />
  </Glyph>
)
export const CheckIcon = (p: P) => (
  <Glyph strokeWidth={2.4} {...p}>
    <path d="M5 12.5l4.5 4.5L19 7" />
  </Glyph>
)
export const CrossIcon = (p: P) => (
  <Glyph strokeWidth={2.4} {...p}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Glyph>
)
export const UndoIcon = (p: P) => (
  <Glyph {...p}>
    <path d="M9 14L4 9l5-5" />
    <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
  </Glyph>
)
export const QuestionIcon = (p: P) => (
  <Glyph strokeWidth={2.2} {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.2" />
    <path d="M12 17h.01" />
  </Glyph>
)
export const MailIcon = (p: P) => (
  <Glyph {...p}>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="M3 7l9 6 9-6" />
  </Glyph>
)
export const InboxIcon = (p: P) => (
  <Glyph strokeWidth={1.8} {...p}>
    <path d="M4 13l2-8h12l2 8v6H4z" />
    <path d="M4 13h5l1 2h4l1-2h5" />
  </Glyph>
)
export const HomeIcon = (p: P) => (
  <Glyph strokeWidth={1.8} {...p}>
    <path d="M4 11l8-7 8 7v9H4z" />
    <path d="M10 20v-5h4v5" />
  </Glyph>
)
export const PlusIcon = (p: P) => (
  <Glyph strokeWidth={1.8} {...p}>
    <path d="M12 5v14M5 12h14" />
  </Glyph>
)
export const GearIcon = (p: P) => (
  <Glyph strokeWidth={1.8} {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </Glyph>
)
export const ChevronDownIcon = (p: P) => (
  <Glyph {...p}>
    <path d="M6 9l6 6 6-6" />
  </Glyph>
)
export const CalendarIcon = (p: P) => (
  <Glyph strokeWidth={1.8} {...p}>
    <rect x="4" y="5" width="16" height="15" rx="2" />
    <path d="M4 10h16M9 3v4M15 3v4" />
  </Glyph>
)
export const LockIcon = (p: P) => (
  <Glyph {...p}>
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </Glyph>
)
export const CopyIcon = (p: P) => (
  <Glyph strokeWidth={1.8} {...p}>
    <rect x="9" y="9" width="12" height="12" rx="2" />
    <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
  </Glyph>
)
export const SearchIcon = (p: P) => (
  <Glyph {...p}>
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-3.5-3.5" />
  </Glyph>
)
export const PlugIcon = (p: P) => (
  <Glyph strokeWidth={1.8} {...p}>
    <path d="M9 7V4M15 7V4M7 7h10v5a5 5 0 0 1-10 0zM12 17v3" />
  </Glyph>
)
export const NoteIcon = (p: P) => (
  <Glyph {...p}>
    <path d="M6 4h9l3 3v13H6zM9 11h6M9 15h4" />
  </Glyph>
)
