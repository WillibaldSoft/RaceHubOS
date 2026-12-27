import express from "express";
import { createPrismaClient } from "@racehubos/backend/src/lib/prisma.js";
import { RaceDesk, vehicleDefaults } from "../services/raceDesk.js";
import {
  presets,
  parseOptions,
  parseTemplate,
  integer,
} from "../services/strategy.js";
import { randomUUID } from "node:crypto";
const key = "carrera:desk:v1";
const pref = (value) => ({
  where: { key },
  create: { key, value },
  update: { value },
});
export async function deskRouter({ sync, session: s }) {
  const db = createPrismaClient(),
    stored = await db.preference.findUnique({ where: { key } });
  const desk = (sync.desk = new RaceDesk(
    sync,
    stored ? JSON.parse(stored.value) : {},
    (value) => db.preference.upsert(pref(value)),
  ));
  const router = express.Router();
  router.use((req, res, next) => {
    res.removeHeader("Access-Control-Allow-Origin");
    res.set("Cache-Control", "no-store");
    if (
      !["::1", "127.0.0.1", "::ffff:127.0.0.1"].includes(
        req.socket.remoteAddress,
      ) ||
      !["localhost", "127.0.0.1", "[::1]"].includes(req.hostname) ||
      (req.method !== "GET" &&
        (!req.is("application/json") ||
          req.headers.origin !== req.protocol + "://" + req.get("host")))
    )
      return res.sendStatus(403);
    next();
  });
  desk.live = () => ({
    session: desk.isLive ? desk.id : null,
    flag: desk.flag,
    light: sync.cuStatus?.start,
    connected: sync.isConnected(),
    age: sync.lastStatusAt ? Date.now() - sync.lastStatusAt : null,
    safety: desk.options.safety,
    error: desk.storageError,
    health: desk.health,
    bots: !!sync.bots?.active,
    notes: desk.messages.slice(0, 40),
    cars: desk.isLive
      ? [...desk.cars.values()].map((c) => ({
          id: c.id,
          name: c.name,
          n: c.n,
          position: c.position,
          pit: c.pit,
          uncertain: c.uncertain,
          fuel: c.fuel,
          strategy: desk.advice(c.id),
          event: sync.raceEvents.view(c.id),
          speed: sync.source?.speedLevels?.get(c.id),
          phone: sync.displayOnline?.(c.driver),
          penalty: sync.chaos.view().find((p) => p.controller === c.id)?.label,
        }))
      : [],
  });
  router.get("/live", (_, res) => res.json(desk.live()));
  const preview = ({name,laps,minutes,rain,damage,options}) => ({
    name, laps, minutes, rain, damage, options: {stops:options?.stops, wear:options?.wear},
  });
  router.get("/plans", (req, res) =>
    res.json({
      choices: [...presets, ...desk.store.templates].map(preview),
      applied: desk.store.plans[req.query.id] && preview(desk.store.plans[req.query.id]),
      names: [...presets, ...desk.store.templates].map((v) => v.name),
      plan: desk.store.plans[req.query.id]?.name,
    }),
  );
  router.get("/", async (_, res) => {
    try {
      const cars = await db.car.findMany({
        where: { deletedAt: null },
        select: { id: true, brand: true, model: true },
        orderBy: { brand: "asc" },
      });
      res.json({ ...desk.store, presets, cars, live: desk.live() });
    } catch {
      res.sendStatus(503);
    }
  });
  router.post("/", async (req, res) => {
    const x = req.body || {},
      action = x.action;
    if (["flag", "pause", "share", "revoke"].includes(action)) {
      if (!desk.isLive || desk.id !== x.session)
        return res.status(409).json({ error: "Sitzung gewechselt" });
      try {
        if (action === "flag") desk.flagSet(x.value);
        if (action === "pause") sync.bots.pauseFromPhone(desk.id);
        if (action === "revoke") desk.share = null;
        if (action === "share") {
          desk.share = { key: randomUUID(), id: desk.id };
          return res.json({ links: sync.directorLinks(req, desk.share.key) });
        }
        return res.json({ ok: true });
      } catch (e) {
        return res.status(409).json({ error: e.message });
      }
    }
    if (
      desk.saving ||
      s.isActive() ||
      s._finishing ||
      sync.bots.active ||
      sync.chaos.saving ||
      sync.raceEvents.saving
    )
      return res
        .status(409)
        .json({ error: "Nur bei beendeter Sitzung möglich." });
    desk.saving = true;
    try {
      await desk.tail.catch(() => {});
      const data = structuredClone(desk.store);
      let update;
      if (action === "options") data.options = parseOptions(x.options);
      else if (action === "save") {
        const plan = parseTemplate(x.plan);
        if (presets.some((p) => p.name === plan.name))
          throw Error("Eigenen Namen wählen");
        plan.chaos = { ...sync.chaos.rules };
        data.templates = data.templates.filter((p) => p.name !== plan.name);
        if (data.templates.length >= 40) throw Error("Maximal 40 Vorlagen");
        data.templates.push(plan);
      } else if (action === "delete")
        data.templates = data.templates.filter((p) => p.name !== x.name);
      else if (action === "apply") {
        const plan = [...presets, ...data.templates].find(
          (p) => p.name === x.name,
        );
        if (!plan || typeof x.session !== "string")
          throw Error("Vorlage oder Sitzung fehlt");
        const row = await db.session.findFirst({
          where: {
            id: x.session,
            status: { in: ["draft", "ready"] },
            deletedAt: null,
          },
        });
        if (!row || row.type === "balancing")
          throw Error("Nur für eine noch nicht gestartete Sitzung");
        data.plans[row.id] = { ...plan };
        update = db.session.update({
          where: { id: row.id, status: row.status },
          data: {
            maxLaps: plan.laps || null,
            maxDuration: plan.minutes ? plan.minutes * 60000 : null,
          },
        });
      } else if (action === "vehicle" || action === "maintenance") {
        if (
          typeof x.id !== "string" ||
          !(await db.car.findFirst({ where: { id: x.id, deletedAt: null } }))
        )
          throw Error("Fahrzeug fehlt");
        let v = data.garage.find((v) => v.id === x.id);
        if (!v) {
          v = vehicleDefaults(x.id);
          data.garage.push(v);
        }
        if (action === "vehicle") {
          for (const field of ["straight", "curve", "k1"])
            v[field] = integer(x[field], 1, 15);
          v.interval = integer(x.interval, 1, 100000);
          if (
            v.k1 > v.curve ||
            v.curve > v.straight ||
            !["normal", "calm", "sport"].includes(x.style)
          )
            throw Error("K1 ≤ Kurven ≤ Geraden prüfen");
          v.style = x.style;
        } else {
          const note = x.note?.trim();
          if (!note || note.length > 200) throw Error("Wartung beschreiben");
          v.maintenance.unshift({
            time: Date.now(),
            laps: v.laps,
            note,
            best: v.best,
          });
          v.maintenance.length = Math.min(50, v.maintenance.length);
        }
      } else throw Error("Unbekannte Aktion");
      if (s.isActive()) throw Error("Sitzung gestartet");
      const write = db.preference.upsert(pref(JSON.stringify(data)));
      if (update) await db.$transaction([update, write]);
      else await write;
      desk.store = data;
      res.json({ ok: true });
    } catch (e) {
      res
        .status(400)
        .json({
          error:
            e.message?.length < 180 ? e.message : "Speichern fehlgeschlagen",
        });
    } finally {
      desk.saving = false;
    }
  });
  return router;
}
