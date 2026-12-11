/** Per-viewer conveniences kept in localStorage: losing them only resets a default. */
export const remembered = (key: string, fallback: string): string => {
  try { return localStorage.getItem(`vehicle-generator:${key}`) ?? fallback } catch { return fallback }
}
export const remember = (key: string, value: string): void => {
  try { localStorage.setItem(`vehicle-generator:${key}`, value) } catch { /* a convenience only */ }
}
