import { LiveDriverFuel } from "@addon/source/packages/frontend/src/components/race/FuelPanel.jsx";
import {
  RUNNING_SESSION_STATUSES,
  SessionStatus,
  SessionType,
} from "@racehubos/shared";
import LapAnalysis from "@/components/lapAnalysis/LapAnalysis";
import { leaderboardSortBy } from "@/lib/leaderboardEntries";
import SessionLeaderboard from "./SessionLeaderboard";
import StartingGrid from "./StartingGrid";

/**
 * A session's starting grid before its first lap; its leaderboard after, then the analysis of its laps.
 * Practice is sorted as the page chose (`practiceSortBy`, changed through `onPracticeSortChange`),
 * qualifying by best lap, a race in race order.
 */
export default function SessionBoard({
  session,
  entries,
  maxLaps,
  expanded,
  practiceSortBy,
  onPracticeSortChange,
}) {
  if (!session) return null;

  const showFuel = RUNNING_SESSION_STATUSES.includes(session.status);
  if (maxLaps === 0 && session.status !== SessionStatus.FINISHED) {
    const grid = <StartingGrid entries={entries} />;
    return showFuel ? <LiveDriverFuel>{grid}</LiveDriverFuel> : grid;
  }

  const board = (
    <SessionLeaderboard
      track={session.track}
      entries={entries}
      expanded={expanded}
      sortBy={leaderboardSortBy(session.type, practiceSortBy)}
      onSortChange={
        session.type === SessionType.PRACTICE ? onPracticeSortChange : undefined
      }
      sessionType={session.type}
      sessionStatus={session.status}
    />
  );
  return (
    <>
      {showFuel ? <LiveDriverFuel>{board}</LiveDriverFuel> : board}
      <LapAnalysis entries={entries} sessionType={session.type} />
    </>
  );
}
