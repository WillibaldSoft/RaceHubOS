// The Fröhlichring pit entry is downstream of sector 2. A CU pit edge
// associated with the split can precede its timer by one poll (up to 500 ms).
const WINDOW = 700;
export class RingPit {
  constructor() {
    this.reset();
  }
  reset() {
    this.session = null;
    this.cars = new Map();
  }
  context(s) {
    const key =
      s?.virtualTrack?.ring && ["active", "finishing"].includes(s.sessionStatus)
        ? s.activeSessionId
        : null;
    if (key !== this.session) {
      this.reset();
      this.session = key;
    }
    return !!key;
  }
  car(id) {
    if (!this.cars.has(id)) this.cars.set(id, {});
    return this.cars.get(id);
  }
  timer(s, { controller, sector }, now = performance.now()) {
    if (!this.context(s) || ![1, 2].includes(sector)) return;
    const c = this.car(controller);
    // A car still reporting the pit at the next split has left the box.
    // Invalidate the visit rather than treating the contradiction as an exit.
    if (sector === 2 && c.confirmed) {
      c.confirmed = false;
      c.conflict = true;
    }
    c.sector = sector;
    if (sector === 2) {
      c.split = now;
      if (c.edge != null && now - c.edge <= WINDOW && !c.confirmed)
        c.suppressed = true;
    }
  }
  status(s, status, now = performance.now()) {
    if (!this.context(s) || !Array.isArray(status.pit)) return status;
    if (status.start !== 0 || !(status.mode & 4)) {
      this.reset();
      return status;
    }
    const pitUncertain = [];
    const pit = status.pit.map((bit, id) => {
      if (id >= 6) return bit;
      const c = this.car(id),
        fuel = status.fuel?.[id];
      const filling =
        !!(status.mode & 1) && Number.isInteger(c.fuel) && fuel > c.fuel;
      c.fuel = fuel;
      if (!bit) {
        // A refuel can bypass the finish. Its split belongs to the old lap.
        if (c.refueled || (c.confirmed && filling)) {
          c.sector = null;
          c.refueled = false;
        }
        if (c.conflict) pitUncertain[id] = true;
        c.conflict = false;
        c.edge = null;
        c.confirmed = false;
        c.suppressed = false;
        return bit;
      }
      if (c.edge == null) {
        c.edge = now;
        c.suppressed = c.split != null && now - c.split <= WINDOW;
        // A fresh edge well after the split is consistent with the real pit.
        c.confirmed = c.sector === 2 && !c.suppressed;
      }
      if (filling && !c.conflict) {
        c.refueled = true;
        c.confirmed = true;
        c.suppressed = false;
      }
      // A persistent bit alone never proves entry. Ignore the usual short
      // split echo, but mark a latched bit at the line as uncertain.
      if (
        c.conflict ||
        (!c.confirmed &&
          now - c.edge > WINDOW &&
          (!c.suppressed || c.sector === 1))
      )
        pitUncertain[id] = true;
      return !!c.confirmed;
    });
    return { ...status, pit, pitUncertain };
  }
}
