import { useUIStore } from '../../state/ui'
import { AccountOAuthPanel } from '../sync/AccountOAuthPanel'
import { CompanionClientsPanel } from '../sync/CompanionClientsPanel'
import { ConflictResolverPanel } from '../sync/ConflictResolverPanel'
import { MultiDeviceSyncPanel } from '../sync/MultiDeviceSyncPanel'
import { RuntimeModePanel } from '../sync/RuntimeModePanel'
import { SettingsSection } from './SettingsSection'

const useReadOnly = () => useUIStore((s) => s.daemonReadonly || s.authLocked)

export function AccountSettings() {
  return <SettingsSection id="account"><AccountOAuthPanel readOnly={useReadOnly()} /></SettingsSection>
}

export function DeviceSettings() {
  const readOnly = useReadOnly()
  return (
    <SettingsSection id="devices">
      <MultiDeviceSyncPanel readOnly={readOnly} />
      <CompanionClientsPanel readOnly={readOnly} />
    </SettingsSection>
  )
}

export function ConflictSettings() {
  return <SettingsSection id="conflicts"><ConflictResolverPanel readOnly={useReadOnly()} /></SettingsSection>
}

export function RuntimeSettings() {
  return <SettingsSection id="runtime"><RuntimeModePanel readOnly={useReadOnly()} /></SettingsSection>
}
