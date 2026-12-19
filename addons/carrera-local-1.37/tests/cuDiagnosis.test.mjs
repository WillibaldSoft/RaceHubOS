import test from 'node:test';
import assert from 'node:assert/strict';
import { explainCuError } from '../source/packages/backend/src/lib/cuDiagnosis.js';

test('USB permission errors describe serial permissions and preserve Bluetooth diagnosis', () => {
  for (const address of ['usb:/dev/ttyUSB0', 'usb:COM3']) {
    const result = explainCuError(new Error('Access denied'), undefined, address);
    assert.equal(result.title, 'USB-Zugriff nicht erlaubt');
    assert.match(result.message, /dialout/);
  }
  assert.equal(explainCuError(new Error('Permission denied, cannot open /dev/ttyUSB0')).title, 'USB-Zugriff nicht erlaubt');
  assert.equal(explainCuError(new Error('Operation not permitted')).title, 'Bluetooth-Zugriff nicht erlaubt');
});
