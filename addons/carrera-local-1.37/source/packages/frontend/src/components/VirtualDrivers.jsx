import { useCarChoices } from "@addon/source/packages/frontend/src/lib/digitalScale.js";
import { useScaleLabels } from "@addon/source/packages/frontend/src/components/DigitalScale.jsx";
import { CarGallery } from "./CarGallery.jsx";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useSession } from "@/context/SessionContext";
const url = (import.meta.env.VITE_API_URL || "") + "/api/virtual-drivers";
async function request(body, path = "") {
  const res = await fetch(
    url + path,
    body
      ? {
          method: path === "/profiles" ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          keepalive: body.action === "stop",
        }
      : {},
  );
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "USB-Verbindung prüfen");
  return data;
}
const button =
  "rounded-md px-3 py-2 font-semibold bg-primary text-primary-foreground disabled:opacity-50";
function maxStraight(v) {
  return v.mode === "track" && v.curve >= 10
    ? 15
    : v.mode === "track" && v.curve === 8
      ? 12
      : Math.min(15, v.curve + 3);
}
function Recovery({ state, onRecover, busy }) {
  const [checked, check] = useState(false);
  return (
    <div role="alert" className="space-y-2 rounded border border-amber-500 p-2">
      {state.releaseFailed && (
        <p>Rückgabe nicht bestätigt. An der CU stoppen und USB prüfen.</p>
      )}
      {!!state.pendingBrakes?.length && (
        <p>
          Bremsprofil ausstehend für Regler {state.pendingBrakes.join(", ")}.
          Die Rückstellung erfolgt erst im Fahrmodus.
        </p>
      )}
      <label className="block">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => check(e.target.checked)}
        />{" "}
        Dieselbe CU angeschlossen, Bahn leer und alle Handregler aus
      </label>
      <button
        type="button"
        className={button}
        disabled={
          !checked || busy || !state.usb || state.releasing || state.active
        }
        onClick={() => {
          check(false);
          onRecover();
        }}
      >
        Neutrale Reglerrückgabe erneut prüfen
      </button>
    </div>
  );
}

