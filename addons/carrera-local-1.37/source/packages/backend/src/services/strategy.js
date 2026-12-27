export const standard = {
  engineer: true,
  radio: true,
  log: true,
  autoService: false,
  duel: true,
  duelPractice: false,
  wear: false,
  forecast: false,
  soft: 15,
  medium: 25,
  hard: 40,
  wet: 30,
  stops: 0,
  from: 1,
  to: 0,
  dwell: 5,
  places: 2,
  ranking: false,
  vehicle: false,
  safety: false,
  yellow: 50,
  vsc: 35,
};
export const presets = [
  ["Feierabend", 30, 0, false, false],
  ["Grand Prix", 50, 0, true, true],
  ["Regenrennen", 25, 0, true, false],
  ["Langstrecke", 0, 30, true, true],
  ["Familienrunde", 12, 0, false, false],
  ["Training", 0, 10, false, false],
  ["Meisterschaft", 40, 0, true, false],
].map(([name, laps, minutes, rain, damage], i) => ({
  name,
  laps,
  minutes,
  rain,
  damage,
  options: {
    ...standard,
    stops: i === 3 ? 1 : 0,
    wear: i === 3,
    forecast: rain,
    ranking: i === 6,
  },
}));
export function integer(n, min, max) {
  if (!Number.isInteger(n) || n < min || n > max)
    throw Error("Zahl außerhalb des Bereichs " + min + "–" + max);
  return n;
}
export function parseOptions(input) {
  const cfg = {};
  for (const [key, value] of Object.entries(standard)) {
    const v = input?.[key] ?? value;
    if (typeof value === "boolean") {
      if (typeof v !== "boolean") throw Error("Schalter prüfen");
      cfg[key] = v;
    } else {
      const [lo, hi] = {
        places: [1, 2],
        stops: [0, 10],
        from: [1, 9999],
        to: [0, 9999],
        yellow: [20, 90],
        vsc: [10, 90],
        dwell: [1, 300],
      }[key] || [2, 500];
      cfg[key] = integer(v, lo, hi);
    }
  }
  if (cfg.vsc > cfg.yellow || (cfg.to && cfg.to < cfg.from))
    throw Error("Boxenfenster oder Safety-Car-Tempo prüfen");
  return cfg;
}
export function parseTemplate(raw) {
  const name = raw.name?.trim();
  if (!name || name.length > 60) throw Error("Name fehlt oder zu lang");
  const laps = integer(raw.laps, 0, 9999),
    minutes = integer(raw.minutes, 0, 1440);
  if (laps && minutes) throw Error("Entweder Runden oder Minuten wählen");
  const options = parseOptions(raw.options);
  if (options.stops && laps && options.from > laps)
    throw Error("Boxenfenster liegt nach dem Ziel");
  return {
    name,
    laps,
    minutes,
    options,
    rain: raw.rain === true,
    damage: raw.damage === true,
  };
}
export const mean = (a) =>
  a.length ? a.reduce((t, v) => t + v, 0) / a.length : null;
export function economy(car, remaining) {
  const rate = mean(car.burn);
  if (car.burn.length < 3 || !rate || car.fuel == null) return null;
  const range = Math.floor(car.fuel / rate);
  const need = remaining == null ? null : Math.ceil(rate * remaining) + 1;
  const stops =
    need == null ? null : Math.max(0, Math.ceil((need - car.fuel) / 14));
  return {
    rate: +rate.toFixed(2),
    range,
    stops,
    target: need == null ? 15 : Math.min(15, need),
    due: stops === 0 ? null : Math.max(0, range - 1),
  };
}
export function tracker(d) {
  return {
    id: d.controller,
    driver: d.driverId,
    name: d.driver?.name || "R" + (d.controller + 1),
    car: d.carId,
    model: d.car?.model,
    n: d.totalLaps || 0,
    burn: [],
    laps: [],
    history: [],
    pitMs: 0,
    stops: 0,
    tyre: "medium",
    age: 0,
    fuel: null,
    dirty: true,
    sector: [],
    chaos: 0,
  };
}
export function lapSample(c, d, dt) {
  if (d.totalLaps === c.n) return false;
  const valid =
    d.totalLaps === c.n + 1 && d.lastLapTime > 0 && !c.dirty && dt > 0;
  if (valid && c.startFuel != null && c.fuel != null && c.startFuel >= c.fuel) {
    c.burn.push(c.startFuel - c.fuel);
    if (c.burn.length > 8) c.burn.shift();
  }
  if (valid) {
    c.laps.push(d.lastLapTime);
    if (c.laps.length > 500) c.laps.shift();
    const values = [d.sectors?.sector1, d.sectors?.sector2, d.sectors?.sector3];
    if (
      values[0] > 0 &&
      values[1] > 0 &&
      Math.abs(values.reduce((a, b) => a + (b || 0), 0) - d.lastLapTime) < 10
    )
      values.forEach((v, i) => {
        if (v > 0) c.sector[i] = Math.min(v, c.sector[i] || Infinity);
      });
  }
  c.age += Math.max(0, d.totalLaps - c.n);
  c.n = d.totalLaps;
  c.dirty = !!c.pit;
  c.startFuel = c.fuel;
  c.history.push([c.n, d.position, d.lastLapTime, c.fuel, valid]);
  if (c.history.length > 500) c.history.shift();
  return true;
}
