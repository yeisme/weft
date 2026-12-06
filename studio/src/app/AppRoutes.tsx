import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { DesignerPage } from '../features/designer/DesignerPage'
import { LibraryPage } from '../features/library/LibraryPage'
import { RecipesPage } from '../features/recipes/RecipesPage'
import { ReposPage } from '../features/repos/ReposPage'
import { KitsPage } from '../features/vault/KitsPage'
import { VaultPage } from '../features/vault/VaultPage'
import { AppShell } from './AppShell'

export function StudioRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/vault" replace />} />
          <Route path="/vault" element={<VaultPage />} />
          <Route path="/kits" element={<KitsPage />} />
          <Route path="/library" element={<LibraryPage />} />
          <Route path="/recipes" element={<RecipesPage />} />
          <Route path="/recipes/:repo/:id" element={<RecipesPage />} />
          <Route path="/s/:repo/:pkg/:id/:role" element={<DesignerPage />} />
          <Route path="/s/:repo/:pkg/:id" element={<DesignerPage />} />
          <Route path="/repos" element={<ReposPage />} />
          <Route path="*" element={<Navigate to="/vault" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
