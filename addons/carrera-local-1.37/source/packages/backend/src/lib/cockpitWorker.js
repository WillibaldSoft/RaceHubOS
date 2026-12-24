import { parentPort, workerData } from 'node:worker_threads';
import { readCockpitArchive } from './cockpitArchive.js';
import { mapCockpitArchive } from './cockpitMappers.js';

// Keep ZIP decompression, SQLite checks and history mapping off the CU event loop.
const raw = await readCockpitArchive(workerData);
parentPort.postMessage(mapCockpitArchive(raw));
