import { useEffect, useState } from 'react'
import { listPromptRecipes, type PromptRecipeDTO } from '../../api/endpoints/playbook'

export function interpolateRecipeDefaults(recipe: PromptRecipeDTO): string {
  let out = recipe.template_body
  for (const v of recipe.variables ?? []) {
    const val = v.default || v.options?.[0] || ''
    if (val) out = out.replaceAll(`{{${v.name}}}`, val)
  }
  return out
}

export function usePlaybookPromptRecipes(enabled: boolean): PromptRecipeDTO[] {
  const [recipes, setRecipes] = useState<PromptRecipeDTO[]>([])

  useEffect(() => {
    if (!enabled) return
    const ctrl = new AbortController()
    listPromptRecipes({}, ctrl.signal)
      .then((res) => setRecipes(res.items ?? []))
      .catch(() => {
        // Offline or mocked test environments gracefully fall back to built-in templates.
      })
    return () => ctrl.abort()
  }, [enabled])

  return recipes
}
