const token = location.hash.slice(1);
const el = (id) => document.getElementById(id);
const show = (id, value) => {
  const node = el(id);
  if (node.textContent !== String(value)) node.textContent = value;
};
const time = (ms) =>
  Number.isFinite(ms) ? (ms / 1000).toFixed(3).replace(".", ",") + " s" : "–";
const gap = (g) =>
  !g ? "–" : g.laps ? "+" + g.laps + " Rd." : "+" + time(g.ms);
const clock = (t) =>
  Math.floor(t / 60000) +
  ":" +
  String(Math.floor(t / 1000) % 60).padStart(2, "0");
let lastHistory,
  timer,
  seq = 0,
  stopping = false,
  expired = false;
function render(d) {
  service(d.event);
  el("screen").hidden = false;
  document.body.classList.toggle("stale", d.light == null);
  show(
    "live",
    d.light == null
      ? "CU-Signal fehlt"
      : d.finished
        ? "Ziel"
        : d.status === "paused"
          ? "Unterbrochen"
          : d.light === 1
            ? "CU-Stopp"
            : d.light > 1 && d.light < 7
              ? "Startampel"
              : d.status === "finishing"
                ? "Zieleinlauf"
                : "● Live",
  );
  show("name", d.name);
  show("reg", "R" + d.controller);
  show("car", d.car);
  show(
    "phase",
    {
      practice: "Freies Fahren",
      qualif: "Qualifikation",
      race: "Rennen",
      balancing: "Balancing",
    }[d.phase] || "Sitzung",
  );
  show(
    "clock",
    clock(d.elapsed) + (d.maxDuration ? " / " + clock(d.maxDuration) : ""),
  );
  show(
    "penalty",
    [d.triggered ? "Chaos ausgelöst" : null, d.penalty]
      .filter(Boolean)
      .join(" · "),
  );
  el("penalty").hidden = !d.penalty && !d.triggered;
  show("position", (d.position || "–") + " / " + d.count);
  show("laps", d.laps + (d.maxLaps ? " / " + d.maxLaps : ""));
  for (const [k, v] of Object.entries({
    last: d.last,
    best: d.best,
    s1: d.sector1,
    s2: d.sector2,
    record: d.bestOverall,
    average: d.laps ? d.total / d.laps : null,
  }))
    show(k, time(v));
  show("gap", gap(d.gap));
  show("interval", gap(d.interval));
  show(
    "fuel",
    d.fuel == null
      ? "Tank · –"
      : "Tank · " + d.fuel + "/15 · " + Math.round((d.fuel / 15) * 100) + " %",
  );
  show(
    "pit",
    d.pit == null ? "Box · –" : d.pit ? "Boxengasse" : "Auf der Strecke",
  );
  el("meter").hidden = d.fuel == null;
  el("meter").value = d.fuel ?? 0;
  el("virtual").hidden = !d.virtual;
  if (d.virtual)
    show("virtual", "Gas " + d.virtual.gas + " · " + d.virtual.zone);
  const history = JSON.stringify(d.recent);
  if (lastHistory !== history) {
    lastHistory = history;
    el("recent").replaceChildren(
      ...d.recent.map((l) => {
        const row = document.createElement("li"),
          value = document.createElement("b");
        value.textContent = time(l.time);
        row.append("Runde " + l.number, value);
        return row;
      }),
    );
  }
  el("stop").disabled = d.stop !== "ready";
  show(
    "stop",
    {
      off: "Keine virtuellen Fahrer aktiv",
      fault: "CU prüfen",
      paused: "Virtuelle Fahrer pausiert",
      pending: "Fahrstopp wird bestätigt …",
      waiting: "Keine Fahrfreigabe",
    }[d.stop] || "■ Virtuelle Fahrer stoppen",
  );
  show(
    "notice",
    d.stop === "paused"
      ? "Weiterfahrt nur am Rennrechner"
      : "Nur virtuelle Fahrzeuge · Kein CU-Notstopp",
  );
}
async function refresh(stop = false) {
  if (expired || stopping) return;
  clearTimeout(timer);
  const n = ++seq;
  if (stop) {
    stopping = true;
    el("stop").disabled = true;
    show("stop", "Stopp angefordert …");
  }
  const control = new AbortController(),
    timeout = setTimeout(() => control.abort(), 2500);
  try {
    const r = await fetch("/api/fahrer/" + (stop ? "stop" : "live"), {
      method: stop ? "POST" : "GET",
      headers: { "X-Fahrer": token },
      cache: "no-store",
      signal: control.signal,
    });
    if (n !== seq) return;
    if (r.status === 410) {
      expired = true;
      el("screen").hidden = true;
      el("stop").disabled = true;
      show("live", "Sitzung beendet oder Link abgelaufen");
      show("notice", "Neuen QR-Code am Rennrechner öffnen");
      return;
    }
    if (!r.ok) throw Error();
    const d = await r.json();
    if (n === seq) render(d);
  } catch {
    if (n !== seq) return;
    document.body.classList.add("stale");
    el("stop").disabled = true;
    show("live", "Verbindung fehlt");
    show("stop", "Stopp nicht verfügbar");
    show(
      "notice",
      stop
        ? "Stopp nicht bestätigt · An der CU prüfen!"
        : "Daten veraltet · Verbinde erneut …",
    );
  } finally {
    clearTimeout(timeout);
    if (n === seq) {
      stopping = false;
      if (!expired && !document.hidden)
        timer = setTimeout(() => refresh(), stop ? 200 : 800);
    }
  }
}
el("stop").onclick = () => refresh(true);
document.addEventListener("visibilitychange", () => {
  clearTimeout(timer);
  if (!document.hidden) refresh();
});
window.addEventListener("hashchange", () => location.reload());
refresh();

let optionKey;
function service(e) {
  el("event").hidden = !e;
  if (!e) return;
  show("weather", e.rain ? "Regen · " + e.rainLeft + " s" : "Trocken");
  show("tyres", e.tyres);
  show(
    "issue",
    [
      e.fault,
      e.limit < e.base ? "Tempo " + e.limit + "/" + e.base : null,
      e.error ? "CU prüfen" : e.pending ? "CU-Bestätigung ausstehend" : null,
    ]
      .filter(Boolean)
      .join(" · "),
  );
  const selected = e.options.find((o) => o.key === e.task);
  show(
    "job",
    selected
      ? selected.label +
          (e.working
            ? " · noch " + e.remaining + " s · stehen bleiben"
            : " · Box anfahren und anhalten")
      : e.message || (e.options.length ? "Boxenservice auswählen" : ""),
  );
  const key = JSON.stringify([e.options, e.task]);
  if (optionKey === key) return;
  optionKey = key;
  el("actions").replaceChildren(
    ...e.options.map((o) => {
      const button = document.createElement("button");
      button.textContent =
        (o.key === e.task ? "✓ " : "") + o.label + " · " + o.seconds + " s";
      button.setAttribute("aria-pressed", o.key === e.task);
      button.onclick = async () => {
        if (expired || stopping) return;
        button.disabled = true;
        try {
          const res = await fetch("/api/fahrer/service/" + o.key, {
            method: "POST",
            headers: { "X-Fahrer": token },
            signal: AbortSignal.timeout(3500),
          });
          if (!res.ok) throw Error();
          show("feedback", "");
          if (!stopping) refresh();
        } catch {
          show("feedback", "Auswahl nicht bestätigt · Daten prüfen");
        } finally {
          button.disabled = false;
        }
      };
      return button;
    }),
  );
}
