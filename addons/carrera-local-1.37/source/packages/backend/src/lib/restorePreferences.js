import {
  defaults as eventDefaults,
  parseEvents,
} from "../services/raceEvents.js";
import { randomUUID } from "node:crypto";
import { defaults, loadRules } from "../services/chaosPenalty.js";
import { defaults as slots, validate } from "../services/virtualDrivers.js";

// Decode the validated backup before replacing anything. Applying the same
// snapshot synchronously keeps the first request after restore consistent.
export function preparePreferences(backup) {
  const { columns, rows } = backup.payload.tables.Preference;
  const k = columns.indexOf("key"),
    v = columns.indexOf("value");
  const values = new Map(rows.map((row) => [row[k], row[v]]));
  const read = (key, fallback) =>
    values.has(key) ? JSON.parse(values.get(key)) : fallback;
  const rules = loadRules(read("chaos:rules", defaults));
  const sectors = read("sectorTiming:enabled", false) === true;
  const profiles = new Map();
  const records = read("virtualDrivers:byDriver:v2", []);
  if (!Array.isArray(records))
    throw Error("Fahrerprofile in Sicherung ungültig");
  for (const [id, config] of records) {
    if (typeof id !== "string" || !id || profiles.has(id))
      throw Error("Fahrernummer in Sicherung ungültig");
    const list = slots();
    list[0] = { ...config, reference: 0 };
    const profile = validate(list)[0];
    if (profile.mode === "adaptive" && config.reference) {
      if (typeof config.reference !== "string")
        throw Error("Vergleichsfahrer ungültig");
      profile.reference = config.reference;
    }
    profiles.set(id, profile);
  }
  return {
    rules,
    sectors,
    profiles,
    events: parseEvents(read("raceEvents:v1", eventDefaults)),
  };
}

export function applyPreferences(
  session,
  { rules, sectors, profiles, events },
) {
  const sync = session.syncService;
  sync.chaos.rules = rules;
  if (sync.raceEvents) {
    sync.raceEvents.reset();
    sync.raceEvents.rules = events;
  }
  const bots = sync.bots;
  bots.profiles = profiles;
  bots.cars = [];
  bots.interrupted = null;
  bots.autoSession = null;
  bots.nonce = randomUUID();
  sync.ringPit.reset();
  sync.resetSectorTiming();
  sync.setSectorTimingEnabled(sectors);
  session.setSectorTimingEnabled(sectors);
}
