import { PhoneChaos } from "./chaos.js";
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
  const penalty = sync.chaos?.view().find(p => p.controller === id);
  const own = virtual.find((c) => c.id === id);
  const moving = virtual.some((c) => c.pausedAt == null);
  const pit = fuel.available && !status.pitUncertain?.[id] ? fuel.inPit : null;
  return {
    session: s.activeSessionId,
    driverId: d.driverId,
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
    strategy: (fuel.fresh && sync.desk?.advice(id)) ||
      { radio: sync.desk?.options?.radio ?? true, flag: sync.desk?.flag || "green" },
    event: sync.raceEvents?.view(id),
    penalty: penalty?.label,
    pitPenalty: penalty?.pitPenalty,
    chaos: sync.phoneChaos?.view(d),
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

export function phoneRouter({ session: s, sync, prisma }, addresses) {
  const router = express.Router();
  sync.phoneChaos = new PhoneChaos(s, sync);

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
  for (const file of ["index.html", "screen.js", "screen.css", "radio.js"])
    router.get(file === "index.html" ? "/" : "/" + file, (_, res) =>
      res.sendFile(file, { root: import.meta.dirname }),
    );
  function makeLinks(req, token, prefix="/api/fahrer/#") {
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
    return ips.map((ip) => {
      const url =
        req.protocol +
        "://" +
        ip +
        ":" +
        req.socket.localPort +
        prefix +
        token;
      return { ip, url, qr: qr(url) };
    });
  }
  // Both QR entry points share one driver identity until revocation or shutdown.
  const displays = new Map();
  function pair(id, name) {
    if (!displays.has(id)) displays.set(id, {
      name, token: randomUUID(), last: 0,
      settings: { sectors: true, gaps: true, history: true, large: false }
    });
    const display = displays.get(id);
    if (name) display.name = name;
    return display;
  }
  sync.displayOnline=id=>Date.now()-displays.get(id)?.last<6000;
  sync.directorLinks=(req,key)=>makeLinks(req,key,"/api/fahrer/direktion#");
  router.get("/direktion",(_,res)=>res.sendFile("director.html",{root:import.meta.dirname}));
  router.get("/direktion.js",(_,res)=>res.sendFile("director.js",{root:import.meta.dirname}));
  router.use("/leitung",(req,res,next)=>{
    const desk=sync.desk;
    if(!desk?.isLive||!desk.share||desk.share.id!==desk.id||desk.share.key!==req.get("X-Leitung"))return res.sendStatus(410);
    if(req.method==="GET"&&req.path==="/")return res.json(desk.live());
    if(req.method!=="POST")return res.sendStatus(405);
    try{
      if(req.path==="/pause")sync.bots.pauseFromPhone(desk.id);
      else if(req.path==="/gelb"&&desk.flag==="green")desk.flagSet("yellow");
      else return res.sendStatus(409);
      res.json({ok:true});
    }catch{return res.sendStatus(409)}
  });
  const local = (req) =>
    ["::1", "127.0.0.1", "::ffff:127.0.0.1"].includes(
      req.socket.remoteAddress,
    ) && ["localhost", "127.0.0.1", "[::1]"].includes(req.hostname);
  function participant(id) {
    return (
      s.isActive() &&
      s.activeSessionId &&
      s.sessionDrivers.find((d) => d.driverId === id)
    );
  }
  router.use("/displays", (req, res, next) =>
    local(req) ? next() : res.sendStatus(403),
  );
  router.get("/displays", async (_, res) => {
    try {
      const drivers = await prisma.driver.findMany({
        where: { deletedAt: null, isReference: false },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      });
      res.json(
        drivers.map((d) => ({
          ...d,
          controller: participant(d.id)?.controller ?? null,
        })),
      );
    } catch {
      res.sendStatus(503);
    }
  });
  router.get("/displays/status", (_, res) =>
    res.json(
      [...displays].map(([id, v]) => ({
        id,
        online: Date.now() - v.last < 6000,
        settings: v.settings,
        controller: participant(id)?.controller ?? null,
      })),
    ),
  );
  router.post("/displays/:id", express.json(), async (req, res) => {
    const id = req.params.id;
    if (req.get("X-Display") !== "manage") return res.sendStatus(403);
    const { action, settings } = req.body || {};
    if (action === "remove") {
      displays.delete(id);
      return res.json({ removed: true });
    }
    if (!["open", "save"].includes(action)) return res.sendStatus(400);
    try {
      const driver = await prisma.driver.findFirst({
        where: { id, deletedAt: null, isReference: false },
        select: { name: true },
      });
      if (!driver) return res.sendStatus(404);
      let v = displays.get(id);
      if (action === "save") {
        if (!v || v.token !== req.body.token) return res.sendStatus(409);
        if (
          !Object.keys(v.settings).every(
            (k) => typeof settings?.[k] === "boolean",
          )
        )
          return res.sendStatus(400);
        for (const k of Object.keys(v.settings)) v.settings[k] = settings[k];
        return res.json({ saved: true });
      }
      v = pair(id,driver.name);
      res.json({
        settings: v.settings,
        token: v.token,
        links: makeLinks(req, v.token),
      });
    } catch {
      res.sendStatus(503);
    }
  });
  router.post("/setup", express.json({limit:"1kb"}), (req,res) => {
    const token = req.get("X-Fahrer");
    const entry = token && [...displays].find(([, v]) => v.token === token);
    if (!entry) return res.sendStatus(410);
    const [id,v] = entry;
    if (participant(id)) return res.sendStatus(409);
    const {key,value} = req.body || {};
    if (typeof key !== "string" || !Object.hasOwn(v.settings,key) || typeof value !== "boolean")
      return res.sendStatus(400);
    v.settings[key] = value;
    res.json(v.settings);
  });
  router.use((req, res, next) => {
    const token = req.get("X-Fahrer");
    const entry = token && [...displays].find(([, v]) => v.token === token);
    if (!entry) return next();
    const [id, v] = entry;
    const d = participant(id);
    if (req.method === "GET" && req.path === "/live") {
      v.last = Date.now();
      return res.json(
        d
          ? { ...driverScreen(s, sync, d), display: v.settings }
          : { waiting: true, driverId: id, name: v.name, display: v.settings, strategy: {radio: sync.desk?.options?.radio ?? true} },
      );
    }
    if (!d || req.get("X-Session") !== String(s.activeSessionId)) return res.sendStatus(409);
    res.locals.driver = d;
    res.locals.display = v.settings;
    next();
  });
  router.get("/links", (req, res) => {
    if (!local(req)) return res.sendStatus(403);
    if (!s.isActive() || !s.activeSessionId) return res.sendStatus(410);
    if (req.query.session !== s.activeSessionId) return res.sendStatus(409);
    const drivers = s.sessionDrivers.filter(d => d.driverId).map(d => ({
      id: d.controller,
      name: d.driver?.name,
      links: makeLinks(req, pair(d.driverId, d.driver?.name).token),
    }));
    res.json({ drivers });
  });
  router.use((req,res,next) => res.locals.driver ? next() : res.sendStatus(410));
  router.post("/service/:task", (req, res) => {
    try {
      sync.raceEvents.choose(res.locals.driver, req.params.task);
    } catch {
      return res.sendStatus(409);
    }
    res.json({
      ...driverScreen(s, sync, res.locals.driver),
      display: res.locals.display,
    });
  });
  router.post("/chaos", (req, res) => {
    if (!sync.phoneChaos.request(res.locals.driver, req.get("X-Chaos")))
      return res.sendStatus(409);
    res.status(202).json({ pending: true });
  });
  router.post("/stop", (_, res) => {
    try {
      sync.bots.pauseFromPhone(s.activeSessionId);
    } catch {
      return res.sendStatus(409);
    }
    res.json({
      ...driverScreen(s, sync, res.locals.driver),
      display: res.locals.display,
    });
  });
  return router;
}
