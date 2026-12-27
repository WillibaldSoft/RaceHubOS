import { RuleStatus } from "./RaceOverview";
import { useEffect, useState } from "react";
import { useSession } from "@/context/SessionContext";
import { useDevice } from "@/context/DeviceContext";
const url = (import.meta.env.VITE_API_URL || "") + "/api/chaos-penalty";
const field = "rounded-md border bg-background p-2 w-full";
async function api(path = "", method = "GET", body) {
  const res = await fetch(url + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "Chaos-Einstellungen nicht verfügbar");
  return data;
}
// Display the same CU-confirmed countdown in every view, without local timers.
export function DriverPenalty({ controller, compact = false }) {
  const { chaosPenalties = [], connected } = useDevice();
  const { session } = useSession();
  const penalty = chaosPenalties.find(
    (item) => item.controller === controller && item.sessionId === session?.id,
  );
  if (!penalty || !["active", "paused", "finishing"].includes(session?.status))
    return null;
  let text = penalty.label;
  if (!connected) text = "USB getrennt";
  else if (!penalty.pending && !penalty.separateVisit) {
    if (penalty.remainingLaps != null) {
      const laps = penalty.remainingLaps;
      text = compact
        ? laps + " Rd."
        : laps + (laps === 1 ? " Strafrunde" : " Strafrunden");
    } else if (compact && penalty.remainingSeconds != null) {
      text =
        (penalty.repairing ? "" : "PIT ") + penalty.remainingSeconds + " s";
    }
  }
  return (
    <span
      data-testid={"driver-penalty-" + controller}
      title={
        penalty.label + " · Stufe " + penalty.limit + " von " + penalty.original
      }
      className="inline-flex max-w-full items-center gap-1 rounded bg-amber-300 px-1.5 py-0.5 font-bold not-italic text-zinc-950 tabular-nums"
      style={
        compact
          ? { fontSize: "0.56em", lineHeight: 1.3, flexShrink: 0 }
          : { fontSize: 12, lineHeight: 1.3, marginTop: 4, flexWrap: "wrap" }
      }
    >
      <span className="uppercase">Chaos</span>
      <span>{text}</span>
    </span>
  );
}

