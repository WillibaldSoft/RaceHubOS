import { useEffect, useRef, useState } from "react";
const url = (import.meta.env.VITE_API_URL || "") + "/api/virtual-controller";
const style = "rounded-md border px-3 py-2 hover:bg-accent disabled:opacity-50";
const phases = {
  idle: "Inaktiv",
  checking: "Prüfe CU",
  ready: "C-Befehl beantwortet",
  pulse: "Impuls aktiv",
  release: "Rückgabe läuft",
};
export default function VirtualController() {
  const [open, toggle] = useState(false),
    [data, set] = useState(null),
    [error, fail] = useState("");
  const [slot, choose] = useState(1),
    [gas, level] = useState(2),
    [ms, duration] = useState(150),
    [confirmed, confirm] = useState(false),
    [busy, lock] = useState(false);
  const seq = useRef(0),
    running = useRef(false);
  async function send(action, lane = false) {
    const id = ++seq.current;
    if (action) lock(true);
    try {
      const response = await fetch(
        url,
        action
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action,
                token: data?.token,
                slot,
                gas,
                lane,
                ms,
                confirmed,
              }),
            }
          : { cache: "no-store" },
      );
      const result = await response.json();
      if (id !== seq.current) return;
      if (!response.ok) throw Error(result.error || "CU nicht erreichbar");
      set(result);
      running.current = result.phase !== "idle";
      if (action) fail("");
      if (result.phase === "idle" || action === "check") confirm(false);
    } catch (e) {
      if (id === seq.current) {
        fail(e.message);
        confirm(false);
      }
    } finally {
      if (action && id === seq.current) lock(false);
    }
  }
  useEffect(() => {
    if (!open) return;
    function stop() {
      if (running.current)
        void fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "stop" }),
          keepalive: true,
        }).catch(() => {});
    }
    function hidden() {
      if (document.hidden) stop();
    }
    window.addEventListener("pagehide", stop);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      stop();
      window.removeEventListener("pagehide", stop);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [open]);
  useEffect(() => {
    if (!open || busy) return;
    let closed = false,
      timer;
    async function poll() {
      await send();
      if (!closed) timer = setTimeout(poll, 500);
    }
    poll();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [open, busy]);
  const ready = data?.phase === "ready" && data.green && !busy;
  return (
    <details
      onToggle={(e) => {
        toggle(e.currentTarget.open);
        confirm(false);
      }}
      className="rounded-xl border bg-card p-5"
    >
      <summary className="cursor-pointer font-semibold">
        Virtueller Handregler · USB
      </summary>
      <div className="mt-4 space-y-3 text-sm">
        <p>
          Diagnose für CU 5339 mit C-Befehl. Nur ein normal codiertes Fahrzeug
          auf die Bahn stellen. Alle echten Regler loslassen. CU zum Anhalten
          bereithalten.
        </p>
        <p>
          Die Prüfung sendet eine neutrale Tabelle für alle sechs Plätze. Die
          CU-Antwort allein belegt keine Fahrzeugbewegung.
        </p>
        {error && <p role="alert">{error}</p>}
        {data && (
          <>
            <div role="status" className="rounded-lg bg-muted p-3">
              {data.usb ? "USB verbunden" : "USB-CU fehlt"} ·{" "}
              {phases[data.phase]} {data.version && " · " + data.version}{" "}
              {data.ackMs != null && " · " + data.ackMs + " ms"}
            </div>
            {data.warning && (
              <p role="alert" className="font-bold text-red-600">
                {data.warning}
              </p>
            )}
            {!data.free && data.usb && (
              <p>Bitte zuerst die Rennsitzung beenden.</p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                className={style}
                disabled={busy || !data.free || data.phase !== "idle"}
                onClick={() => send("check")}
              >
                CU prüfen · ohne Gas
              </button>
              <button
                className="rounded-md bg-red-700 px-3 py-2 font-semibold text-white"
                onClick={() => send("stop")}
              >
                Impuls abbrechen und Regler freigeben
              </button>
            </div>
            <fieldset
              disabled={!ready}
              className="space-y-3 rounded-lg border p-3"
            >
              <legend>Einzelimpuls</legend>
              <div className="flex flex-wrap gap-3">
                <label>
                  Reglerplatz{" "}
                  <select
                    className="rounded border bg-background p-2"
                    value={slot}
                    onChange={(e) => {
                      choose(Number(e.target.value));
                      confirm(false);
                    }}
                  >
                    {[1, 2, 3, 4, 5, 6].map((i) => (
                      <option key={i}>{i}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Impulsdauer{" "}
                  <select
                    className="rounded border bg-background p-2"
                    value={ms}
                    onChange={(e) => {
                      duration(Number(e.target.value));
                      confirm(false);
                    }}
                  >
                    {[150, 250, 500].map((i) => (
                      <option key={i} value={i}>
                        {i} ms
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="block">
                Gas · {gas}/15
                <input
                  className="block w-full"
                  type="range"
                  min="0"
                  max="15"
                  step="1"
                  value={gas}
                  onChange={(e) => {
                    level(Number(e.target.value));
                    confirm(false);
                  }}
                />
              </label>
              <p>
                Der Schieberegler wählt nur den Wert. Mit Stufe 2 und 150 ms
                beginnen. Bei Gas 0 betätigt der Weichentest nur die Taste.
              </p>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => confirm(e.target.checked)}
                />
                Die Bahn ist frei, Regler {slot} ist geprüft und alle Gashebel
                sind losgelassen.
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  className={style}
                  disabled={!confirmed || gas === 0}
                  onClick={() => send("pulse")}
                >
                  Gasimpuls
                </button>
                <button
                  className={style}
                  disabled={!confirmed}
                  onClick={() => send("pulse", true)}
                >
                  {gas ? "Gas + Weichentaste" : "Nur Weichentaste"}
                </button>
              </div>
            </fieldset>
            <p>
              Nach dem Impuls übernimmt der echte Regler. Die Rückgabe bremst
              das Fahrzeug nicht aktiv. Bei USB-Ausfall direkt an der CU
              anhalten. Nach zwei Minuten ohne Test endet die Diagnose.
            </p>
            <ol className="max-h-48 overflow-auto text-xs">
              {data.events.map((e, i) => (
                <li className="border-b py-1" key={i}>
                  {new Date(e.time).toLocaleTimeString("de-DE")} · {e.message}
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </details>
  );
}
