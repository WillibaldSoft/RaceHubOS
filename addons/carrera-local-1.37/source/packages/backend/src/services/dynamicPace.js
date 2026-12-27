// Straight / normal bend. Only shorten a boost, never move its braking point later.
const steps = [
  [11, 8],
  [13, 9],
  [14, 10],
  [15, 10],
  [15, 11],
];
export const maximum = steps.length - 1;

export function setRaceStep(car, step) {
  car.raceStep = Math.max(0, Math.min(step, maximum));
  const [straight, curve] = steps[car.raceStep];
  car.cfg = { ...car.cfg, straight, curve, k1: 8, brake: 65 };
  car.limit = straight;
}

export function recordFinish(c, n) {
  if (c.line == null || c.finishes?.at(-1)?.n === n) return;
  c.finishes ??= [];
  c.finishes.push({ n, at: c.line, clean: !!c.cleanLap });
  if (c.finishes.length > 6) c.finishes.shift();
}

// A driver crossing first is temporarily a lap ahead. Match CU timestamps
// on the same lap, using the previous shared crossing while still in front.
function gapAtLine(c, rival, n, otherN) {
  if (n > otherN + 1 && rival.finishes?.at(-1)?.clean) return -Infinity;
  if (n < otherN && rival.finishes?.at(-1)?.clean) return Infinity;
  const shared = Math.min(n, otherN);
  const own = c.finishes?.find((f) => f.n === shared);
  const other = rival.finishes?.find((f) => f.n === shared);
  if (!own?.clean || !other?.clean) return null;
  return own.at - other.at;
}

export function tunePace(
  c,
  driver,
  opponents,
  session,
  elapsed,
  random,
  median,
) {
  const n = driver.totalLaps;
  const humans = opponents.filter((o) => o.car.cfg.mode === "human");
  const pool = humans.length ? humans : opponents;
  const ref = pool.sort(
    (a, b) =>
      b.driver.totalLaps - a.driver.totalLaps ||
      a.driver.totalTime - b.driver.totalTime,
  )[0];
  c.outpaced = false;
  c.gaining = false;
  c.tactic = null;
  if (!ref) return;
  const rival = ref.car;
  const gap = gapAtLine(c, rival, n, ref.driver.totalLaps);
  const lap = median(c.laps.slice(-3));
  c.target =
    humans.length && rival.laps.length >= 3 ? median(rival.laps) : null;
  if (gap == null || !lap || rival.dirty || rival.tank || rival.resync) {
    c.raceState = "Vergleich abwarten";
    return;
  }
  const { maxLaps, maxDuration } = session.sessionConfig;
  const left = maxLaps
    ? maxLaps - Math.max(n, ...opponents.map((o) => o.driver.totalLaps))
    : maxDuration && Number.isFinite(elapsed)
      ? Math.ceil((maxDuration - elapsed) / lap)
      : Infinity;
  const sprint = session.currentPhase === "race" && left > 0 && left <= 3;
  const ratio = c.target ? lap / c.target : 1;
  let goal =
    gap >= 4000 ? 4 : gap >= 500 ? 3 : gap <= -4000 ? 0 : gap <= -1500 ? 1 : 2;
  if (ratio > 1.025 && gap > -1500) goal++;
  if (ratio < 0.975 && gap < 500) goal--;
  if (sprint) goal = maximum;
  // Demand a complete clean lap at maximum and a growing measured gap.
  // Never infer a loss from the temporary lap difference at start/finish.
  const prev = c.comparison;
  c.gaining = prev?.id === rival.driverId && gap < prev.gap - 100;
  c.outpaced = !!(
    c.fullPaceLap &&
    c.raceStep === maximum &&
    prev?.n === n - 1 &&
    prev.id === rival.driverId &&
    gap >= 1500 &&
    c.target &&
    (Number.isFinite(gap)
      ? gap > prev.gap + 100
      : c.laps.at(-1) > c.target + 100)
  );
  c.comparison = { n, id: rival.driverId, gap };
  c.tactic =
    gap > 0 && gap < 4000
      ? "Angriff"
      : gap < 0 && gap > -1500
        ? "Verteidigung"
        : null;
  c.raceState = sprint
    ? "Schlussspurt"
    : c.tactic ||
      (gap >= 4000 ? "Aufholjagd" : gap <= -1500 ? "Führung" : "Duell");
  setRaceStep(c, c.raceStep + Math.sign(goal - c.raceStep));
  c.boostTrim =
    sprint || c.raceStep === maximum ? 0 : Math.floor(random() * 76);
}

export function switchChance(c, style) {
  const base = { calm: 0.2, sport: 0.8 }[style] ?? 0.6;
  if (c.tactic === "Angriff") return Math.min(0.95, base + 0.25);
  if (c.tactic === "Verteidigung") return base / 2;
  return base;
}
