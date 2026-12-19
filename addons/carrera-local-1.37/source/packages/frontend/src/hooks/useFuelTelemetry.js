import { useEffect, useState } from 'react'
import { useDevice } from '@/context/DeviceContext'
import { fuelTelemetry } from '@addon/source/packages/frontend/src/lib/fuelTelemetry.mjs'

// One freshness deadline for all six controllers. No polling per driver.
export function useFuelLevels() {
  const { connected, socketConnected, cuStatus, lastStatusAt } = useDevice()
  const [, refresh] = useState(0)
  useEffect(() => {
    if (!connected || !socketConnected || !Number.isFinite(lastStatusAt)) return
    const delay = lastStatusAt + 5001 - Date.now()
    if (delay <= 0) return
    const timer = setTimeout(() => refresh((n) => n + 1), delay)
    return () => clearTimeout(timer)
  }, [connected, socketConnected, lastStatusAt])
  const now = Date.now()
  return Array.from({ length: 6 }, (_, controller) =>
    fuelTelemetry({ connected, socketConnected, status: cuStatus, receivedAt: lastStatusAt, now, controller }),
  )
}
