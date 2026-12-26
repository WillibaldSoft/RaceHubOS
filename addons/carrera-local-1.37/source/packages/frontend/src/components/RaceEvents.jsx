import { useEffect, useState } from "react";
import { useDevice } from "@/context/DeviceContext";
const path = "/api/race-events";
const buttons = {
  enabled: "Zufällige Ereignisse aktivieren",
  practice: "Freies Fahren",
  qualif: "Qualifikation",
  race: "Rennen",
  rain: "Regen",
  engine: "Motorprobleme",
  puncture: "Reifenschäden",
};
const fields = {
  minSeconds: "Frühestens nach (s)",
  maxSeconds: "Spätestens nach (s)",
  rainSeconds: "Regendauer (s)",
  tyreSeconds: "Reifenservice (s)",
  repairSeconds: "Motorreparatur (s)",
  percent: "Restgeschwindigkeit (%)",
};
export function EventSettings({ expanded = false }) {
  const [values, set] = useState(null),
    [notice, say] = useState(""),
    [busy, lock] = useState(false);
  async function load(save) {
    lock(true);
    try {
      const res = await fetch(
        path,
        save
          ? {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(values),
            }
          : { cache: "no-store" },
      );
      const cfg = await res.json();
      if (!res.ok) throw Error(cfg.error);
      set(cfg);
      say(save ? "Ereignisse gespeichert." : "");
    } catch (error) {
      say(error.message);
    } finally {
      lock(false);
    }
  }
  return (
    <details
      open={expanded || undefined}
      className="rounded-xl border bg-card p-4"
      onToggle={(e) => {
        if (e.currentTarget.open && !values && !busy) load(false);
      }}
    >
      <summary className="font-semibold cursor-pointer">
        Zufällige Rennereignisse
      </summary>
      {values && (
        <fieldset className="mt-4 space-y-3" disabled={busy}>
          {[
            ["Aktivierung", ["enabled"]],
            ["Fahrmodi", ["practice", "qualif", "race"]],
            ["Wetter und Schäden", ["rain", "engine", "puncture"]],
          ].map(([group, keys]) => (
            <fieldset key={group} className="space-y-2 border-b pb-3">
              <legend className="mb-2 font-semibold">{group}</legend>
              <div className="flex flex-wrap gap-3">
                {keys.map((k) => (
                  <label
                    key={k}
                    className="flex items-center gap-2 rounded-lg border px-3 py-2 has-[:checked]:bg-accent"
                  >
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={values[k]}
                      onChange={(e) => {
                        say("Änderungen noch nicht gespeichert");
                        set({ ...values, [k]: e.target.checked });
                      }}
                    />
                    {buttons[k]}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <h3 className="font-semibold">Zeitgrenzen, Boxenarbeit und Tempo</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {Object.entries(fields).map(([k, label]) => (
              <label key={k} className="grid gap-1 text-sm">
                {label}
                <input
                  type="number"
                  min={k === "minSeconds" || k === "percent" ? 10 : 1}
                  max={k === "percent" ? 90 : 3600}
                  className="w-full rounded border p-2 bg-background"
                  value={values[k]}
                  onChange={(e) => {
                    say("Änderungen noch nicht gespeichert");
                    set({
                      ...values,
                      [k]: e.target.value === "" ? "" : Number(e.target.value),
                    });
                  }}
                />
              </label>
            ))}
          </div>
          <p className="text-sm">
            Für Handregler an der USB-CU mit aktiver Boxenerkennung. Regen
            betrifft alle manuellen Fahrer. Ein Defekt trifft einen zufälligen
            Fahrer. Die Zeit läuft nur bei freier Fahrt. Nach Regenende entfällt
            die Regenbegrenzung.
          </p>
          <p className="text-sm">
            Arbeit per Handy oder am Rennrechner wählen und für die gesamte
            Servicezeit in der Box stehen bleiben. Die CU meldet den
            Boxenbereich, keinen Stillstand. Bei vorzeitiger Ausfahrt beginnt
            die Arbeit beim nächsten Besuch von vorn.
          </p>
          <button
            type="button"
            className="rounded bg-primary text-primary-foreground px-4 py-2"
            onClick={() => load(true)}
          >
            Ereignisse speichern
          </button>
        </fieldset>
      )}
      <p role="status">{notice}</p>
    </details>
  );
}
export function EventBoard({ session }) {
  const { raceEvents: state } = useDevice();
  const [message, set] = useState("");
  if (!state || state.session !== session) return null;
  async function send(action, body = {}) {
    const res = await fetch(path + "/" + action, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, session }),
    }).catch(() => null);
    set(
      res?.ok ? "" : "Änderung nicht bestätigt. Bitte am Rennrechner prüfen.",
    );
  }
  return (
    <details className="w-full rounded border px-3 py-2 text-sm">
      <summary className="cursor-pointer font-semibold">
        {state.ended
          ? "Geschwindigkeit wird zurückgestellt"
          : state.rain
            ? "Regen · Boxenservice"
            : "Rennereignisse · Trocken"}{" "}
        {state.cars
          .filter((c) => c.fault || c.error)
          .map(
            (c) =>
              " · R" + (c.id + 1) + " " + (c.error ? "CU prüfen" : c.fault),
          )}
      </summary>
      {state.cars.map((c) => (
        <div key={c.id} className="mt-2 flex flex-wrap items-center gap-2">
          R{c.id + 1} · {c.tyres}{" "}
          {c.limit < c.base && "· Limit " + c.limit + "/" + c.base}{" "}
          {c.pending && "· CU ausstehend"}
          {c.options.map((o) => (
            <button
              type="button"
              className="rounded border p-2"
              onClick={() => send("service", { id: c.id, task: o.key })}
              key={o.key}
            >
              {o.label}{" "}
              {c.task === o.key
                ? c.working
                  ? c.remaining + " s"
                  : "✓ vorgemerkt"
                : ""}
            </button>
          ))}
          {c.message}
        </div>
      ))}
      {!state.ended && (
        <button
          type="button"
          className="mt-3 rounded border p-2"
          onClick={() => send("end")}
        >
          Ereignisse für diese Sitzung beenden
        </button>
      )}
      {message}
    </details>
  );
}
