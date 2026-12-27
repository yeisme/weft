import { CheckSquare, FilePlus2, FolderOpen, LayoutDashboard, Pencil, Pin, Radar, Trash2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { TopicDTO } from '../../api/endpoints/topics'
import { buildBuildUrl } from '../../app/router'
import type { ContextMenuItem } from '../../components/ui/ContextMenu'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import { useUIStore } from '../../state/ui'
import { taskUrl } from '../tasks/taskPlace'
import { TOPIC_STATUSES, topicStatusLabelKey } from './topicHelpers'
import { useTopicSheets } from './topicStore'
import { useTopicsPageActions } from './useTopicsPageActions'

const none = () => {}
const icon = 'h-4 w-4'

/** Everything that can be done with a topic, the same on its card, in the side bar and behind its name. */
export function useTopicMenu() {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const { st } = useM13SpatialT()
  const { m20t } = useM20CanvasT()
  const navigate = useNavigate()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const actions = useTopicsPageActions(null, none)

  /** `inside` leaves out what makes no sense where the topic is open already. */
  return (topic: TopicDTO, inside = false): ContextMenuItem[] => {
    const items: ContextMenuItem[] = []
    if (!inside) items.push({ id: 'open-topic', label: st('ctx.openTopic'), icon: <FolderOpen className={icon} />, onSelect: () => navigate(`/topics?topic=${encodeURIComponent(topic.id)}`) })
    items.push(
      { id: 'open-topic-tasks', label: zh ? '看它的任务' : 'Show its tasks', icon: <CheckSquare className={icon} />, onSelect: () => navigate(taskUrl({ kind: 'topic', id: topic.id }, 'timeline')) },
      { id: 'open-topic-canvas', label: st('ctx.openTopicCanvas'), icon: <LayoutDashboard className={icon} />, onSelect: () => navigate(`/tasks?board=topic:${encodeURIComponent(topic.id)}`) },
    )
    if (readOnly) return items
    items.push(
      { id: 'div-make', divider: true },
      { id: 'edit-topic', label: st('ctx.editTopic'), icon: <Pencil className={icon} />, onSelect: () => useTopicSheets.setState({ editing: topic }) },
      { id: 'topic-watch', label: st('ctx.topicWatch'), icon: <Radar className={icon} />, onSelect: () => useTopicSheets.setState({ watching: topic }) },
      { id: 'pin-canvas', label: st('ctx.addTopicToCanvas'), icon: <Pin className={icon} />, onSelect: () => void actions.handlePinTopicToCanvas(topic) },
      { id: 'create-brief', label: m20t('topics.createBrief'), icon: <FilePlus2 className={icon} />, onSelect: () => void actions.handleCreateProjectBrief(topic, (id) => navigate(buildBuildUrl(id))) },
      { id: 'div-state', divider: true },
      ...TOPIC_STATUSES.map((status) => ({ id: `status-${status}`, label: t(topicStatusLabelKey(status)), checked: topic.status === status, onSelect: () => { if (topic.status !== status) void actions.handleUpdateTopic(topic.id, { status }) } })),
      { id: 'div-del', divider: true },
      { id: 'delete-topic', label: st('ctx.deleteTopic'), icon: <Trash2 className={icon} />, danger: true, onSelect: () => useTopicSheets.setState({ deleting: topic }) },
    )
    return items
  }
}
