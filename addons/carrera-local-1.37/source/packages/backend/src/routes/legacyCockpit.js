import express from 'express';
import Database from 'better-sqlite3';
import { getDatabasePath } from '@racehubos/backend/src/lib/database-url.js';

// Read-only access to history already stored by the former local importer.
// New imports use normal entities and CockpitImportRecord exclusively.
export function createLegacyCockpitRouter({ databasePath = getDatabasePath() } = {}) {
  const router = express.Router();
  router.get('/cockpit/history', (req, res) => {
    const db = new Database(databasePath, { readonly: true });
    try {
      const row = db.prepare('SELECT value FROM Preference WHERE key = ?').get('cockpit:archive:v1');
      res.set('Cache-Control', 'no-store');
      res.json({ success: true, data: row ? JSON.parse(row.value) : { cars: [], records: [] } });
    } catch {
      res.status(500).json({ success: false, error: 'Unable to read existing Cockpit history' });
    } finally {
      db.close();
    }
  });
  return router;
}
