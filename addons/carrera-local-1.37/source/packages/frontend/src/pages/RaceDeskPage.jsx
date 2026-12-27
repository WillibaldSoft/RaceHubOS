import { useDigitalScale, matchingCars } from "@addon/source/packages/frontend/src/lib/digitalScale.js";
import { useEffect, useState } from "react";
import {
  deskApi,
  planSummary,
  Flags,
  button,
  field,
  primary,
} from "../components/DeskControls";
const tabs = {
  live: "Rennleitung",
  vorlagen: "Vorlagen",
  strategie: "Strategie",
  bericht: "Auswertung",
  garage: "Werkstatt",
  wertung: "Rangliste",
};
const card = "rounded-xl border bg-card p-4 space-y-3";
const grid = "grid gap-3 md:grid-cols-2";
const date = (ms) => new Date(ms).toLocaleString("de-DE");
const seconds = (ms) => (ms == null ? "–" : (ms / 1000).toFixed(2) + " s");
const labels = {
  engineer: "Tankprognose",
  radio: "Persönlicher Boxenfunk",
  log: "Rennprotokoll",
  ranking: "Rangliste für Rennen",
  forecast: "Wetterausblick",
  duel: "1:1-Rennen · Handregler automatisch angleichen",
  duelPractice: "1:1-Freies Fahren · Handregler automatisch angleichen",
  wear: "Reifenverschleiß",
  vehicle: "Fahrzeuggrenzen für virtuelle Fahrer",
  autoService: "Virtueller Boxenservice",
  safety: "Gelb und Safety-Car",
};
function Num({ title, k, value, change, min = 0, max = 9999 }) {
  return (
    <label className="grid gap-1 text-sm">
      {title}
      <input
        type="number"
        min={min}
        max={max}
        className={field}
        value={value[k]}
        onChange={(e) =>
          change({
            ...value,
            [k]: e.target.value === "" ? "" : Number(e.target.value),
          })
        }
      />
    </label>
  );
}
function Options({ value, change }) {
  const num = (title, k, min, max) => (
    <Num {...{ title, k, value, change, min, max }} key={k} />
  );
  return (
    <>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {Object.entries(labels).map(([k, label]) => (
          <label
            key={k}
            className="flex items-center gap-2 rounded-lg border p-3 has-[:checked]:bg-accent"
          >
            <input
              className="size-4"
              type="checkbox"
              checked={value[k]}
              onChange={(e) => change({ ...value, [k]: e.target.checked })}
            />
            {label}
          </label>
        ))}
      </div>
      <div className={grid}>
        <section className={card}>
          <h3 className="font-bold">Boxengasse</h3>
          <p>Bei bestätigter Einfahrt gilt auch beim Tanken höchstens Stufe 4 für Handregler und Gas 4 für virtuelle Fahrer. Niedrigere Limits bleiben erhalten.</p>
          <div className={grid}>
            {num("Tankplätze", "places", 1, 2)}
            {num("Pflichtstopps · 0 = aus", "stops", 0, 10)}
            {value.stops > 0 && (
              <>
                {num("Ab Runde", "from", 1)}
                {num("Bis Runde · 0 = Ziel", "to")}
                {num("Mindestaufenthalt (s)", "dwell", 1, 300)}
              </>
            )}
          </div>
          <p>
            Nur bestätigte Boxenzeit zählt. Die CU erkennt keinen Stillstand.
            Fehlende Stopps stehen im Bericht, die Platzierung bleibt
            unverändert.
          </p>
          {value.autoService && (
            <p>
              Experimentell · Nur am Fröhlichring mit Tankautomatik, FUEL ON und
              freien Tankplätzen. Handregler ausschalten. Virtuelle Fahrer
              wählen bei Schäden, Regen oder Verschleiß selbst einen Service.
            </p>
          )}
        </section>
        <section className={card}>
          <h3 className="font-bold">Rennbedingungen</h3>
          {(value.duel || value.duelPractice) && <p>Nur gegen einen dynamischen virtuellen Fahrer. Erst wenn er bei 15/11/8 weiter zurückfällt, sinkt dein Tempolimit ab 1,5 s Vorsprung um eine CU-Stufe, ab 4 s um zwei. Bei knappem Abstand oder Rückstand steigt es wieder. Pro Runde ändert sich höchstens eine Stufe.</p>}
          {value.wear && (
            <>
              <p>
                Lebensdauer in Runden. Start mit Medium. Soft 100 %, Medium 95
                %, Hard 90 %. Ab 15 % Restprofil höchstens 80 %, bei 0 %
                höchstens 60 %. Die CU rundet auf ganze Stufen ab.
              </p>
              <div className={grid}>
                {["soft", "medium", "hard", "wet"].map((k, i) =>
                  num(["Soft", "Medium", "Hard", "Regen"][i], k, 2, 500),
                )}
              </div>
            </>
          )}
          {value.safety && (
            <>
              <div className={grid}>
                {num("Gelb (%)", "yellow", 20, 90)}
                {num("Safety-Car (%)", "vsc", 10, 90)}
              </div>
              <p>
                Schrittweise Tempobegrenzung über USB. Bei Gefahr an der CU
                stoppen. Vor der Freigabe Bahn prüfen.
              </p>
            </>
          )}
          <p>
            Boxenfunk am Handy einschalten. Das Handy bevorzugt eine lokale deutsche Stimme und nutzt sonst eine verfügbare deutsche Online-Stimme. Der Wetterausblick nennt den frühesten möglichen
            Wechsel.
          </p>
        </section>
      </div>
    </>
  );
}
function Plans({ data, save }) {
  const plans = [...data.presets, ...data.templates];
  const [draft, set] = useState({
    ...plans[0],
    name: "",
    options: data.options,
  });
  return (
    <section className={card}>
      <h2 className="font-bold">Vorlage wählen und anpassen</h2>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {plans.map((p) => (
          <button
            key={p.name}
            className={button + " text-left break-words"}
            onClick={() =>
              set({
                ...p,
                name: data.presets.includes(p) ? p.name + " Kopie" : p.name,
              })
            }
          >
            <strong className="block">{p.name}</strong>
            <span className="text-muted-foreground">{planSummary(p)}</span>
          </button>
        ))}
      </div>
      <div className="grid sm:grid-cols-3 gap-3">
        <label className="grid gap-1">
          Name
          <input
            className={field}
            value={draft.name}
            maxLength={60}
            onChange={(e) => set({ ...draft, name: e.target.value })}
          />
        </label>
        <Num
          title="Runden"
          k="laps"
          value={draft}
          change={(p) => set({ ...p, minutes: 0 })}
        />
        <Num
          title="Minuten"
          k="minutes"
          value={draft}
          change={(p) => set({ ...p, laps: 0 })}
        />
      </div>
      <div className="flex gap-4">
        {["rain", "damage"].map((k, i) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={draft[k]}
              onChange={(e) => set({ ...draft, [k]: e.target.checked })}
            />{" "}
            {i ? "Motor- und Reifenschäden" : "Zufallsregen"}
          </label>
        ))}
      </div>
      <Options
        value={draft.options}
        change={(options) => set({ ...draft, options })}
      />
      <p>
        Eigene Vorlagen übernehmen beim Speichern die aktuellen Chaos-Regeln. In
        der Startaufstellung die Vorlage vor dem Start anwenden.
        Fahrzeugzuordnungen bleiben erhalten.
      </p>
      <div className="flex gap-2">
        <button
          className={primary}
          onClick={() => {
            if (
              !data.templates.some((p) => p.name === draft.name.trim()) ||
              confirm("Eigene Vorlage ersetzen?")
            )
              save({ action: "save", plan: draft });
          }}
        >
          Vorlage speichern
        </button>
        {data.templates.some((p) => p.name === draft.name) && (
          <button
            className={button}
            onClick={() =>
              confirm("Vorlage löschen?") &&
              save({ action: "delete", name: draft.name })
            }
          >
            Löschen
          </button>
        )}
      </div>
    </section>
  );
}
function Log({ items }) {
  return (
    <ol className="max-h-80 overflow-auto divide-y">
      {items.map((e, i) => (
        <li className="py-2" key={i}>
          <time className="text-muted-foreground">
            {new Date(e.time).toLocaleTimeString("de-DE")}
          </time>{" "}
          {e.id != null ? "R" + (e.id + 1) + " · " : ""}
          {e.text}
        </li>
      ))}
    </ol>
  );
}
function Live({ live: l }) {
  const [links, set] = useState([]),
    [message, say] = useState("");
  const fresh = l.connected && l.age != null && l.age < 1000;
  async function act(action) {
    try {
      const r = await deskApi("", { action, session: l.session });
      set(r.links || []);
      say(
        action === "pause"
          ? "Pause angefordert"
          : action === "revoke"
            ? "Zugriff widerrufen"
            : r.links.length
              ? "Nur im vertrauten WLAN scannen."
              : "Kein lokales Netz gefunden.",
      );
    } catch (e) {
      say(e.message);
    }
  }
  const h = l.health;
  return (
    <>
      <section className={card}>
        <div className="flex flex-wrap gap-4 font-medium">
          <strong>{fresh ? "CU verbunden" : "CU-Signal prüfen"}</strong>
          <span>
            {l.session
              ? l.light === 0
                ? "Fahrt"
                : l.light === 1
                  ? "CU-Stopp"
                  : "Startphase"
              : "Keine aktive Sitzung"}
          </span>
          <span>
            {h.samples} Abfragen · {h.failures} Fehler · {h.recovered}{" "}
            Störungen behoben
          </span>
          <span>
            {h.last ?? "–"} ms · Spitze {h.high} ms
          </span>
        </div>
        {h.streak >= 2 && <p role="alert" className="font-bold text-red-600">
          {h.streak} fehlgeschlagene Abfragen ohne gültigen Status · CU und USB prüfen
        </p>}
        {h.errorAt && (
          <p>
            Letzter Fehler · {date(h.errorAt)} · {h.error}
          </p>
        )}
        {h.recoveredAt && <p>Letzte Wiederherstellung · {date(h.recoveredAt)}</p>}
        <details>
          <summary className="cursor-pointer">CU-Diagnose und Fehlerverlauf</summary>
          <p>Seit {date(h.since)} · {h.timeouts} Zeitüberschreitungen · {h.checksums} Prüfsummenfehler · {h.invalid} ungültige Antworten · {h.errors} Abfragefehler</p>
          <p>Längste Fehlerfolge · {h.longest} · {h.retries} Wiederholungen · {h.retrySuccess} direkt erfolgreich. Ein gültiger Status beendet eine Störung, auch nach mehreren Fehlern.</p>
          <ol>{h.history?.map((row,i) => <li key={row.at+"-"+i}>
            {date(row.at)} · {row.reason} · {row.ms} ms{row.retry ? " · Wiederholung" : ""}
          </li>)}</ol>
        </details>
        {l.session && (
          <>
            <div className="flex flex-wrap gap-2">
              <button
                className={button}
                disabled={!l.bots}
                onClick={() => act("pause")}
              >
                Virtuelle Fahrer pausieren
              </button>
              <button className={button} onClick={() => act("share")}>
                Tablet per QR verbinden
              </button>
              <button className={button} onClick={() => act("revoke")}>
                Tablet trennen
              </button>
            </div>
            {l.safety && <Flags live={l} />}
            <p role="status">{message}</p>
            <div className="flex flex-wrap gap-2">
              {links.map((v) => (
                <figure key={v.ip}>
                  <img
                    alt="Rennleiter-QR"
                    width="220"
                    height="220"
                    src={v.qr}
                  />
                  <figcaption>{v.ip}</figcaption>
                </figure>
              ))}
            </div>
          </>
        )}
        <p>
          Bei Gefahr direkt an der CU stoppen. Vor dem Start Handregler
          virtueller Fahrer ausschalten.
        </p>
      </section>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {l.cars.map((c) => {
          const a = c.strategy,
            f = a?.economy;
          return (
            <article className={card} key={c.id}>
              <strong>
                P{c.position} · {c.name} · R{c.id + 1}
              </strong>
              <p>
                {c.n} Runden · Tank {c.fuel ?? "–"}/15 · CU-Stufe{" "}
                {c.speed ?? "–"} · {c.phone ? "Handy online" : "Handy offline"}
              </p>
              {f && (
                <p>
                  ≈ {f.range} Runden · {f.rate} Stufen/Runde ·{" "}
                  {f.due == null
                    ? "Bis Ziel"
                    : f.due
                      ? "Box in " + f.due + " Rd."
                      : "Jetzt tanken"}{" "}
                  · Ziel {f.target}/15
                </p>
              )}
              <p>
                {[
                  c.uncertain
                    ? "Sensor prüfen"
                    : c.pit
                      ? "Boxengasse"
                      : "Strecke",
                  a?.room != null && a.room + " Plätze geschätzt frei",
                  a?.required > 0 && a.required + " Pflichtstopp offen",
                  c.penalty,
                  c.event?.fault,
                  c.event?.working && c.event.remaining + " s",
                  a?.wear != null && "Reifen " + a.wear + " %",
                  c.event?.error
                    ? "CU prüfen"
                    : c.event?.pending
                      ? "Limit unbestätigt"
                      : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </article>
          );
        })}
      </div>
      <Log items={l.notes} />
    </>
  );
}
function Analysis({ data }) {
  const [idx, select] = useState(0),
    reports = [data.checkpoint, ...data.reports].filter(Boolean),
    r = reports[idx];
  if (!r)
    return (
      <p>
        Nach der ersten Fahrt mit Rennprotokoll erscheinen hier die Ergebnisse.
      </p>
    );
  return (
    <>
      <select
        aria-label="Rennbericht"
        className={field}
        value={idx}
        onChange={(e) => select(Number(e.target.value))}
      >
        {reports.map((v, i) => (
          <option key={i} value={i}>
            {date(v.date)} ·{" "}
            {v.reason === "Zwischenstand" ? "Zwischenstand" : "Ergebnis"} ·{" "}
            {v.drivers.length} Fahrer
          </option>
        ))}
      </select>
      <section className={card}>
        <h2 className="font-semibold">
          Position je Runde · Fahrzeit {seconds(r.elapsed)}
        </h2>
        <svg
          role="img"
          aria-label="Positionsverlauf"
          viewBox="0 0 640 125"
          className="w-full max-w-3xl"
        >
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <g key={n}>
              <text fill="currentColor" fontSize="10" x="0" y={n * 19}>
                {n}
              </text>
              <path
                d={"M15 " + (n * 19 - 3) + "h620"}
                stroke="currentColor"
                opacity=".15"
              />
            </g>
          ))}
          {r.drivers.map((d) => (
            <polyline
              key={d.id}
              fill="none"
              stroke={"hsl(" + d.id * 57 + " 70% 48%)"}
              strokeWidth="2"
              points={d.history
                .map(
                  ([n, pos]) =>
                    15 +
                    (620 * n) / Math.max(1, ...r.drivers.map((v) => v.n)) +
                    "," +
                    (pos * 19 - 3),
                )
                .join(" ")}
            />
          ))}
        </svg>
      </section>
      <div className={grid}>
        {r.drivers.map((d) => (
          <article key={d.id} className={card}>
            <strong>
              <span style={{ color: "hsl(" + d.id * 57 + " 70% 48%)" }}>●</span>{" "}
              P{d.position} · {d.name} · {d.n} Rd.
            </strong>
            <p>
              Bestzeit {seconds(d.best)} · Ø {seconds(d.average)} · Streuung{" "}
              {seconds(d.spread)}
            </p>
            <p>
              Ideale Runde {seconds(d.ideal)} · Sektoren{" "}
              {d.sectors.map(seconds).join(" / ") || "–"}
            </p>
            <p>
              Boxenzeit {seconds(d.pitMs)} · Strafen {d.chaos} · Pflichtstopps{" "}
              {d.stops} · Offen {d.missing}
            </p>
            <p>Verbrauch {d.rate?.toFixed(2) ?? "–"} Stufen/Runde</p>
          </article>
        ))}
      </div>
      <Log items={r.events} />
    </>
  );
}
function Vehicle({ car, data, save }) {
  const v = data.garage.find((v) => v.id === car.id) || {
    straight: 15,
    curve: 15,
    k1: 15,
    style: "normal",
    maintenance: [],
    interval: 500,
    laps: 0,
  };
  const [draft, set] = useState(v),
    [note, write] = useState("");
  const due = v.interval - (v.laps - (v.maintenance[0]?.laps || 0));
  return (
    <section className={card}>
      <strong>
        {v.laps} Runden · {((v.meters || 0) / 1000).toFixed(2)} km ·{" "}
        {seconds(v.ms || 0)} · Bestzeit {seconds(v.best)}
      </strong>
      <p>
        Statistik ab Integration. Kilometer nur bei bekannter Streckenlänge.{" "}
        {due <= 0 ? "Wartung fällig" : "Wartung in " + due + " Runden"}
      </p>
      <div className="grid gap-2 sm:grid-cols-4">
        {["straight", "curve", "k1", "interval"].map((k, i) => (
          <Num
            key={k}
            title={
              [
                "Geraden maximal",
                "Kurven maximal",
                "K1 maximal",
                "Wartungsintervall (Rd.)",
              ][i]
            }
            k={k}
            min={1}
            max={i === 3 ? 100000 : 15}
            value={draft}
            change={set}
          />
        ))}
      </div>
      <label>
        Spurwechsel{" "}
        <select
          className={field}
          value={draft.style}
          onChange={(e) => set({ ...draft, style: e.target.value })}
        >
          <option value="calm">Ruhig · 20 %</option>
          <option value="normal">Normal · 60 %</option>
          <option value="sport">Sportlich · 80 %</option>
        </select>
      </label>
      <p>
        Zusätzliche Obergrenzen für virtuelle Fahrer. Unter Strategie
        aktivieren. Nur erprobte Werte verwenden.
      </p>
      <button
        className={primary}
        onClick={() => save({ ...draft, action: "vehicle", id: car.id })}
      >
        Fahrzeugprofil speichern
      </button>
      <div className="flex flex-wrap gap-2">
        <input
          className={field + " flex-1"}
          placeholder="Wartung, z. B. Schleifer erneuert"
          maxLength={200}
          value={note}
          onChange={(e) => write(e.target.value)}
        />
        <button
          className={button}
          disabled={!note.trim()}
          onClick={async () => {
            if (await save({ action: "maintenance", id: car.id, note }))
              write("");
          }}
        >
          Wartung eintragen
        </button>
      </div>
      {v.maintenance.map((m) => (
        <p key={m.time}>
          {date(m.time)} · {m.laps} Rd. · {m.note}
        </p>
      ))}
    </section>
  );
}
export default function RaceDeskPage() {
  const [tab, go] = useState(
      Object.hasOwn(tabs, location.hash.slice(1))
        ? location.hash.slice(1)
        : "live",
    ),
    [data, set] = useState(null),
    [live, display] = useState(null),
    [msg, say] = useState(""),
    [busy, lock] = useState(false),
    [opts, change] = useState(null),
    [id, select] = useState("");
  async function load() {
    const result = await deskApi();
    set(result);
    display(result.live);
    change(result.options);
  }
  useEffect(() => {
    load().catch((e) => say(e.message));
  }, []);
  const [lag, delay] = useState(false);
  useEffect(() => {
    let done = false,
      timer;
    async function poll() {
      if (!document.hidden)
        try {
          const next = await deskApi("/live");
          if (!done) {
            display(next);
            delay(false);
          }
        } catch {
          if (!done) delay(true);
        }
      if (!done) timer = setTimeout(poll, 1200);
    }
    if (tab === "live") poll();
    return () => {
      done = true;
      clearTimeout(timer);
    };
  }, [tab]);
  async function save(body) {
    lock(true);
    say("");
    try {
      await deskApi("", body);
      await load();
      say("Gespeichert");
      return true;
    } catch (e) {
      say(e.message);
    } finally {
      lock(false);
    }
  }
  // The workshop response only contains names. Read scale metadata on demand.
  const scale = useDigitalScale();
  const [inventory, setInventory] = useState(null);
  useEffect(() => {
    if (tab !== "garage" || !scale) return;
    const controller = new AbortController();
    fetch("/api/virtual-drivers/cars", { signal: controller.signal, cache: "no-store" })
      .then((response) => {
        if (!response.ok) throw Error();
        return response.json();
      })
      .then(({ cars }) => { if (!controller.signal.aborted) setInventory(cars); })
      .catch(() => { if (!controller.signal.aborted) say("Fahrzeugliste konnte nicht geladen werden."); });
    return () => controller.abort();
  }, [tab, !!scale]);
  const cars = scale ? matchingCars(inventory || [], scale) : data?.cars || [];
  const car = cars.find((c) => c.id === id) || cars[0];
  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4 text-sm">
      <nav className="flex flex-wrap gap-2" aria-label="Rennzentrale">
        {Object.entries(tabs).map(([k, v]) => (
          <button
            className={
              button +
              " aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            }
            aria-pressed={tab === k}
            key={k}
            onClick={() => {
              go(k);
              say("");
              if (["bericht","garage","wertung"].includes(k) && k !== tab)
                load().catch((e) => say(e.message));
            }}
          >
            {v}
          </button>
        ))}
      </nav>
      <p className="text-amber-700 dark:text-amber-300">
        Versuch · Noch nicht stabil. Neue Fahrfunktionen zuerst unter Aufsicht
        testen.
      </p>
      {live?.error && (
        <p role="alert">Speicherung fehlgeschlagen · Datenbank prüfen</p>
      )}
      {data && (
        <fieldset className="space-y-4" disabled={busy}>
          {tab === "live" &&
            (lag ? (
              <p role="alert">Verbindung unterbrochen · CU prüfen</p>
            ) : (
              <Live key={live.session} live={live} />
            ))}
          {tab === "vorlagen" && <Plans data={data} save={save} />}
          {tab === "strategie" && (
            <>
              <Options value={opts} change={change} />
              <button
                className={primary}
                onClick={() => save({ action: "options", options: opts })}
              >
                Strategie speichern
              </button>
            </>
          )}
          {tab === "bericht" && <Analysis data={data} />}
          {tab === "garage" && (
            <>
              <select
                aria-label="Fahrzeug"
                className={field}
                value={car?.id || ""}
                onChange={(e) => select(e.target.value)}
              >
                {!cars.length && <option value="">Keine passenden Fahrzeuge</option>}
                {cars.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.brand} {c.model}
                  </option>
                ))}
              </select>
              {car && (
                <Vehicle key={car.id} car={car} data={data} save={save} />
              )}
            </>
          )}
          {tab === "wertung" && (
            <section className={card}>
              <p>
                Ab 1.000 Punkten · Elo-Vergleich je Fahrerduell, nur
                abgeschlossene Rennen mit mindestens zwei menschlichen Fahrern
                und aktivierter Wertung.
              </p>
              {data.ratings.length
                ? [...data.ratings]
                    .sort((a, b) => b.rating - a.rating)
                    .map((r, i) => (
                      <p key={r.id}>
                        {i + 1}. {r.name} · {r.rating} Punkte · {r.races} Rennen
                        · {r.wins} Siege
                      </p>
                    ))
                : "Noch keine Wertung"}
            </section>
          )}
        </fieldset>
      )}
      <p
        role="status"
        className="sticky bottom-0 bg-background py-2 font-semibold"
      >
        {msg}
      </p>
    </div>
  );
}
