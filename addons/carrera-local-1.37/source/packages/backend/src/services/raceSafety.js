// Inputs are CU levels. Zero always means an intentional stop.
export function speedLimit(base, ...limits) {
  if (!Number.isInteger(base) || base < 1) return 0;
  return Math.min(base, ...limits.filter((v) => Number.isInteger(v) && v >= 0));
}
export class ConnectionStats {
  constructor() {
    this.since = Date.now();
    this.history = [];
    this.timeouts = this.checksums = this.invalid = this.errors = 0;
    this.retries = this.retrySuccess = this.longest = 0;
    this.totalMs = 0;
    this.samples = 0;
    this.failures = 0;
    this.recovered = 0;
    this.last = null;
    this.high = 0;
    this.slow = 0;
    this.statusAt = null;
    this.streak = 0;
  }
  record(start, reply, reason, now = performance.now(), retry = false) {
    const ms = Math.round(now - start);
    this.samples++;
    if (retry) this.retries++;
    this.totalMs += ms;
    this.high = Math.max(this.high, ms);
    this.last = ms;
    if (ms > 200) this.slow++;
    if (!reply) {
      this.failures++;
      this.streak++;
      this.error = reason || "Ungültige CU-Antwort";
      this.errorAt = Date.now();
      this.longest = Math.max(this.longest, this.streak);
      if (reason === "CU-Zeitüberschreitung") this.timeouts++;
      else if (reason === "Prüfsummenfehler") this.checksums++;
      else if (reason === "USB-Abfrage fehlgeschlagen") this.errors++;
      else this.invalid++;
      this.history.unshift({at:this.errorAt, reason:this.error, ms, retry});
      if (this.history.length > 30) this.history.pop();
    } else if (reply.type === "status") {
      if (this.streak) {
        this.recovered++;
        if (retry) this.retrySuccess++;
        this.recoveredAt = Date.now();
        this.history[0].recoveredAt = this.recoveredAt;
      }
      this.streak = 0;
      this.statusAt = Date.now();
    }
  }
}
