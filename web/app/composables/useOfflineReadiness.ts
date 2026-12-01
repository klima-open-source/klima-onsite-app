/**
 * Whether this phone is ready for a day without signal: the field screens are
 * kept on it. Client-only: the check reads the device. Call `check()` from
 * `onMounted`. Installing has its own composable, `useInstallApp`.
 */

interface OfflineReadiness {
  /** The field screens are stored on the phone. */
  pagesStored: boolean
}

export function useOfflineReadiness() {
  const readiness = useState<OfflineReadiness | null>('offline:readiness', () => null)

  async function check(): Promise<void> {
    const cache = 'caches' in window ? await caches.open(FIELD_PAGES_CACHE) : null
    const stored = cache ? await cache.keys() : []

    readiness.value = {
      pagesStored: FIELD_PAGES.every((page) =>
        stored.some((request) => new URL(request.url).pathname === page),
      ),
    }
  }

  return { readiness, check }
}
