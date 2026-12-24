export * from "@base";
import { addCoreRoutes as base, IMAGE_TYPES } from "@base";
import path from "node:path";

// Keep the core health/API routes; an aborted image request must not crash the server.
export function addCoreRoutes(app, options) {
  const facade = {
    get(route, handler) {
      if (route !== "/api/img/:type/:filename") return app.get(route, handler);
      return app.get(route, (req, res, next) => {
        const { type, filename } = req.params;
        if (!IMAGE_TYPES.includes(type))
          return res.status(400).json({ error: "Invalid image type" });
        res.sendFile(
          path.basename(filename),
          { root: path.join(options.uploadsDir, type) },
          (error) => {
            if (!error || res.destroyed || res.writableEnded || req.aborted)
              return;
            if (res.headersSent) return next(error);
            res.status(404).json({ error: "Image not found" });
          },
        );
      });
    },
  };
  return base(facade, options);
}
