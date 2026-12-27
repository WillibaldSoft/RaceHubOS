// The six CU addresses are zero-based. Drivers and grid positions stay on their
// controllers; only car IDs belong to the two saved presets.
const scales = ["1:32", "1:24"];
const slots = [0, 1, 2, 3, 4, 5];

export function profileKey(session) {
  if (!session?.trackId || !session.id || session.status !== "draft")
    return null;
  const scope = session.championshipId
    ? "session:" + session.id
    : (session.type === "balancing" ? "balance:" : "free:") + session.trackId;
  return "carrera:controller-cars:v1:" + scope;
}

function distinct(ids, scale, cars) {
  const valid = new Set(cars.filter((c) => c.scale === scale).map((c) => c.id));
  return slots.map((i) => (valid.delete(ids[i]) ? ids[i] : null));
}

const idsOf = (rows) =>
  slots.map((i) => rows.find((row) => row.controller === i)?.carId || null);

// Learn existing assignments once, including a mixed starting line-up.
// An explicit list of empty slots is different from a missing preset.
export function readProfiles(saved, rows, cars) {
  const profiles = {};
  for (const scale of scales) {
    const ids = saved?.[scale];
    if (
      ids !== undefined &&
      (!Array.isArray(ids) || ids.length !== slots.length)
    )
      throw Error("Ungültige Reglerbelegung");
    const values = distinct(ids ?? idsOf(rows), scale, cars);
    if (ids || values.some(Boolean)) profiles[scale] = values;
  }
  return profiles;
}

export function recordCars(profiles, scale, before, after, cars) {
  const next = { ...profiles };
  const ids = idsOf(after);
  if (scale) {
    next[scale] = distinct(ids, scale, cars);
  } else {
    // In "Alle" a change affects only the car's own scale. Replacing a
    // 132 car with a 124 car must not forget the original 132 assignment.
    const old = idsOf(before);
    for (const i of slots) {
      if (old[i] === ids[i]) continue;
      const key = cars.find((c) => c.id === (ids[i] || old[i]))?.scale;
      if (!scales.includes(key)) continue;
      const values = [...(next[key] || slots.map(() => null))];
      if (ids[i]) {
        const previous = values.indexOf(ids[i]);
        if (previous !== -1) values[previous] = null;
      }
      values[i] = ids[i];
      next[key] = values;
    }
  }
  return next;
}

export function restoreCars(profiles, scale, rows) {
  if (!scale) return rows;
  const ids = profiles[scale] || [];
  const current = idsOf(rows);
  if (slots.every((i) => current[i] === (ids[i] || null))) return rows;
  return slots
    .map((controller) => {
      const row = rows.find((item) => item.controller === controller);
      return {
        controller,
        carId: ids[controller] || null,
        driverId: row?.driverId ?? null,
        gridPos: row?.gridPos ?? null,
      };
    })
    .filter((row) => row.driverId || row.carId);
}
