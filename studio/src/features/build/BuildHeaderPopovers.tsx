import { useState, type RefObject } from 'react'
import { Slot, useSlot } from '../../components/page/Slots'
import { useDocsT } from '../../i18n/m18DocsCopy'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { HeaderPopoverSurface } from './BuildHeaderOverflowMenu'
import { ProjectAssetAttachModal, ProjectAssetStrip } from './ProjectAssetStrip'

/** The files this document leans on, from their own button or, on a narrow row, from `⋯`. The parent owns `open`. */
export function LinkedAssetsPopover({ project, readOnly, open, onOpenChange, anchorRef, buttonRef, onInsertAssetRef, onUpdated }: {
  project: CreatorProjectDTO
  readOnly: boolean
  open: boolean
  onOpenChange: (next: boolean) => void
  /** Where the sheet is held: the button when it is on screen, `⋯` when it is not. */
  anchorRef: RefObject<HTMLButtonElement | null>
  buttonRef: RefObject<HTMLButtonElement | null>
  onInsertAssetRef: (assetId: string, title?: string) => void
  onUpdated: () => void
}) {
  const { t } = useI18n()
  const dt = useDocsT()
  const inStatus = useSlot('document-links')
  const [attaching, setAttaching] = useState(false)
  const count = project.assets?.length ?? 0
  return (
    <>
      <HeaderPopoverSurface open={open} onClose={() => onOpenChange(false)} triggerRef={anchorRef} role="dialog" width={344} ariaLabel={t('build.linkedAssets')} testId="build-linked-assets-popover"
        trigger={inStatus && (
          <Slot name="document-links">
            <button ref={buttonRef} type="button" data-testid="build-linked-assets-trigger" aria-haspopup="dialog" aria-expanded={open}
              onClick={() => onOpenChange(!open)}>{dt('statusLinkedAssets', { count })}</button>
          </Slot>
        )}>
        <ProjectAssetStrip project={project} readOnly={readOnly} onInsertRef={(id, title) => { onInsertAssetRef(id, title); onOpenChange(false) }} onUpdated={onUpdated}
          onOpenAttachModal={() => { onOpenChange(false); setAttaching(true) }} />
      </HeaderPopoverSurface>
      <ProjectAssetAttachModal open={attaching} onClose={() => setAttaching(false)} project={project} onUpdated={onUpdated} />
    </>
  )
}
