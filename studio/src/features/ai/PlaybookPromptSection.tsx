import { BookMarked } from 'lucide-react'
import { interpolateRecipeDefaults, usePlaybookPromptRecipes } from './usePlaybookRecipes'

export function PlaybookPromptSection({
  open,
  onSelect,
}: {
  open: boolean
  onSelect: (rendered: string) => void
}) {
  const recipes = usePlaybookPromptRecipes(open)
  if (recipes.length === 0) return null

  return (
    <div>
      <div className="mb-1 px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
        Playbook
      </div>
      <div className="space-y-1">
        {recipes.slice(0, 6).map((recipe) => (
          <button
            key={recipe.id}
            type="button"
            data-testid={`prompt-playbook-${recipe.slug}`}
            onClick={() => onSelect(interpolateRecipeDefaults(recipe))}
            className="flex w-full items-center gap-2 rounded-[8px] px-2 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] border border-[var(--signal-border)] bg-[var(--signal-bg)] text-[var(--signal)]">
              <BookMarked className="h-3 w-3" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-[var(--ink)]">{recipe.title}</span>
              <span className="block truncate text-[10px] text-[var(--ink-3)]">
                {recipe.summary || recipe.template_body}
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
