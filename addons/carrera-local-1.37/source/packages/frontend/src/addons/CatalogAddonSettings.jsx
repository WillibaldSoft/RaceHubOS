import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { notifyCatalogAddonChanged, useCatalogAddon } from '@addon/source/packages/frontend/src/addons/useCatalogAddon.js'

const API_URL = import.meta.env.VITE_API_URL || ''
export default function CatalogAddonSettings() {
  const { t } = useTranslation('catalogAddon')
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const state = useCatalogAddon(revision)
  async function change(method, endpoint, data) {
    setBusy(true)
    setError(false)
    try {
      const body = typeof data === 'function' ? await data() : data
      const response = await fetch(`${API_URL}/api/addons/carrera-catalog${endpoint}`, {
        method,
        ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
      })
      if (!response.ok) throw new Error()
      notifyCatalogAddonChanged()
      setRevision((value) => value + 1)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="space-y-3" data-testid="catalog-addon-settings">
      <p>{t('description')}</p>
      <p role="status">
        {t(
          state.loading
            ? 'loading'
            : state.error
              ? 'failed'
              : !state.installed
                ? 'notInstalled'
                : !state.compatible
                  ? 'incompatible'
                  : state.enabled
                    ? 'enabled'
                    : 'disabled'
        )}
      </p>
      <p>{t('installHelp')}</p>
      {state.installed && (
        <p>
          {t('language')}: {state.language === 'auto' ? t('followLanguage') : state.language}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          data-testid="catalog-addon-toggle"
          disabled={busy || state.loading || !state.compatible}
          onClick={() => change('PUT', '', { enabled: !state.enabled })}
        >
          {t(state.enabled ? 'disable' : 'enable')}
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => setRevision((value) => value + 1)}>
          {t('refresh')}
        </Button>
      </div>
      {error && <p role="alert">{t('failed')}</p>}
    </section>
  )
}
