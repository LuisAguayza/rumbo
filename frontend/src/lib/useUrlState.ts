import { useSearchParams } from 'react-router'

/**
 * Los filtros y la vista de una pantalla viven en la URL: se pueden compartir y
 * sobreviven a recargar. Un valor vacío (o el de por omisión) se quita de la URL.
 */
export function useUrlState<K extends string>(keys: readonly K[]) {
  const [searchParams, setSearchParams] = useSearchParams()
  const values = Object.fromEntries(keys.map((key) => [key, searchParams.get(key) ?? ''])) as Record<K, string>
  function set(key: K, value: string) {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (value) next.set(key, value)
        else next.delete(key)
        return next
      },
      { replace: true },
    )
  }
  return [values, set] as const
}
