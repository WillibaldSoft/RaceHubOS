import { uploadsDir, dataDir } from '@addon/source/paths.js';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, createHash } from 'node:crypto';
import { getDatabasePath } from '@racehubos/backend/src/lib/database-url.js';
import { createBackup, validateBackup, restoreBackup } from '@addon/source/packages/backend/src/lib/dataBackup.js';

import { preparePreferences, applyPreferences } from '../lib/restorePreferences.js';

function restoreReady() {
  const sync = service?.syncService, bots = sync?.bots;
  if (sync?.raceEvents?.saving || service?.cockpitBusy || !sync?.chaos || !bots || bots.needsRecovery || bots.active || bots.saving ||
      bots.pairing || bots.checking || sync.virtualController?.active || sync.chaos.saving || sync.sectorSaving)
    throw Error('Rücksicherung erst bei freier CU und abgeschlossenen Einstellungen möglich.');
}
export const dataDirectory =
  process.env.RACEHUBOS_BACKUP_DIR ||
  dataDir + '/backups/';
const uploads = uploadsDir;
const router = express.Router();
const previews = new Map();
let service;
let socket;
export function setDataServices(sessionService, io) {
  service = sessionService;
  socket = io;
}
router.use((req, res, next) => {
  const address = req.socket.remoteAddress,
    origin = req.get('origin');
  if (
    !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address) ||
    (origin && origin !== `${req.protocol}://${req.get('host')}`)
  )
    return res.status(403).json({ success: false, error: 'Datensicherung nur lokal auf diesem Rechner öffnen.' });
  res.set('Cache-Control', 'no-store');
  next();
});
const backupName = /^racehubos-[a-z0-9-]+\.json$/;
const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fingerprint = (backup) => digest({ tables: backup.payload.tables, images: backup.payload.images });
function checkIdle() {
  if (service?.isActive()) throw new Error('Bitte die laufende oder pausierte Sitzung zuerst beenden.');
}
export function saveLocalBackup(prefix = 'sicherung') {
  checkIdle();
  const backup = createBackup(getDatabasePath(), uploads);
  fs.mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
  const id = `racehubos-${prefix}-${Date.now()}-${randomUUID().slice(0, 8)}.json`;
  fs.writeFileSync(path.join(dataDirectory, id), JSON.stringify(backup), { mode: 0o600 });
  return { id, backup };
}
function remember(value) {
  for (const [id, entry] of previews) if (entry.expires < Date.now()) previews.delete(id);
  while (previews.size >= 3) previews.delete(previews.keys().next().value);
  const id = randomUUID();
  previews.set(id, { ...value, expires: Date.now() + 30 * 60000 });
  return id;
}
function entry(id, kind) {
  const value = previews.get(id);
  if (!value || value.kind !== kind || value.expires < Date.now())
    throw new Error('Vorschau abgelaufen. Bitte erneut prüfen.');
  return value;
}
function fail(res, error) {
  return res.status(400).json({ success: false, error: error.message || 'Vorgang fehlgeschlagen.' });
}
router.get('/backups', (req, res) => {
  try {
    fs.mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
    res.json({
      success: true,
      data: fs
        .readdirSync(dataDirectory)
        .filter((name) => backupName.test(name))
        .sort()
        .reverse(),
    });
  } catch (e) {
    fail(res, e);
  }
});
router.post('/backup', (req, res) => {
  try {
    const { id, backup } = saveLocalBackup();
    res.json({ success: true, id, summary: validateBackup(getDatabasePath(), backup) });
  } catch (e) {
    fail(res, e);
  }
});
router.get('/download/:id', (req, res) => {
  if (!backupName.test(req.params.id)) return res.status(400).end();
  res.download(req.params.id, req.params.id, { root: path.resolve(dataDirectory) }, (e) => {
    if (e && !res.headersSent) res.status(404).json({ success: false, error: 'Sicherung nicht gefunden.' });
  });
});
router.post('/restore/preview', (req, res) => {
  try {
    checkIdle();
    const backup = req.body.backup,
      summary = validateBackup(getDatabasePath(), backup);
    preparePreferences(backup);
    const current = createBackup(getDatabasePath(), uploads);
    res.json({ success: true, id: remember({ kind: 'restore', backup, before: fingerprint(current) }), summary });
  } catch (e) {
    fail(res, e);
  }
});
router.post('/restore', (req, res) => {
  try {
    checkIdle();
    if (req.body.confirmed !== true) throw new Error('Bitte das Ersetzen des Datenbestands ausdrücklich bestätigen.');
    const value = entry(req.body.id, 'restore'),
      current = createBackup(getDatabasePath(), uploads);
    if (fingerprint(current) !== value.before)
      throw new Error('Daten wurden seit der Vorschau geändert. Bitte Sicherung erneut prüfen.');
    restoreReady();
    const settings = preparePreferences(value.backup);
    const previous = saveLocalBackup('vor-ruecksicherung');
    restoreBackup(getDatabasePath(), uploads, value.backup);
    previews.delete(req.body.id);
    service.clearAfterDataRestore();
    applyPreferences(service, settings);
    socket?.emit('data:restored');
    res.json({ success: true, previous: previous.id });
  } catch (e) {
    fail(res, e);
  }
});

export default router;
