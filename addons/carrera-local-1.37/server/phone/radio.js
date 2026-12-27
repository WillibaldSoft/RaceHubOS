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
    const intro = last?.light === 0 && !last.finished
      ? (last.pitPenalty ? ($("raceCalls").checked && repairCall(last,null))
        : $("fuelCalls").checked && last.fuel!=null && rangeCall(last)) : "";
    say(intro ? "Boxenfunk bereit. " + intro : "Boxenfunk bereit", true);
  };

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && on) synth.cancel();
    if (!document.hidden) detect();
  });
  window.radioReset = () => {
    last = null;
    stop();
  };
  let filling = false;
  function repairCall(d, old) {
    const p = d.pitPenalty, was = old?.pitPenalty;
    if (!p) return was && ["ready","repair","release"].includes(was.state)
      ? "Chaos-Strafe aufgehoben." : "";
    if (p.state === "release") return "";
    if ((was && p.violations > was.violations) || (p.state === "invalid" && was?.state !== "invalid"))
      return "Getankt. Reparatur ungültig. Nächste Runde erneut in die Box.";
    if (p.state === "invalid") return "";
    if (p.state === "ready") return was?.state !== "ready" ? "Reparatur fertig. Ohne Tanken ausfahren." : "";
    if (p.state === "repair") return was?.state !== "repair" ? "Reparatur läuft. Nicht tanken." : "";
    if (!was || old.light !== 0 || old.status === "paused" || was.state !== "due" || p.seconds !== was.seconds)
      return "Chaos-Boxenstopp. " + p.seconds + (p.seconds === 1 ? " Sekunde" : " Sekunden") + " reparieren. Nicht tanken.";
    if (p.overdue > was.overdue)
      return "Boxenstopp offen. Tempolimit Stufe " + p.limit + ". Jetzt zur Reparatur. Nicht tanken.";
    return "";
  }
  function rangeCall(d) {
    const f = d.strategy?.economy;
    if (d.pitPenalty?.state === "invalid") return "Reparatur ungültig. Erneut in die Box.";
    if (d.pitPenalty) return repairCall(d,null) || "Chaos-Reparatur. Nicht tanken.";
    if (d.fuel == null) return "Keine aktuellen Tankdaten.";
    if (d.fuel === 0) return "Tank leer.";
    if (!f) return "Tank " + Math.round(100*d.fuel/15) + " Prozent. Noch keine Reichweitenprognose.";
    const range = f.range === 0 ? "Weniger als eine Runde." :
      "Noch etwa " + (f.range === 1 ? "eine Runde." : f.range + " Runden.");
    if (d.pit) return range;
    return range + (f.due == null ? " Reicht bis ins Ziel." : f.due === 0 ? " Jetzt tanken." :
      f.due === 1 ? " In einer Runde tanken." : " In " + f.due + " Runden tanken.");
  }
  function tankCall(d, old) {
    if (d.pitPenalty || d.fuel == null || d.finished) { filling=false; return ""; }
    const f=d.strategy?.economy, prev=old?.strategy?.economy;
    if (d.pit) {
      if (old?.fuel != null && d.fuel > old.fuel) {
        const first=!filling;
        filling=true;
        if (d.fuel === 15) return "Tank voll.";
        if (first) return "Tankvorgang läuft.";
      }
      return "";
    }
    const filled=filling && old?.pit;
    filling=false;
    if (d.fuel===0 && old?.fuel!==0) return "Tank leer. Box anfahren.";
    if (filled) return "Tanken beendet. " + rangeCall(d);
    if (d.fuel <= 3 && d.fuel > 0 && (old?.fuel == null || old.fuel > 3) && (!f || f.due != null))
      return "Tankreserve. " + (f ? rangeCall(d) : "Jetzt tanken.");
    if (f && (!prev || old?.pitPenalty || (f.due===0 && prev.due!==0) ||
        (f.range<prev.range && (f.range<=3 || f.range===5 || f.range%5===0))))
      return rangeCall(d);
    return "";
  }
  $("fuelTest").onclick=()=>say(rangeCall(last || {}),true,true);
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
    $("fuelTest").hidden = !!d.waiting;
    if (d.waiting) { last = null; filling=false; return; }
    if (last?.session !== d.session) { last=null; filling=false; }
    const lines = [];
    if (a?.flag && a.flag !== "green")
      lines.push(a.flag === "yellow" ? "Gelb" : "Safety-Car");
    if (f && !d.pitPenalty)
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
    if (on && !document.hidden) {
      const green = d.light === 0 && d.status !== "paused" && !d.finished;
      const race = $("raceCalls").checked;
      const b = last?.event;
      let urgent = "";
      if (race && d.light === 1 && last?.light !== 1) urgent = "Bahn gestoppt";
      else if (race && d.light == null && last?.light != null) urgent = "Verbindung prüfen";
      else if (race && d.finished && !last?.finished) urgent = "Ziel erreicht. Platz " + d.position;
      else if (green) {
        const calls = [];
        if (race) {
          if (a.flag && a.flag !== last?.strategy?.flag && a.flag !== "green")
            calls.push(a.flag==="vsc" ? "Safety Car." : "Gelbe Flagge.");
          const repair = repairCall(d,last);
          if (repair) calls.push(repair);
          else if (!d.pitPenalty && d.penalty && !last?.penalty) calls.push("Chaos Strafe.");
          if (!d.pitPenalty && last) {
            if (e?.fault && e.fault !== b?.fault) calls.push(e.fault + ". Box anfahren.");
            if (e?.rain && !b?.rain) calls.push("Regen. Reifen prüfen.");
            if (e && !e.rain && b?.rain) calls.push("Regen vorbei. Reifen prüfen.");
            if (e?.working && !b?.working) calls.push("Boxenarbeit läuft. Stehen bleiben.");
            else if (e?.message && e.message !== b?.message) calls.push(e.message);
            if (a.wear != null && a.wear<=15 && last.strategy?.wear>15) calls.push("Reifen verschlissen. Box anfahren.");
          }
        }
        if ($("fuelCalls").checked) calls.push(tankCall(d,last?.light===0 ? last : null));
        urgent = calls.filter(Boolean).join(" ");
      }
      if (urgent) say(urgent, true);
      else if (green && last && $("times").checked && d.laps > last.laps && d.last > 0)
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
