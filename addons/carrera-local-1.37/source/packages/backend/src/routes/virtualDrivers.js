import { withImageUrls } from "@racehubos/backend/src/utils/imageUrl.js";
import express from "express";
import { randomUUID } from "node:crypto";
import { createPrismaClient } from "@racehubos/backend/src/lib/prisma.js";
import {
  VirtualDrivers,
  validate,
  defaults,
} from "../services/virtualDrivers.js";
export async function driversRouter(sync) {
  const prisma = createPrismaClient(),
    key = "virtualDrivers:byDriver:v2",
    router = express.Router();
  const saved = await prisma.preference.findUnique({ where: { key } });
  const drivers = (sync.bots = new VirtualDrivers(
    sync,
    new Map(saved ? JSON.parse(saved.value) : []),
  ));
  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (req.method === "GET") return next();
    const origin = req.get("origin");
    if (
      origin &&
      !["http://" + req.get("host"), "https://" + req.get("host")].includes(
        origin,
      )
    )
      return res.sendStatus(403);
    if (!req.is("application/json")) return res.sendStatus(415);
    next();
  });
  router.get("/diagnosis", (_, res) => res.json(drivers.log.view()));
  router.post("/diagnosis", (req, res) => {
    try {
      drivers.log.control(req.body.action);
      res.json(drivers.log.view());
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  router.get("/", (_, res) => res.json(drivers.view()));
  const available = { deletedAt: null, isReference: false };
  const list = async () =>
    (
      await prisma.driver.findMany({
        where: available,
        select: { id: true, name: true, number: true, preferredCarId: true },
        orderBy: { name: "asc" },
      })
    ).map((d) => ({
      ...d,
      config: { ...defaults()[0], ...drivers.profiles.get(d.id) },
    }));
  router.get("/cars", async (_, res) => {
    try {
      const cars = await prisma.car.findMany({
        where: { deletedAt: null },
        select: { id: true, brand: true, model: true, year: true, scale: true, img: true, color: true },
        orderBy: [{ brand: "asc" }, { model: "asc" }],
      });
      res.json({ cars: withImageUrls(cars) });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
  drivers.pairing = false;
  router.post("/pair", async (req, res) => {
    const { driverId, carId, slot, onlyCar } = req.body;
    if (
      drivers.pairing ||
      drivers.saving ||
      drivers.active ||
      drivers.checking ||
      drivers.needsRecovery
    )
      return res.status(409).json({ error: "CU ist belegt." });
    if (
      !drivers.profiles.has(driverId) ||
      typeof carId !== "string" ||
      !carId ||
      onlyCar !== true ||
      !Number.isInteger(slot) ||
      slot < 1 ||
      slot > 6
    )
      return res.status(400).json({
        error: "Virtuellen Fahrer, Auto, Regler und Einzelbestätigung prüfen.",
      });
    drivers.pairing = true;
    try {
      const driver = await prisma.driver.findFirst({
        where: { ...available, id: driverId, preferredCarId: carId },
      });
      if (
        !driver ||
        !(await prisma.car.findFirst({ where: { id: carId, deletedAt: null } }))
      )
        throw Error("Zuerst die aktuelle Autozuordnung speichern.");
      await sync.virtualController.pair(slot, onlyCar);
      res.json({ sent: true, slot });
    } catch (e) {
      res.status(409).json({ error: e.message });
    } finally {
      drivers.pairing = false;
    }
  });
  router.get("/profiles", async (_, res) => {
    try {
      res.json({ profiles: await list() });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
  router.put("/", (_, res) =>
    res.status(409).json({
      error: "Bitte neu laden und Fahrprofile nach Fahrer speichern.",
    }),
  );
  router.put("/profiles", async (req, res) => {
    if (
      drivers.pairing ||
      drivers.active ||
      drivers.saving ||
      drivers.checking ||
      drivers.needsRecovery
    )
      return res
        .status(409)
        .json({ error: "Virtuelle Fahrer zuerst stoppen." });
    drivers.saving = true;
    try {
      const profiles = new Map(drivers.profiles);
      const { name, config, driverId } = req.body;
      const id = await prisma.$transaction(async (tx) => {
        let driver;
        if (name !== undefined) {
          if (
            typeof name !== "string" ||
            !name.trim() ||
            name.trim().length > 60 ||
            driverId
          )
            throw Error("Fahrernamen prüfen.");
          if (
            await tx.driver.findFirst({
              where: { name: name.trim(), deletedAt: null },
            })
          )
            throw Error("Fahrername bereits vergeben.");
          driver = await tx.driver.create({
            data: { name: name.trim(), color: "#0d9488" },
          });
          profiles.set(driver.id, {
            ...defaults()[0],
            mode: "track",
            curve: 5,
            straight: 7,
            k1: 2,
            racePace: true,
            autoFuel: true,
          });
        } else {
          if (typeof driverId !== "string" || !config)
            throw Error("Fahrer auswählen.");
          driver = await tx.driver.findFirst({
            where: { ...available, id: driverId },
          });
          if (!driver) throw Error("Fahrer nicht verfügbar.");
          if (req.body.preferredCarId !== undefined) {
            const carId = req.body.preferredCarId;
            if (
              !profiles.has(driverId) ||
              (carId !== null &&
                (typeof carId !== "string" ||
                  !(await tx.car.findFirst({
                    where: { id: carId, deletedAt: null },
                  }))))
            )
              throw Error("Gültiges Auto auswählen.");
            await tx.driver.update({
              where: { id: driverId },
              data: { preferredCarId: carId },
            });
          }
          if (req.body.rename !== undefined) {
            const next =
              typeof req.body.rename === "string" ? req.body.rename.trim() : "";
            if (!profiles.has(driverId) || !next || next.length > 60)
              throw Error("Namen für einen virtuellen Fahrer prüfen.");
            const names = await tx.driver.findMany({
              where: { deletedAt: null, id: { not: driverId } },
              select: { name: true },
            });
            if (
              names.some(
                (d) =>
                  d.name.toLocaleLowerCase("de") ===
                  next.toLocaleLowerCase("de"),
              )
            )
              throw Error("Fahrername bereits vergeben.");
            await tx.driver.update({
              where: { id: driverId },
              data: { name: next },
            });
          }
          const slots = defaults();
          slots[0] = { ...config, reference: 0 };
          const cfg = validate(slots)[0];
          if (cfg.mode === "adaptive" && config.reference) {
            const ref = config.reference;
            if (
              typeof ref !== "string" ||
              ref === driver.id ||
              profiles.has(ref) ||
              !(await tx.driver.findFirst({ where: { ...available, id: ref } }))
            )
              throw Error("Realen Vergleichsfahrer wählen.");
            cfg.reference = ref;
          }
          if (cfg.mode === "human") profiles.delete(driver.id);
          else {
            profiles.set(driver.id, cfg);
            for (const [key, p] of profiles)
              if (p.reference === driver.id)
                profiles.set(key, { ...p, reference: 0 });
          }
        }
        const value = JSON.stringify([...profiles]);
        await tx.preference.upsert({
          where: { key },
          create: { key, value },
          update: { value },
        });
        return driver.id;
      });
      drivers.profiles = profiles;
      drivers.cars = [];
      drivers.nonce = randomUUID();
      res.json({ profiles: await list(), id });
    } catch (e) {
      res.status(400).json({ error: e.message });
    } finally {
      drivers.saving = false;
    }
  });
  router.post("/", async (req, res) => {
    try {
      let owner;
      switch (req.body.action) {
        case "recover":
          await drivers.recover(req.body);
          break;
        case "auto":
          owner = await drivers.arm(req.body, true);
          break;
        case "arm":
          owner = await drivers.arm(req.body);
          break;
        case "pause":
          drivers.setPaused(req.body);
          break;
        case "beat":
          drivers.heartbeat(req.body.owner);
          break;
        case "stop":
          if (
            req.body.session &&
            req.body.session !== drivers.s?.activeSessionId
          )
            throw Error("Sitzung geändert.");
          // Pausing unmounts the panel after the backend has released the CU.
          if (
            req.body.detach &&
            drivers.s?.sessionStatus === "paused" &&
            !drivers.active
          )
            break;
          await drivers.stopDrive("Manuell gestoppt");
          break;
        default:
          return res.sendStatus(400);
      }
      res.json({ ...drivers.view(), owner });
    } catch (e) {
      res.status(409).json({ error: e.message });
    }
  });
  return router;
}
