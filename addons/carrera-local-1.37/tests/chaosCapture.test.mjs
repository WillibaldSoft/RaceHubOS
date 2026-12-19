import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createChaosCapture } from '../source/packages/backend/src/services/chaosCapture.js'

function setup() {
  const port = Object.assign(new EventEmitter(), { isOpen: true })
  const serial = { port }
  const cu = { connected: true, serial, transport: serial }
  return { port, cu, capture: createChaosCapture(() => cu) }
}

test('USB only, raw chunks and labelled events survive stop and JSON export', () => {
  const { port, cu, capture } = setup()
  cu.transport = {}
  assert.throws(() => capture.command('start'))
  cu.transport = cu.serial
  capture.command('start')
  assert.throws(() => capture.command('mark','7'))
  port.emit('data',Buffer.from([0,255,35]))
  capture.command('mark','3')
  port.emit('data',Buffer.from([36]))
  capture.command('mark','CU')
  capture.command('stop')
  assert.equal(port.listenerCount('data'),0)
  assert.equal(port.listenerCount('close'),0)
  const report = JSON.parse(JSON.stringify(capture.report()))
  assert.equal(report.bytes,4)
  assert.deepEqual(report.events.map(e=>e.test || e.rxHex),['00ff23','3','24','CU'])
  assert.throws(()=>capture.command('start'))
  capture.command('clear')
  assert.deepEqual(capture.report().events,[])
})
test('disconnect and size limit stop recording',()=>{
  const {port,capture}=setup()
  capture.command('start')
  port.emit('close')
  assert.equal(capture.status().active,false)
  capture.command('clear')
  capture.command('start')
  port.emit('data', Buffer.alloc(512001))
  assert.equal(capture.status().active,false)
  assert.equal(capture.status().bytes,0)
})
