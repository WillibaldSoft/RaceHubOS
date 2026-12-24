CREATE TABLE "_prisma_migrations" (
    "id"                    TEXT PRIMARY KEY NOT NULL,
    "checksum"              TEXT NOT NULL,
    "finished_at"           DATETIME,
    "migration_name"        TEXT NOT NULL,
    "logs"                  TEXT,
    "rolled_back_at"        DATETIME,
    "started_at"            DATETIME NOT NULL DEFAULT current_timestamp,
    "applied_steps_count"   INTEGER UNSIGNED NOT NULL DEFAULT 0
);
CREATE TABLE "ControllerConfig" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "controller" INTEGER NOT NULL,
    "driverId" TEXT,
    "carId" TEXT,
    "trackId" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ControllerConfig_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ControllerConfig_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ControllerConfig_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE TABLE "Device" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "address" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'cu',
    "lastConnected" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
CREATE TABLE "Session" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT,
    "type" TEXT NOT NULL,
    "trackId" TEXT NOT NULL,
    "championshipId" TEXT,
    "fuelMode" TEXT NOT NULL DEFAULT 'OFF',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "maxDuration" INTEGER,
    "maxLaps" INTEGER,
    "gracePeriod" INTEGER,
    "pauses" TEXT,
    "startedAt" DATETIME,
    "finishingAt" DATETIME,
    "finishedAt" DATETIME,
    "syncedAt" DATETIME,
    "cuVersion" TEXT,
    "cuFuelMode" BOOLEAN,
    "cuRealMode" BOOLEAN,
    "cuPitLane" BOOLEAN,
    "cuLapCounter" BOOLEAN,
    "cuNumCars" INTEGER,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL, "deletedAt" DATETIME, "autoGroup" INTEGER,
    CONSTRAINT "Session_championshipId_fkey" FOREIGN KEY ("championshipId") REFERENCES "Championship" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Session_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE TABLE "SessionDriver" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT NOT NULL,
    "driverId" TEXT,
    "carId" TEXT,
    "controller" INTEGER NOT NULL,
    "position" INTEGER,
    "gridPos" INTEGER,
    "finalPos" INTEGER,
    "lapsAtFinishing" INTEGER,
    "totalLaps" INTEGER NOT NULL DEFAULT 0,
    "totalTime" INTEGER NOT NULL DEFAULT 0,
    "bestLapTime" INTEGER,
    "lastLapTime" INTEGER,
    "isDNF" BOOLEAN NOT NULL DEFAULT false, "deletedAt" DATETIME,
    CONSTRAINT "SessionDriver_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "SessionDriver_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "SessionDriver_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "Track" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "img" TEXT,
    "layout" TEXT,
    "length" REAL,
    "corners" INTEGER,
    "color" TEXT NOT NULL DEFAULT '#9333ea',
    "bestLap" REAL,
    "bestLapBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
, "deletedAt" DATETIME);
CREATE TABLE "TrackRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "trackId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "carId" TEXT NOT NULL,
    "lapTime" REAL NOT NULL,
    "sessionId" TEXT,
    "setAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "deletedAt" DATETIME,
    CONSTRAINT "TrackRecord_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "TrackRecord_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "TrackRecord_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "TrackRecord_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE TABLE "Preference" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);
