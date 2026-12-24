import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CAR_SPECS } from '@racehubos/shared'
import { Button } from '@/components/ui/button'
import { useCatalogAddonTranslation } from '@addon/source/packages/frontend/src/addons/useCatalogAddonTranslation.js'

const API_URL = import.meta.env.VITE_API_URL || ''
const fields = ['brand', 'model', 'year', 'img', ...CAR_SPECS]
export default function ManualCatalogTransfer({ entry, parts, language }) {
  const { t, locale } = useCatalogAddonTranslation(language)
  const { t: carText } = useTranslation('cars')
  const [preview, setPreview] = useState(null)
  const [selected, setSelected] = useState({})
  const [tyres, setTyres] = useState({})
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const candidate = { ...entry, ...tyres }
  async function prepare() {
    setBusy(true)
    setMessage('')
    try {
      const response = await fetch(API_URL + '/api/catalog/lookup/' + encodeURIComponent(entry.serial))
      if (response.status !== 404 && !response.ok) throw new Error()
      const data = response.status === 404 ? null : (await response.json()).data
      setPreview({ existing: data })
      setSelected(data ? {} : { brand: true, model: true })
      setTyres({})
    } catch {
      setMessage(t('failed'))
    } finally {
      setBusy(false)
    }
  }
  async function transfer() {
    setBusy(true)
    setMessage('')
    try {
      const values = Object.fromEntries(
        fields.filter((field) => selected[field]).map((field) => [field, candidate[field]])
      )
      const response = await fetch(API_URL + '/api/addons/carrera-catalog/catalog/copy-to-manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serial: entry.serial, values, expectedUpdatedAt: preview.existing?.updatedAt ?? null }),
      })
      if (response.status === 409) {
        setPreview(null)
        setMessage(t('manualConflict'))
        return
      }
      if (!response.ok) throw new Error()
      setPreview(null)
      setMessage(t('manualCopied'))
    } catch {
      setMessage(t('failed'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="rounded border p-3 space-y-2" data-testid="manual-transfer">
      <h4 className="font-medium">{t('manualTransfer')}</h4>
      <p className="text-xs text-muted-foreground">{t('manualHelp')}</p>
      {!preview && (
        <Button type="button" data-testid="manual-transfer-prepare" disabled={busy} variant="outline" onClick={prepare}>
          {t('manualPrepare')}
        </Button>
      )}
      {preview && (
        <div data-testid="manual-transfer-preview" className="space-y-2">
          <p>{t(preview.existing ? 'manualExisting' : 'manualNew', { serial: entry.serial })}</p>
          {parts.length > 0 &&
            ['tyresFront', 'tyresRear'].map((field) => (
              <label className="block text-sm" key={field}>
                {carText('fields.' + field, { lng: locale })}
                <select
                  data-testid={'manual-transfer-' + field}
                  className="block rounded border border-border bg-background p-1"
                  value={tyres[field] || ''}
                  onChange={(event) => {
                    setTyres((previous) => ({ ...previous, [field]: event.target.value }))
                    setSelected((previous) => ({ ...previous, [field]: !!event.target.value }))
                  }}
                >
                  <option value="">{t('manualNoTyre')}</option>
                  {parts
                    .filter(
                      (part) => !part.axle || (part.axle === 'front' ? field === 'tyresFront' : field === 'tyresRear')
                    )
                    .map((part) => (
                      <option key={part.articleNumber} value={'Carrera ' + part.articleNumber}>
                        {part.articleNumber} · {part.title}
                      </option>
                    ))}
                </select>
              </label>
            ))}
          {fields
            .filter(
              (field) =>
                candidate[field] != null &&
                candidate[field] !== '' &&
                ['string', 'number'].includes(typeof candidate[field])
            )
            .map((field) => (
              <label className="block rounded border p-2 text-sm" key={field}>
                <input
                  type="checkbox"
                  data-testid={'manual-transfer-field-' + field}
                  checked={!!selected[field]}
                  disabled={!preview.existing && ['brand', 'model'].includes(field)}
                  onChange={(event) => setSelected((previous) => ({ ...previous, [field]: event.target.checked }))}
                />{' '}
                {field === 'img'
                  ? carText('common:photo.label', { lng: locale })
                  : carText('fields.' + field, { lng: locale })}
                <span className="block">
                  {t('manualCurrent')}: {String(preview.existing?.[field] ?? '—')}
                </span>
                <span className="block">
                  {t('manualProposed')}: {String(candidate[field])}
                </span>
              </label>
            ))}
          <Button
            type="button"
            data-testid="manual-transfer-confirm"
            disabled={busy || !Object.values(selected).some(Boolean)}
            onClick={transfer}
          >
            {t('manualConfirm')}
          </Button>{' '}
          <Button type="button" variant="outline" disabled={busy} onClick={() => setPreview(null)}>
            {t('cancel')}
          </Button>
        </div>
      )}
      {message && (
        <p role="status" data-testid="manual-transfer-message">
          {message}
        </p>
      )}
    </section>
  )
}
