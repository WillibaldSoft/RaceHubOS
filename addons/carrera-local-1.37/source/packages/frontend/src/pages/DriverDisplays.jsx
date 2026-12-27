import { useEffect, useState } from "react";
const labels = {
  large: "Größere Schrift",
  sectors: "Zwischenzeiten",
  gaps: "Abstände",
  history: "Letzte Runden",
};
async function request(path = "", body) {
  const r = await fetch("/api/fahrer/displays" + path, {
    cache: "no-store",
    ...(body
      ? {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Display": "manage",
          },
          body: JSON.stringify(body),
        }
      : {}),
  });
  if (!r.ok)
    throw Error(
      r.status === 403
        ? "Bitte am Rennrechner über localhost öffnen."
        : "Verbindung prüfen und Seite neu laden.",
    );
  return r.json();
}
export default function DriverDisplays() {
  const [drivers, setDrivers] = useState([]),
    [status, setStatus] = useState([]),
    [id, setId] = useState(""),
    [data, setData] = useState(null),
    [ip, setIp] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("Fahrer werden geladen …"),
    [offline, setOffline] = useState(false);
  useEffect(() => {
    let done = false,
      timer;
    request()
      .then((list) => {
        if (done) return;
        setDrivers(list);
        setId((list.find((d) => d.controller != null) || list[0])?.id || "");
        setMessage(list.length ? "" : "Bitte zuerst einen Fahrer anlegen.");
      })
      .catch((e) => setMessage(e.message));
    async function poll() {
      try {
        const list = await request("/status");
        if (!done) {
          setStatus(list);
          setOffline(false);
        }
      } catch {
        if (!done) setOffline(true);
      }
      if (!done) timer = setTimeout(poll, 2500);
    }
    poll();
    return () => {
      done = true;
      clearTimeout(timer);
    };
  }, []);
  const driver = drivers.find((d) => d.id === id),
    state = status.find((d) => d.id === id);
  useEffect(() => {
    if (state?.settings && !busy && !message.includes("noch nicht gespeichert"))
      setData(old => old && ({...old, settings: state.settings}));
  }, [state]);
  const link = data?.links.find((l) => l.ip === ip) || data?.links[0];
  async function run(action, target = id) {
    setBusy(true);
    setMessage("");
    try {
      const result = await request("/" + encodeURIComponent(target), {
        action,
        token: data?.token,
        settings: data?.settings,
      });
      if (action === "open") setData(result);
      if (action === "remove") {
        setData(null);
        setStatus((old) => old.filter((d) => d.id !== id));
        setMessage("Verbindung getrennt. Der bisherige QR-Code ist ungültig.");
      }
      if (action === "save")
        setMessage(
          "Gespeichert · Das Handy übernimmt die Anzeige automatisch.",
        );
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4">
      <h2 className="text-2xl font-bold">Handy per QR-Code verbinden</h2>
      <p>
        Vor dem Rennen oder freien Fahren den Fahrer wählen und den QR-Code im selben WLAN scannen.
        Am Handy die Anzeige einstellen, Stimme testen und Boxenfunk einschalten.
        Seite offen lassen. Die Live-Anzeige folgt dem Fahrer automatisch.
      </p>
      {drivers.length > 0 && (
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label="Schnellwahl Fahrer"
        >
          {drivers.map((d) => {
            const current = status.find((v) => v.id === d.id);
            return (
              <button
                key={d.id}
                type="button"
                disabled={busy}
                aria-pressed={id === d.id}
                className="rounded-lg border px-3 py-2 text-left hover:bg-accent aria-pressed:border-primary aria-pressed:bg-primary/5"
                onClick={() => {
                  if (id === d.id && data) return;
                  if (
                    message.includes("noch nicht gespeichert") &&
                    !window.confirm("Änderungen an der Anzeige verwerfen?")
                  )
                    return;
                  setId(d.id);
                  setData(null);
                  run("open", d.id);
                }}
              >
                <strong>{d.name}</strong>
                <span
                  className={
                    "block text-xs " +
                    (current?.online && !offline
                      ? "text-emerald-700 dark:text-emerald-300"
                      : "text-muted-foreground")
                  }
                >
                  {offline
                    ? "Status fehlt"
                    : current?.online
                      ? "Online"
                      : current
                        ? "Zugeordnet · offline"
                        : "QR-Code öffnen"}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <section className="space-y-4 rounded-xl border bg-card p-5">
          <label className="grid gap-2 font-semibold">
            Handy zuordnen
            <select
              className="w-full rounded-lg border bg-background p-3"
              disabled={busy || !drivers.length}
              value={id}
              onChange={(e) => {
                if (
                  message.includes("noch nicht gespeichert") &&
                  !window.confirm("Änderungen an der Anzeige verwerfen?")
                )
                  return;
                setId(e.target.value);
                setData(null);
                setMessage("");
              }}
            >
              {drivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                  {status.find((v) => v.id === d.id)?.online && !offline
                    ? " · online"
                    : ""}
                </option>
              ))}
            </select>
          </label>
          {driver && (
            <>
              <p role="status">
                {offline
                  ? "Status nicht erreichbar"
                  : state?.online
                    ? "● Verbunden"
                    : state || data
                      ? "Zugeordnet · warte auf Handy"
                      : "Kein Display eingerichtet"}
                {state?.controller != null
                  ? " · Regler " + (state.controller + 1)
                  : ""}
              </p>
              {!data && (
                <button
                  disabled={busy}
                  className="rounded-lg bg-primary px-4 py-3 text-primary-foreground"
                  onClick={() => run("open")}
                >
                  QR-Code anzeigen
                </button>
              )}
              {data && (
                <fieldset disabled={busy} className="space-y-3">
                  <legend className="mb-2 font-semibold">
                    Anzeige für {driver.name}
                  </legend>
                  {Object.entries(labels).map(([k, label]) => (
                    <label key={k} className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        className="size-5"
                        checked={data.settings[k]}
                        onChange={(e) => {
                          setData({
                            ...data,
                            settings: {
                              ...data.settings,
                              [k]: e.target.checked,
                            },
                          });
                          setMessage("Änderungen noch nicht gespeichert");
                        }}
                      />
                      {label}
                    </label>
                  ))}
                  <button
                    className="rounded-lg bg-primary px-4 py-3 text-primary-foreground"
                    onClick={() => run("save")}
                  >
                    Anzeige speichern
                  </button>
                </fieldset>
              )}
              {(state || data) && (
                <button
                  disabled={busy}
                  className="rounded-lg border px-3 py-2 text-destructive"
                  onClick={() => {
                    if (
                      window.confirm(
                        "Alle über diesen Menü-Code verbundenen Handys für " +
                          driver.name +
                          " trennen?",
                      )
                    )
                      run("remove");
                  }}
                >
                  Verbindung trennen
                </button>
              )}
            </>
          )}
          <p aria-live="polite">{message}</p>
        </section>
        <section className="space-y-3 rounded-xl border bg-card p-5">
          <h2 className="font-semibold">
            {driver?.name || "Fahrer"} · Handy verbinden
          </h2>
          {data && data.links.length > 1 && (
            <label>
              Netzwerk{" "}
              <select
                className="rounded border bg-background p-2"
                value={link.ip}
                onChange={(e) => setIp(e.target.value)}
              >
                {data.links.map((l) => (
                  <option key={l.ip}>{l.ip}</option>
                ))}
              </select>
            </label>
          )}
          {link ? (
            <img
              width="288"
              height="288"
              className="mx-auto max-w-full rounded-lg bg-white"
              src={link.qr}
              alt={"QR-Code für " + driver.name}
            />
          ) : (
            <p>
              {data
                ? "Kein lokales Netz gefunden. WLAN oder LAN prüfen."
                : "Schon vor dem Start verbinden. Das Handy wartet auf die Teilnahme des Fahrers."}
            </p>
          )}
          <p className="text-sm">
            Nur im vertrauten Netz teilen. Wer den Code scannt, kann
            Boxenarbeiten wählen, Chaos für die ganze Bahn auslösen und alle
            virtuellen Fahrer anhalten.
          </p>
        </section>
      </div>
      <p className="text-sm text-muted-foreground">
        Diese Zuordnung und Anzeige gelten bis zum Trennen oder Neustart des
        RaceHubOS-Dienstes. Auch die QR-Codes im Rennbildschirm behalten die Zuordnung bei. Bei einer WLAN-Pause verbindet sich das geöffnete Display automatisch wieder.
      </p>
    </div>
  );
}
