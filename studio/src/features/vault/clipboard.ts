import { host } from '../../host'

/**
 * Writes text to the clipboard through the host bridge and never throws: copy failures must not
 * interrupt the gesture, the toast still confirms the intent.
 */
export function copyText(text: string): void {
  void host.copyText(text).catch(() => {})
}
