import { useEffect, useState } from "react";
import { Link, useInRouterContext } from "react-router-dom";
export const button =
  "min-h-10 rounded-lg border px-3 py-2 text-sm font-medium hover:border-primary disabled:opacity-50";
export const primary = button + " bg-primary text-primary-foreground";
export const field = "rounded-lg border bg-background p-2 text-sm min-w-0";
export async function deskApi(path = "", body) {
  const res = await fetch("/api/rennzentrale" + path, {
    cache: "no-store",
    signal: AbortSignal.timeout(6000),
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  if (!res.ok)
    throw Error(
      (await res.json().catch(() => ({}))).error ||
        "Rennzentrale am Rennrechner über localhost öffnen.",
    );
  return res.json();
}
export function planSummary(plan) {
  const stops = plan.options?.stops;
  return [
    plan.laps ? plan.laps + (plan.laps === 1 ? " Runde" : " Runden")
      : plan.minutes ? plan.minutes + " Min." : "Ohne Limit",
    stops && stops + (stops === 1 ? " Pflichtstopp" : " Pflichtstopps"),
    plan.rain && "Regen möglich",
    plan.damage && "Schäden möglich",
    plan.options?.wear && "Reifenverschleiß",
  ].filter(Boolean).join(" · ");
}
export function TemplateChoice({ session }) {
  const [list, set] = useState(null),
    [name, choose] = useState(""),
    [busy, lock] = useState(false),
    [msg, say] = useState("");
  const routed = useInRouterContext();
  useEffect(() => {
    let mounted = true;
    deskApi("/plans?id=" + encodeURIComponent(session))
      .then((d) => {
        if (!mounted) return;
        set(d);
        // Older running servers return names only until their next restart.
        if (!d.choices) deskApi().then(data => {
          if (mounted) set({...d, choices:[...data.presets,...data.templates], applied:data.plans?.[session]});
        }).catch(() => {});
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [session]);
  if (!list || !routed) return null;
  const selected = name ? list.choices?.find(p => p.name === name) : list.applied;
  async function apply() {
    if (
      !window.confirm(
        name +
          " übernehmen? Die Zeit- und Rundenlimits und die Regeln für diese Sitzung werden ersetzt. Die Seite wird neu geladen.",
      )
    )
      return;
    lock(true);
    try {
      await deskApi("", { action: "apply", name, session });
      location.reload();
    } catch (e) {
      say(e.message);
      lock(false);
    }
  }
  return (
    <div className="flex flex-wrap gap-2 items-center">
      <select
        aria-label="Rennvorlage"
        className={field + " max-w-full sm:max-w-sm"}
        disabled={busy}
        value={name}
        onChange={(e) => choose(e.target.value)}
      >
        <option value="">
          {list.plan ? "Vorlage · " + list.plan : "Rennvorlage wählen"}
        </option>
        {list.choices ? list.choices.map(p => (
          <option key={p.name} value={p.name}>{p.name} · {planSummary(p)}</option>
        )) : list.names.map(n => <option key={n}>{n}</option>)}
      </select>
      <button
        type="button"
        disabled={!name || busy}
        className={button}
        onClick={apply}
      >
        Übernehmen
      </button>
      <Link to="/rennzentrale#vorlagen" className="underline">
        Vorlagen bearbeiten
      </Link>
      {selected && (
        <p aria-live="polite" className="basis-full text-sm text-muted-foreground break-words">
          <strong className="text-foreground">{name ? "Vorschau" : "Übernommen"} · {selected.name}</strong>
          {" · "}{planSummary(selected)}
        </p>
      )}
      <span role="status">{msg}</span>
    </div>
  );
}
export function Flags({ live, onResult }) {
  const [msg, say] = useState(""),
    [busy, lock] = useState(false);
  const blocked =
    busy ||
    !live.connected ||
    live.age == null ||
    live.age > 750 ||
    live.light !== 0;
  async function send(value) {
    if (
      value === "green" &&
      !confirm("Strecke frei? Tempobegrenzung der Rennleitung aufheben?")
    )
      return;
    lock(true);
    try {
      await deskApi("", { action: "flag", session: live.session, value });
      say("Angefordert · CU-Stufen prüfen");
      onResult?.();
    } catch (e) {
      say(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <div className="flex flex-wrap gap-2 items-center text-sm">
      {["yellow", "vsc", "green"].map((value, i) => (
        <button
          type="button"
          key={value}
          aria-pressed={live.flag === value}
          disabled={blocked || live.flag === value}
          className={button + " aria-pressed:ring-2 aria-pressed:ring-primary"}
          onClick={() => send(value)}
        >
          {["🟡 Gelb", "🟠 Safety-Car", "🟢 Freigeben"][i]}
        </button>
      ))}
      <span role="status">{msg}</span>
    </div>
  );
}
