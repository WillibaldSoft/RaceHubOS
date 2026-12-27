import { maximum } from "./dynamicPace.js";
// Compare matching finish crossings. Apply at the next manual crossing only.
export function duelPair(sync) {
  const { desk, bots, sessionService: s } = sync;
  if (
    !desk?.isLive ||
    !(s.currentPhase === "practice"
      ? desk.options.duelPractice
      : s.currentPhase === "race" && desk.options.duel) ||
    !bots?.active ||
    bots.run?.waiting ||
    bots.releasing
  )
    return null;
  const drivers = s.sessionDrivers.filter((d) => d.driverId);
  if (
    drivers.length !== 2 ||
    drivers.some(
      (d) =>
        d._throttled ||
        s.hasDriverFinished(d) ||
        !Number.isInteger(d.controller) ||
        d.controller < 0 ||
        d.controller > 5,
    )
  )
    return null;
  const virtual = drivers.filter(
    (d) => (bots.profiles.get(d.driverId)?.mode ?? "human") !== "human",
  );
  if (virtual.length !== 1) return null;
  const bot = virtual[0],
    human = drivers.find((d) => d !== bot);
  const car = bots.cars.find(
    (c) => c.id === bot.controller && c.driverId === bot.driverId,
  );
  if (
    !car ||
    car.pausedAt != null ||
    car.pausePending ||
    car.cfg.mode === "human" ||
    bot.controller === human.controller
  )
    return null;
  return { human, bot, car };
}

export function sampleDuel(prev, pair, now, uninterrupted) {
  if (!pair) return null;
  const { human, bot, car } = pair;
  const id = human.controller,
    h = human.totalLaps,
    b = bot.totalLaps;
  const key = JSON.stringify([
    id,
    human.driverId,
    bot.controller,
    bot.driverId,
  ]);
  const same = prev?.key === key;
  const next = { key, id, h, b, steps: same ? prev.steps : 0 };
  if (
    !same ||
    !uninterrupted ||
    h < prev.h ||
    b < prev.b ||
    h > prev.h + 1 ||
    b > prev.b + 1
  )
    return next;
  next.hTime = h !== prev.h ? now : prev.hTime;
  next.bTime = b !== prev.b ? now : prev.bTime;
  if (h === prev.h) return next;
  let gap;
  if (h <= b) gap = 0;
  else if (h > b + 1) gap = Infinity;
  else if (prev.hTime != null && next.bTime != null)
    gap = next.bTime - prev.hTime;
  else return next;
  // Hysteresis keeps close battles from toggling the limit every lap.
  const atMax =
    car.raceStep === maximum &&
    !car.dirty &&
    !car.resync &&
    !car.tank &&
    !car.cappedLap;
  const target =
    !atMax || car.gaining
      ? 0
      : gap >= 4000
        ? 2
        : gap >= 1500
          ? gap >= 3000 && prev.steps === 2
            ? 2
            : 1
          : gap <= 500
            ? 0
            : Math.min(1, prev.steps);
  if (target <= next.steps || car.outpaced)
    next.steps += Math.sign(target - next.steps);
  return next;
}
