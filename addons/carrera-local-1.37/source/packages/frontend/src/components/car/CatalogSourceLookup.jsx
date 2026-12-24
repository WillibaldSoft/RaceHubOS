import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CAR_SPECS } from '@racehubos/shared'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import CatalogLookup from '@addon/source/packages/frontend/src/components/car/CatalogLookup.jsx'
import ManualCatalogTransfer from '@addon/source/packages/frontend/src/components/car/ManualCatalogTransfer.jsx'
import { notifyCatalogAddonChanged, useCatalogAddon } from '@addon/source/packages/frontend/src/addons/useCatalogAddon.js'
import { useCatalogAddonTranslation } from '@addon/source/packages/frontend/src/addons/useCatalogAddonTranslation.js'

const API_URL = import.meta.env.VITE_API_URL || ''
const endpoint = API_URL + '/api/addons/carrera-catalog/catalog'
const fields = ['serial', 'brand', 'model', 'year', 'img', ...CAR_SPECS]

/** Removing/disabling the provider unmounts it and renders the original lookup. */
export default function CatalogSourceLookup(props) {
  const addon = useCatalogAddon()
  if (!addon.enabled) return <CatalogLookup {...props} />
  return <SourceSelection {...props} language={addon.language || 'auto'} />
}
function SourceSelection(props) {
  const { t } = useCatalogAddonTranslation(props.language)
  const [source, setSource] = useState('manual')
  return (
    <section className="space-y-3">
      <label className="block text-sm">
        {t('source')}
        <select
          data-testid="catalog-source"
          value={source}
          onChange={(event) => setSource(event.target.value)}
          className="block rounded border border-border bg-background p-2"
        >
          <option value="manual">{t('manual')}</option>
          <option value="carrera">{t('carrera')}</option>
        </select>
      </label>
      {source === 'manual' ? <CatalogLookup {...props} /> : <ProviderLookup {...props} />}
    </section>
  )
}
function ProviderLookup({ serial, onSerial, onApply, language }) {
  const { t, locale } = useCatalogAddonTranslation(language)
  const { t: carText } = useTranslation('cars')
  const { t: catalogText } = useTranslation('catalog')
  const [entry, setEntry] = useState(null)
  const [resultSerial, setResultSerial] = useState('')
  const [parts, setParts] = useState([])
  const [selected, setSelected] = useState({})
  const [status, setStatus] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [revision, setRevision] = useState(0)
  async function request(path, method = 'GET') {
    const response = await fetch(endpoint + path, { method })
    const body = await response.json()
    if (!response.ok || !body.success) {
      if (response.status === 404) notifyCatalogAddonChanged()
      throw new Error()
    }
    return body.data
  }
  useEffect(() => {
    let active = true
    let timer
    async function load() {
      try {
        const response = await fetch(endpoint + '/status')
        const body = await response.json()
        if (!response.ok || !body.success) throw new Error()
        if (!active) return
        setStatus(body.data)
        if (body.data.running) timer = setTimeout(load, 1000)
      } catch {
        if (active) {
          setError(true)
          notifyCatalogAddonChanged()
        }
      }
    }
    load()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [revision])
  async function run(action) {
    setBusy(true)
    setError(false)
    try {
      await action()
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  function lookup() {
    return run(async () => {
      setEntry(null)
      const result = await request('/lookup/' + encodeURIComponent(serial.trim()))
      setEntry(result.entry)
      setResultSerial(serial.trim())
      setParts(result.tyres?.parts || [])
      setSelected({})
    })
  }
  return (
    <section data-testid="carrera-lookup" className="space-y-3 rounded border p-3">
      <p className="text-sm">{t('offlineHelp')}</p>
      <p role="status" data-testid="carrera-status">
        {t(status?.running ? 'updating' : 'cached', {
          count: status?.count || 0,
          current: status?.processed || 0,
          total: status?.total || 0,
        })}
      </p>
      {status?.error && <p role="alert">{t('updateFailed')}</p>}
      <Button
        type="button"
        data-testid="carrera-update"
        variant="outline"
        disabled={busy || status?.running}
        onClick={() =>
          run(async () => {
            await request('/update', 'POST')
            setRevision((value) => value + 1)
          })
        }
      >
        {t('update')}
      </Button>
      <label className="block">
        {catalogText('serial', { lng: locale })}
        <Input
          data-testid="car-serial"
          value={serial}
          onChange={(event) => {
            setEntry(null)
            setParts([])
            setSelected({})
            onSerial(event.target.value)
          }}
        />
      </label>
      <Button type="button" data-testid="carrera-search" disabled={!serial.trim() || busy} onClick={lookup}>
        {t('lookup')}
      </Button>
      {error && <p role="alert">{t('failed')}</p>}
      {entry && (resultSerial === serial.trim() || entry.serial === serial.trim()) && (
        <div data-testid="carrera-result" className="space-y-2">
          <p>
            {entry.brand} · {entry.model}
          </p>
          <p className="text-xs text-muted-foreground">{t('applyHelp')}</p>
          {fields
            .filter((field) => entry[field] != null && ['string', 'number'].includes(typeof entry[field]))
            .map((field) => (
              <label className="flex gap-2" key={field}>
                <input
                  type="checkbox"
                  data-testid={'carrera-apply-' + field}
                  checked={!!selected[field]}
                  onChange={(event) => setSelected((previous) => ({ ...previous, [field]: event.target.checked }))}
                />
                {field === 'serial'
                  ? catalogText('serial', { lng: locale })
                  : field === 'img'
                    ? catalogText('common:photo.label', { lng: locale })
                    : carText('fields.' + field, { lng: locale })}
                : {entry[field]}
              </label>
            ))}
          <Button
            type="button"
            data-testid="carrera-apply"
            onClick={() =>
              onApply(
                Object.fromEntries(fields.filter((field) => selected[field]).map((field) => [field, entry[field]]))
              )
            }
          >
            {catalogText('apply', { lng: locale })}
          </Button>
          <h4 className="font-medium">{t('tyres')}</h4>
          <p className="text-xs text-muted-foreground">{t('tyresHelp')}</p>
          <Button
            type="button"
            data-testid="carrera-tyres"
            variant="outline"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const data = await request('/tyres/' + encodeURIComponent(entry.serial), 'POST')
                setParts(data.parts || [])
              })
            }
          >
            {t('checkTyres')}
          </Button>
          {!parts.length && <p>{t('noTyres')}</p>}
          {parts.map((part) => (
            <div className="rounded border p-2 space-y-1" key={part.articleNumber}>
              <p>
                {part.articleNumber} · {part.title}
              </p>
              <div className="flex gap-2">
                {['tyresFront', 'tyresRear']
                  .filter(
                    (field) => !part.axle || (part.axle === 'front' ? field === 'tyresFront' : field === 'tyresRear')
                  )
                  .map((field) => (
                    <Button
                      type="button"
                      key={field}
                      data-testid={'carrera-tyre-' + field}
                      onClick={() => onApply({ [field]: 'Carrera ' + part.articleNumber })}
                    >
                      {t(field === 'tyresFront' ? 'applyFront' : 'applyRear')}
                    </Button>
                  ))}
              </div>
            </div>
          ))}
          <ManualCatalogTransfer key={entry.serial} entry={entry} parts={parts} language={language} />
        </div>
      )}
    </section>
  )
}
