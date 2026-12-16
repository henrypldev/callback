/**
 * Copies text. Over plain http (a tailnet address without HTTPS certificates)
 * browsers withhold the Clipboard API, so it copies through a selected,
 * off-screen textarea instead.
 */
export async function copyText(text: string) {
  if (window.isSecureContext) {
    await navigator.clipboard.writeText(text)
    return
  }
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.append(area)
  area.select()
  document.execCommand('copy')
  area.remove()
}
