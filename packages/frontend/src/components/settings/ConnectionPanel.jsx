import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { io } from 'socket.io-client'
import ControlUnitPanel from '@/components/settings/ControlUnitPanel'

const WS_URL = import.meta.env.VITE_WS_URL || ''

export default function ConnectionPanel() {
  const { t } = useTranslation('settings')
  const [logs, setLogs] = useState([])

  const pending = useRef([])
  const flush = useRef(null)
  const clear = () => {
    pending.current = []
    clearTimeout(flush.current)
    flush.current = null
    setLogs([])
  }

  const addLogEntry = (message) => {
    const timestamp = new Date().toLocaleTimeString()
    const batch = pending.current
    batch.push({ time: timestamp, message })
    if (batch.length > 100) batch.shift()
    if (flush.current !== null) return
    flush.current = setTimeout(() => {
      pending.current = []
      flush.current = null
      setLogs((prev) => [...prev, ...batch].slice(-100))
    }, 50)
  }

  useEffect(() => {
    const socket = io(WS_URL)

    socket.on('cu:timer', (data) => {
      if (data.isFinishLine && data.lapTime > 0) {
        addLogEntry(t('logs.controllerLap', { n: data.controller + 1, time: (data.lapTime / 1000).toFixed(3) }))
      } else if (!data.isFinishLine) {
        addLogEntry(t('logs.controllerSector', { n: data.controller + 1, sector: data.sector }))
      }
    })

    return () => {
      socket.disconnect()
      clearTimeout(flush.current)
      flush.current = null
      pending.current = []
    }
  }, [t])

  return <ControlUnitPanel logs={logs} onLog={addLogEntry} onClearLogs={clear} />
}
