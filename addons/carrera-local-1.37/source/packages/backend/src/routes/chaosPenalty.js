import { createPrismaClient } from "@racehubos/backend/src/lib/prisma.js";
import express from "express";
import {
  ChaosPenalty,
  defaults,
  validRules,
  loadRules,
} from "../services/chaosPenalty.js";
export async function chaosRouter({ services }) {
  const prisma = createPrismaClient();
  const { sync, session } = services;
  const key = "chaos:rules";
  const stored = await prisma.preference.findUnique({ where: { key } });
  const rules = stored ? JSON.parse(stored.value) : defaults;
  const penalty = (sync.chaos = new ChaosPenalty(sync, loadRules(rules)));
  const router = express.Router();
  router.get("/", (req, res) =>
    res.set("Cache-Control", "no-store").json(penalty.rules),
  );
  router.put("/", async (req, res, next) => {
    if (session.isActive())
      return res
        .status(409)
        .json({ error: "Bitte zuerst die laufende Sitzung beenden." });
    if (!validRules(req.body))
      return res.status(400).json({
        error: "Bitte alle Werte innerhalb der angegebenen Grenzen wählen.",
      });
    const nextRules = Object.fromEntries(
      Object.keys(defaults).map((k) => [k, req.body[k]]),
    );
    nextRules.trigger = "separate";
    if (penalty.saving) return res.sendStatus(409);
    penalty.saving = true;
    const value = JSON.stringify(nextRules);
    try {
      await prisma.preference.upsert({
        where: { key },
        create: { key, value },
        update: { value },
      });
      penalty.reset();
      penalty.rules = nextRules;
      res.json(nextRules);
    } catch (error) {
      next(error);
    } finally {
      penalty.saving = false;
    }
  });
  router.get("/monitor", (req, res) =>
    res.set("Cache-Control", "no-store").json(penalty.monitor.snapshot()),
  );
  router.post("/extra", (req, res) => {
    if (!penalty.monitor.setExtra(req.body?.token, req.body?.enabled))
      return res.status(409).json({
        error: "Chaos-Zuordnung nicht mehr aktuell. Bitte Anzeige prüfen.",
      });
    sync.publishDevice();
    res.json({ success: true });
  });
  router.post("/assign", (req, res) => {
    if (!penalty.monitor.assign(req.body?.token, req.body?.controller))
      return res
        .status(409)
        .json({ error: "Zuordnung nicht mehr möglich. CU-Status prüfen." });
    sync.publishDevice();
    res.json({ success: true });
  });
  router.post("/release", (req, res) => {
    if (!penalty.release(req.body?.controller))
      return res.status(409).json({
        error: "Freigabe derzeit nicht möglich. Sitzung und USB prüfen.",
      });
    res.json({ success: true });
  });
  return router;
}
