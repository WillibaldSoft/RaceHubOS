import { backendDir, addonDir } from '@addon/source/paths.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

export const ADDON_API_VERSION = 1;
export const TRACK_PLANNER_ID = 'track-planner';
export const CARRERA_CATALOG_ID = 'carrera-catalog';
export const ADDON_IDS = Object.freeze([TRACK_PLANNER_ID, CARRERA_CATALOG_ID]);
export const ADDON_ENABLED_KEY = 'addon:track-planner:enabled';
const backend = backendDir;
export function addonsDirectory() {
  return path.resolve(process.env.RACEHUBOS_LEGACY_ADDONS_DIR || path.join(addonDir, 'legacy-addons'));
}
export function validateAddonManifest(manifest, expectedId) {
  if (
    !ADDON_IDS.includes(manifest?.id) ||
    (expectedId && manifest.id !== expectedId) ||
    manifest.hostApi !== ADDON_API_VERSION ||
    typeof manifest.version !== 'string' ||
    manifest.entry !== (manifest.id === CARRERA_CATALOG_ID ? 'server.js' : 'index.html') ||
    !manifest.files ||
    typeof manifest.files !== 'object' ||
    Array.isArray(manifest.files)
  )
    throw new Error('Incompatible add-on manifest');
  const files = Object.entries(manifest.files);
  if (!files.length || files.length > 300 || !Object.hasOwn(manifest.files, manifest.entry))
    throw new Error('Invalid add-on files');
  for (const [name, hash] of files) {
    if (
      !/^[a-zA-Z0-9_./-]+$/.test(name) ||
      name.split('/').some((p) => !p || p === '.' || p === '..') ||
      ['manifest.json', '.installation.json'].includes(name) ||
      !/^[a-f0-9]{64}$/.test(hash)
    )
      throw new Error('Invalid add-on file');
  }
  return manifest;
}
export async function readAddonInstallation(root = addonsDirectory(), id = TRACK_PLANNER_ID) {
  if (!ADDON_IDS.includes(id)) throw new Error('Unknown add-on');
  const directory = path.join(root, id);
  let exists = false;
  try {
    await fs.lstat(directory);
    exists = true;
    if ((await fs.lstat(directory)).isSymbolicLink()) throw new Error('Linked add-on directory');
    const manifestFile = path.join(directory, 'manifest.json');
    if (!(await fs.lstat(manifestFile)).isFile()) throw new Error('Invalid manifest file');
    const manifest = validateAddonManifest(JSON.parse(await fs.readFile(manifestFile, 'utf8')), id);
    for (const [name, hash] of Object.entries(manifest.files)) {
      // Every component must be a real directory/file, never a symlink.
      let current = directory;
      for (const part of name.split('/')) {
        current = path.join(current, part);
        if ((await fs.lstat(current)).isSymbolicLink()) throw new Error('Linked add-on asset');
      }
      if (
        createHash('sha256')
          .update(await fs.readFile(current))
          .digest('hex') !== hash
      )
        throw new Error('Damaged add-on asset');
    }
    let installationId = null;
    let language = 'auto';
    if (id === CARRERA_CATALOG_ID) {
      const markerFile = path.join(directory, '.installation.json');
      if ((await fs.lstat(markerFile)).isSymbolicLink()) throw new Error('Linked installation marker');
      const marker = JSON.parse(await fs.readFile(markerFile, 'utf8'));
      if (marker.id !== id || typeof marker.installationId !== 'string') throw new Error('Missing installation marker');
      installationId = marker.installationId;
      language = marker.language || 'auto';
      if (!['auto', 'de', 'fr', 'en'].includes(language)) throw new Error('Invalid add-on language');
    }
    return {
      installationId,
      language,
      installed: true,
      compatible: true,
      version: manifest.version,
      directory,
      manifest,
    };
  } catch (error) {
    return { installed: exists || error.code !== 'ENOENT', compatible: false };
  }
}
