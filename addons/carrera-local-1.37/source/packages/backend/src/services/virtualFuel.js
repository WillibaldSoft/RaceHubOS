// The caller supplies RingPit-filtered CU status, never the raw pit mask.
// Use one continuous button press across all switches. A fresh pit edge and
// an actual fuel increase are required before automatically driving away.
export function fuelRoute(
  c,
  status,
  now,
  { ring, penalty, occupied, service = false, repair = null },
) {
  const cfg = c.cfg,
    fuel = status.fuel?.[c.id],
    pit = status.pit?.[c.id];
  const repairing = !!repair || !!c.tank?.repair;
  if (!ring || (!cfg.autoFuel && !repairing) || c.testLines != null) return;
  if (
    repairing &&
    (!(status.mode & 4) ||
      typeof pit !== "boolean" ||
      (status.pitUncertain?.[c.id] && c.tank?.phase === "fill"))
  )
    return "Boxensignal für Chaos-Reparatur fehlt";
  if (repairing && status.pitUncertain?.[c.id]) {
    c.lane = false;
    return;
  }
  if (repair && c.tank && !c.tank.repair) c.tank = null;
  const valid =
    (status.mode & 5) === 5 &&
    Number.isInteger(fuel) &&
    fuel >= 0 &&
    fuel <= 15 &&
    typeof pit === "boolean";
  if (!repairing && (!valid || penalty)) {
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
    if (!repair && ((!service && fuel > cfg.fuelAt) || pit || occupied)) return;
    if (repair && occupied && !pit) return;
    c.tank = {
      phase: "route",
      at: now,
      serviceOnly: service && fuel > cfg.fuelAt,
    };
    if (repair) c.tank.repair = true;
  }
  const t = c.tank;
  c.dirty = true;
  c.lane = true;
  if (t.phase === "route") {
    c.zone = repair
      ? "Chaos-Reparatur · alle Weichen"
      : "Tankbedarf · alle Weichen";
    // Keep the car aligned with the pit switch diode after the split.
    if (c.sector === 2) c.gas = Math.min(c.gas, 7);
    if (now - t.at > 45000) return "Keine bestätigte Boxeneinfahrt";
    if (!pit) return;
    Object.assign(t, {
      phase: "fill",
      entered: now,
      start: fuel,
      high: fuel,
      progress: now,
    });
  }
  if (t.repair && t.phase === "fill") {
    c.gas = 0;
    c.lane = false;
    c.zone = "Chaos-Reparatur · Tanksperre";
    if (!pit || !repair) return "Boxensignal bei Chaos-Reparatur verloren";
    if (now - t.entered > repair.seconds * 1000 + 5000 && !repair.ready)
      return "Chaos-Reparatur ohne Bestätigung";
    if (!repair.ready && !repair.refuelled) return;
    // A fuel increase voids this visit. Leave and retry on the next entry.
    t.phase = "exit";
    t.exit = now;
    if (c.sector === 2) c.pitSplit = c.last;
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
    c.gas = Math.min(6, cfg.curve);
    c.zone = "Boxenausfahrt";
    if (now - t.exit > 5000 && pit) return "Boxenausfahrt prüfen";
    if (!pit && now - t.exit >= 1200) c.tank = null;
  }
}
