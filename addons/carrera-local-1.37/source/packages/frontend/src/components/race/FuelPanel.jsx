import {DriverPause} from '../VirtualDrivers.jsx'
import { useDevice } from '@/context/DeviceContext'
import { DriverPenalty } from '@addon/source/packages/frontend/src/components/ChaosPenalty.jsx'
import { createContext, useContext } from 'react'
import { useTranslation } from 'react-i18next'
import { Fuel, TriangleAlert } from 'lucide-react'
import { useFuelLevels } from '@addon/source/packages/frontend/src/hooks/useFuelTelemetry.js'

export const DriverFuelContext = createContext(null)

export function LiveDriverFuel({ children }) {
  const levels = useFuelLevels()
  return <DriverFuelContext.Provider value={levels}>{children}</DriverFuelContext.Provider>
}

function unavailableKey(fuel) {
  if (!fuel.fresh) return 'stale'
  if (!fuel.pitAvailable) return 'noPit'
  if (fuel.mode === 'off') return 'switchOn'
  if (fuel.mode === 'real') return 'useOn'
  return 'noData'
}

export function FuelStartHint({ fuel }) {
  const { t } = useTranslation('race')
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-amber-700 dark:text-amber-300">
      <TriangleAlert className="size-4 shrink-0" />
      {t('fuel.' + unavailableKey(fuel))}
    </p>
  )
}

export default function DriverFuel({ controller, name }) {
  const levels = useContext(DriverFuelContext)
  const device = useDevice()
  const event = device.raceEvents?.cars?.find(c => c.id === controller)
  const job = event?.options?.find(o => o.key === event.task)
  const action = event?.error ? 'CU prüfen' : event?.working ? (job?.label || 'Service')+' · '+event.remaining+' s' :
    job ? 'Zur Box · '+job.label : event?.fault || (event?.options?.some(o=>o.key==='wet') ? 'Regenreifen möglich' : event?.duel ? 'Duell · Tempo '+event.limit+'/'+event.base : null)
  const service = device.chaosPenalties?.find(p => p.controller === controller && p.separateVisit)
  const { t } = useTranslation('race')
  const fuel = Number.isInteger(controller) && levels?.[controller]
  if (!fuel) return <DriverPause controller={controller} />
  const { available, enabled, raw, inPit, low, mode } = fuel
  const valid = available && enabled
  const reading = valid ? t('fuel.value', { value: raw }) : t('fuel.noData')
  const state = !valid
    ? t('fuel.' + unavailableKey(fuel))
    : inPit
      ? service?.label || t('fuel.refuel')
      : low
        ? t(raw === 0 ? 'fuel.empty' : 'fuel.low')
        : t('fuel.onTrack')
  const label = [
    name,
    t('controllerSlot.controller', { number: controller + 1 }),
    t('fuel.mode', { mode: t('fuel.modes.' + mode) }),
  ].join(' · ')
  const color = low ? 'bg-red-500' : raw <= 5 ? 'bg-amber-500' : 'bg-emerald-500'
  return (
    <>
      <div
        data-testid={'driver-fuel-' + controller}
        title={[label, reading, state].join(' · ')}
        className="mt-1 flex items-center gap-1.5 text-xs font-semibold tabular-nums not-italic"
      >
        <Fuel
          className={'size-3.5 shrink-0 ' + (low ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground')}
          aria-hidden="true"
        />
        <div
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={15}
          aria-valuenow={valid ? raw : undefined}
          aria-valuetext={reading + ' · ' + state}
          className="h-2 w-16 min-w-4 overflow-hidden rounded-full bg-black/15 dark:bg-white/20"
        >
          <div
            className={'h-full rounded-full transition-[width] duration-300 ' + color}
            style={{ width: valid ? (100 * raw) / 15 + '%' : '0%' }}
          />
        </div>
        <span className={'shrink-0 ' + (low ? 'text-red-700 dark:text-red-300' : 'text-foreground')}>
          {valid ? raw + '/15' : mode === 'off' && fuel.fresh ? t('fuel.modes.off') : '—'}
        </span>
        {inPit ? (
          <span className="rounded bg-sky-600 px-1 text-[10px] font-bold text-white" aria-label={t('fuel.inPit')}>
            PIT
          </span>
        ) : (
          low && <TriangleAlert className="size-3.5 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
        )}
      </div>
      {action && <span data-live-service="" className="mt-1 inline-block rounded bg-amber-200 px-1.5 py-0.5 text-xs font-bold not-italic text-amber-950">{action}</span>}
      <DriverPenalty controller={controller} />
      <DriverPause controller={controller} />
    </>
  )
}
