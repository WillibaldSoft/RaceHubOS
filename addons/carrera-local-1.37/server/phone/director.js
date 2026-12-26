const el = (id) => document.getElementById(id);
const call = (path = "") =>
  fetch("/api/fahrer/leitung" + path, {
    method: path ? "POST" : "GET",
    headers: { "X-Leitung": location.hash.slice(1) },
    cache: "no-store",
    signal: AbortSignal.timeout(2500),
  });
let busy = false;
function disable() {
  el("pause").disabled = el("yellow").disabled = true;
}
async function refresh() {
  try {
    const r = await call();
    if (r.status === 410) {
      disable();
      el("drivers").replaceChildren();
      el("status").textContent = "Link abgelaufen";
      return;
    }
    if (!r.ok) throw Error();
    const d = await r.json(),
      fresh = d.connected && d.age != null && d.age < 1000;
    el("status").textContent = !fresh
      ? "CU prüfen"
      : d.light !== 0
        ? "Keine Fahrfreigabe"
        : "Fahrt · " +
          {
            green: "Grün",
            yellow: "Gelb angefordert",
            vsc: "Safety-Car angefordert",
          }[d.flag];
    el("pause").disabled = busy || !d.bots;
    el("yellow").disabled =
      busy || !fresh || !d.safety || d.flag !== "green" || d.light !== 0;
    el("drivers").replaceChildren(
      ...d.cars
        .sort((a, b) => a.position - b.position)
        .map((c) => {
          const row = document.createElement("article");
          const title = document.createElement("b");
          title.textContent =
            "P" + c.position + " · " + c.name + " · R" + (c.id + 1);
          row.append(
            title,
            document.createElement("br"),
            [
              c.n + " Rd.",
              "Tank " + (c.fuel ?? "–") + "/15",
              c.pit && "Box",
              c.uncertain && "Sensor unklar",
              c.event?.fault,
              c.penalty,
              c.event?.working && c.event.remaining + " s",
            ]
              .filter(Boolean)
              .join(" · "),
          );
          return row;
        }),
    );
  } catch {
    disable();
    el("status").textContent = "Verbindung fehlt · Daten veraltet";
  }
  setTimeout(refresh, 1000);
}
for (const [id, path] of [
  ["yellow", "/gelb"],
  ["pause", "/pause"],
])
  el(id).onclick = async () => {
    busy = true;
    disable();
    try {
      const r = await call(path);
      if (!r.ok) throw Error();
      el("result").textContent = "Angefordert · Bahn prüfen";
    } catch {
      el("result").textContent = "Nicht bestätigt · CU prüfen";
    } finally {
      busy = false;
    }
  };
refresh();
