import { Link, useInRouterContext } from "react-router-dom";
import { useEffect, useState } from "react";
import {
  CloudRain,
  ShieldAlert,
  Smartphone,
  ChevronRight,
  Bot,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
const modes = { practice: "Training", qualif: "Qualifying", race: "Rennen" };
export function ruleText(r, kind, phase) {
  if (!r) return "Lädt …";
  if (r.error) return "Nicht abrufbar";
  const selected = Object.keys(modes).filter(
    (k) => r[k] && (!phase || k === phase),
  );
  if (!selected.length) return "Aus";
  let info;
  if (kind === "chaos") {
    if (r.mode === "off") return "Aus";
    info =
      (r.mode === "pit"
        ? r.repairSeconds + " s Reparatur"
        : r.laps + (r.laps === 1 ? " Runde" : " Runden")) +
      " · " +
      r.percent +
      " % Tempo";
  } else {
    if (!r.enabled) return "Aus";
    info =
      [r.rain && "Regen", r.engine && "Motor", r.puncture && "Reifen"]
        .filter(Boolean)
        .join(" + ") || "Keine Ereignisse";
  }
  return phase ? info : info + " · " + selected.map((k) => modes[k]).join(", ");
}
export function RuleStatus({ rules, kind, dirty }) {
  const text = ruleText(rules, kind);
  return (
    <span
      className={
        "mt-1 block text-sm font-medium " +
        (dirty
          ? "text-amber-700 dark:text-amber-300"
          : !rules || text === "Aus"
            ? "text-muted-foreground"
            : "text-emerald-700 dark:text-emerald-300")
      }
    >
      {dirty ? "Entwurf · " : ""}
      {text}
    </span>
  );
}
const endpoints = {
  chaos: "chaos-penalty",
  events: "race-events",
  phones: "fahrer/displays/status",
  bots: "virtual-drivers/profiles",
};
export function RaceOverview({ phase, configs, connected, automatic }) {
  const routed = useInRouterContext();
  const Target = routed ? Link : "a";
  const [saved, set] = useState({});
  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      const data = await Promise.all(
        Object.entries(endpoints).map(async ([key, path]) => {
          try {
            const res = await fetch("/api/" + path, {
              cache: "no-store",
              signal: abort.signal,
            });
            if (!res.ok) throw Error();
            return [key, await res.json()];
          } catch {
            return [key, { error: true }];
          }
        }),
      );
      if (!abort.signal.aborted) set(Object.fromEntries(data));
    }
    load();
    const focus = () => {
      if (!document.hidden) load();
    };
    document.addEventListener("visibilitychange", focus);
    return () => {
      abort.abort();
      document.removeEventListener("visibilitychange", focus);
    };
  }, []);
  const rows = Object.entries(configs).filter(([, c]) => c.driverId || c.carId);
  const missing = rows.filter(([, c]) => !c.driverId || !c.carId);
  const assigned = rows.filter(([, c]) => c.driverId && c.carId);
  const virtual = assigned.filter(([, c]) =>
    saved.bots?.profiles?.some(
      (p) => p.id === c.driverId && p.config?.mode !== "human",
    ),
  );
  const paired = assigned.filter(
    ([, c]) =>
      Array.isArray(saved.phones) &&
      saved.phones.some((v) => v.id === c.driverId),
  );
  const issue = !rows.length
    ? "Fahrer und Auto wählen"
    : missing
        .map(
          ([slot, c]) =>
            "R" +
            (+slot + 1) +
            " · " +
            (c.driverId ? "Auto fehlt" : "Fahrer fehlt"),
        )
        .join(" / ");
  return (
    <section aria-label="Vor dem Start" className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-medium">
        <span className="flex items-center gap-1">
          {connected ? (
            <CheckCircle2 className="text-emerald-600" size={17} />
          ) : (
            <AlertTriangle size={17} />
          )}
          {connected ? "CU verbunden" : "CU prüfen"}
        </span>
        {!automatic && (
          <span className={issue ? "text-amber-700 dark:text-amber-300" : ""}>
            {issue || assigned.length + " vollständig zugeordnet"}
          </span>
        )}
        {virtual.length > 0 && (
          <strong>
            Handregler {virtual.map(([i]) => "R" + (+i + 1)).join(", ")}{" "}
            ausschalten
          </strong>
        )}
      </div>
      <div className="grid gap-2 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
        {[
          [
            ShieldAlert,
            "Chaos-Strafe",
            ruleText(saved.chaos, "chaos", phase),
            "/settings#chaos",
          ],
          [
            CloudRain,
            "Rennereignisse",
            ruleText(saved.events, "events", phase),
            "/rennereignisse",
          ],
          [
            Bot,
            "Virtuelle Fahrer",
            saved.bots?.profiles && !automatic
              ? virtual.length + " zugeordnet"
              : "Profile ansehen",
            "/virtual-drivers",
          ],
          [
            Smartphone,
            "Fahrerdisplays",
            Array.isArray(saved.phones) && !automatic
              ? paired.length + " mit QR-Code"
              : "QR-Code öffnen",
            "/fahrerdisplays",
          ],
        ].map(([Icon, title, value, url]) => (
          <Target
            key={title}
            {...(routed ? { to: url } : { href: url })}
            className="rounded-lg border bg-muted/30 p-2 hover:border-primary focus-visible:ring-2"
          >
            <span className="flex items-center gap-1 font-semibold">
              <Icon size={16} />
              {title}
              <ChevronRight aria-hidden="true" size={16} className="ml-auto" />
            </span>
            <span className="mt-1 block text-xs text-muted-foreground">
              {value}
            </span>
          </Target>
        ))}
      </div>
    </section>
  );
}
