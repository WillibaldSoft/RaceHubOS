import { useState, useRef } from "react";
export default function PhoneLinks({ session }) {
  const ref = useRef(null);
  const [list, set] = useState([]),
    [index, select] = useState(0),
    [net, network] = useState(0),
    [message, notify] = useState("");
  const driver = list[index],
    link = driver?.links[net];
  async function open() {
    ref.current.showModal();
    set([]);
    select(0);
    network(0);
    notify("Fahrer werden geladen …");
    try {
      const resp = await fetch(
        "/api/fahrer/links?session=" + encodeURIComponent(session),
        { cache: "no-store" },
      );
      if (!resp.ok) throw Error();
      const { drivers } = await resp.json();
      set(drivers);
      notify(
        !drivers.length
          ? "Noch keine Fahrer zugeordnet."
          : !drivers[0].links.length
            ? "Kein lokales IPv4-Netz gefunden. LAN oder WLAN prüfen."
            : "",
      );
    } catch {
      notify(
        "QR-Codes bitte am Rennrechner über localhost in der laufenden Sitzung öffnen.",
      );
    }
  }
  return (
    <>
      <button
        type="button"
        className="min-h-10 rounded-lg border px-3 text-sm font-medium"
        onClick={open}
      >
        Fahrer-Handys
      </button>
      <dialog
        ref={ref}
        className="m-auto w-[min(94vw,25rem)] max-h-[92dvh] overflow-auto rounded-2xl bg-card text-foreground p-5 shadow-xl backdrop:bg-black/60"
      >
        <div className="mb-4 flex items-center justify-between">
          <strong>Fahrer-Handys</strong>
          <button
            className="rounded border px-3 py-2"
            onClick={() => ref.current.close()}
            type="button"
          >
            Schließen
          </button>
        </div>
        {message && <p role="status">{message}</p>}
        {link && (
          <>
            <label className="grid gap-1">
              Fahrer auswählen
              <select
                className="rounded border bg-background p-2"
                value={index}
                onChange={(e) => select(Number(e.target.value))}
              >
                {list.map((v, i) => (
                  <option key={v.id} value={i}>
                    R{v.id + 1} · {v.name}
                  </option>
                ))}
              </select>
            </label>
            {driver.links.length > 1 && (
              <label className="grid gap-1 mt-2">
                Netzwerk
                <select
                  className="rounded border bg-background p-2"
                  value={net}
                  onChange={(e) => network(Number(e.target.value))}
                >
                  {driver.links.map((v, i) => (
                    <option key={v.ip} value={i}>
                      {v.ip}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <img
              width="260"
              height="260"
              src={link.qr}
              alt={"QR-Code für " + driver.name}
              className="mx-auto my-3 rounded bg-white"
            />
            <p className="text-sm">
              Mit dem Handy im selben lokalen Netz scannen. Der Link zeigt nur
              diesen Fahrer und erlaubt Chaos für die ganze Bahn sowie den Stopp der virtuellen Fahrer. Nur in
              einem vertrauenswürdigen Netz teilen. Die Zuordnung bleibt bis zum Trennen unter Fahrerdisplays oder zum Neustart von RaceHubOS bestehen.
            </p>
            <button
              type="button"
              className="mt-3 rounded border p-2"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(link.url);
                  notify("Link kopiert");
                } catch {
                  notify(link.url);
                }
              }}
            >
              Link kopieren
            </button>
          </>
        )}
      </dialog>
    </>
  );
}
