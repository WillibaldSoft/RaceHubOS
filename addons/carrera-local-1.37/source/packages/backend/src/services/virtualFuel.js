// The caller supplies RingPit-filtered CU status, never the raw pit mask.
// Use one continuous button press across all switches. A fresh pit edge and
// an actual fuel increase are required before automatically driving away.
export function fuelRoute(
  c,
  status,
  now,
  { ring, penalty, occupied, service = false, driveThrough = false },
) {
  const cfg = c.cfg,
    fuel = status.fuel?.[c.id],
    pit = status.pit?.[c.id];
  const passing = driveThrough || c.tank?.driveThrough;
  if (!ring || (!cfg.autoFuel && !passing) || c.testLines != null) return;
  if (driveThrough && c.tank && !c.tank.driveThrough) c.tank = null;
  if (
    passing &&
    (!(status.mode & 4) ||
      typeof pit !== "boolean" ||
      status.pitUncertain?.[c.id])
  ) {
    c.gas = Math.min(c.gas, 4);
    c.lane = false;
    return;
  }
  const valid =
    (status.mode & 5) === 5 &&
    Number.isInteger(fuel) &&
    fuel >= 0 &&
    fuel <= 15 &&
    typeof pit === "boolean";
  if (!passing && (!valid || penalty)) {
    if (c.tank?.phase === "fill") return "Tankstopp unterbrochen";
    c.tank = null;
    return;
  }
  if (c.tank?.phase === "route" && !pit && occupied) {
    // Drop the switch command immediately. Do not select the pit again
    // mid-corner even if the other driver leaves before we cross the line.
    c.tank.yielding = true;
  }
  if (c.tank?.yielding && !pit) {
    c.lane = false;
    c.dirty = true;
    c.gas = Math.min(c.gas, c.sector === 2 ? 4 : 7);
    c.zone = "Box belegt · nächste Runde";
    if (now - c.tank.at > 45000) return "Boxenanfahrt abgebrochen";
    return;
  }
  if (!c.tank) {
    if (!driveThrough && ((!service && fuel > cfg.fuelAt) || pit || occupied))
      return;
    if (driveThrough && occupied && !pit) return;
    c.tank = {
      phase: "route",
      at: now,
      serviceOnly: service && fuel > cfg.fuelAt,
    };
    if (driveThrough) c.tank.driveThrough = true;
  }
  const t = c.tank;
  c.dirty = true;
  c.lane = true;
  if (t.phase === "route") {
    c.zone = driveThrough
      ? "Boxendurchfahrt · Anfahrt"
      : "Tankbedarf · alle Weichen";
    // Keep the car aligned with the pit switch diode after the split.
    if (c.sector === 2) c.gas = Math.min(c.gas, 7);
    if (now - t.at > 45000) return "Keine bestätigte Boxeneinfahrt";
    if (!pit) return;
    if (t.driveThrough) t.phase = "passing";
    else
      Object.assign(t, {
        phase: "fill",
        entered: now,
        start: fuel,
        high: fuel,
        progress: now,
      });
  }
  if (t.phase === "passing") {
    c.lane = false;
    c.gas = Math.min(c.gas, 4);
    c.zone = "Boxendurchfahrt · Gas 4";
    if (pit) return;
    if (c.sector === 2) c.pitSplit = c.last;
    t.phase = "exit";
    t.exit = now;
  }
  if (t.phase === "fill") {
    c.gas = 0;
    c.zone = "Tanken · " + fuel + "/15";
    if (!pit) return "Boxensignal beim Tanken verloren";
    if (fuel > t.high) {
      t.high = fuel;
      t.progress = now;
    }
    if (service) {
      c.zone = "Boxenservice";
      t.progress = now;
      if (t.serviceOnly || fuel >= cfg.fuelTo) c.lane = false;
      return;
    }
    if (!t.serviceOnly && now - t.progress > 5000)
      return "Tankstand steigt nicht";
    if (!t.serviceOnly && (fuel <= t.start || fuel < cfg.fuelTo)) return;
    t.phase = "exit";
    t.exit = now;
    // A filled car may leave the pit lane downstream of the finish sensor.
    if (c.sector === 2) c.pitSplit = c.last;
  }
  if (t.phase === "exit") {
    c.lane = false;
    c.gas = Math.min(pit ? 4 : 6, cfg.curve);
    c.zone = "Boxenausfahrt";
    if (now - t.exit > 5000 && pit) return "Boxenausfahrt prüfen";
    if (!pit && now - t.exit >= 1200) c.tank = null;
  }
}
