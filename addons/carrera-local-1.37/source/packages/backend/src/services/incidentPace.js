// The driver's position is only known at the two sensors. Anchor the
// reaction window to the last sensor before the stop, never to restart time.
export function incidentWindows(c, stoppedAt) {
  const age = stoppedAt - c.at;
  if (
    !c.sector ||
    c.pausedAt != null ||
    c.resync ||
    c.tank ||
    c.testLines != null ||
    !Number.isFinite(age) ||
    age < 0 ||
    age > 20000
  )
    return;
  const span = Math.min(...c.times[c.sector]);
  if (age > span * 1.4) return;
  const start = age - 1500;
  const windows = [
    { sector: c.sector, from: Math.max(0, start), to: age + 250, left: 3 },
  ];
  if (start < 0 && c.previousSpan) {
    windows.push({
      sector: 3 - c.sector,
      from: Math.max(0, c.previousSpan + start),
      to: Infinity,
      left: 3,
    });
  }
  return windows;
}

export function approachIncident(c, now) {
  if (
    !c.caution ||
    c.tank ||
    c.dirty ||
    c.resync ||
    c.resumedAt != null ||
    c.gas <= 6
  )
    return;
  const elapsed = now - c.at;
  const w = c.caution.find(
    (w) =>
      w.left && w.sector === c.sector && elapsed >= w.from && elapsed <= w.to,
  );
  if (!w) return;
  const cut = w.left === 3 ? 2 : 1;
  c.gas = Math.max(6, c.gas - cut);
  c.changeLane = c.lane = false;
  c.zone = c.zone + " · Chaos-Stelle (" + w.left + ")";
  c.cappedLap = true;
  w.used = true;
}

export function finishSection(c, valid, dt) {
  c.previousSpan = valid ? dt : null;
  if (!c.caution) return;
  for (const w of c.caution) {
    if (valid && w.used && !c.dirty && !c.resync) w.left--;
    w.used = false;
  }
  if (c.caution.every((w) => !w.left)) c.caution = null;
}
