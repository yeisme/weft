import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { LibraryPage } from '../features/vault/LibraryPage'
import { AppShell } from './AppShell'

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
const AiHubPage = lazy(() =>
  import('../features/ai/AiHubPage').then((m) => ({ default: m.AiHubPage })),
)

const SyncCenterPage = lazy(() => import('../features/sync/SyncCenterPage'))
const MusicPage = lazy(() => import('../features/music/MusicPage').then((m) => ({ default: m.MusicPage })))

function RouteFallback() {
  return (
    <div className="flex h-full items-center justify-center text-xs text-[var(--ink-3)]">
      Loading…
    </div>
  )
}

export function StudioRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<LibraryPage />} />
        <Route path="/library" element={<LibraryPage />} />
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
        <Route
          path="/monetize"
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
        <Route
          path="/ai"
          element={
            <Suspense fallback={<RouteFallback />}>
              <AiHubPage />
            </Suspense>
          }
        />
        <Route
          path="/sync"
          element={<Suspense fallback={<RouteFallback />}><SyncCenterPage /></Suspense>}
        />
        <Route
          path="/music"
          element={<Suspense fallback={<RouteFallback />}><MusicPage /></Suspense>}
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
