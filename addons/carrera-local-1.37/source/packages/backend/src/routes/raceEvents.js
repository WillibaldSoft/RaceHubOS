import express from "express";
import { createPrismaClient } from "@racehubos/backend/src/lib/prisma.js";
import { RaceEvents, defaults, parseEvents } from "../services/raceEvents.js";

export async function eventsRouter({ sync, session }) {
  const key = "raceEvents:v1";
  const db = createPrismaClient();
  const saved = await db.preference.findUnique({ where: { key } });
  const events = (sync.raceEvents = new RaceEvents(
    sync,
    saved ? parseEvents(JSON.parse(saved.value)) : defaults,
  ));
  const router = express.Router();
  router.use((req, res, next) => {
    res.removeHeader("Access-Control-Allow-Origin");
    res.set("Cache-Control", "no-store");
    if (
      req.method !== "GET" &&
      (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
        req.socket.remoteAddress,
      ) ||
        !req.is("application/json") ||
        (req.headers.origin &&
          req.headers.origin !== req.protocol + "://" + req.get("host")))
    )
      return res.status(403).json({ error: "Nur am Rennrechner verfügbar." });
    next();
  });
  router.get("/", (_, res) => res.json(events.rules));
  router.put("/", async (req, res) => {
    if (session.isActive() || events.saving)
      return res
        .status(409)
        .json({ error: "Einstellungen vor dem Start speichern." });
    events.saving = true;
    try {
      const rules = parseEvents(req.body),
        value = JSON.stringify(rules);
      await db.preference.upsert({
        where: { key },
        create: { key, value },
        update: { value },
      });
      events.rules = rules;
      events.reset();
      res.json(rules);
    } catch (error) {
      res.status(400).json({ error: error.message });
    } finally {
      events.saving = false;
    }
  });
  router.post("/service", (req, res) => {
    const d = session.sessionDrivers.find((d) => d.controller === req.body.id);
    if (!d || session.activeSessionId !== req.body.session)
      return res.sendStatus(409);
    try {
      events.choose(d, req.body.task);
      res.sendStatus(200);
    } catch {
      res.sendStatus(409);
    }
  });
  router.post("/end", (req, res) => {
    if (!events.session || events.session !== req.body.session)
      return res.sendStatus(409);
    events.end();
    res.sendStatus(200);
  });
  return router;
}