export function DriverSettings({ standalone = false }) {
  const [recovery, setRecovery] = useState(null);
  async function recover() {
    lock(true);
    try {
      const current = await request({
        action: "recover",
        confirmed: true,
        nonce: recovery.nonce,
      });
      setRecovery(current);
      show(current.reason);
    } catch (e) {
      show(e.message);
      await request(null)
        .then(setRecovery)
        .catch(() => {});
    } finally {
      lock(false);
    }
  }
  const [rename, setRename] = useState("");
  const [allCars, setCars] = useState([]),
    [carId, setCar] = useState(""),
    [slot, setSlot] = useState(""),
    [onlyCar, confirmCar] = useState(false),
    [result, setResult] = useState("");
  const cars = useCarChoices(allCars);
  const [, , otherScale] = useScaleLabels();
  const hiddenCar = carId && allCars.some(c => c.id === carId) && !cars.some(c => c.id === carId);
  function chooseCar(id) {
    setCar(id);
    resetPair();
    show("");
  }
  function resetPair() {
    confirmCar(false);
    setResult("");
  }
  async function pair() {
    if (
      !slot ||
      !onlyCar || hiddenCar ||
      !carId ||
      current?.preferredCarId !== carId ||
      busy
    )
      return;
    lock(true);
    resetPair();
    try {
      const data = await request(
        { driverId: selected, carId, slot: Number(slot), onlyCar: true },
        "/pair",
      );
      setResult(
        "Anlernbefehle für Regler " +
          data.slot +
          " gesendet. Prüfe, ob die Fahrzeuglichter blinken und danach die mittlere CU-LED dauerhaft leuchtet. Die CU bestätigt die Fahrzeugadresse nicht per USB.",
      );
    } catch (e) {
      setResult(
        e.message + " Vor einem neuen Versuch den CODE-Modus der CU prüfen.",
      );
    } finally {
      lock(false);
    }
  }

  const [people, setPeople] = useState(null),
    [selected, select] = useState(""),
    [name, setName] = useState(""),
    [draft, edit] = useState(null),
    [message, show] = useState(""),
    [busy, lock] = useState(false);
  useEffect(() => {
    if (standalone) void load(false);
  }, [standalone]);
  const current = people?.find((d) => d.id === selected);
  const renameAllowed = current && current.config.mode !== "human";
  function pick(person) {
    resetPair();
    setSlot("");
    setCar(person?.preferredCarId || "");
    select(person?.id || "");
    edit(person?.config || null);
    setRename(person?.name || "");
    show("");
  }
  async function load(save, create = false) {
    lock(true);
    show("");
    try {
      if (!save && !create) {
        setRecovery(await request(null));
        setCars((await request(null, "/cars")).cars);
      }
      const data = await request(
        create
          ? { name: name.trim() }
          : save
            ? {
                driverId: selected,
                config: draft,
                preferredCarId:
                  renameAllowed && carId !== (current.preferredCarId || "")
                    ? carId || null
                    : undefined,
                rename:
                  renameAllowed && rename !== current.name ? rename : undefined,
              }
            : null,
        "/profiles",
      );
      setPeople(data.profiles);
      const person =
        data.profiles.find((p) => p.id === data.id) ||
        data.profiles.find((p) => p.config.mode !== "human");
      pick(person);
      if (save || create) {
        if (create) setName("");
        show(create ? "Virtueller Fahrer angelegt" : "Fahrprofil gespeichert");
        window.dispatchEvent(new Event("driver-settings"));
      }
    } catch (e) {
      show(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <details
      open={standalone || undefined}
      className="rounded-xl border p-4 text-sm"
      onToggle={(e) => {
        if (!e.currentTarget.open) resetPair();
        if (!standalone && e.currentTarget.open && !people && !busy)
          load(false);
      }}
    >
      <summary className="cursor-pointer font-semibold text-base">
        Virtuelle Fahrer · Fröhlichring
      </summary>
      <div className="mt-4 space-y-3">
        <p className="rounded-lg bg-muted p-3">
          <strong>Profil wählen → Auto zuordnen → speichern.</strong> In der
          Startaufstellung einen freien Regler wählen und dessen Handregler
          ausschalten. Der virtuelle Fahrer startet bei Grün.
        </p>
        {(recovery?.releaseFailed || recovery?.pendingBrakes?.length > 0) && (
          <Recovery state={recovery} onRecover={recover} busy={busy} />
        )}
        {standalone && (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {people
              ?.filter((p) => p.config.mode !== "human")
              .map((p) => (
                <button
                  type="button"
                  disabled={busy}
                  key={p.id}
                  aria-pressed={p.id === selected}
                  onClick={() => pick(p)}
                  className={
                    "rounded-xl border p-3 text-left hover:bg-accent " +
                    (p.id === selected ? "border-primary bg-primary/5" : "")
                  }
                >
                  <strong className="block truncate text-base">{p.name}</strong>
                  <span className="block truncate font-medium text-muted-foreground">
                    {cars.find((c) => c.id === p.preferredCarId)?.model ||
                      (p.preferredCarId ? otherScale : "Kein Auto zugeordnet")}
                  </span>
                  <span className="block">
                    {p.config.mode === "steady"
                      ? "Konstant · Gas " + p.config.curve
                      : p.config.racePace || p.config.practicePace
                        ? [p.config.racePace && "Rennen", p.config.practicePace && "Freies Fahren", "bis 15/11/8"].filter(Boolean).join(" · ")
                        : (p.config.mode === "adaptive"
                            ? "Adaptiv"
                            : "Fröhlichring") +
                          " · " +
                          p.config.straight +
                          "/" +
                          p.config.curve +
                          "/" +
                          p.config.k1}
                  </span>
                  <span className="text-muted-foreground">
                    {p.config.autoFuel
                      ? "Bei Bedarf tanken · " +
                        p.config.fuelAt +
                        " → " +
                        p.config.fuelTo +
                        " von 15"
                      : "Tankautomatik aus"}
                  </span>
                </button>
              ))}
          </div>
        )}
        <details>
          <summary className="cursor-pointer font-semibold">
            Fahrweise, K1 und Weichen erklärt
          </summary>
          <div className="rounded-lg bg-muted p-3 space-y-1">
            <p>
              <b>Ziel → Zwischenzeit</b> · Infield mit K1, kurzer Schub vor der
              Messung
            </p>
            <p>
              <b>Zwischenzeit → Ziel</b> · Kurvenfolge, Schub an der
              Doppelweiche, frühe Gasrücknahme vor K1 und Box
            </p>
            <p>
              Nach zwei Messungen je Abschnitt wird die Position zeitlich
              geschätzt. Je kleiner der Prozentwert, desto früher sinkt das Gas
              im zweiten Abschnitt. Nach der Lernphase wählen virtuelle Fahrer
              in jeder regulären Runde mit 60 % Wahrscheinlichkeit die erste
              Doppelweiche ohne zusätzliche Gasrücknahme. Bei Tankbedarf fordert
              die Tankautomatik alle Weichen an.
            </p>
          </div>
          <p>
            Adaptiv vergleicht die letzten drei gültigen Runden. Das Gas auf den
            Geraden ändert sich um höchstens eine Stufe pro Runde. Die
            Prozentwerte beziehen sich auf die Rundenzeit.
          </p>
        </details>
        <div className="flex flex-wrap gap-2 items-end">
          <label className="grid gap-1">
            Neuer virtueller Fahrer
            <input
              className="rounded border bg-background p-2"
              placeholder="Name"
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <button
            type="button"
            className={button}
            disabled={busy || !name.trim()}
            onClick={() => load(false, true)}
          >
            Virtuellen Fahrer anlegen
          </button>
        </div>
        <label className="grid gap-1">
          Fahrerprofil
          <select
            aria-label="Fahrerprofil"
            disabled={busy}
            className="rounded border bg-background p-2"
            value={selected}
            onChange={(e) => {
              pick(people.find((p) => p.id === e.target.value));
            }}
          >
            <option value="">Fahrer auswählen</option>
            {people?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.number != null ? " #" + p.number : ""} ·{" "}
                {p.config.mode === "human" ? "Handregler" : "Virtuell"}
              </option>
            ))}
          </select>
        </label>
        {renameAllowed && (
          <label className="grid gap-1">
            Name des virtuellen Fahrers
            <input
              className="rounded border bg-background p-2"
              disabled={busy}
              maxLength={60}
              value={rename}
              onChange={(e) => {
                setRename(e.target.value);
                show("");
              }}
            />
          </label>
        )}
        {renameAllowed && draft?.mode !== "human" && (
          <fieldset disabled={busy} className="space-y-3 rounded-lg border p-3">
            <legend className="px-1 font-semibold">Auto zuordnen</legend>
            <label className="grid gap-1">
              Bevorzugtes Auto
              <select
                className="w-full min-w-0 rounded border bg-background p-2"
                aria-label="Bevorzugtes Auto"
                value={carId}
                onChange={(e) => chooseCar(e.target.value)}
              >
                <option value="">Keine Zuordnung</option>
                {hiddenCar && <option value={carId} disabled>{otherScale}</option>}
                {cars.map((c) => (
                  <option key={c.id} value={c.id}>
                    {[c.brand, c.model, c.year, c.scale]
                      .filter(Boolean)
                      .join(" · ")}
                  </option>
                ))}
              </select>
            </label>
            <CarGallery
              key={selected}
              cars={cars}
              value={carId}
              choose={chooseCar}
            />
            {carId !== (current.preferredCarId || "") ? (
              <button
                type="button"
                className={button}
                onClick={() => load(true)}
              >
                Zuordnung und Profil speichern
              </button>
            ) : (
              carId &&
              cars.some((c) => c.id === carId) && (
                <>
                  <label className="grid gap-1">
                    Regler zum Anlernen
                    <select
                      className="rounded border bg-background p-2"
                      aria-label="Regler zum Anlernen"
                      value={slot}
                      onChange={(e) => {
                        setSlot(e.target.value);
                        resetPair();
                      }}
                    >
                      <option value="">Regler auswählen</option>
                      {[1, 2, 3, 4, 5, 6].map((n) => (
                        <option key={n} value={n}>
                          Regler {n}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p>
                    Nur bei freier USB-CU. Das Anlernen ändert die
                    Fahrzeugadresse. Die CU kann die Anzahl der Autos auf der
                    Strecke nicht prüfen. Alle Handregler ausschalten.
                  </p>
                  <label className="flex items-start gap-2 font-medium">
                    <input
                      type="checkbox"
                      className="mt-1"
                      disabled={!slot}
                      checked={onlyCar}
                      onChange={(e) => confirmCar(e.target.checked)}
                    />
                    Nur das ausgewählte Auto steht auf der Anschlussschiene. Die
                    übrige Bahn einschließlich Boxengasse ist leer.
                  </label>
                  <button
                    type="button"
                    disabled={!onlyCar || !slot}
                    className={button}
                    onClick={pair}
                  >
                    Auto anlernen{slot ? " · Regler " + slot : ""}
                  </button>
                  {result && <p role="status">{result}</p>}
                </>
              )
            )}
          </fieldset>
        )}
        {draft &&
          [draft].map((v) => {
            function change(k, x) {
              const a = { ...v, [k]: x };
              if (a.mode !== "track") a.racePace = a.practicePace = false;
              else if (k === "mode") a.racePace = true;
              a.k1 = Math.min(a.k1, a.curve);
              a.straight = Math.max(
                a.curve,
                Math.min(a.straight, maxStraight(a)),
              );
              if (a.fuelAt >= a.fuelTo) a.fuelTo = a.fuelAt + 1;
              edit(a);
              show("");
            }
            function field(k, label, choices) {
              return (
                <label className="grid gap-1 text-xs">
                  {label}
                  <select
                    aria-label={label}
                    className="rounded-md border bg-background p-2 text-sm"
                    value={k === "reference" && !v[k] ? "" : v[k]}
                    onChange={(e) =>
                      change(
                        k,
                        k === "reference"
                          ? e.target.value || 0
                          : typeof v[k] === "number"
                            ? Number(e.target.value)
                            : e.target.value,
                      )
                    }
                  >
                    {Object.entries(choices).map(([id, name]) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              );
            }
            const nums = (a, b) =>
              Object.fromEntries(
                Array.from({ length: b - a + 1 }, (_, j) => [a + j, a + j]),
              );
            return (
              <fieldset
                disabled={busy}
                key={selected}
                className="flex items-end flex-wrap gap-3 border-t pt-2"
              >
                {field("mode", "Fahrweise", {
                  human: "Handregler",
                  steady: "Konstant",
                  track: "Fröhlichring",
                  adaptive: "Adaptiv",
                })}
                {v.mode === "track" && (
                  <label className="flex items-center gap-2 pb-2">
                    <input
                      type="checkbox"
                      aria-label="Dynamisch im Rennen"
                      checked={!!v.racePace}
                      onChange={(e) => change("racePace", e.target.checked)}
                    />
                    Dynamisch im Rennen
                  </label>
                )}
                {v.mode === "track" && (
                  <label className="flex items-center gap-2 pb-2">
                    <input type="checkbox" checked={!!v.practicePace}
                      onChange={(e) => change("practicePace", e.target.checked)} />
                    Dynamisch im freien Fahren
                  </label>
                )}
                {v.mode !== "human" && (
                  <>
                    <label className="flex items-center gap-2 pb-2">
                      <input
                        type="checkbox"
                        checked={!!v.autoFuel}
                        onChange={(e) => change("autoFuel", e.target.checked)}
                      />
                      Bei Bedarf tanken
                    </label>
                    {v.autoFuel && (
                      <>
                        <label className="flex items-center gap-2 pb-2">
                          <input
                            type="checkbox"
                            aria-label="Boxenbelegung prüfen"
                            checked={v.checkPitOccupancy !== false}
                            onChange={(e) =>
                              change("checkPitOccupancy", e.target.checked)
                            }
                          />
                          Boxenbelegung prüfen ·{" "}
                          {v.checkPitOccupancy === false ? "Inaktiv" : "Aktiv"}
                        </label>
                        <p className="w-full text-xs">
                          {v.checkPitOccupancy === false
                            ? "Alle Weichen zum zweiten Tankplatz schalten, auch bei belegter Box. Die CU unterscheidet die Plätze nicht. Zweiten Platz für virtuelle Fahrer freihalten."
                            : "Bei belegter Box die Tankanfahrt verschieben."}{" "}
                          Virtuelle Fahrer tanken nacheinander.
                        </p>
                        {field("fuelAt", "Tanken ab (von 15)", nums(1, 13))}
                        {field(
                          "fuelTo",
                          "Tankziel (von 15)",
                          nums(v.fuelAt + 1, 15),
                        )}
                        <p className="w-full text-xs">
                          Nur am Fröhlichring mit aktivem Tank- und Boxenmodus.
                          Bei Tankbedarf alle Weichen im Fahrtempo schalten. Die
                          Bremse wird an der geschätzten Einfahrt auf 70 % und
                          am Tanksensor auf 100 % gestellt. Ab bestätigter
                          Boxeneinfahrt höchstens Gas 4, beim Tanken Gas 0 und
                          erst nach der Boxenausfahrt höchstens Gas 6. Bei ausbleibendem
                          Tankanstieg stoppt die virtuelle Steuerung.
                          Bei einer Chaos-Strafe fährt das Auto ohne Halt mit höchstens Gas 4 durch die Box.
                        </p>
                      </>
                    )}
                  </>
                )}
                {(v.racePace || v.practicePace) && (
                  <p className="w-full text-xs">
                    Nach der Lernfahrt startet der Fahrer mit 14/10/8. Abstand und bis zu fünf
                    saubere Vergleichsrunden bestimmen das Tempo von 11/8/8 bis 15/11/8.
                    Bei Angriff wechselt er häufiger die Spur, bei Verteidigung seltener.
                    Im Rennen zieht er drei Runden vor Schluss an. K1 bleibt bei 8 mit 65 % Rücknahme.
                    Die Gaswerte unten gelten für alle übrigen Fahrmodi.
                  </p>
                )}
                {v.mode !== "human" &&
                  field(
                    "curve",
                    v.mode === "steady" ? "Gas" : "Grundgas",
                    nums(1, 15),
                  )}
                {["track", "adaptive"].includes(v.mode) && (
                  <>
                    {field(
                      "straight",
                      "Gerade max.",
                      nums(v.curve, maxStraight(v)),
                    )}
                    {field("k1", "K1 vor Box", nums(1, v.curve))}
                    {field("brake", "Absenken ab (%)", nums(45, 65))}
                    {v.mode === "adaptive" && (
                      <>
                        {field("level", "Schwierigkeit", {
                          easy: "Leicht (+10 %)",
                          equal: "Gleichauf",
                          hard: "Schwer (−3 %)",
                        })}
                        {field("reference", "Vergleich", {
                          "": "Alle realen · Median",
                          ...Object.fromEntries(
                            people.flatMap((p) =>
                              p.config.mode === "human" && p.id !== selected
                                ? [[p.id, p.name]]
                                : [],
                            ),
                          ),
                        })}
                      </>
                    )}
                  </>
                )}
              </fieldset>
            );
          })}
        <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t bg-card py-3">
          <button
            type="button"
            className="rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-50"
            disabled={busy || !draft || (renameAllowed && !rename.trim())}
            onClick={() => load(true)}
          >
            Fahrprofil speichern
          </button>
          <span role="status" className="ml-3">
            {current &&
            (carId !== (current.preferredCarId || "") ||
              rename !== (current.name || "") ||
              JSON.stringify(draft) !== JSON.stringify(current.config)) &&
            !message
              ? "Änderungen noch nicht gespeichert"
              : message}
          </span>
        </div>
      </div>
      <DriverDiagnosis />
    </details>
  );
}
const Controls = createContext(null);
export function DriverControl({ children }) {
  const { session } = useSession();
  const [panel, publish] = useState(null);
  const active =
    session?.id && ["active", "finishing"].includes(session.status);
  return (
    <Controls.Provider
      value={active && panel?.data?.session === session.id ? panel : null}
    >
      {active && (
        <Panel key={session.id} session={session.id} publish={publish} />
      )}
      {children}
    </Controls.Provider>
  );
}

export function DriverPause({ controller }) {
  const panel = useContext(Controls);
  const car = panel?.bots.find((c) => c.id === controller);
  if (!car || !panel.ready) return null;
  return (
    <button
      type="button"
      disabled={panel.busy || car.pausePending}
      aria-label={(car.paused ? "Weiterfahren" : "Pause") + " · " + car.name}
      onClick={(e) => {
        e.stopPropagation();
        panel.pause(car.id, !car.paused);
      }}
      className={
        "mt-1 flex min-h-9 items-center rounded-md px-3 text-sm font-semibold not-italic normal-case text-white " +
        (car.paused ? "bg-emerald-700" : "bg-slate-700")
      }
    >
      {car.pausePending
        ? "Hält an …"
        : car.paused
          ? "▶ Weiterfahren"
          : "Ⅱ Pause"}
    </button>
  );
}

export function DriverBar({ session }) {
  const panel = useContext(Controls);
  if (!panel || panel.data.session !== session) return null;
  const {
    data,
    bots,
    busy,
    ready,
    allPaused,
    toggle,
    update,
    ok,
    check,
    error,
  } = panel;
  const pending = bots.some((c) => c.pausePending);
  const status = data.releaseFailed
    ? "CU prüfen"
    : data.faultPending ? "CU-Stopp prüfen" : data.releasing
      ? "Regler werden freigegeben"
      : data.resumePending
        ? "Weiterfahrt bei Grün"
        : data.waiting
          ? "Start bei Grün"
          : data.active
            ? ready
              ? ""
              : "Steuerung in anderem Fenster"
            : data.usb
              ? "USB bereit"
              : "USB fehlt";
  return (
    <div
      data-testid="driver-bar"
      className="flex flex-1 flex-wrap items-center gap-2 text-sm"
    >
      {ready ? (
        <button
          type="button"
          aria-keyshortcuts="V"
          disabled={busy || pending}
          onClick={toggle}
          className={
            "min-h-10 rounded-lg px-3 font-semibold text-white " +
            (allPaused ? "bg-emerald-700" : "bg-slate-700")
          }
        >
          {pending
            ? "Hält an …"
            : allPaused
              ? "▶ Alle weiterfahren"
              : "Ⅱ Alle pausieren"}{" "}
          <kbd className="ml-1 rounded border px-1">V</kbd>
        </button>
      ) : null}
      <span>
        Virtuelle Fahrer ·{" "}
        {status ||
          bots.filter((c) => c.paused).length +
            " von " +
            bots.length +
            " pausiert"}
      </span>
      {data.waiting && (
        <span>Handregler der virtuellen Fahrer ausschalten.</span>
      )}
      {error || data.reason ? (
        <span role="status">{error || data.reason}</span>
      ) : null}
      {!!data.pendingBrakes?.length && (
        <span role="status">
          Bremsprofil ausstehend · R{data.pendingBrakes.join(", R")}
        </span>
      )}
      {data.releaseFailed ||
      (data.pendingBrakes?.length && !data.active && !data.resumePending) ? (
        <Recovery
          state={data}
          busy={busy}
          onRecover={() => update("recover")}
        />
      ) : (
        !data.releasing &&
        (data.active || data.resumePending ? (
          <details className="ml-auto">
            <summary className="cursor-pointer">Gas und Tankstrategie</summary>
            {bots.map((c) => (
              <p key={c.id}>
                R{c.id + 1} · {c.name} · Gas {c.gas ?? 0} · {c.zone}
                {c.cautious > 0 && " · Vorsicht für " + c.cautious + " Durchfahrt(en)"}
                {c.racePace && " · " + c.racePace.state + " · " + c.racePace.straight + "/" + c.racePace.curve + "/8"}
                {c.racePace && c.target && " · Vergleich " + (c.target / 1000).toFixed(2) + " s"}
                {data.slots[c.id].autoFuel &&
                  data.ring &&
                  " · Bei Bedarf tanken · Boxenprüfung " +
                    (data.slots[c.id].checkPitOccupancy === false
                      ? "inaktiv"
                      : "aktiv")}
              </p>
            ))}
            <button
              type="button"
              className="rounded bg-red-700 text-white p-2"
              onClick={() => update("stop")}
            >
              Steuerung beenden (Esc)
            </button>
          </details>
        ) : (
          <>
            <label>
              <input
                type="checkbox"
                checked={ok}
                onChange={(e) => check(e.target.checked)}
              />{" "}
              Handregler aus, Strecke frei und CU-Stopp erreichbar
            </label>
            <button
              type="button"
              className={button}
              disabled={busy || !ok || !data.usb}
              onClick={() => update("arm")}
            >
              Fahrt freigeben
            </button>
          </>
        ))
      )}
    </div>
  );
}

function Panel({ session, publish }) {
  const [data, set] = useState(null),
    [ok, check] = useState(false),
    [error, fail] = useState(""),
    [busy, lock] = useState(false);
  const owner = useRef(null),
    attempted = useRef(null),
    seq = useRef(0),
    timer = useRef(),
    pending = useRef(false);
  async function update(action, snapshot = data, command = {}) {
    clearTimeout(timer.current);
    const n = ++seq.current;
    if (action) {
      lock(true);
      check(false);
      fail("");
    }
    if (action === "arm" || action === "auto") pending.current = true;
    if (action === "stop") owner.current = null;
    let delay = 1500;
    try {
      const d = await request(
        action
          ? {
              action,
              session,
              confirmed: action === "recover" || ok,
              nonce: snapshot?.nonce,
              ...command,
            }
          : owner.current
            ? { action: "beat", owner: owner.current }
            : null,
      );
      if (n !== seq.current) return;
      if (d.owner) owner.current = d.owner;
      if (!d.active) owner.current = null;
      set(d);
      if (
        !action &&
        !document.hidden &&
        d.session === session &&
        d.autoReady &&
        attempted.current !== d.nonce
      ) {
        attempted.current = d.nonce;
        return update("auto", d);
      }
      delay = owner.current
        ? 500
        : d.session === session &&
            !d.active &&
            d.roster.some((c) => d.slots[c.id].mode !== "human")
          ? 500
          : d.session !== session ||
              !d.roster.length ||
              d.slots.some((v) => v.mode !== "human")
            ? 2000
            : 0;
    } catch (e) {
      if (n === seq.current) {
        fail(e.message);
        if (action === "pause") delay = 100;
        else if (owner.current) return update("stop");
      }
    } finally {
      if (n === seq.current) {
        pending.current = false;
        lock(false);
        if (delay) timer.current = setTimeout(() => update(), delay);
      }
    }
  }
  useEffect(() => {
    const dispose = () => {
      ++seq.current;
      clearTimeout(timer.current);
      if (owner.current || pending.current)
        request({ action: "stop", session, detach: true }).catch(() => {});
      owner.current = null;
      pending.current = false;
    };
    const refresh = () => {
      if (!document.hidden && !owner.current && !pending.current) update();
    };
    const escape = (event) => {
      if (event.key === "Escape" && !event.repeat && !document.hidden)
        update("stop");
    };
    window.addEventListener("keydown", escape, true);
    const visible = () => {
      if (document.hidden) {
        dispose();
        check(false);
      } else refresh();
    };
    refresh();
    window.addEventListener("driver-settings", refresh);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("pagehide", dispose);
    return () => {
      dispose();
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("driver-settings", refresh);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("pagehide", dispose);
    };
  }, []);
  useEffect(() => {
    if (data?.session !== session) return;
    const bots = data.roster
      .filter((c) => !c.done && data.slots[c.id].mode !== "human")
      .map((c) => ({
        ...c,
        ...(data.active && data.cars.find((v) => v.id === c.id)),
      }));
    if (!bots.length && !data.active) {
      publish(null);
      return;
    }
    const ready = !!(
      owner.current &&
      data.active &&
      !data.waiting &&
      !data.releasing &&
      !data.releaseFailed
    );
    const allPaused = bots.length > 0 && bots.every((c) => c.paused);
    function pause(id, paused) {
      if (ready && !busy && owner.current && !document.hidden)
        update("pause", data, {
          owner: owner.current,
          id,
          paused,
          revision: data.pauseRevision,
        });
    }
    const toggle = () => pause(null, !allPaused);
    publish({
      data,
      bots,
      ready,
      allPaused,
      toggle,
      pause,
      busy,
      update,
      ok,
      check,
      error,
    });
    const key = (e) => {
      if (
        e.key?.toLowerCase() !== "v" ||
        e.repeat ||
        e.isComposing ||
        e.defaultPrevented ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.shiftKey ||
        !ready ||
        busy ||
        e.target?.isContentEditable ||
        e.target?.closest?.(
          "input,textarea,select,[role=textbox],[role=dialog],dialog",
        ) ||
        document.querySelector("dialog[open]") ||
        !document.querySelector('[data-testid="driver-bar"]') ||
        bots.some((c) => c.pausePending)
      )
        return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [data, busy, ok, error, session, publish]);
  useEffect(() => () => publish(null), [publish]);
  return null;
}

function DriverDiagnosis() {
  const [data, set] = useState(null),
    [err, error] = useState(""),
    [busy, lock] = useState(false),
    [ref, choose] = useState("");
  async function read(action) {
    lock(true);
    error("");
    try {
      set(await request(action ? { action } : null, "/diagnosis"));
    } catch (e) {
      error(e.message);
    } finally {
      lock(false);
    }
  }
  const rows = data?.rows || [];
  const human = rows.filter((r) => !r.profile && !r.invalid);
  const key = (r) => JSON.stringify([r.slot, r.driver, r.car]);
  const names = new Map(
    human.map((r) => [key(r), "R" + r.slot + " · " + r.name]),
  );
  const sample = human.filter((r) => !ref || key(r) === ref).slice(-5);
  function median(k) {
    const a = sample.map((r) => r[k]).sort((a, b) => a - b);
    return (
      (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2
    );
  }
  const sec = (n) =>
    Number.isFinite(n) ? (n / 1000).toFixed(3).replace(".", ",") + " s" : "–";
  function cell(r, k) {
    const diff = Math.round(r[k] - median(k));
    return (
      <td className="p-2">
        {sec(r[k])}
        {r.profile && !r.invalid && sample.length > 0 && (
          <div className="text-xs text-muted-foreground">
            {diff > 0 ? "+" : ""}
            {diff} ms
          </div>
        )}
      </td>
    );
  }
  function download() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            {
              version: 1,
              units: "ms",
              reference: ref,
              rows,
              trace: data.trace,
            },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    a.download = "RaceHubOS-Froehlichring-Diagnose.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <details
      className="mt-4 border-t pt-4"
      onToggle={(e) => {
        if (e.currentTarget.open) read();
      }}
    >
      <summary className="font-semibold cursor-pointer">
        Testfahrt-Diagnose · Fröhlichring
      </summary>
      <div className="space-y-3 mt-3">
        <p>
          Vor der Fahrt starten. Zuerst mit Handregler fahren, anschließend mit
          virtuellem Fahrer. Die Aufzeichnung läuft beim Seitenwechsel weiter
          und endet nach 60 Minuten. Die letzten 300 Runden bleiben bis zum
          Dienstneustart verfügbar.
        </p>
        <div className="flex flex-wrap gap-2 items-center">
          {data && (
            <button
              type="button"
              className={button}
              disabled={busy}
              onClick={() => read(data.active ? "stop" : "start")}
            >
              {data.active ? "Aufzeichnung stoppen" : "Aufzeichnung starten"}
            </button>
          )}
          <button
            type="button"
            className={button}
            disabled={busy}
            onClick={() => read()}
          >
            Aktualisieren
          </button>
          <button
            type="button"
            className={button}
            disabled={!rows.length}
            onClick={download}
          >
            JSON exportieren
          </button>
          <button
            type="button"
            disabled={busy || !rows.length || data?.active}
            onClick={() => {
              if (window.confirm("Alle aufgezeichneten Testfahrten löschen?"))
                read("clear");
            }}
          >
            Daten löschen
          </button>
        </div>
        <p role="status">
          {err ||
            (data &&
              (data.active
                ? "Aufzeichnung aktiv · noch ca. " +
                  Math.ceil(data.seconds / 60) +
                  " min"
                : "Aufzeichnung aus") +
                " · " +
                rows.length +
                " Einträge")}
        </p>
        <p>
          Die CU misst die Abschnittszeiten. Gasstufen sind nur bei virtuellen
          Fahrern verfügbar. K1 zeigt den Zeitpunkt des bestätigten Befehls ab
          Empfang der Zwischenzeit. Bei gleichem Gas wechselt nur die Zone.
        </p>
        {rows.length > 0 && (
          <>
            <label>
              Handregler als Referenz{" "}
              <select
                className="bg-background border rounded p-1"
                value={ref}
                onChange={(e) => choose(e.target.value)}
              >
                <option value="">Alle</option>
                {[...names].map(([k, n]) => (
                  <option key={k} value={k}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <p>
              {sample.length
                ? "Median aus " +
                  sample.length +
                  " gültigen Referenzrunden · " +
                  sec(median("s1")) +
                  " / " +
                  sec(median("s2")) +
                  " · Runde " +
                  sec(median("lap")) +
                  " · Positive Abweichung bedeutet langsamer."
                : "Noch keine gültige Referenzrunde."}
            </p>
            <div className="overflow-auto max-h-80">
              <table className="w-full whitespace-nowrap text-left tabular-nums">
                <thead>
                  <tr>
                    {[
                      "Fahrer",
                      "Ziel → Messung",
                      "Messung → Ziel",
                      "Runde",
                      "K1 ab Messung",
                      "Gasverlauf",
                    ].map((h) => (
                      <th className="p-2" key={h}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows
                    .slice(-40)
                    .reverse()
                    .map((r, i) => (
                      <tr className="border-t" key={r.date + r.slot + i}>
                        <td className="p-2">
                          R{r.slot} · {r.name}
                          <div>
                            {r.profile
                              ? "Virtuell · " + r.profile.brake + " %"
                              : "Handregler"}
                          </div>
                          {r.invalid && <b>{r.invalid}</b>}
                        </td>
                        {cell(r, "s1")}
                        {cell(r, "s2")}
                        {cell(r, "lap")}
                        <td className="p-2">
                          {sec(r.k1Ms)}
                          {r.k1Ms != null && (
                            <div>
                              {r.k1Reduced
                                ? "Gas reduziert"
                                : "Zone ohne Absenkung"}
                            </div>
                          )}
                        </td>
                        <td className="p-2">
                          {r.profile ? (
                            <details>
                              <summary className="cursor-pointer">
                                {r.events
                                  .filter((e, j) => !j || e.change)
                                  .map((e) => e.gas)
                                  .join(" → ") || "–"}
                              </summary>
                              {r.events.map((e, j) => (
                                <div key={j}>
                                  S{e.sector} +{e.ms} ms · Gas {e.gas} ·{" "}
                                  {e.zone}
                                  {e.lane ? " · Weichentaste gedrückt" : ""}
                                </div>
                              ))}
                            </details>
                          ) : (
                            "–"
                          )}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <p>
              Letzte 40 Einträge. Referenz aus bis zu fünf gültigen
              Handreglerrunden. Alle Einträge im Export.
            </p>
          </>
        )}
      </div>
    </details>
  );
}
