import { useEffect, useState } from 'react'

const API_URL = import.meta.env.VITE_API_URL || ''
const eventName = 'racehubos:catalog-addon-changed'
export function notifyCatalogAddonChanged() {
  window.dispatchEvent(new Event(eventName))
  try {
    localStorage.setItem(eventName, String(Date.now()))
  } catch {
    /* Local status still refreshes. */
  }
}
export function useCatalogAddon(revision = 0) {
  const [state, setState] = useState({ installed: false, enabled: false, loading: true })
  useEffect(() => {
    const controller = new AbortController()
    let generation = 0
    async function load() {
      const current = ++generation
      try {
        const response = await fetch(`${API_URL}/api/addons/carrera-catalog`, { signal: controller.signal })
        const body = await response.json()
        if (!response.ok || !body.success) throw new Error()
        if (!controller.signal.aborted && current === generation) setState({ ...body.data, loading: false })
      } catch {
        if (!controller.signal.aborted && current === generation)
          setState({ installed: false, enabled: false, loading: false, error: true })
      }
    }
    const storage = (event) => {
      if (event.key === eventName) load()
    }
    load()
    window.addEventListener(eventName, load)
    window.addEventListener('focus', load)
    window.addEventListener('storage', storage)
    return () => {
      controller.abort()
      window.removeEventListener(eventName, load)
      window.removeEventListener('focus', load)
      window.removeEventListener('storage', storage)
    }
  }, [revision])
  return state
}