CREATE TABLE "Championship" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "season" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'planned',
    "trackId" TEXT,
    "mode" TEXT NOT NULL DEFAULT 'manual',
    "driversPerQualif" INTEGER,
    "driversPerRace" INTEGER,
    "qualifMaxDuration" INTEGER,
    "qualifMaxLaps" INTEGER,
    "raceMaxDuration" INTEGER,
    "raceMaxLaps" INTEGER,
    "deletedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Championship_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE TABLE "Lap" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT NOT NULL,
    "trackId" TEXT NOT NULL,
    "driverId" TEXT,
    "carId" TEXT NOT NULL,
    "controller" INTEGER NOT NULL,
    "phase" TEXT NOT NULL,
    "lapNumber" INTEGER NOT NULL,
    "lapTime" REAL NOT NULL,
    "sector1" REAL,
    "sector2" REAL,
    "sector3" REAL,
    "deletedAt" DATETIME,
    "timestamp" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Lap_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Lap_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Lap_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Lap_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE TABLE "CatalogEntry" (
    "serial" TEXT NOT NULL PRIMARY KEY,
    "brand" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "year" INTEGER,
    "img" TEXT,
    "scale" TEXT,
    "chassis" TEXT,
    "motor" TEXT,
    "gearRatio" TEXT,
    "tyresFront" TEXT,
    "tyresRear" TEXT,
    "guide" TEXT,
    "braids" TEXT,
    "magnet" TEXT,
    "notes" TEXT,
    "weightGrams" INTEGER,
    "lengthMm" REAL,
    "widthMm" REAL,
    "wheelbaseMm" REAL,
    "frontTrackMm" REAL,
    "rearTrackMm" REAL,
    "groundClearanceMm" REAL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
CREATE TABLE "CockpitImportRecord" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "sourceType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE "DriverExtra" (
    "driverId" TEXT NOT NULL,
    "addon" TEXT NOT NULL,
    "data" TEXT NOT NULL DEFAULT '{}',
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("driverId", "addon"),
    CONSTRAINT "DriverExtra_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "CarExtra" (
    "carId" TEXT NOT NULL,
    "addon" TEXT NOT NULL,
    "data" TEXT NOT NULL DEFAULT '{}',
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("carId", "addon"),
    CONSTRAINT "CarExtra_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "TrackExtra" (
    "trackId" TEXT NOT NULL,
    "addon" TEXT NOT NULL,
    "data" TEXT NOT NULL DEFAULT '{}',
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("trackId", "addon"),
    CONSTRAINT "TrackExtra_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "ChampionshipExtra" (
    "championshipId" TEXT NOT NULL,
    "addon" TEXT NOT NULL,
    "data" TEXT NOT NULL DEFAULT '{}',
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("championshipId", "addon"),
    CONSTRAINT "ChampionshipExtra_championshipId_fkey" FOREIGN KEY ("championshipId") REFERENCES "Championship" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "SessionExtra" (
    "sessionId" TEXT NOT NULL,
    "addon" TEXT NOT NULL,
    "data" TEXT NOT NULL DEFAULT '{}',
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("sessionId", "addon"),
    CONSTRAINT "SessionExtra_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "ChampionshipParticipant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "championshipId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "carId" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "deletedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChampionshipParticipant_championshipId_fkey" FOREIGN KEY ("championshipId") REFERENCES "Championship" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChampionshipParticipant_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ChampionshipParticipant_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE TABLE "Division" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "shortName" TEXT,
    "color" TEXT NOT NULL DEFAULT '#6B7280',
    "img" TEXT,
    "scope" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "deletedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
CREATE TABLE "DriverDivision" (
    "driverId" TEXT NOT NULL,
    "divisionId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("driverId", "divisionId"),
    CONSTRAINT "DriverDivision_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DriverDivision_divisionId_fkey" FOREIGN KEY ("divisionId") REFERENCES "Division" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "CarDivision" (
    "carId" TEXT NOT NULL,
    "divisionId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("carId", "divisionId"),
    CONSTRAINT "CarDivision_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CarDivision_divisionId_fkey" FOREIGN KEY ("divisionId") REFERENCES "Division" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "ChampionshipDivision" (
    "championshipId" TEXT NOT NULL,
    "divisionId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("championshipId", "divisionId"),
    CONSTRAINT "ChampionshipDivision_championshipId_fkey" FOREIGN KEY ("championshipId") REFERENCES "Championship" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChampionshipDivision_divisionId_fkey" FOREIGN KEY ("divisionId") REFERENCES "Division" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "DivisionExtra" (
    "divisionId" TEXT NOT NULL,
    "addon" TEXT NOT NULL,
    "data" TEXT NOT NULL DEFAULT '{}',
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("divisionId", "addon"),
    CONSTRAINT "DivisionExtra_divisionId_fkey" FOREIGN KEY ("divisionId") REFERENCES "Division" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "Driver" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "isReference" BOOLEAN NOT NULL DEFAULT false,
    "email" TEXT,
    "img" TEXT,
    "color" TEXT NOT NULL DEFAULT '#3B82F6',
    "deletedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "number" INTEGER,
    "preferredCarId" TEXT,
    CONSTRAINT "Driver_preferredCarId_fkey" FOREIGN KEY ("preferredCarId") REFERENCES "Car" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE TABLE "Car" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "brand" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "year" INTEGER,
    "img" TEXT,
    "color" TEXT NOT NULL DEFAULT '#3B82F6',
    "maxSpeed" INTEGER NOT NULL DEFAULT 100,
    "brakeForce" INTEGER NOT NULL DEFAULT 50,
    "fuelCapacity" INTEGER NOT NULL DEFAULT 100,
    "scale" TEXT,
    "chassis" TEXT,
    "motor" TEXT,
    "gearRatio" TEXT,
    "tyresFront" TEXT,
    "tyresRear" TEXT,
    "guide" TEXT,
    "braids" TEXT,
    "magnet" TEXT,
    "notes" TEXT,
    "weightGrams" INTEGER,
    "lengthMm" REAL,
    "widthMm" REAL,
    "wheelbaseMm" REAL,
    "frontTrackMm" REAL,
    "rearTrackMm" REAL,
    "groundClearanceMm" REAL,
    "deletedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
, serial TEXT);
CREATE TABLE "SessionWithdrawal" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "carId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SessionWithdrawal_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SessionWithdrawal_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SessionWithdrawal_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ControllerConfig_trackId_controller_key" ON "ControllerConfig"("trackId", "controller");
CREATE UNIQUE INDEX "Device_address_key" ON "Device"("address");
CREATE UNIQUE INDEX "SessionDriver_sessionId_controller_key" ON "SessionDriver"("sessionId", "controller");
CREATE UNIQUE INDEX "TrackRecord_trackId_driverId_carId_key" ON "TrackRecord"("trackId", "driverId", "carId");
CREATE INDEX "Lap_sessionId_driverId_idx" ON "Lap"("sessionId", "driverId");
CREATE INDEX "Lap_sessionId_lapTime_idx" ON "Lap"("sessionId", "lapTime");
CREATE INDEX "Lap_sessionId_phase_idx" ON "Lap"("sessionId", "phase");
CREATE INDEX "Lap_sessionId_deletedAt_idx" ON "Lap"("sessionId", "deletedAt");
CREATE INDEX "Lap_trackId_driverId_lapTime_idx" ON "Lap"("trackId", "driverId", "lapTime");
CREATE INDEX "DriverExtra_addon_idx" ON "DriverExtra"("addon");
CREATE INDEX "CarExtra_addon_idx" ON "CarExtra"("addon");
CREATE INDEX "TrackExtra_addon_idx" ON "TrackExtra"("addon");
CREATE INDEX "ChampionshipExtra_addon_idx" ON "ChampionshipExtra"("addon");
CREATE INDEX "SessionExtra_addon_idx" ON "SessionExtra"("addon");
CREATE UNIQUE INDEX "ChampionshipParticipant_championshipId_driverId_key" ON "ChampionshipParticipant"("championshipId", "driverId");
CREATE INDEX "DriverDivision_divisionId_idx" ON "DriverDivision"("divisionId");
CREATE INDEX "CarDivision_divisionId_idx" ON "CarDivision"("divisionId");
CREATE INDEX "ChampionshipDivision_divisionId_idx" ON "ChampionshipDivision"("divisionId");
CREATE INDEX "DivisionExtra_addon_idx" ON "DivisionExtra"("addon");
CREATE UNIQUE INDEX "Driver_email_key" ON "Driver"("email");
CREATE UNIQUE INDEX "Driver_number_key" ON "Driver"("number");
CREATE UNIQUE INDEX "SessionWithdrawal_sessionId_driverId_key" ON "SessionWithdrawal"("sessionId", "driverId");
