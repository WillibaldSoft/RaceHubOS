import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@addon/generated/client/index.js";
import { getDatabaseUrl } from "./database-url.js";
export function createPrismaClient(options = {}) {
  return new PrismaClient({
    ...options,
    adapter: new PrismaBetterSqlite3(
      { url: getDatabaseUrl() },
      { timestampFormat: "unixepoch-ms" },
    ),
  });
}
