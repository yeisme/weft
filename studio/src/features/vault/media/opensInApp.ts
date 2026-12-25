import type { AssetDTO } from '../../../api/types.gen'
import { formats } from '../../../formats/registry'

/** Whether the computer may open the original in its own app: the name fits the format, and it is not one that can run a macro. */
export function opensInApp(asset: AssetDTO): boolean {
  const format = formats[asset.blob?.format ?? 'other']
  const name = asset.original_name || asset.title
  return Boolean(format?.open) && !/\.(docm|xlsm|pptm)$/i.test(name) && (format.extensions.some((ext) => name.toLowerCase().endsWith(ext)) || asset.blob?.format === 'alac')
}
