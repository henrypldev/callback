import { afterEach } from 'vitest'

// Component tests opt into jsdom per file; the rest run in plain Node.
if (typeof document !== 'undefined') {
  const { cleanup } = await import('@testing-library/react')
  Object.assign(globalThis, { __UI_SDK_STRICT__: true })

  // jsdom lacks the popover, animation and layout APIs ui-sdk's popups call.
  HTMLElement.prototype.showPopover = function () {}
  HTMLElement.prototype.hidePopover = function () {}
  Element.prototype.getAnimations = () => []
  Element.prototype.scrollIntoView = function () {}
  Element.prototype.checkVisibility = () => true
  Object.assign(Element.prototype, { getClientRects: () => [] })
  document.elementFromPoint = () => null
  document.elementsFromPoint = () => []
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  document.head.insertAdjacentHTML('beforeend', '<style>[popover] { display: block !important }</style>')

  afterEach(cleanup)
}
