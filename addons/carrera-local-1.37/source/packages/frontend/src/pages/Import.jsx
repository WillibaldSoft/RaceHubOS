import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

const API = `${import.meta.env.VITE_API_URL || ''}/api/data/cockpit`
const groups = ['drivers', 'cars', 'tracks', 'sessions', 'results', 'laps']
function label(row) {
  return row.data.name || [row.data.brand, row.data.model].filter(Boolean).join(' ') || row.key.slice(0, 10)
}
// A single index per group serves all visible cells and reference validation.
function LinkChoice({ options, title, empty, value, disabled, onChange, t, target = false }) {
  const display = (text) => (target ? t('link', { name: text }) : text)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const size = 80
  const large = options.size > size
  const matches = useMemo(() => {
    if (!large) return null
    const term = query.toLowerCase().trim()
    return term ? [...options].filter(([, text]) => text.toLowerCase().includes(term)) : null
  }, [large, options, query])
  const count = matches?.length ?? options.size
  const current = Math.min(page, Math.max(0, Math.ceil(count / size) - 1))
  const visible = []
  let index = 0
  for (const pair of matches || options) {
    if (index++ < current * size) continue
    if (pair[0] !== value) visible.push(pair)
    if (index >= (current + 1) * size) break
  }
  return (
    <div className="min-w-44">
      {large && !disabled && (
        <div className="flex items-center gap-1 mb-1">
          <Input
            type="search"
            aria-label={title + ' · ' + t('common:search')}
            placeholder={t('common:search')}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setPage(0)
            }}
          />
          <button type="button" aria-label={t('previous')} disabled={!current} onClick={() => setPage(current - 1)}>
            ‹
          </button>
          <span>
            {current + 1}/{Math.max(1, Math.ceil(count / size))}
          </span>
          <button
            type="button"
            aria-label={t('next')}
            disabled={(current + 1) * size >= count}
            onClick={() => setPage(current + 1)}
          >
            ›
          </button>
        </div>
      )}
      <select
        aria-label={title}
        className="h-9 w-full max-w-64 rounded-md border bg-background px-2"
        disabled={disabled}
        value={value || ''}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{empty}</option>
        {value && options.has(value) && <option value={value}>{display(options.get(value))}</option>}
        {!disabled &&
          visible.map(([id, text]) => (
            <option key={id} value={id}>
              {display(text)}
            </option>
          ))}
      </select>
    </div>
  )
}
function Field({ field, value, rows, busy, onChange, t }) {
  if (field.type === 'boolean')
    return (
      <Checkbox aria-label={t(`fields.${field.name}`)} checked={!!value} disabled={busy} onCheckedChange={onChange} />
    )
  if (field.type === 'reference' || field.type === 'choice') {
    const options =
      field.type === 'reference'
        ? rows[field.group]
        : new Map(field.values.map((value) => [value, t(`types.${value}`)]))
    return (
      <LinkChoice
        title={t(`fields.${field.name}`)}
        options={options}
        disabled={busy}
        value={value}
        empty={t('unresolved')}
        onChange={onChange}
        t={t}
      />
    )
  }
  return (
    <Input
      aria-label={t(`fields.${field.name}`)}
      type={['integer', 'number'].includes(field.type) ? 'number' : 'text'}
      step={field.type === 'integer' ? '1' : 'any'}
      min={field.min}
      max={field.max}
      required={field.required}
      className="min-w-36"
      value={value ?? ''}
      disabled={busy}
      onChange={(event) =>
        onChange(
          ['integer', 'number'].includes(field.type)
            ? event.target.value === ''
              ? null
              : Number(event.target.value)
            : event.target.value,
        )
      }
    />
  )
}
export default function Import() {
  const { t } = useTranslation('cockpit')
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)
  const [importCatalog, setImportCatalog] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [message, setMessage] = useState('')
  const [completed, setCompleted] = useState(false)
  const [activeGroup, setActiveGroup] = useState('drivers')
  const [pages, setPages] = useState({})
  const pageSize = 25
  async function run(action) {
    setBusy(true)
    setMessage('')
    try {
      await action()
    } catch {
      setMessage(t('failed'))
    } finally {
      setBusy(false)
    }
  }
  async function read() {
    const body = new FormData()
    body.append('file', file)
    const response = await fetch(API + '/preview', { method: 'POST', body })
    const result = await response.json()
    if (!response.ok || !result.success) throw new Error()
    setPreview(result.data)
    setPages({})
    setImportCatalog(false)
    setActiveGroup('drivers')
    setConfirmed(false)
    setCompleted(false)
  }
  function change(group, key, update) {
    setConfirmed(false)
    setPreview((previous) => ({
      ...previous,
      rows: {
        ...previous.rows,
        [group]: previous.rows[group].map((row) => (row.key === key ? update(row) : row)).filter(Boolean),
      },
    }))
  }
  const references = useMemo(() => {
    if (!preview) return null
    const referenced = new Set(
      Object.values(preview.fields)
        .flat()
        .filter((field) => field.type === 'reference')
        .map((field) => field.group),
    )
    return Object.fromEntries(
      [...referenced].map((group) => [group, new Map(preview.rows[group].map((row) => [row.key, label(row)]))]),
    )
  }, [preview])
  const targets = useMemo(
    () => new Map((preview?.targets[activeGroup] || []).map((target) => [target.id, target.label])),
    [preview?.targets, activeGroup],
  )
  const unresolved = useMemo(
    () =>
      !!preview &&
      groups.some((group) => {
        const fields = preview.fields[group].filter((field) => field.type === 'reference')
        return (
          fields.length > 0 &&
          preview.rows[group].some(
            (row) => !row.targetId && fields.some((field) => !references[field.group].has(row.data[field.name])),
          )
        )
      }),
    [preview, references],
  )
  async function commit() {
    const rows = Object.fromEntries(
      groups.map((group) => [
        group,
        preview.rows[group].map(({ key, data, targetId, includeImage, catalogSerial }) => ({
          key,
          data,
          targetId,
          includeImage,
          catalogSerial,
        })),
      ]),
    )
    const response = await fetch(API + '/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: preview.id, rows, confirmed, importCatalog }),
    })
    const result = await response.json()
    if (response.status === 409) {
      setConfirmed(false)
      setMessage(t('stale'))
      return
    }
    if (!response.ok || !result.success) throw new Error()
    setCompleted(true)
    setPreview(null)
    setMessage(
      t('done', { backup: result.data.backupFile }) +
        (importCatalog
          ? ' ' +
            t('catalogDone', { added: result.data.counts.catalogImported, skipped: result.data.counts.catalogSkipped })
          : ''),
    )
  }
  return (
    <div className="p-6 space-y-4" data-testid="cockpit-import-page">
      <h1 className="text-2xl font-bold">{t('title')}</h1>
      <Card>
        <CardHeader>
          <CardTitle>{t('upload')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p>{t('help')}</p>
          <p className="text-sm text-muted-foreground">{t('scope')}</p>
          <Input
            aria-label={t('upload')}
            data-testid="cockpit-file"
            type="file"
            accept=".zip,application/zip"
            disabled={busy}
            onChange={(event) => {
              setFile(event.target.files?.[0] || null)
              setPreview(null)
              setConfirmed(false)
              setMessage('')
              setCompleted(false)
            }}
          />
          <Button
            data-testid="cockpit-preview"
            disabled={!file || busy || file.size > 180 * 1024 * 1024}
            onClick={() => run(read)}
          >
            {t('preview')}
          </Button>
        </CardContent>
      </Card>
      {preview && (
        <Card>
          <CardHeader>
            <CardTitle>{t('review')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p>{t('reviewHelp')}</p>
            <p className="text-sm text-muted-foreground">{t('linksHelp')}</p>
            <Tabs value={activeGroup} onValueChange={setActiveGroup}>
              <TabsList className="flex flex-wrap h-auto">
                {groups.map((group) => (
                  <TabsTrigger data-testid={`cockpit-tab-${group}`} key={group} value={group}>
                    {t(`groups.${group}`)} ({preview.rows[group].length})
                  </TabsTrigger>
                ))}
              </TabsList>
              {groups
                .filter((group) => group === activeGroup)
                .map((group) => (
                  <TabsContent key={group} value={group}>
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>{t('action')}</TableHead>
                            {preview.fields[group].map((field) => (
                              <TableHead key={field.name}>{t(`fields.${field.name}`)}</TableHead>
                            ))}
                            {group === 'cars' && importCatalog && <TableHead>{t('catalogSerial')}</TableHead>}
                            {['drivers', 'cars', 'tracks'].includes(group) && <TableHead>{t('image')}</TableHead>}
                            <TableHead>{t('remove')}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {preview.rows[group]
                            .slice((pages[group] || 0) * pageSize, ((pages[group] || 0) + 1) * pageSize)
                            .map((row) => (
                              <TableRow key={row.key} data-testid={`cockpit-row-${group}`}>
                                <TableCell>
                                  <LinkChoice
                                    target
                                    options={targets}
                                    title={t('action')}
                                    empty={t('create')}
                                    t={t}
                                    disabled={busy || row.lockedTarget}
                                    value={row.targetId}
                                    onChange={(targetId) => change(group, row.key, (item) => ({ ...item, targetId }))}
                                  />
                                </TableCell>
                                {preview.fields[group].map((field) => (
                                  <TableCell key={field.name}>
                                    <Field
                                      field={field}
                                      value={row.data[field.name]}
                                      rows={references}
                                      busy={busy || (!!row.targetId && !(group === 'cars' && importCatalog))}
                                      t={t}
                                      onChange={(value) =>
                                        change(group, row.key, (item) => ({
                                          ...item,
                                          includeImage: field.name === 'img' ? false : item.includeImage,
                                          data: { ...item.data, [field.name]: value },
                                        }))
                                      }
                                    />
                                  </TableCell>
                                ))}
                                {group === 'cars' && importCatalog && (
                                  <TableCell>
                                    <Input
                                      aria-label={t('catalogSerial')}
                                      data-testid="cockpit-catalog-serial"
                                      value={row.catalogSerial || ''}
                                      disabled={busy}
                                      onChange={(event) =>
                                        change(group, row.key, (item) => ({
                                          ...item,
                                          catalogSerial: event.target.value,
                                        }))
                                      }
                                    />
                                  </TableCell>
                                )}
                                {['drivers', 'cars', 'tracks'].includes(group) && (
                                  <TableCell>
                                    {row.hasImage && (
                                      <label className="flex items-center gap-2">
                                        <img
                                          className="max-w-20 max-h-20 object-contain"
                                          src={`${API}/preview/${preview.id}/image/${row.key}`}
                                          alt=""
                                        />
                                        <Checkbox
                                          aria-label={t('image')}
                                          disabled={busy || (!!row.targetId && !(group === 'cars' && importCatalog))}
                                          checked={row.includeImage}
                                          onCheckedChange={(value) =>
                                            change(group, row.key, (item) => ({ ...item, includeImage: value }))
                                          }
                                        />
                                      </label>
                                    )}
                                  </TableCell>
                                )}
                                <TableCell>
                                  <Button
                                    variant="outline"
                                    disabled={busy}
                                    onClick={() => change(group, row.key, () => null)}
                                  >
                                    {t('remove')}
                                  </Button>
                                </TableCell>
                              </TableRow>
                            ))}
                        </TableBody>
                      </Table>
                    </div>
                    <div className="flex gap-3 items-center py-3">
                      <Button
                        variant="outline"
                        disabled={busy || !(pages[group] > 0)}
                        onClick={() => setPages((previous) => ({ ...previous, [group]: (previous[group] || 0) - 1 }))}
                      >
                        {t('previous')}
                      </Button>
                      <span>
                        {t('page', {
                          page: (pages[group] || 0) + 1,
                          count: Math.max(1, Math.ceil(preview.rows[group].length / pageSize)),
                        })}
                      </span>
                      <Button
                        variant="outline"
                        disabled={busy || ((pages[group] || 0) + 1) * pageSize >= preview.rows[group].length}
                        onClick={() => setPages((previous) => ({ ...previous, [group]: (previous[group] || 0) + 1 }))}
                      >
                        {t('next')}
                      </Button>
                    </div>
                    {!preview.rows[group].length && <p>{t('empty')}</p>}
                  </TabsContent>
                ))}
            </Tabs>
            <label className="flex items-center gap-2">
              <Checkbox
                data-testid="cockpit-catalog-option"
                checked={importCatalog}
                disabled={busy || !preview.catalogAvailable}
                onCheckedChange={(value) => {
                  setImportCatalog(value === true)
                  setConfirmed(false)
                }}
              />
              {t('catalogOption')}
            </label>
            <p>{t(preview.catalogAvailable ? 'catalogHelp' : 'catalogUnavailable')}</p>
            {unresolved && <p role="alert">{t('unresolvedHelp')}</p>}
            <label className="flex items-center gap-2">
              <Checkbox
                data-testid="cockpit-confirm"
                checked={confirmed}
                disabled={busy || unresolved}
                onCheckedChange={setConfirmed}
              />
              {t('confirm')}
            </label>
            <Button
              data-testid="cockpit-import"
              disabled={
                busy ||
                !confirmed ||
                unresolved ||
                (importCatalog && preview.rows.cars.some((row) => !row.catalogSerial?.trim()))
              }
              onClick={() => run(commit)}
            >
              {t('import')}
            </Button>
          </CardContent>
        </Card>
      )}
      {busy && <p role="status">{t('busy')}</p>}
      {message && <p role={completed ? 'status' : 'alert'}>{message}</p>}
    </div>
  )
}
