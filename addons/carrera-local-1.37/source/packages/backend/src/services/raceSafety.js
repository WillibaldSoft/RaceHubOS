// Inputs are CU levels. Zero always means an intentional stop.
export function speedLimit(base, ...limits) {
  if (!Number.isInteger(base) || base < 1) return 0;
  return Math.min(base, ...limits.filter((v) => Number.isInteger(v) && v >= 0));
}
export class ConnectionStats {
  constructor() {
    this.samples = 0;
    this.failures = 0;
    this.recovered = 0;
    this.last = null;
    this.high = 0;
    this.slow = 0;
    this.statusAt = null;
    this.streak = 0;
  }
  record(start, reply, reason, now = performance.now()) {
    const ms = Math.round(now - start);
    this.samples++;
    this.high = Math.max(this.high, ms);
    this.last = ms;
    if (ms > 200) this.slow++;
    if (!reply) {
      this.failures++;
      this.streak++;
      this.error = reason || "Ungültige CU-Antwort";
      this.errorAt = Date.now();
    } else {
      this.streak = 0;
      if (reply.type === "status") this.statusAt = Date.now();
    }
  }
}
