import express from "express";
import { VirtualController } from "../services/virtualController.js";
export function virtualControllerRouter(sync) {
  const device = (sync.virtualController = new VirtualController(sync));
  const router = express.Router();
  router.get("/", (_, res) =>
    res.set("Cache-Control", "no-store").json(device.view()),
  );
  router.post("/", async (req, res) => {
    try {
      if (!req.is("application/json")) return res.sendStatus(415);
      const origin = req.get("origin");
      if (
        origin &&
        !["http://" + req.get("host"), "https://" + req.get("host")].includes(
          origin,
        )
      )
        return res.sendStatus(403);
      switch (req.body?.action) {
        case "check":
          await device.check();
          break;
        case "pulse":
          await device.pulse(req.body);
          break;
        case "pitHeartbeat":
          device.pitHeartbeat(req.body.token);
          break;
        case "stop":
          await device.cancel();
          break;
        default:
          return res.sendStatus(400);
      }
      res.json(device.view());
    } catch (e) {
      res.status(409).json({ error: e.message });
    }
  });
  return router;
}
