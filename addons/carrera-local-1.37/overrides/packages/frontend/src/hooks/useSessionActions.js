import { saveDraftLineup } from "@addon/source/packages/frontend/src/hooks/useControllerCars.js";
import { useSession } from "@/context/SessionContext";
import { saveSessionConfig } from "@/lib/sessionApi";

/**
 * What the session panel of a championship can do to its sessions, each reloading the sessions (and the
 * standings when results change) once done. `detail` is what `useChampionshipDetail` returns.
 */
export function useSessionActions({
  selectedSession,
  reloadSessions,
  reloadStandings,
}) {
  const {
    loadSession,
    startSession,
    pauseSession,
    resumeSession,
    stopSession,
    resetSession,
  } = useSession();

  // A session context action on the selected session
  const control = (action, { standings = false } = {}) =>
    async function () {
      if (!selectedSession) return;
      const r = await action(selectedSession.id);
      if (!r.success) return r;
      reloadSessions();
      if (standings) reloadStandings();
    };

  async function saveConfig(changes) {
    if (!selectedSession) return;
    try {
      if (Array.isArray(changes.drivers))
        await saveDraftLineup(selectedSession, changes.drivers);
      else
        await saveSessionConfig(selectedSession, changes);
      await reloadSessions();
      const result = await loadSession(selectedSession.id);
      if (changes.drivers && !result.success) throw Error("Belegung konnte nicht geladen werden.");
    } catch (err) {
      if (changes.drivers) throw err;
      console.error("Failed to save the session:", err);
    }
  }

  async function reset(sessionId) {
    const r = await resetSession(sessionId);
    if (!r.success) return r;
    reloadSessions();
    reloadStandings();
    return r;
  }

  return {
    start: control(startSession),
    pause: control(pauseSession),
    resume: control(resumeSession),
    stop: control(stopSession, { standings: true }),
    saveConfig,
    reset,
  };
}
