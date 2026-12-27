import { useEffect, useRef, useState } from "react";
import { useDigitalScale } from "../lib/digitalScale";
import {
  profileKey,
  readProfiles,
  recordCars,
  restoreCars,
} from "../lib/controllerCars.mjs";

const api = (import.meta.env.VITE_API_URL || "") + "/api";
async function request(path, value) {
  const response = await fetch(api + path, {
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
    ...(value === undefined
      ? {}
      : {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(value),
        }),
  });
  const result = await response.json();
  if (!response.ok || !result.success)
    throw Error(result.error || "Speichern fehlgeschlagen");
  return result.data;
}

// Recheck the draft just before replacing the line-up. The regular session
// endpoint also accepts an empty list, e.g. clearing the last balancing car.
export async function saveDraftLineup(session, drivers) {
  const path = "/sessions/" + encodeURIComponent(session.id);
  const latest = await request(path);
  const signature = (rows) =>
    JSON.stringify(
      rows
        .map((r) => [r.controller, r.driverId, r.carId, r.gridPos])
        .sort((a, b) => a[0] - b[0]),
    );
  if (
    latest.status !== "draft" ||
    signature(latest.drivers) !== signature(session.drivers || [])
  )
    throw Error("Die Sitzung hat sich geändert. Bitte neu laden.");
  return request(path + "/drivers", { drivers });
}

// An edit and an immediately following scale switch must never race.
let pending = Promise.resolve();
function enqueue(work) {
  const result = pending.then(work);
  pending = result.catch(() => {});
  return result;
}

export function useControllerCars(session, cars, saveConfig) {
  const scale = useDigitalScale();
  const key = profileKey(session);
  const target =
    key && cars.length && scale ? [key, session.id, scale].join("/") : "";
  const [ready, setReady] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const latest = useRef();
  latest.current = { session, cars, saveConfig, target };

  useEffect(() => {
    let cancelled = false;
    setError("");
    setReady("");
    if (!target) return;
    const stale = () => cancelled || latest.current.target !== target;
    enqueue(async () => {
      if (stale()) return;
      const path = "/preferences/" + encodeURIComponent(key);
      const saved = await request(path);
      if (stale()) return;
      const { session, cars, saveConfig } = latest.current;
      const rows = session.drivers || [];
      const profiles = readProfiles(saved, rows, cars);
      const next = restoreCars(profiles, scale, rows);
      // Persist the original scale before clearing any incompatible cars.
      if (JSON.stringify(saved || {}) !== JSON.stringify(profiles))
        await request(path, { value: profiles });
      if (!stale() && next !== rows)
        await saveConfig({ drivers: next, restoringCars: true });
      if (!stale()) setReady(target);
    }).catch((err) => {
      if (!stale()) setError(err.message);
    });
    return () => {
      cancelled = true;
    };
  }, [target, key, scale, retry]);

  async function save(drivers) {
    if (!key) return saveConfig({ drivers });
    setSaving(true);
    setError("");
    try {
      await enqueue(async () => {
        const path = "/preferences/" + encodeURIComponent(key);
        const saved = await request(path);
        const rows = session.drivers || [];
        const profiles = recordCars(
          readProfiles(saved, rows, cars),
          scale,
          rows,
          drivers,
          cars,
        );
        await saveConfig({ drivers });
        if (JSON.stringify(saved || {}) !== JSON.stringify(profiles))
          await request(path, { value: profiles });
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return {
    save,
    busy: saving || (!!target && ready !== target && !error),
    error,
    retry: () => setRetry((n) => n + 1),
    scale,
  };
}
