import { BookOpen, Globe, Send } from 'lucide-react'
import { useDeliveryView } from '../../features/monetize/useDeliveryView'
import { RailRow } from './RailRow'

const destinations = [['works', BookOpen], ['sent', Send], ['publish', Globe]] as const

export function DeliveryRail() {
  const { view, setView, names } = useDeliveryView()
  return (
    <div className="weft-rail-group">
      {destinations.map(([id, Icon]) => (
        <RailRow key={id} label={names[id]} icon={<Icon size={16} />} active={view === id}
          testId={`delivery-rail-${id}`} onClick={() => setView(id, false)} />
      ))}
    </div>
  )
}
