import 'react'

declare module 'react' {
  interface CSSProperties {
    /** A row's index in its list: styles.css staggers entrances by 40ms per step. */
    '--i'?: number
  }
}
