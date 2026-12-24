import express from "express";
import os from "node:os";
import { randomUUID } from "node:crypto";
import QRCode from "./qr/index.js";
import { fuelTelemetry } from "../../source/packages/frontend/src/lib/fuelTelemetry.mjs";

function qr(text) {
  const code = new QRCode(0, 0);
  code.addData(text);
  code.make();
  const n = code.getModuleCount();
  let path = "";
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      if (code.isDark(y, x)) path += "M" + x + " " + y + "h1v1h-1z";
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 ' +
    (n + 8) +
    " " +
    (n + 8) +
    '" shape-rendering="crispEdges"><rect x="-4" y="-4" width="100%" height="100%" fill="white"/><path d="' +
    path +
    '"/></svg>';
  return "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
}

export function driverScreen(s, sync, d, now = Date.now()) {
  const id = d.controller,
    status = sync.cuStatus;
  const fuel = fuelTelemetry({
    connected: sync.isConnected(),
    socketConnected: true,
    status,
    receivedAt: sync.lastStatusAt,
    now,
    controller: id,
  });
  const sorted = s.sessionDrivers
    .filter((entry) => entry.driverId)
    .sort((a, b) => a.position - b.position);
  const gap = (other) => {
    if (!other || other === d || !d.position) return null;
    if (s.currentPhase === "race") {
      const laps = other.totalLaps - d.totalLaps;
      return laps > 0 ? { laps } : { ms: d.totalTime - other.totalTime };
    }
    return other.bestLapTime && d.bestLapTime
      ? { ms: d.bestLapTime - other.bestLapTime }
      : null;
  };
  const cfg = s.sessionConfig || {};
  const paused = (cfg.pauses || []).reduce(
    (sum, p) => sum + ((p.end ?? now) - p.start),
    0,
  );
  const elapsed = cfg.startedAt
    ? Math.max(0, now - new Date(cfg.startedAt).getTime() - paused)
    : 0;
  const bots = sync.bots,
    virtual = bots.active
      ? bots.cars.filter(
          (c) =>
            c.cfg.mode !== "human" &&
            sorted.some(
              (v) => v.controller === c.id && !s.hasDriverFinished(v),
            ),
        )
      : [];
  const own = virtual.find((c) => c.id === id);
  const moving = virtual.some((c) => c.pausedAt == null);
  const pit = fuel.available && !status.pitUncertain?.[id] ? fuel.inPit : null;
  return {
    name: d.driver?.name || "Regler " + (id + 1),
    controller: id + 1,
    car: [d.car?.brand, d.car?.model].filter(Boolean).join(" "),
    phase: s.currentPhase,
    status: s.sessionStatus,
    finished: s.hasDriverFinished(d),
    light: fuel.fresh ? status?.start : null,
    elapsed,
    maxDuration: cfg.maxDuration,
    maxLaps: cfg.maxLaps,
    position: d.position,
    count: sorted.length,
    laps: d.totalLaps,
    total: d.totalTime,
    last: d.lastLapTime,
    best: d.bestLapTime,
    bestOverall: s.getSessionBestLapTime(),
    recent: (s.lapHistory?.get(id) || [])
      .slice(-5)
      .reverse()
      .map((l) => ({ number: l.lapNumber, time: l.lapTime })),
    sector1: d.sectors?.sector1,
    sector2: d.sectors?.sector2,
    gap: gap(sorted[0]),
    interval: gap(sorted[sorted.indexOf(d) - 1]),
    fuel: fuel.available && fuel.enabled ? fuel.raw : null,
    pit,
    event: sync.raceEvents?.view(id),
    penalty: sync.chaos?.view().find((p) => p.controller === id)?.label,
    triggered: sync.chaos?.monitor.manual()?.trigger === id,
    virtual: own ? { gas: own.gas, zone: own.zone } : null,
    stop: bots.releaseFailed
      ? "fault"
      : !virtual.length
        ? "off"
        : virtual.some((c) => c.pausePending)
          ? "pending"
          : !moving
            ? "paused"
            : bots.run?.waiting ||
                !fuel.fresh ||
                status.start !== 0 ||
                bots.needsRecovery
              ? "waiting"
              : "ready",
  };
}

export function phoneRouter({ session: s, sync }, addresses) {
  const router = express.Router();
  const links = new Map();
  let current;
  router.use((req, res, next) => {
    res.removeHeader("Access-Control-Allow-Origin");
    res.set({
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
    });
    if (
      req.headers.origin &&
      req.headers.origin !== req.protocol + "://" + req.get("host")
    )
      return res.sendStatus(403);
    if (
      req.get("sec-fetch-site") === "cross-site" &&
      req.get("sec-fetch-mode") !== "navigate"
    )
      return res.sendStatus(403);
    next();
  });
  for (const file of ["index.html", "screen.js", "screen.css"])
    router.get(file === "index.html" ? "/" : "/" + file, (_, res) =>
      res.sendFile(file, { root: import.meta.dirname }),
    );
  router.use((req, res, next) => {
    if (!s.isActive() || !s.activeSessionId || current !== s.activeSessionId) {
      links.clear();
      current = s.activeSessionId;
    }
    if (!s.isActive() || !current) return res.sendStatus(410);
    next();
  });
  router.get("/links", (req, res) => {
    if (
      !["::1", "127.0.0.1", "::ffff:127.0.0.1"].includes(
        req.socket.remoteAddress,
      ) ||
      !["localhost", "127.0.0.1", "[::1]"].includes(req.hostname)
    )
      return res.sendStatus(403);
    if (req.query.session !== current) return res.sendStatus(409);
    const ips = addresses?.() ?? [
      ...new Set(
        Object.values(os.networkInterfaces())
          .flat()
          .filter(
            (i) =>
              !i.internal &&
              i.family === "IPv4" &&
              /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address),
          )
          .map((i) => i.address),
      ),
    ];
    const drivers = s.sessionDrivers
      .filter((d) => d.driverId)
      .map((d) => {
        let token = [...links].find(
          ([, v]) => v.controller === d.controller && v.driverId === d.driverId,
        )?.[0];
        if (!token) {
          token = randomUUID();
          links.set(token, { controller: d.controller, driverId: d.driverId });
        }
        return {
          id: d.controller,
          name: d.driver?.name,
          links: ips.map((ip) => {
            const url =
              req.protocol +
              "://" +
              ip +
              ":" +
              req.socket.localPort +
              "/api/fahrer/#" +
              token;
            return { ip, url, qr: qr(url) };
          }),
        };
      });
    res.json({ drivers });
  });
  router.use((req, res, next) => {
    const link = links.get(req.get("X-Fahrer"));
    const d =
      link &&
      s.sessionDrivers.find(
        (v) => v.controller === link.controller && v.driverId === link.driverId,
      );
    if (!d) return res.sendStatus(410);
    res.locals.driver = d;
    next();
  });
  router.get("/live", (_, res) =>
    res.json(driverScreen(s, sync, res.locals.driver)),
  );
  router.post("/service/:task", (req, res) => {
    try {
      sync.raceEvents.choose(res.locals.driver, req.params.task);
    } catch {
      return res.sendStatus(409);
    }
    res.json(driverScreen(s, sync, res.locals.driver));
  });
  router.post("/stop", (_, res) => {
    try {
      sync.bots.pauseFromPhone(current);
    } catch {
      return res.sendStatus(409);
    }
    res.json(driverScreen(s, sync, res.locals.driver));
  });
  return router;
}
