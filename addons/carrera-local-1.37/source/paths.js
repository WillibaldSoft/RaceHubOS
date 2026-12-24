import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDatabasePath } from '@racehubos/backend/src/lib/database-url.js';
export const backendDir = path.dirname(path.dirname(getDatabasePath()));
export const uploadsDir = path.join(backendDir, 'public/uploads');
export const addonDir = fileURLToPath(new URL('../', import.meta.url));
export const dataDir = path.resolve(backendDir, '../../addons/.data/carrera-local');
