export function createChaosCapture(getCU) {
  let port,
    timer,
    startedAt,
    origin,
    reason,
    bytes = 0,
    events = [];
  function stop(why) {
    if (!port) return;
    clearTimeout(timer);
    port.off("data", receive);
    port.off("close", disconnected);
    port = null;
    reason = why;
  }
  function disconnected() {
    stop("USB getrennt");
  }
  function elapsed() {
    return Math.round(performance.now() - origin);
  }
  function receive(data) {
    if (getCU()?.transport?.port !== port) return disconnected();
    if (bytes + data.length > 512000 || events.length >= 20000)
      return stop("Speicherlimit erreicht");
    bytes += data.length;
    events.push({ ms: elapsed(), rxHex: data.toString("hex") });
  }
  function status() {
    const cu = getCU();
    const usb = Boolean(
      cu?.connected && cu.transport === cu.serial && cu.serial?.port?.isOpen,
    );
    if (port && (!usb || cu.serial.port !== port)) disconnected();
    return {
      usb,
      active: !!port,
      startedAt,
      reason,
      bytes,
      elapsedMs: port ? elapsed() : undefined,
      markers: events.filter((e) => e.test),
      lastHex: events.at(-1)?.rxHex,
    };
  }
  function command(action, test) {
    const state = status();
    if (action === "start" && state.usb && !port && !startedAt) {
      port = getCU().serial.port;
      startedAt = new Date().toISOString();
      origin = performance.now();
      port.on("data", receive);
      port.once("close", disconnected);
      timer = setTimeout(() => stop("Zeitlimit erreicht"), 180000);
      timer.unref();
    } else if (
      action === "mark" &&
      port &&
      ["CU", "1", "2", "3", "4", "5", "6"].includes(test) &&
      state.markers.length < 100
    ) {
      events.push({ ms: elapsed(), test });
    } else if (action === "stop" && port) stop("Manuell beendet");
    else if (action === "clear" && !port) {
      events = [];
      bytes = 0;
      startedAt = reason = undefined;
    } else
      throw new Error(
        "Aktion nicht möglich. USB-Verbindung und Aufnahmestatus prüfen (max. 100 Markierungen).",
      );
    return status();
  }
  return {
    status,
    command,
    report: () => ({ format: "RaceHubOS USB RX v1", ...status(), events }),
  };
}
