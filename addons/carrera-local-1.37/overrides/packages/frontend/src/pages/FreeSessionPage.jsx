import { saveDraftLineup } from "@addon/source/packages/frontend/src/hooks/useControllerCars.js";
import LapAnalysis from "@/components/lapAnalysis/LapAnalysis";
import { FuelMode } from "@racehubos/shared";
import { TrackLaneLengths } from "@addon/source/packages/frontend/src/components/tracks/TrackLaneLengths.jsx";
import { TrackThumbnail } from "@addon/source/packages/frontend/src/components/tracks/TrackThumbnail.jsx";
import {
  DriverFuelContext,
  FuelStartHint,
} from "@addon/source/packages/frontend/src/components/race/FuelPanel.jsx";
import { useFuelLevels } from "@addon/source/packages/frontend/src/hooks/useFuelTelemetry.js";
import { useState, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  Plus,
  PanelRightClose,
  PanelRightOpen,
  FlaskConical,
  Clock,
  Flag,
} from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDevice } from "../context/DeviceContext";
import { useSession } from "../context/SessionContext";
import { useApp } from "../context/AppContext";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import SessionSection from "../components/championship/SessionSection";
import SessionLeaderboard from "../components/race/SessionLeaderboard";
import StartingGrid from "../components/race/StartingGrid";
import StandingsTabs from "../components/championship/StandingsTabs";
import {
  STANDARD_SESSION_TYPES,
  SessionStatus,
  SessionType,
  sessionTypeFullKey,
} from "@racehubos/shared";

const API_URL = import.meta.env.VITE_API_URL || "";

// Tailwind cannot build class names at runtime, so each type's colour is
// spelled out; the list of types themselves comes from @racehubos/shared
const TAB_STYLE = {
  [SessionType.PRACTICE]: {
    icon: FlaskConical,
    color: "data-active:!text-session-practice hover:!text-session-practice",
  },
  [SessionType.QUALIF]: {
    icon: Clock,
    color: "data-active:!text-session-qualif hover:!text-session-qualif",
  },
  [SessionType.RACE]: {
    icon: Flag,
    color: "data-active:!text-session-race hover:!text-session-race",
  },
};

const emptyStandings = () =>
  Object.fromEntries(STANDARD_SESSION_TYPES.map((type) => [type, []]));

/** The session's entries with their car, for the standings to show before anybody is ranked. */
const lineupOf = (session, cars) =>
  (session?.drivers ?? []).map((entry) => ({
    ...entry,
    car: entry.car ?? cars.find((car) => car.id === entry.carId),
  }));

