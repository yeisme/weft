import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { DesignerPage } from '../features/designer/DesignerPage'
import { DramaStudioPage } from '../features/drama/DramaStudioPage'
import { OverviewPage } from '../features/overview/OverviewPage'
import { RecipesPage } from '../features/recipes/RecipesPage'
import { ReposPage } from '../features/repos/ReposPage'
import { TemplateHubPage } from '../features/templates/TemplateHubPage'
import { VaultPage } from '../features/vault/VaultPage'
import { AppShell } from './AppShell'

export function StudioRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/drama" replace />} />
          <Route path="/overview" element={<OverviewPage />} />
          <Route path="/drama" element={<DramaStudioPage />} />
          <Route path="/templates" element={<TemplateHubPage />} />
          <Route path="/library" element={<TemplateHubPage />} />
          <Route path="/kits" element={<Navigate to="/drama?stage=character&visualLock=1" replace />} />
          <Route path="/vault" element={<VaultPage />} />
          <Route path="/recipes" element={<RecipesPage />} />
          <Route path="/recipes/:repo/:id" element={<RecipesPage />} />
          <Route path="/s/:repo/:pkg/:id/:role" element={<DesignerPage />} />
          <Route path="/s/:repo/:pkg/:id" element={<DesignerPage />} />
          <Route path="/repos" element={<ReposPage />} />
          <Route path="*" element={<Navigate to="/drama" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
