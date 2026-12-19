import { useEffect, useState, useRef } from "react";
const url = (import.meta.env.VITE_API_URL || "") + "/api/bluetooth/chaos";
const monitorUrl =
  (import.meta.env.VITE_API_URL || "") + "/api/chaos-penalty/monitor";
const button =
  "rounded-md border px-3 py-2 hover:bg-accent disabled:opacity-50";
export default function ChaosDiagnosis() {
  const [open, setOpen] = useState(false);
  const [monitor, setMonitor] = useState(null);
  const [state, setState] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const seq = useRef(0);
  useEffect(() => {
    if (!open || busy) return;
    const id = ++seq.current;
    let timer;
    async function refresh() {
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) throw Error();
        const data = await res.json();
        if (id === seq.current) setState(data);
        const info = await fetch(monitorUrl, { cache: "no-store" });
        if (info.ok) {
          const log = await info.json();
          if (id === seq.current) setMonitor(log);
        }
      } catch {
        if (id === seq.current)
          setError("Diagnose nicht erreichbar. Backend prüfen.");
      }
      if (id === seq.current) timer = setTimeout(refresh, 1000);
    }
    refresh();
    return () => {
      seq.current++;
      clearTimeout(timer);
    };
  }, [open, busy]);
  async function send(action, test) {
    seq.current++;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, test }),
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error);
      setState(data);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details
      className="rounded-xl border bg-card p-5"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer font-semibold">
        Chaos-Diagnose · USB
      </summary>
      <div className="mt-4 space-y-3 text-sm">
        {monitor && (
          <section className="space-y-2">
            <h3 className="font-semibold">
              Chaos-Überwachung · {monitor.active ? "aktiv" : "inaktiv"}
            </h3>
            <p>
              Abfrage alle {monitor.pollMs} ms · Software-Notstopp{" "}
              {monitor.emergencyStop ? "konfiguriert" : "aus"}
            </p>
            <p className="text-muted-foreground">
              Letzte 100 Ereignisse seit dem Dienststart. Keine manuelle
              Aufnahme erforderlich.
            </p>
            <ol className="max-h-52 overflow-auto divide-y">
              {monitor.events.map((e, i) => (
                <li className="py-1" key={i}>
                  <time className="tabular-nums">
                    {e.time.slice(11, 23)} UTC
                  </time>{" "}
                  ·{" "}
                  {e.controller != null &&
                    "Regler " + (e.controller + 1) + " · "}
                  {e.message}
                  {e.delayMs != null && " (" + e.delayMs + " ms)"}
                </li>
              ))}
            </ol>
            {!monitor.events.length && <p>Noch keine Ereignisse.</p>}
            <a
              className="underline"
              download="RaceHubOS-Chaos-Protokoll.json"
              href={
                "data:application/json;charset=utf-8," +
                encodeURIComponent(JSON.stringify(monitor, null, 2))
              }
            >
              Protokoll herunterladen
            </a>
          </section>
        )}
        <h3 className="font-semibold">USB-Rohdaten</h3>
        <p>
          Aufnahme starten, kurz warten und vor jedem Versuch den Regler
          markieren. Dann Chaos am echten Regler auslösen. Für einen Vergleich
          die Starttaste der CU markieren und betätigen.
        </p>
        <p className="text-muted-foreground">
          Nur Empfangsdaten. Die Markierungen lösen kein Chaos aus. Die Aufnahme
          läuft auch beim Verlassen der Seite bis zu 3 Minuten weiter. Daten
          bleiben bis zum Löschen oder Backend-Neustart im Arbeitsspeicher.
        </p>
        <p role="status">
          {state.usb ? "USB verbunden" : "USB-CU nicht verbunden"} ·{" "}
          {state.active
            ? "Aufnahme läuft · " + Math.floor(state.elapsedMs / 1000) + " s"
            : state.reason || "Bereit"}{" "}
          · {state.bytes || 0} Byte
        </p>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <fieldset disabled={busy} className="flex flex-wrap gap-2">
          {!state.startedAt && (
            <button
              className={button}
              disabled={!state.usb}
              onClick={() => send("start")}
            >
              Aufnahme starten
            </button>
          )}
          {state.active && (
            <>
              {["1", "2", "3", "4", "5", "6", "CU"].map((t) => (
                <button
                  key={t}
                  className={button}
                  onClick={() => send("mark", t)}
                >
                  {t === "CU" ? "CU-Starttaste" : "Regler " + t}
                </button>
              ))}
              <button className={button} onClick={() => send("stop")}>
                Aufnahme stoppen
              </button>
            </>
          )}
          {state.startedAt && !state.active && (
            <>
              <a className={button} href={url + "/export"} download>
                JSON herunterladen
              </a>
              <button
                className={button}
                onClick={() => {
                  if (window.confirm("Aufnahme und Markierungen löschen?"))
                    send("clear");
                }}
              >
                Löschen
              </button>
            </>
          )}
        </fieldset>
        {state.startedAt && !state.bytes && (
          <p>Noch keine USB-Daten empfangen.</p>
        )}
        {state.lastHex && (
          <code className="block break-all text-xs">
            RX · {state.lastHex.slice(0, 128)}
          </code>
        )}
        <ol className="max-h-36 overflow-auto">
          {state.markers?.map((m, i) => (
            <li key={i}>
              {(m.ms / 1000).toFixed(2)} s ·{" "}
              {m.test === "CU" ? "CU-Starttaste" : "Regler " + m.test} markiert
            </li>
          ))}
        </ol>
      </div>
    </details>
  );
}
