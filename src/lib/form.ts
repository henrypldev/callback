/** Reads a text field from FormData. File inputs (and missing fields) read as ''. */
export function formText(form: FormData, name: string): string {
  const value = form.get(name)
  return typeof value === 'string' ? value.trim() : ''
}