export default function FreeSessionPage() {
  const { t } = useTranslation("freeSession");
  const levels = useFuelLevels();
  const fuel = levels[0];
  const { startRace: triggerCuStart } = useDevice();
  const {
    session,
    entries,
    maxLapsCompleted,
    findOrCreateFreeSession,
    createSession,
    loadSession,
    startSession,
    pauseSession,
    resumeSession,
    stopSession,
    resetSession,
    clearSession,
  } = useSession();

  const [trackMenuOpen, setTrackMenuOpen] = useState(false);
  const [tracks, setTracks] = useState([]);
  const [loading, setLoading] = useState(false);
  const {
    showStandings,
    toggleStandings,
    freeTrack: selectedTrackId,
    setFreeTrack: setSelectedTrackId,
    freeType: selectedType,
    setFreeType: setSelectedType,
  } = useApp();
  const [standings, setStandings] = useState(emptyStandings);
  const [practiceSortBy, setPracticeSortBy] = useState("laps");
  const [drivers, setDrivers] = useState([]);
  const [cars, setCars] = useState([]);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [tracksRes, driversRes, carsRes] = await Promise.all([
          fetch(`${API_URL}/api/tracks`),
          fetch(`${API_URL}/api/drivers`),
          fetch(`${API_URL}/api/cars?limit=1000`),
        ]);
        const [tracksData, driversData, carsData] = await Promise.all([
          tracksRes.json(),
          driversRes.json(),
          carsRes.json(),
        ]);
        if (tracksData.success && tracksData.data?.length > 0) {
          setTracks(tracksData.data);
          if (!selectedTrackId) setSelectedTrackId(tracksData.data[0].id);
        }
        if (driversData.success) setDrivers(driversData.data || []);
        if (carsData.success) setCars(carsData.data || []);
      } catch (error) {
        console.error("Error fetching data:", error);
      }
    };
    fetchData();
  }, []);

  useEffect(() => {
    if (selectedTrackId && selectedType) handleLoadSession();
  }, [selectedTrackId, selectedType]);

  const fetchStandings = useCallback(async () => {
    if (!selectedTrackId) {
      setStandings(emptyStandings());
      return;
    }
    try {
      const res = await fetch(
        `${API_URL}/api/records/track/${selectedTrackId}?championshipId=null`,
      );
      const data = await res.json();
      if (data.success) {
        setStandings({
          practice: (data.data.practice || []).map((lap) => ({
            ...lap,
            bestTime: lap.lapTime,
          })),
          qualif: (data.data.qualif || []).map((lap) => ({
            ...lap,
            bestTime: lap.lapTime,
          })),
          race: (data.data.race || []).map((lap) => ({
            ...lap,
            bestTime: lap.lapTime,
            totalLaps: lap.totalLaps || lap.laps || 0,
            totalTime: lap.totalTime || null,
          })),
        });
      }
    } catch (error) {
      console.error("Error fetching standings:", error);
    }
  }, [selectedTrackId]);

  useEffect(() => {
    fetchStandings();
  }, [selectedTrackId]);

  // Refetch standings when a session finishes (auto-finish by time/laps)
  useEffect(() => {
    const onFinished = () => fetchStandings();
    window.addEventListener("session:finished", onFinished);
    return () => window.removeEventListener("session:finished", onFinished);
  }, [fetchStandings]);

  const handleLoadSession = useCallback(async () => {
    if (!selectedTrackId || !selectedType) return;
    const previousDrivers = session?.drivers || [];
    setLoading(true);
    try {
      const foundSession = await findOrCreateFreeSession({
        trackId: selectedTrackId,
        type: selectedType,
      });
      if (!foundSession) return;

      // If newly created session has no drivers, copy from previous session
      if (
        (!foundSession.drivers || foundSession.drivers.length === 0) &&
        previousDrivers.length > 0
      ) {
        const driversConfig = previousDrivers.map((sd) => ({
          controller: sd.controller,
          driverId: sd.driverId,
          carId: sd.carId,
        }));
        await fetch(`${API_URL}/api/sessions/${foundSession.id}/drivers`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ drivers: driversConfig }),
        });
      }
      await loadSession(foundSession.id);
    } catch (error) {
      console.error("Error loading session:", error);
    } finally {
      setLoading(false);
    }
  }, [
    selectedTrackId,
    selectedType,
    session?.drivers,
    findOrCreateFreeSession,
    loadSession,
  ]);

  const handleNewSession = async () => {
    if (!selectedTrackId || !selectedType) return;
    setLoading(true);
    try {
      const result = await createSession({
        trackId: selectedTrackId,
        type: selectedType,
        name: t(`glossary:sessionTypeFull.${selectedType}`),
        status: SessionStatus.DRAFT,
        maxDuration: session?.maxDuration || null,
        maxLaps: session?.maxLaps || null,
        gracePeriod: session?.gracePeriod || 30000,
      });
      if (result.success && result.data?.id && session?.drivers?.length > 0) {
        const driversConfig = session.drivers.map((sd) => ({
          controller: sd.controller,
          driverId: sd.driverId,
          carId: sd.carId,
        }));
        await fetch(`${API_URL}/api/sessions/${result.data.id}/drivers`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ drivers: driversConfig }),
        });
        await loadSession(result.data.id);
      }
    } catch (error) {
      console.error("Error creating session:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleStart = async () => {
    if (!session?.id || (session.fuelMode === FuelMode.ON && !fuel.ready))
      return;
    await startSession(session.id);
  };
  const handlePause = async () => {
    if (session?.id) await pauseSession(session.id);
  };
  const handleResume = async () => {
    if (session?.id) await resumeSession(session.id);
  };
  const handleStop = async () => {
    if (!session?.id) return;
    await stopSession(session.id);
    await fetchStandings();
  };
  const handleSaveConfig = async (data) => {
    if (!session?.id) return;
    try {
      if (
        data.name !== undefined ||
        data.maxDuration !== undefined ||
        data.maxLaps !== undefined ||
        data.gracePeriod !== undefined
      ) {
        await fetch(`${API_URL}/api/sessions/${session.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: data.name,
            maxDuration: data.maxDuration,
            maxLaps: data.maxLaps,
            gracePeriod: data.gracePeriod,
          }),
        });
      }
      if (data.status !== undefined && data.status !== session.status) {
        await fetch(`${API_URL}/api/sessions/${session.id}/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: data.status }),
        });
      }
      if (Array.isArray(data.drivers)) {
        await saveDraftLineup(session, data.drivers);
      }
      if (Array.isArray(data.drivers) && !data.restoringCars) {
        // Sync to other free sessions on same track
        const otherTypes = STANDARD_SESSION_TYPES.filter(
          (type) => type !== selectedType,
        );
        for (const type of otherTypes) {
          const res = await fetch(
            `${API_URL}/api/sessions?trackId=${selectedTrackId}&type=${type}&championshipId=null`,
          );
          const result = await res.json();
          if (result.success && result.data?.length > 0) {
            const otherSession = [...result.data].sort(
              (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
            )[0];
            if (otherSession.status === SessionStatus.DRAFT) {
              await fetch(
                `${API_URL}/api/sessions/${otherSession.id}/drivers`,
                {
                  method: "PUT",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ drivers: data.drivers }),
                },
              );
            }
          }
        }
      }
      const loaded = await loadSession(session.id);
      if (data.drivers && !loaded.success) throw Error("Belegung konnte nicht geladen werden.");
    } catch (err) {
      if (data.drivers) throw err;
      console.error("Error saving session config:", err);
    }
  };

  const handleDeleteSession = async (sessionId) => {
    try {
      await fetch(`${API_URL}/api/sessions/${sessionId}`, { method: "DELETE" });
      clearSession();
      await handleLoadSession();
    } catch (err) {
      console.error("Error deleting session:", err);
    }
  };

  const handleResetSession = async (sessionId) => {
    const result = await resetSession(sessionId);
    if (result.success) await fetchStandings();
    return result;
  };

  const selectedTrack = tracks.find((track) => track.id === selectedTrackId);
  const isSessionActive =
    session &&
    ["active", "paused", "finishing"].includes(session.status) &&
    session.type === selectedType;

  return (
    <div className="h-full flex flex-col">
      {/* Top bar */}
      <div
        data-testid="free-session-toolbar"
        className="border-b px-4 py-2.5 flex flex-wrap gap-3 items-center justify-between"
      >
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <Select
            open={trackMenuOpen}
            onOpenChange={setTrackMenuOpen}
            value={selectedTrackId || ""}
            onValueChange={setSelectedTrackId}
          >
            <SelectTrigger
              data-testid="race-track-select"
              className="w-72 !h-auto min-h-16"
              title={selectedTrack?.name}
            >
              <SelectValue placeholder={t("topBar.selectTrackPlaceholder")}>
                {selectedTrack && (
                  <span className="flex items-center gap-2 min-w-0">
                    <TrackThumbnail track={selectedTrack} />
                    <span className="min-w-0 text-left">
                      <span className="block truncate">
                        {selectedTrack.name}
                      </span>
                      <TrackLaneLengths track={selectedTrack} />
                    </span>
                  </span>
                )}
              </SelectValue>
            </SelectTrigger>
            <SelectContent className="min-w-72">
              {tracks.map((track) => (
                <SelectItem
                  key={track.id}
                  value={track.id}
                  textValue={track.name}
                >
                  <span className="flex items-center gap-3 py-1">
                    {trackMenuOpen && <TrackThumbnail track={track} />}
                    <span>
                      <span className="block">{track.name}</span>
                      {trackMenuOpen && <TrackLaneLengths track={track} />}
                    </span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Tabs value={selectedType} onValueChange={setSelectedType}>
            <TabsList className="h-auto flex-wrap">
              {STANDARD_SESSION_TYPES.map((type) => {
                const { icon: Icon, color } = TAB_STYLE[type];
                return (
                  <TabsTrigger key={type} value={type} className={color}>
                    <Icon className="size-3.5" />
                    {t(sessionTypeFullKey(type))}
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </Tabs>
        </div>

        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={handleNewSession}
            disabled={!selectedTrackId || isSessionActive || loading}
          >
            <Plus className="size-4" />
            {t("topBar.newSession")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={toggleStandings}
            title={
              showStandings
                ? t("topBar.hideStandings")
                : t("topBar.showStandings")
            }
            className={showStandings ? "bg-primary/10 text-primary" : ""}
          >
            {showStandings ? (
              <PanelRightClose className="size-4" />
            ) : (
              <PanelRightOpen className="size-4" />
            )}
          </Button>
        </div>
      </div>

      {/* Main content */}
      <div className="@container flex-1 overflow-auto p-4">
        <div
          className={`grid grid-cols-1 ${showStandings ? "@4xl:grid-cols-3" : ""} gap-4`}
        >
          {/* Left: Session + Leaderboard */}
          <div
            className={`${showStandings ? "@4xl:col-span-2" : ""} space-y-4`}
          >
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <div className="animate-spin rounded-full size-10 border-b-2 border-primary" />
              </div>
            ) : (
              <>
                {session?.fuelMode === FuelMode.ON &&
                  !fuel.ready &&
                  session.status !== SessionStatus.FINISHED && (
                    <FuelStartHint fuel={fuel} />
                  )}
                <SessionSection
                  controlsAtTop
                  session={session}
                  sessions={[]}
                  drivers={drivers}
                  cars={cars}
                  onStart={handleStart}
                  startBlocked={
                    session?.fuelMode === FuelMode.ON && !fuel.ready
                  }
                  onPause={handlePause}
                  onResume={handleResume}
                  onStop={handleStop}
                  onTriggerCuStart={triggerCuStart}
                  onSaveConfig={handleSaveConfig}
                  onDelete={handleDeleteSession}
                  onReset={handleResetSession}
                />

                <DriverFuelContext.Provider
                  value={
                    session?.status === SessionStatus.FINISHED ? null : levels
                  }
                >
                  {session &&
                    (maxLapsCompleted === 0 &&
                    session.status !== SessionStatus.FINISHED ? (
                      <StartingGrid entries={entries} />
                    ) : (
                      <SessionLeaderboard
                        track={session.track || selectedTrack}
                        entries={entries}
                        expanded={!showStandings}
                        sortBy={
                          session.type === SessionType.PRACTICE
                            ? practiceSortBy
                            : session.type === SessionType.QUALIF
                              ? "bestLap"
                              : "race"
                        }
                        onSortChange={
                          session.type === SessionType.PRACTICE
                            ? setPracticeSortBy
                            : undefined
                        }
                        sessionType={session.type}
                        sessionStatus={session.status}
                      />
                    ))}
                </DriverFuelContext.Provider>
                <LapAnalysis entries={entries} sessionType={session?.type} />
              </>
            )}
          </div>

          {/* Right: Standings */}
          {showStandings && (
            <div>
              <h2 className="text-sm font-semibold mb-3">
                {t("standings.title")}
              </h2>
              <StandingsTabs
                standings={standings}
                drivers={drivers}
                activeTab={selectedType}
                onTabChange={setSelectedType}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
