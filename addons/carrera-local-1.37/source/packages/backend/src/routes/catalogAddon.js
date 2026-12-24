import express from 'express';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { addonsDirectory, CARRERA_CATALOG_ID, readAddonInstallation } from '@addon/source/packages/backend/src/lib/addons.js';

export const CATALOG_ADDON_PREFIX = 'addon:carrera-catalog:';
const enabledKey = CATALOG_ADDON_PREFIX + 'enabled';
const cacheKey = CATALOG_ADDON_PREFIX + 'cache';

/** Optional provider adapter; the manual catalog routes and Car writes stay separate. */
export function createCatalogAddonRouter({ store, uploads, root = addonsDirectory, fetcher = fetch }) {
  const router = express.Router();
  let loaded = null;
  let loading = null;
  const directory = () => (typeof root === 'function' ? root() : root);
  async function state() {
    const installation = await readAddonInstallation(directory(), CARRERA_CATALOG_ID);
    const activation = await store.read(enabledKey);
    return {
      ...installation,
      enabled:
        installation.compatible &&
        activation?.enabled === true &&
        activation.installationId === installation.installationId,
    };
  }
  async function unload() {
    const pending = loading;
    if (pending) await pending.catch(() => {});
    const previous = loaded;
    loaded = null;
    await previous?.service.dispose();
  }
  async function provider() {
    const installation = await state();
    if (!installation.enabled) throw Object.assign(new Error('Add-on is not enabled'), { status: 404 });
    const key = installation.installationId + ':' + installation.manifest.files['server.js'];
    if (loaded?.key === key) return loaded.service;
    if (loading) {
      await loading;
      return provider();
    }
    loading = (async () => {
      const previous = loaded;
      loaded = null;
      await previous?.service.dispose();
      const module = await import(
        pathToFileURL(path.join(installation.directory, 'server.js')).href +
          '?v=' +
          installation.manifest.files['server.js']
      );
      if (typeof module.createCatalogAddon !== 'function') throw new Error('Invalid catalog provider');
      const service = module.createCatalogAddon({
        uploads,
        fetcher: async (...args) => {
          const current = await state();
          if (!current.enabled || current.installationId !== installation.installationId) {
            loaded?.service.dispose().catch(() => {});
            throw new Error('Catalog provider was disabled');
          }
          return fetcher(...args);
        },
        store: {
          get: async () => (await store.read(cacheKey)) || (await store.read('carrera:catalog:v1')),
          set: async (data) => {
            const current = await state();
            if (!current.enabled || current.installationId !== installation.installationId)
              throw new Error('Catalog provider was disabled');
            await store.write(cacheKey, data);
          },
          legacyTyres: async (serial) => (/^200\d{5}$/.test(serial) ? store.read('carrera:tyres:' + serial) : null),
        },
      });
      const current = await state();
      if (!current.enabled || current.installationId !== installation.installationId) {
        await service.dispose();
        throw Object.assign(new Error('Add-on is not enabled'), { status: 404 });
      }
      loaded = { key, service };
    })();
    try {
      await loading;
      return loaded.service;
    } finally {
      loading = null;
    }
  }
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD'].includes(req.method)) {
      const origin = req.get('origin');
      if (
        !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
        (origin && origin !== `${req.protocol}://${req.get('host')}`)
      )
        return res.status(403).json({ success: false, error: 'Open add-on controls locally' });
    }
    next();
  });
  router.get('/', async (req, res, next) => {
    try {
      const { installed, compatible, enabled, version, language } = await state();
      res.json({ success: true, data: { installed, compatible, enabled, version, language } });
    } catch (error) {
      next(error);
    }
  });
  router.put('/', async (req, res, next) => {
    try {
      if (typeof req.body?.enabled !== 'boolean')
        return res.status(400).json({ success: false, error: 'Invalid activation flag' });
      const installation = await state();
      if (req.body.enabled && !installation.compatible)
        return res.status(409).json({ success: false, error: 'Install a compatible Carrera catalog first' });
      await store.write(enabledKey, { enabled: req.body.enabled, installationId: installation.installationId });
      if (!req.body.enabled) await unload();
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  });
  router.get('/catalog/status', async (req, res, next) => {
    try {
      res.json({ success: true, data: await (await provider()).status() });
    } catch (error) {
      next(error);
    }
  });
  router.get('/catalog/lookup/:serial', async (req, res, next) => {
    try {
      const service = await provider();
      const entry = await service.lookup(req.params.serial);
      if (!entry) return res.status(404).json({ success: false, error: 'Car not found in cached Carrera catalog' });
      const tyres = await service.tyres(req.params.serial);
      res.json({ success: true, data: { entry, tyres } });
    } catch (error) {
      next(error);
    }
  });
  router.post('/catalog/copy-to-manual', async (req, res, next) => {
    try {
      await provider();
      const data = await store.copyToManual(req.body);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  });
  router.post('/catalog/update', async (req, res, next) => {
    try {
      const service = await provider();
      if (!service.startUpdate())
        return res.status(409).json({ success: false, error: 'Catalog update already running' });
      res.status(202).json({ success: true, data: await service.status() });
    } catch (error) {
      next(error);
    }
  });
  router.post('/catalog/tyres/:serial', async (req, res, next) => {
    try {
      res.json({ success: true, data: await (await provider()).tyres(req.params.serial, true) });
    } catch (error) {
      next(error);
    }
  });
  router.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    res.status(error.status || 502).json({ success: false, error: error.message || 'Catalog add-on failed' });
  });
  return router;
}
