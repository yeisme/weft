import { useQuery } from '@tanstack/react-query'

/** The words of a file, read once and kept for a minute. */
export function useFileText(src: string, enabled = true) {
  return useQuery({
    queryKey: ['vault', 'text', src],
    queryFn: async ({ signal }) => {
      const res = await fetch(src, { signal, credentials: 'same-origin' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.text()
    },
    staleTime: 60_000, retry: false, enabled,
  })
}
