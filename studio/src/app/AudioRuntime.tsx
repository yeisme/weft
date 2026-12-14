import { FloatingMiniPlayer } from '../features/music/FloatingMiniPlayer'
import { GlobalAudioEngine } from '../features/music/GlobalAudioEngine'
import { NowPlayingSheet } from '../features/music/NowPlayingSheet'

interface AudioRuntimeProps {
  liftForAgentBar: boolean
  anchorLeft: boolean
}

export function AudioRuntime({ liftForAgentBar, anchorLeft }: AudioRuntimeProps) {
  return (
    <>
      <FloatingMiniPlayer liftForAgentBar={liftForAgentBar} anchorLeft={anchorLeft} />
      <GlobalAudioEngine />
      <NowPlayingSheet />
    </>
  )
}
