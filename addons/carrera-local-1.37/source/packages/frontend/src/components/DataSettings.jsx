import { tx, useExtensions, locale } from '@addon/source/packages/frontend/src/i18n/extensions.js'
import { useEffect, useState } from 'react'
const base = `${import.meta.env.VITE_API_URL || ''}/api/data`
async function request(route, body) {
  const response = await fetch(
    base + route,
    body instanceof FormData
      ? { method: 'POST', body }
      : body === undefined
        ? {}
        : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
  )
  let data
  try {
    data = await response.json()
  } catch {
    throw new Error(tx('Keine gültige Antwort vom Datensicherungsdienst. Bitte Anwendung und Verbindung prüfen.'))
  }
  if (!response.ok || !data.success) throw new Error(tx(data.error || 'Vorgang fehlgeschlagen.'))
  return data
}
export default function DataSettings() {
  useExtensions()
  const [files, setFiles] = useState([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(() => sessionStorage.getItem('racehub:data-message') || '')
  const [restorePreview, setRestorePreview] = useState(null)
  const [restoreConfirm, setRestoreConfirm] = useState(false)
  async function refresh() {
    const data = await request('/backups')
    setFiles(data.data)
  }
  useEffect(() => {
    sessionStorage.removeItem('racehub:data-message')
    refresh().catch((e) => setMessage(e.message))
  }, [])
  async function run(action) {
    setBusy(true)
    setMessage(tx('Bitte warten …'))
    try {
      await action()
    } catch (e) {
      sessionStorage.removeItem('racehub:data-message')
      setMessage(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="rounded-xl border bg-card p-5 space-y-5" aria-label={tx('Datensicherung und Datenübernahme')}>
      <h2 className="text-xl font-semibold">{tx('Datensicherung und Rücksicherung')}</h2>
      <p className="text-sm text-muted-foreground">
        {tx(
          'Sichert Fahrer, Autos, Strecken, Teams, Sitzungen, Runden, Einstellungen und hochgeladene Bilder. Eine lokale Kopie bleibt auf diesem Rechner; lade zusätzlich eine Datei für einen anderen Datenträger herunter. Programme, Node und Piper-Sprachmodelle sind nicht enthalten. Für Sicherung, Rücksicherung und Import zuerst alle Sitzungen beenden. Diese Funktionen sind lokal am Rennrechner über localhost verfügbar.'
        )}
      </p>
      <button
        className="rounded bg-primary text-primary-foreground px-4 py-2"
        disabled={busy}
        onClick={() =>
          run(async () => {
            await request('/backup', {})
            await refresh()
            setMessage(tx('Datensicherung erstellt. Über „Herunterladen“ auf einem weiteren Datenträger sichern.'))
          })
        }
      >
        {tx('Datensicherung erstellen')}
      </button>
      {files.length > 0 && (
        <details>
          <summary className="cursor-pointer">
            {tx('Vorhandene Sicherungen (')}
            {files.length})
          </summary>
          <ul className="mt-2 space-y-2 max-h-48 overflow-auto">
            {files.map((name) => (
              <li className="flex gap-3 flex-wrap text-sm" key={name}>
                <span>{name}</span>
                <a className="text-primary underline" href={`${base}/download/${encodeURIComponent(name)}`} download>
                  {tx('Herunterladen')}
                </a>
                <button
                  className="underline"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const response = await fetch(`${base}/download/${encodeURIComponent(name)}`)
                      if (!response.ok) throw new Error(tx('Sicherung nicht lesbar.'))
                      const backup = await response.json()
                      setRestoreConfirm(false)
                      setRestorePreview(await request('/restore/preview', { backup }))
                      setMessage(tx('Sicherung geprüft. Vorschau vor dem Ersetzen kontrollieren.'))
                    })
                  }
                >
                  {tx('Rücksicherung prüfen')}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="border-t pt-4 space-y-3">
        <h3 className="font-semibold">{tx('RaceHubOS-Sicherung zurückspielen')}</h3>
        <label className="block">
          {tx('Sicherungsdatei auswählen')}{' '}
          <input
            aria-label={tx('RaceHubOS-Sicherungsdatei')}
            type="file"
            accept=".json"
            disabled={busy}
            onChange={(e) =>
              run(async () => {
                const file = e.target.files?.[0]
                setRestorePreview(null)
                setRestoreConfirm(false)
                if (!file) return
                if (file.size > 50 * 1024 * 1024) throw new Error(tx('Sicherung größer als 50 MB.'))
                let backup
                try {
                  backup = JSON.parse(await file.text())
                } catch {
                  throw new Error(tx('Die Datei ist keine lesbare RaceHubOS-JSON-Sicherung.'))
                }
                setRestorePreview(await request('/restore/preview', { backup }))
                setMessage(tx('Sicherung geprüft. Bitte die Vorschau kontrollieren.'))
              })
            }
          />
        </label>
        {restorePreview && (
          <div className="rounded border p-3 space-y-3">
            <p>
              {tx('Sicherung vom')} {new Date(restorePreview.summary.createdAt).toLocaleString(locale())} ·{' '}
              {restorePreview.summary.images} {tx('Bilder')}
            </p>
            <p className="text-sm">
              {Object.entries(restorePreview.summary.counts)
                .filter(([key]) => ['Driver', 'Car', 'Track', 'Session', 'Lap', 'Preference'].includes(key))
                .map(
                  ([key, n]) =>
                    `${{ Driver: tx('Fahrer'), Car: tx('Autos'), Track: tx('Strecken'), Session: tx('Sitzungen'), Lap: tx('Runden'), Preference: tx('Einstellungen') }[key]}: ${n}`
                )
                .join(' · ')}
            </p>
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={restoreConfirm} onChange={(e) => setRestoreConfirm(e.target.checked)} />
              {tx(
                'Ich möchte den aktuellen RaceHubOS-Datenbestand einschließlich Bildern und Einstellungen durch diese Sicherung ersetzen.'
              )}
            </label>
            <p className="text-sm text-muted-foreground">
              {tx(
                'Vorher wird automatisch eine zusätzliche Sicherung des aktuellen Bestands erstellt. Ungültige oder inkompatible Dateien werden abgewiesen.'
              )}
            </p>
            <button
              className="rounded bg-red-700 text-white px-4 py-2"
              disabled={busy || !restoreConfirm}
              onClick={() =>
                run(async () => {
                  sessionStorage.setItem(
                    'racehub:data-message',
                    tx('Rücksicherung erfolgreich. Der vorherige Datenbestand ist als zusätzliche Sicherung vorhanden.')
                  )
                  await request('/restore', { id: restorePreview.id, confirmed: true })
                  window.location.reload()
                })
              }
            >
              {tx('Bestätigte Rücksicherung ausführen')}
            </button>
          </div>
        )}
      </div>
      {message && <p role="status">{tx(message)}</p>}
    </section>
  )
}
