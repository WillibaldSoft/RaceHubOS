(() => {
  const $ = (id) => document.getElementById(id);
  let last = null,
    on = false,
    key = "",
    spoken = 0;
  const synth = window.speechSynthesis;
  const groups = ["times", "fuelCalls", "raceCalls"];
  function guide(open) {
    $("voiceGuide").hidden = !open;
    $("voiceHelp").setAttribute("aria-expanded", String(open));
    $("voiceHelp").textContent = open ? "Hilfe schließen" : "Offline-Stimme installieren";
  }
  function detect() {
    const supported = synth && window.SpeechSynthesisUtterance;
    const german = supported
      ? synth.getVoices().filter(v => /^de([-_]|$)/i.test(v.lang)) : [];
    const voice = german.find(v => v.localService) || german[0];
    const info = voice
      ? (voice.localService ? "Lokale Stimme · " : "Online-Stimme · ") +
        (voice.name || voice.lang) +
        (voice.localService ? "" : " · Ansagetexte können an den Sprachdienst übertragen werden.")
      : supported ? "Noch keine deutsche Stimme erkannt"
      : "Sprachausgabe in diesem Browser nicht verfügbar";
    if ($("voiceInfo").textContent !== info) $("voiceInfo").textContent = info;
    return voice;
  }
  $("voiceHelp").onclick = () => guide($("voiceGuide").hidden);
  $("voiceTest").onclick = () => say("Stimmtest. Der Boxenfunk ist bereit.", true, true);
  synth?.addEventListener?.("voiceschanged", detect);
  window.addEventListener("pageshow", detect);
  detect();
  const say = (text, urgent = false, test = false) => {
    if ((!on && !test) || !text || document.hidden) return;
    const voice = detect();
    if (!voice) {
      stop();
      guide(true);
      return;
    }
    if (!urgent && (synth.speaking || Date.now() - spoken < 2200)) return;
    synth.cancel();
    const call = new SpeechSynthesisUtterance(text);
    call.voice = voice;
    call.lang = voice.lang;
    call.rate = 1.07;
    call.onstart = () => { $("radioState").textContent = ""; };
    call.onerror = (e) => {
      if ((on || test) && !["canceled", "interrupted"].includes(e.error))
        $("radioState").textContent = voice.localService ? "Sprachausgabe prüfen" : "Internet prüfen oder Offline-Stimme installieren";
    };
    spoken = Date.now();
    synth.speak(call);
  };
  function stop() {
    if (on) synth.cancel();
    on = false;
    $("talk").textContent = "Boxenfunk einschalten";
    $("talk").setAttribute("aria-pressed", "false");
    $("radioState").textContent = "";
  }
  $("talk").onclick = () => {
    if (on) return stop();
    if (!detect()) {
      guide(true);
      return;
    }
    on = true;
    $("talk").textContent = "Boxenfunk ausschalten";
    $("talk").setAttribute("aria-pressed", "true");
    $("radioState").textContent = "";
    say("Boxenfunk bereit", true);
  };

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && on) synth.cancel();
    if (!document.hidden) detect();
  });
  window.radioReset = () => {
    last = null;
    stop();
  };
  window.raceRadio = (d) => {
    const a = d.strategy,
      f = a?.economy,
      e = d.event;
    const id = d.driverId || d.name;
    if (id !== key) {
      key = id;
      last = null;
      stop();
      for (const g of groups) {
        const n = $(g);
        try {
          n.checked = localStorage.getItem("radio:" + id + g) !== "0";
        } catch {}
        n.onchange = () => {
          try {
            localStorage.setItem("radio:" + id + g, n.checked ? "1" : "0");
          } catch {}
        };
      }
    }
    $("radio").hidden = !a?.radio;
    if (!a?.radio && on) stop();
    if (d.waiting) { last = null; return; }
    const lines = [];
    if (a?.flag && a.flag !== "green")
      lines.push(a.flag === "yellow" ? "Gelb" : "Safety-Car");
    if (f)
      lines.push(
        "≈ " +
          f.range +
          " Rd. · " +
          (f.due === 0
            ? "Jetzt tanken"
            : f.due == null
              ? "Reicht bis Ziel"
              : "Box in " + f.due + " Rd.") +
          (f.stops != null ? " · " + f.stops + " Stopps" : "") +
          (f.stops !== 0 ? " · Ziel " + f.target + "/15" : ""),
      );
    if (a?.required)
      lines.push(
        a.required +
          " Pflichtstopp offen · Rd. " +
          a.from +
          "–" +
          (a.to || "Ziel") +
          " · " +
          a.dwell +
          " s",
      );
    if (a?.wear != null) lines.push("Reifen " + a.wear + " %");
    if (a?.forecast) lines.push(a.forecast);
    $("strategy").hidden = !lines.length;
    $("strategy").textContent = lines.join(" · ");
    if (last && on) {
      const b = last.event;
      let urgent =
        $("raceCalls").checked &&
        (d.light === 1 && last.light !== 1
          ? "Bahn gestoppt"
          : d.light == null && last.light != null
            ? "Verbindung prüfen"
            : a.flag !== last.strategy?.flag && a.flag !== "green"
              ? a.flag === "vsc"
                ? "Safety Car"
                : "Gelbe Flagge"
              : e?.fault && e.fault !== b?.fault
                ? e.fault + ". Box anfahren"
                : e?.rain && !b?.rain
                  ? "Regen. Reifen prüfen"
                  : e?.working && !b?.working
                    ? "Boxenarbeit läuft. Stehen bleiben"
                    : e?.message && e.message !== b?.message
                      ? e.message
                      : d.penalty && !last.penalty
                        ? "Chaos Strafe"
                        : null);
      if (!urgent && $("fuelCalls").checked) {
        if (d.fuel != null && d.fuel <= 3 && last.fuel > 3)
          urgent = "Tankreserve. Box anfahren";
        else if (f && f.range <= 3 && last.strategy?.economy?.range !== f.range)
          urgent = "Reichweite etwa " + f.range + " Runden";
      }
      if (urgent) say(urgent, true);
      else if (
        $("times").checked &&
        d.laps > last.laps &&
        d.last > 0 &&
        d.light === 0
      )
        say(
          (d.last === d.best ? "Bestzeit. " : "") +
            (d.last / 1000).toFixed(2).replace(".", ",") +
            " Sekunden. Platz " +
            d.position,
        );
    }
    last = d;
  };
})();
