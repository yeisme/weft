import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Skeleton } from '../components/ui/Skeleton'
import { movedSettingsUrl } from '../features/settings/sections'
import { AppShell } from './AppShell'

const LibraryPage = lazy(() =>
  import('../features/vault/LibraryPage').then((m) => ({ default: m.LibraryPage })),
)
const TrashPage = lazy(() =>
  import('../features/vault/trash/TrashPage').then((m) => ({ default: m.TrashPage })),
)
const TagsPage = lazy(() =>
  import('../features/tags/TagsPage').then((m) => ({ default: m.TagsPage })),
)
const SearchPage = lazy(() =>
  import('../features/search/SearchPage').then((m) => ({ default: m.SearchPage })),
)
const TasksPage = lazy(() =>
  import('../features/tasks/TasksPage').then((m) => ({ default: m.TasksPage })),
)
const TopicsPage = lazy(() =>
  import('../features/topics/TopicsPage').then((m) => ({ default: m.TopicsPage })),
)
const BuildPage = lazy(() =>
  import('../features/build/BuildPage').then((m) => ({ default: m.BuildPage })),
)
const MonetizePage = lazy(() =>
  import('../features/monetize/MonetizePage').then((m) => ({ default: m.MonetizePage })),
)
const InsightsPage = lazy(() =>
  import('../features/insights/InsightsPage').then((m) => ({ default: m.InsightsPage })),
)
const SettingsPage = lazy(() =>
  import('../features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })),
)
const MusicPage = lazy(() => import('../features/music/MusicPage').then((m) => ({ default: m.MusicPage })))
const SharedDocumentPage = lazy(() =>
  import('../features/share/SharedDocumentPage').then((m) => ({ default: m.SharedDocumentPage })),
)
const PrototypesPage = lazy(() =>
  import('../features/prototypes/PrototypesPage').then((m) => ({ default: m.PrototypesPage })),
)
const PrototypeWorkbenchPage = lazy(() =>
  import('../features/prototypes/PrototypeWorkbenchPage').then((m) => ({
    default: m.PrototypeWorkbenchPage,
  })),
)
const PlaybookPage = lazy(() =>
  import('../features/playbook/PlaybookPage').then((m) => ({ default: m.PlaybookPage })),
)

function RouteFallback() {
  return (
    <div
      aria-busy="true"
      data-testid="route-loading"
      className="flex h-full min-h-0 flex-col gap-4 bg-[var(--bg-canvas)] p-4 sm:p-6"
    >
      <Skeleton shape="line" w="28%" h={16} />
      <Skeleton shape="line" w="52%" h={11} />
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((item) => (
          <Skeleton key={item} shape="block" h={124} />
        ))}
      </div>
    </div>
  )
}

/** The settings used to be two pages with tabs. Links to them still arrive. */
function MovedSettings() {
  const { pathname, search } = useLocation()
  return <Navigate to={movedSettingsUrl(pathname, search)} replace />
}

/** Delivery was two addresses before it was one page. Links to the old one still arrive. */
function MovedDelivery() {
  const { search, hash } = useLocation()
  const params = new URLSearchParams(search)
  if (params.get('tab') === 'deploy') params.set('tab', 'publish')
  return <Navigate to={{ pathname: '/share', search: params.toString() ? `?${params}` : '', hash }} replace />
}

export function StudioRoutes() {
  return (
    <Routes>
      <Route
        path="/s/:token"
        element={
          <Suspense fallback={<RouteFallback />}>
            <SharedDocumentPage />
          </Suspense>
        }
      />
      <Route element={<AppShell />}>
        <Route
          index
          element={
            <Suspense fallback={<RouteFallback />}>
              <LibraryPage />
            </Suspense>
          }
        />
        <Route
          path="/library"
          element={
            <Suspense fallback={<RouteFallback />}>
              <LibraryPage />
            </Suspense>
          }
        />
        <Route
          path="/trash"
          element={
            <Suspense fallback={<RouteFallback />}>
              <TrashPage />
            </Suspense>
          }
        />
        <Route
          path="/search"
          element={
            <Suspense fallback={<RouteFallback />}>
              <SearchPage />
            </Suspense>
          }
        />
        <Route
          path="/tags"
          element={
            <Suspense fallback={<RouteFallback />}>
              <TagsPage />
            </Suspense>
          }
        />
        <Route
          path="/tasks"
          element={
            <Suspense fallback={<RouteFallback />}>
              <TasksPage />
            </Suspense>
          }
        />
        <Route
          path="/topics"
          element={
            <Suspense fallback={<RouteFallback />}>
              <TopicsPage />
            </Suspense>
          }
        />
        <Route
          path="/build"
          element={
            <Suspense fallback={<RouteFallback />}>
              <BuildPage />
            </Suspense>
          }
        />
        <Route
          path="/build/:id"
          element={
            <Suspense fallback={<RouteFallback />}>
              <BuildPage />
            </Suspense>
          }
        />
        <Route path="/monetize" element={<MovedDelivery />} />
        <Route
          path="/share"
          element={
            <Suspense fallback={<RouteFallback />}>
              <MonetizePage />
            </Suspense>
          }
        />
        <Route
          path="/insights"
          element={
            <Suspense fallback={<RouteFallback />}>
              <InsightsPage />
            </Suspense>
          }
        />
        {['/settings', '/settings/:section'].map((path) => (
          <Route key={path} path={path} element={<Suspense fallback={<RouteFallback />}><SettingsPage /></Suspense>} />
        ))}
        <Route path="/ai" element={<MovedSettings />} />
        <Route path="/sync" element={<MovedSettings />} />
        <Route
          path="/music"
          element={<Suspense fallback={<RouteFallback />}><MusicPage /></Suspense>}
        />
        <Route
          path="/prototypes"
          element={<Suspense fallback={<RouteFallback />}><PrototypesPage /></Suspense>}
        />
        <Route
          path="/prototypes/:id"
          element={<Suspense fallback={<RouteFallback />}><PrototypeWorkbenchPage /></Suspense>}
        />
        <Route
          path="/playbook"
          element={<Suspense fallback={<RouteFallback />}><PlaybookPage /></Suspense>}
        />
        <Route path="*" element={<Navigate to="/library" replace />} />
      </Route>
    </Routes>
  )
}

export function StudioRouter() {
  return (
    <BrowserRouter>
      <StudioRoutes />
    </BrowserRouter>
  )
}
