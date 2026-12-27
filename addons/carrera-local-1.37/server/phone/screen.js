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
let chaosKey,
  sendingChaos = false,
  chaosError = false;
function chaosControl(c) {
  chaosKey = c?.key;
  const state = c?.state;
  if (state === "stopped") chaosError = false;
  el("chaos").disabled = sendingChaos || state !== "ready" || !chaosKey;
  show(
    "chaos",
    state === "stopped"
      ? "CU-Stopp"
      : state === "fault"
        ? "CU prüfen"
        : sendingChaos || state === "pending"
          ? "Chaos …"
          : "CHAOS",
  );
  const failed = chaosError || state === "fault";
  el("notice").classList.toggle("alert", failed);
  show(
    "notice",
    failed
      ? "Chaos unbestätigt · Sofort an der CU prüfen!"
      : state === "stopped"
        ? "CU-Stopp bestätigt · Weiterfahrt nur an der Bahn"
        : sendingChaos || state === "pending"
          ? "Warte auf CU-Stopp · Bahn prüfen"
          : "Chaos stoppt alle · Blauer Taster nur virtuelle Fahrer",
  );
}
el("chaos").onclick = async () => {
  if (expired || sendingChaos || !chaosKey) return;
  sendingChaos = true;
  const key = chaosKey;
  chaosError = false;
  chaosControl({ state: "pending" });
  try {
    const response = await fetch("/api/fahrer/chaos", {
      method: "POST",
      headers: { "X-Fahrer": token, "X-Session": session, "X-Chaos": key },
      signal: AbortSignal.timeout(1500),
    });
    if (response.status !== 202) throw Error();
  } catch {
    chaosError = true;
  } finally {
    sendingChaos = false;
    if (!expired && !stopping) refresh();
  }
};
const preferences = [...document.querySelectorAll("[data-pref]")];
let waiting, saving = false, session = "";
for (const input of preferences) input.onchange = async () => {
  if (!waiting || saving || expired) return;
  saving = true;
  preferences.forEach(n => n.disabled = true);
  show("saved", "Speichere …");
  try {
    const response = await fetch("/api/fahrer/setup", {
      method:"POST", headers:{"X-Fahrer":token,"Content-Type":"application/json"},
      body:JSON.stringify({key:input.dataset.pref,value:input.checked}),
      signal:AbortSignal.timeout(4000)
    });
    if (!response.ok) throw Error();
    const settings = await response.json();
    document.documentElement.style.fontSize = settings.large ? "19px" : "";
    show("saved", "Anzeige gespeichert");
  } catch {
    input.checked = !input.checked;
    show("saved", "Nicht gespeichert · Verbindung prüfen");
  } finally {
    saving = false;
    preferences.forEach(n => n.disabled = false);
    if (!expired && !stopping && !sendingChaos) refresh();
  }
};
// Device-local preference. No wake lock while hidden or after revocation.
const screenPower = (() => {
  const box = el("keepAwake"), retry = el("wakeRetry");
  let driver, storageKey, lock, background, version = 0, suspended = false;
  const native = () => window.isSecureContext && typeof navigator.wakeLock?.request === "function";
  function state(label, hint, again = false) {
    show("wakeState", label);
    show("wakeHint", hint);
    retry.hidden = !again;
  }
  function release() {
    version++;
    const old = lock;
    lock = null;
    old?.release().catch(() => {});
    if (background) {
      const video = background;
      background = null;
      video.pause();
      video.remove();
    }
  }
  async function update() {
    release();
    if (!driver || !box.checked)
      return state("Aus", native() ? "Nur solange das Display sichtbar ist. Erhöht den Akkuverbrauch."
        : "Versuchsmodus mit lautlosem Hintergrundvideo. Erhöht den Akkuverbrauch. Das Handy kann sich trotzdem sperren.");
    if (document.hidden || suspended) return state("Pausiert","Beim Zurückkehren wird die Funktion erneut angefordert.");
    const ticket = version;
    state("Wird angefordert …", "Fahrerdisplay geöffnet lassen.");
    if (native()) {
      try {
        const handle = await navigator.wakeLock.request("screen");
        if (ticket !== version) return void handle.release().catch(() => {});
        if (handle.released) throw Error();
        lock = handle;
        handle.addEventListener("release", () => {
          if (handle !== lock) return;
          lock = null;
          state("Unterbrochen","Das Gerät hat die Freigabe aufgehoben. Energiesparmodus prüfen.",true);
        }, {once:true});
        state("Aktiv","Vom Browser bestätigt. Fahrerdisplay im Vordergrund lassen.");
      } catch {
        if (ticket === version)
          state("Nicht aktiv","Der Browser hat die Freigabe verweigert. Akku und Energiesparmodus prüfen.",true);
      }
      return;
    }
    const video = el("wakeBackground").content.querySelector("video").cloneNode(true);
    background = video;
    video.className = "wakeBackground";
    video.muted = true;
    const failed = () => {
      if (ticket !== version) return;
      release();
      state("Nicht aktiv","Wiedergabe blockiert. Erneut versuchen oder die Bildschirmzeit am Gerät verlängern.",true);
    };
    video.onerror = video.onpause = failed;
    video.onplaying = () => {
      if (ticket === version)
        state("Video läuft · unbestätigt","Lautloser Videomodus. Prüfe, ob das Handy über die normale Sperrzeit hinaus wach bleibt.");
    };
    document.body.prepend(video);
    try { await video.play(); } catch { failed(); }
  }
  box.onchange = () => {
    try { localStorage.setItem(storageKey, box.checked ? "1" : "0"); } catch {}
    update();
  };
  retry.onclick = update;
  document.addEventListener("visibilitychange",update);
  window.addEventListener("pagehide",()=>{ suspended=true; release(); });
  window.addEventListener("pageshow",()=>{ if (suspended) { suspended=false; update(); } });
  return {
    identify(id) {
      if (driver === id) return;
      driver = id;
      storageKey = "racehub:screen:" + id;
      box.checked = false;
      try { box.checked = localStorage.getItem(storageKey) === "1"; } catch {}
      update();
    },
    close() { driver = null; release(); }
  };
})();
function render(d) {
  screenPower.identify(d.driverId || d.name);
  session = d.session || "";
  const prefs = d.display || {};
  if (!saving) document.documentElement.style.fontSize = prefs.large ? "19px" : "";
  if (waiting !== !!d.waiting) {
    waiting = !!d.waiting;
    el("setup").hidden = !waiting;
    if (waiting) el("readyRadio").append(el("radio"));
    else el("more").before(el("radio"));
    if (waiting) el("readyWake").append(el("awake"));
    else el("radio").after(el("awake"));
    el("awake").open = waiting;
    el("radio").open = waiting;
    show("saved", "");
    if (!waiting) window.scrollTo(0,0);
  }
  el("waiting").hidden = !d.waiting;
  if (d.waiting) {
    document.body.classList.remove("stale");
    if (!saving) for (const n of preferences) n.checked = !!prefs[n.dataset.pref];
    el("noRadio").hidden = !!d.strategy?.radio;
    window.raceRadio?.(d);
    chaosControl(null);
    el("screen").hidden = true;
    el("stop").disabled = true;
    show("live", "Verbunden");
    show("waiting", d.name + " · Warte auf Rennteilnahme …");
    show("stop", "Virtuelle Fahrer stoppen");
    show("notice", "Stopp erst bei Teilnahme verfügbar");
    return;
  }

  for (const id of ["s1", "s2", "gap", "interval"])
    el(id).parentElement.hidden =
      prefs[id.startsWith("s") ? "sectors" : "gaps"] === false;
  el("recent").hidden = el("recent").previousElementSibling.hidden =
    prefs.history === false;
  service(d.event);
  window.raceRadio?.(d);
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
  el("screen").classList.toggle("inBox", d.pit === true);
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
  chaosControl(d.chaos);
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
      headers: { "X-Fahrer": token, "X-Session": session },
      cache: "no-store",
      signal: control.signal,
    });
    if (n !== seq) return;
    if (r.status === 410) {
      expired = true;
      screenPower.close();
      window.radioReset?.();
      chaosControl(null);
      el("setup").hidden = true;
      el("waiting").hidden = true;
      el("screen").hidden = true;
      el("stop").disabled = true;
      show("live", "Zuordnung aufgehoben oder Link abgelaufen");
      show("notice", "Neuen QR-Code am Rennrechner öffnen");
      return;
    }
    if (!r.ok) throw Error();
    const d = await r.json();
    if (n === seq) render(d);
  } catch {
    if (n !== seq) return;
    chaosControl(null);
    document.body.classList.add("stale");
    el("stop").disabled = true;
    show("live", "Verbindung fehlt");
    show("stop", "Stopp nicht verfügbar");
    show(
      "notice",
      chaosError
        ? "Chaos unbestätigt · Sofort an der CU prüfen!"
        : stop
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
  if (!e) {
    optionKey = null;
    show("feedback", "");
    return;
  }
  el("event").classList.toggle("working", !!e.working);
  el("event").classList.toggle("needed", !e.working && e.options.length > 0);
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
  show("feedback", "");
  el("actions").replaceChildren(
    ...e.options.map((o) => {
      const button = document.createElement("button");
      button.textContent =
        (o.key === e.task ? "✓ " : "") + o.label + " · " + o.seconds + " s";
      button.setAttribute("aria-pressed", o.key === e.task);
      button.onclick = async () => {
        if (expired || stopping) return;
        button.disabled = true;
        show("feedback", "Auswahl wird übertragen …");
        try {
          const res = await fetch("/api/fahrer/service/" + o.key, {
            method: "POST",
            headers: { "X-Fahrer": token, "X-Session": session },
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
