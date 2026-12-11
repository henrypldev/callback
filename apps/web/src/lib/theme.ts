import { useSyncExternalStore } from 'react'

// Light, Dark or System, kept in this browser. THEME_SCRIPT runs in <head>
// before the page paints, so a dark choice never flashes light; it sets
// <html data-theme> to what to show, and follows the device while the
// choice is System.

export type ThemeChoice = 'light' | 'dark' | 'system'

const KEY = 'callback-theme'
const EVENT = 'callback-theme'

export const THEME_SCRIPT = `(function(){var m=matchMedia('(prefers-color-scheme: dark)');function a(){var p='system';try{p=localStorage.getItem('${KEY}')||'system'}catch(e){}document.documentElement.dataset.theme=p==='system'?(m.matches?'dark':'light'):p}a();m.addEventListener('change',a);addEventListener('${EVENT}',a)})()`

function read(): ThemeChoice {
  try {
    const value = localStorage.getItem(KEY)
    return value === 'light' || value === 'dark' ? value : 'system'
  } catch {
    return 'system'
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange)
  return () => window.removeEventListener(EVENT, onChange)
}

export function setTheme(choice: ThemeChoice) {
  try {
    if (choice === 'system') {
      localStorage.removeItem(KEY)
    } else {
      localStorage.setItem(KEY, choice)
    }
  } catch {
    // Private mode: the choice lasts until reload.
  }
  window.dispatchEvent(new Event(EVENT))
}

/** The saved choice; System while rendering on the server. */
export const useTheme = () => useSyncExternalStore(subscribe, read, () => 'system' as const)