export function ChaosControl() {
  const { chaosChoice, chaosWarning, connected } = useDevice();
  const [dismissed, dismiss] = useState(null);
  const [busy, lock] = useState(false);
  const [error, setError] = useState(null);
  const token = chaosChoice?.token || chaosWarning?.token;
  if (!token || token === dismissed) return null;
  async function update(path, data) {
    lock(true);
    try {
      await api(path, "POST", { token, ...data });
      setError(null);
    } catch (e) {
      setError({ token, message: e.message });
    } finally {
      lock(false);
    }
  }
  return (
    <aside
      style={{ zIndex: 100 }}
      className={
        chaosChoice
          ? "fixed top-2 left-1/2 -translate-x-1/2 w-[96vw] max-w-5xl max-h-[34dvh] overflow-auto rounded-xl border border-amber-400 bg-zinc-950 p-3 text-sm text-white shadow-xl"
          : "fixed top-3 right-3 max-w-sm rounded-lg border border-amber-400 bg-zinc-950 p-4 text-sm text-white shadow-xl"
      }
      aria-live="polite"
      onKeyDown={(e) => {
        if (e.key === " ") e.stopPropagation();
      }}
    >
      {chaosChoice && chaosWarning?.message && <p className="font-semibold text-amber-300">{chaosWarning.message}</p>}
      {chaosChoice ? (
        <>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
            <strong className="text-amber-300">
              Chaos ·{" "}
              {chaosChoice.trigger == null
                ? "Auslöser unbekannt"
                : "Auslöser Regler " + (chaosChoice.trigger + 1)}
            </strong>
            <span>
              {chaosChoice.trigger == null
                ? "Nur bei einem Abflug den Fahrer auswählen."
                : "Verursacher auswählen · Bei Übertragung " +
                  chaosChoice.transferDuration +
                  " " +
                  chaosChoice.unit}
            </span>
            <button type="button" disabled={busy || !connected}
              aria-pressed={chaosChoice.assigned == null}
              onClick={() => update("/assign", {controller: null})}
              className={"rounded-lg border px-3 py-2 font-bold " +
                (chaosChoice.assigned == null ? "bg-emerald-700 border-emerald-300" : "bg-zinc-800 border-zinc-400")}>
              Keiner · keine Strafe
            </button>
            {chaosChoice.showExtraButton && chaosChoice.trigger != null && chaosChoice.assigned != null && (
              <button
                type="button"
                disabled={busy || !connected}
                aria-pressed={chaosChoice.extraEnabled}
                title="Nur für diese Unterbrechung und bei Übertragung auf einen anderen Fahrer"
                onClick={() =>
                  update("/extra", { enabled: !chaosChoice.extraEnabled })
                }
                className={
                  "rounded-lg border px-3 py-2 font-bold disabled:opacity-60 " +
                  (chaosChoice.extraEnabled
                    ? "bg-amber-300 border-amber-300 text-zinc-950"
                    : "bg-zinc-800 border-zinc-400 text-white")
                }
              >
                Zusatzstrafe {chaosChoice.extraEnabled ? "AN" : "AUS"}
              </button>
            )}
          </div>
          <div
            className="grid gap-2"
            style={{
              gridTemplateColumns: "repeat(auto-fit,minmax(140px,1fr))",
            }}
          >
            {chaosChoice.drivers.map((d) => {
              const trigger = d.id === chaosChoice.trigger;
              const selected = d.id === chaosChoice.assigned;
              const transferred = chaosChoice.trigger != null && !trigger;
              return (
                <button
                  type="button"
                  key={d.id}
                  aria-pressed={selected}
                  disabled={busy || !connected || !d.active}
                  onClick={() => {
                    if (!selected) update("/assign", { controller: d.id });
                  }}
                  className={
                    "rounded-lg border px-2 py-2 text-left disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-white " +
                    (selected
                      ? "border-amber-300 bg-amber-300 text-zinc-950"
                      : trigger
                        ? "border-sky-300 bg-sky-950 text-sky-100"
                        : "border-zinc-600 bg-zinc-800 hover:border-amber-300")
                  }
                >
                  <span className="block truncate font-bold" title={d.name}>
                    R{d.id + 1} · {d.name || "Regler " + (d.id + 1)}{d.virtual && " · virtuell"}
                  </span>
                  <span className="block text-xs">
                    {trigger
                      ? "Auslöser"
                      : !d.active
                        ? "Nicht aktiv"
                        : selected
                          ? "Strafe zugeordnet"
                          : "Strafe zuweisen"}
                  </span>
                  <span className="block font-semibold">
                    {selected
                      ? "Strafe · " +
                        (transferred
                          ? chaosChoice.transferDuration
                          : chaosChoice.duration) +
                        " " +
                        chaosChoice.unit
                      : trigger
                        ? "Zurückgeben"
                        : d.active
                          ? "Auswählen"
                          : "–"}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <p className="font-semibold text-amber-300">{chaosWarning.message}</p>
      )}
      {error?.token === token && <p>{error.message}</p>}
      {chaosChoice?.assigned == null && (
        <button
          className="mt-2 underline"
          type="button"
          onClick={() => dismiss(token)}
        >
          Schließen
        </button>
      )}
    </aside>
  );
}

export function ChaosNotice() {
  const { chaosPenalties = [], connected } = useDevice();
  if (!chaosPenalties.length) return null;
  return (
    <aside
      className="pointer-events-none fixed bottom-5 right-5 z-50 space-y-1 [body:has([data-testid^=driver-penalty-])_&]:hidden"
      aria-live="polite"
    >
      {chaosPenalties.map((p) => (
        <div
          key={p.controller}
          className="rounded-lg border border-amber-400 bg-zinc-950 px-4 py-2 text-sm text-white shadow-lg"
        >
          <strong className="text-amber-300">
            Chaos · Regler {p.controller + 1}
          </strong>{" "}
          · Stufe {p.limit} von {p.original}
          <div>{connected ? p.label : "USB getrennt"}</div>
        </div>
      ))}
    </aside>
  );
}
export function ChaosSettings() {
  const { chaosPenalties = [], cuStatus } = useDevice();
  const [rules, set] = useState(null),
    [message, msg] = useState(""),
    [busy, lock] = useState(false);
  useEffect(() => {
    api()
      .then(set)
      .catch((e) => msg(e.message));
  }, []);
  function change(key, value) {
    set({ ...rules, [key]: value });
    msg("Änderungen noch nicht gespeichert");
  }
  async function save(controller) {
    lock(true);
    try {
      if (controller != null) {
        await api("/release", "POST", { controller });
        msg("Freigabe angefordert");
      } else {
        set(await api("", "PUT", rules));
        msg("Gespeichert");
      }
    } catch (e) {
      msg(e.message);
    } finally {
      lock(false);
    }
  }
  function number(key, title, min, max) {
    return (
      <label className="block">
        {title}
        <input
          type="number"
          className={field}
          min={min}
          max={max}
          required
          value={rules[key]}
          onChange={(e) =>
            change(key, e.target.value === "" ? "" : Number(e.target.value))
          }
        />
      </label>
    );
  }
  return (
    <details id="chaos" className="scroll-mt-4 rounded-xl border bg-card p-4">
      <summary className="cursor-pointer font-semibold">
        Automatische Chaos-Strafe &amp; Überwachung
        <RuleStatus
          kind="chaos"
          rules={rules}
          dirty={message.includes("nicht gespeichert")}
        />
      </summary>
      {rules && (
        <form
          className="mt-4 space-y-3 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <p>
            Die CU bestätigt den Stopp. Bei Grün gilt das gewählte Tempolimit.
            Während der Unterbrechung kann die Strafe einem anderen Fahrer
            zugewiesen werden.
          </p>
          <label className="block">
            Freigabe der Originalgeschwindigkeit
            <select
              className={field}
              value={rules.mode}
              onChange={(e) => {
                if (e.target.value === "off") {
                  msg("Änderungen noch nicht gespeichert");
                  set({ ...rules, mode: "off", emergencyStop: false });
                } else change("mode", e.target.value);
              }}
            >
              <option value="off">Für alle Fahrmodi ausgeschaltet</option>
              <option value="lap">Nach vollständigen Runden</option>
              <option value="pit">Nach Reparatur in der Boxengasse</option>
            </select>
          </label>
          {rules.mode !== "off" && (
            <>
              <fieldset disabled={busy} className="space-y-2">
                <legend className="font-semibold">
                  Chaos-Strafe aktivieren für
                </legend>
                {[
                  ["practice", "Freies Fahren / Training"],
                  ["qualif", "Qualifying"],
                  ["race", "Rennen"],
                ].map(([key, title]) => (
                  <label
                    className="flex items-center gap-2 cursor-pointer"
                    key={key}
                  >
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={rules[key] === true}
                      onChange={(event) => change(key, event.target.checked)}
                    />
                    {title}
                  </label>
                ))}
                <p className="text-muted-foreground">
                  {rules.practice || rules.qualif || rules.race
                    ? "Die folgenden Einstellungen gelten für alle ausgewählten Fahrmodi."
                    : "Die Chaos-Strafe ist in allen Fahrmodi aus."}
                </p>
              </fieldset>
              {number(
                "percent",
                "Verbleibende Geschwindigkeit in % (1–99)",
                1,
                99,
              )}
              <p>Die CU-Stufe wird abgerundet, mindestens auf Stufe 1.</p>
              {rules.mode === "lap" ? (
                <>
                  {number("laps", "Volle Strafrunden (1–20)", 1, 20)}
                  <p>
                    Die erste Zieldurchfahrt startet die Zählung. Jede weitere
                    gültige Zieldurchfahrt zählt eine Runde.
                  </p>
                  {number(
                    "minLapMs",
                    "Mindestzeit pro Runde in ms (0–600000)",
                    0,
                    600000,
                  )}
                </>
              ) : (
                <>
                  {number(
                    "repairSeconds",
                    "Reparaturdauer in Sekunden (1–600)",
                    1,
                    600,
                  )}
                  <p>
                    Reparatur automatisch bei Einfahrt. Weichentaste loslassen.
                    Steigt der Tankstand vor der Ausfahrt, zählt der Stopp nicht.
                    Die CU kann die Taste nicht einzeln sperren. Erst beim nächsten Besuch tanken.
                  </p>
                  <p>
                    Ab der ersten Zieldurchfahrt zählen volle Runden ohne Reparatur.
                    Nach 1, 2 und 3 Runden gelten höchstens 60 %, 40 % und 30 % des
                    Originaltempos. Niedrigere Grenzen bleiben bestehen.
                    Die Freigabe erfolgt nach Ablauf der Reparaturzeit bei der Ausfahrt.
                  </p>
                  {number("minLapMs", "Mindestzeit pro Runde in ms (0–600000)", 0, 600000)}
                  {!(cuStatus?.mode & 4) && (
                    <p className="text-amber-600">
                      Aktuell fehlt das erforderliche Boxen- oder Tanksignal.
                    </p>
                  )}
                </>
              )}
              <fieldset className="space-y-2 rounded-lg border p-3">
                <legend className="px-1 font-semibold">
                  Übertragung auf den Unfallverursacher
                </legend>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={rules.extraEnabled}
                    onChange={(e) => change("extraEnabled", e.target.checked)}
                  />
                  Zusatzstrafe bei Übertragung
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={rules.showExtraButton}
                    onChange={(e) =>
                      change("showExtraButton", e.target.checked)
                    }
                  />
                  Schalter für Zusatzstrafe während der Chaos-Pause anzeigen
                </label>
                <p>
                  Bei ausgeblendetem Schalter gilt für jede Übertragung die
                  gespeicherte Einstellung. Die Fahrerwahl bleibt verfügbar.
                </p>
                {rules.extraEnabled ? (
                  <>
                    <label className="block">
                      Höhe der Zusatzstrafe
                      <select
                        className={field}
                        value={rules.extraMode}
                        onChange={(e) => change("extraMode", e.target.value)}
                      >
                        <option value="double">
                          Normale Strafe verdoppeln
                        </option>
                        <option value="custom">
                          Eigenen Zuschlag festlegen
                        </option>
                      </select>
                    </label>
                    {rules.extraMode === "custom" &&
                      (rules.mode === "pit"
                        ? number(
                            "extraSeconds",
                            "Zusätzliche Sekunden (1–600)",
                            1,
                            600,
                          )
                        : number(
                            "extraLaps",
                            "Zusätzliche Runden (1–20)",
                            1,
                            20,
                          ))}
                    <p>
                      {rules.mode === "pit"
                        ? Number(rules.repairSeconds) +
                          (rules.extraMode === "double"
                            ? Number(rules.repairSeconds)
                            : Number(rules.extraSeconds)) +
                          " s Reparaturzeit insgesamt"
                        : Number(rules.laps) +
                          (rules.extraMode === "double"
                            ? Number(rules.laps)
                            : Number(rules.extraLaps)) +
                          " Strafrunden insgesamt"}{" "}
                      bei Übertragung auf einen anderen Fahrer. Ohne erkannte
                      Regler-ID gilt die normale Strafe.
                    </p>
                  </>
                ) : (
                  <p>
                    Die normale Strafe kann ohne Zuschlag übertragen werden.
                  </p>
                )}
              </fieldset>
              <fieldset className="space-y-2 rounded-lg border p-3">
                <legend className="px-1 font-semibold">
                  Chaos-Überwachung
                </legend>
                <p>
                  Bei aktiver Chaos-Strafe prüft RaceHubOS die USB-CU alle 100
                  ms. Das Protokoll steht unter „Chaos-Diagnose · USB“.
                </p>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={rules.emergencyStop === true}
                    onChange={(event) =>
                      change("emergencyStop", event.target.checked)
                    }
                  />
                  Software-Notstopp aktivieren
                </label>
                <p>
                  Nur für einen CU-Adapter mit reserviertem Kanal 3. Bei
                  eindeutiger ID und weiter gemeldeter Fahrt sendet RaceHubOS
                  einmal START. Ohne ID ist kein automatischer Stopp möglich.
                </p>
                {rules.emergencyStop && (
                  <>
                    <p className="text-amber-700 dark:text-amber-300">
                      START kann auch einen Neustart einleiten. Eine zeitgleiche
                      Auslösung an der CU ist nicht sicher auszuschließen. Bei
                      Aussetzern die Bahn direkt prüfen.
                    </p>
                    {number(
                      "stopDelayMs",
                      "Wartezeit vor dem Software-Stopp in ms (200–1700)",
                      200,
                      1700,
                    )}
                    {rules.stopDelayMs + 300 > rules.windowMs && (
                      <p role="alert">
                        Das Zeitfenster muss mindestens 300 ms länger als die
                        Wartezeit sein.
                      </p>
                    )}
                  </>
                )}
                {number(
                  "windowMs",
                  "Zeitfenster für Chaos-Bestätigung in ms (50–2000)",
                  50,
                  2000,
                )}
              </fieldset>
            </>
          )}
          <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t bg-card py-3">
            <button
              disabled={
                busy ||
                (rules.mode !== "off" &&
                  rules.emergencyStop &&
                  rules.stopDelayMs + 300 > rules.windowMs)
              }
              className="rounded-md bg-primary px-4 py-2 text-primary-foreground"
            >
              Speichern
            </button>
            <span role="status">{message}</span>
          </div>
        </form>
      )}
      {chaosPenalties.map((p) => (
        <button
          key={p.controller}
          disabled={busy}
          className="mt-3 rounded-md border p-2"
          onClick={() => save(p.controller)}
        >
          Regler {p.controller + 1} manuell freigeben
        </button>
      ))}
      {!rules && message && <p role="alert">{message}</p>}
    </details>
  );
}
