import { useControllerCars } from "@addon/source/packages/frontend/src/hooks/useControllerCars.js";
import { useCarChoices } from "@addon/source/packages/frontend/src/lib/digitalScale.js";
import { useScaleLabels } from "@addon/source/packages/frontend/src/components/DigitalScale.jsx";
import {TemplateChoice} from "@addon/source/packages/frontend/src/components/DeskControls.jsx";
import { RaceOverview } from "@addon/source/packages/frontend/src/components/RaceOverview.jsx";
import { EventBoard } from "@addon/source/packages/frontend/src/components/RaceEvents.jsx";
import PhoneLinks from "@addon/source/packages/frontend/src/components/PhoneLinks.jsx";
import {DriverBar} from "@addon/source/packages/frontend/src/components/VirtualDrivers.jsx";
import { useRef, useState } from "react";
import {
  tx,
  useExtensions,
} from "@addon/source/packages/frontend/src/i18n/extensions.js";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Flag, UserMinus } from "lucide-react";
import {
  isSessionUnderway,
  SessionStatus,
  SessionType,
} from "@racehubos/shared";
import Podium from "@/components/race/Podium";
import { StartLights } from "@/components/ui";
import { ConfirmModal } from "../ui/Modal";
import { useDevice } from "@/context/DeviceContext";
import { useSession } from "@/context/SessionContext";
import SessionHeader from "./session/SessionHeader";
import ControllersTable from "./session/ControllersTable";
import SessionLimits from "./session/SessionLimits";
import AutoDrivers from "./session/AutoDrivers";
import SessionProgress from "./session/SessionProgress";
import SessionActions from "./session/SessionActions";
import {
  controllerConfigsOf,
  entriesPayload,
  incompleteControllersOf,
} from "./session/controllerConfigs";
import {
  lapsProgressOf,
  sessionLabelOf,
  timeProgressOf,
  timelineSegments,
} from "./session/progress";

/** The free practice of the championship to copy the controllers from, when it has any set. */
function practiceOf(session, sessions) {
  if (session.type === SessionType.PRACTICE || !session.championshipId)
    return null;
  return (
    sessions.find(
      (s) => s.type === SessionType.PRACTICE && s.drivers?.length > 0,
    ) ?? null
  );
}

/**
 * What resetting `session` erases, said before it is done. In an automatic championship the races
 * come from the qualifying ranking: a qualif takes along the races that ran from it.
 */
function resetWarning(session, sessions, autoMode, t) {
  const label = sessionLabelOf(session, sessions, t);
  const races =
    autoMode && session.type === SessionType.QUALIF
      ? sessions.filter(
          (s) => s.type === SessionType.RACE && isSessionUnderway(s.status),
        )
      : [];
  if (races.length) {
    const names = races
      .map((race) => sessionLabelOf(race, sessions, t))
      .join(", ");
    return {
      title: t("sessionSection.resetTitle", { session: label }),
      message: t("sessionSection.resetCascade", {
        session: label,
        races: names,
        count: races.length,
      }),
      action: t("sessionSection.resetWith", { sessions: `${label}, ${names}` }),
    };
  }
  const key =
    session.type === SessionType.PRACTICE
      ? "sessionSection.resetPractice"
      : "sessionSection.resetOne";
  return {
    title: t("sessionSection.resetTitle", { session: label }),
    message: t(key, { session: label }),
    action: t("common:reset"),
  };
}

/** What the CU and the session allow now, from the session's status and the CU's start lights. */
function stateOf(session, cuStart, socketConnected) {
  const isActive = session.status === SessionStatus.ACTIVE;
  const isPaused = session.status === SessionStatus.PAUSED;
  const isLights = isActive && cuStart >= 1 && cuStart <= 5;
  const isRacing = isActive && cuStart === 0;
  const isCuStopped = isActive && cuStart >= 8;
  return {
    isActive,
    isPaused,
    isLights,
    isRacing,
    isCuStopped,
    isFinishing: session.status === SessionStatus.FINISHING,
    isFinished: session.status === SessionStatus.FINISHED,
    canStart: session.status === SessionStatus.DRAFT,
    canPause: isRacing && socketConnected,
    canResumeFromPause: isPaused && socketConnected,
    canResumeCu: isCuStopped && socketConnected,
    canStop: (isRacing || isPaused) && socketConnected,
  };
}

export default function SessionSection({
  session,
  sessions = [],
  drivers = [],
  cars = [],
  onStart,
  startBlocked = false,
  controlsAtTop = false,
  onPause,
  onResume,
  onStop,
  onTriggerCuStart,
  onSaveConfig,
  onReset,
  maxLapTime,
  onMaxLapTimeChange,
  autoMode = false,
}) {
  const { t } = useTranslation("championships");
  const { cuStatus, socketConnected, connected: deviceConnected } = useDevice();
  const live = useSession();
  const choices = useCarChoices(cars);
  const assignment = useControllerCars(session, cars, onSaveConfig);
  const [, , , outsideMessage] = useScaleLabels();
  useExtensions();
  const resetPending = useRef(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState("");
  const [confirmingReset, setConfirmingReset] = useState(false);
  const sectionRef = useRef(null);

  if (!session) {
    return (
      <div className="bg-card rounded-xl border border-border p-8 text-center text-muted-foreground">
        <Flag className="w-12 h-12 mx-auto mb-3 opacity-30" />
        {t("sessionSection.selectSession")}
      </div>
    );
  }

  const state = stateOf(session, cuStatus?.start, socketConnected);
  const canEdit = state.canStart;
  const configs = controllerConfigsOf(session.drivers);
  const outside = Object.entries(configs)
    .filter(([, row]) => row.carId && cars.some(c => c.id === row.carId) && !choices.some(c => c.id === row.carId))
    .map(([ctrl]) => Number(ctrl) + 1);
  const incomplete = incompleteControllersOf(configs, session.type);
  const practice = practiceOf(session, sessions);
  const entries = (session.drivers ?? []).map((sd) => ({
    ...sd,
    driver: drivers.find((d) => d.id === sd.driverId),
    car: cars.find((c) => c.id === sd.carId),
  }));

  const leaderLaps =
    state.isFinished && entries.length > 0
      ? Math.max(...entries.map((d) => d.totalLaps || 0))
      : live.maxLapsCompleted;
  const time = timeProgressOf(session, live.elapsed, live.totalPauseDuration);
  const laps = lapsProgressOf(session, leaderLaps);
  const graceRemaining = state.isFinishing ? live.gracePeriodRemaining : null;
  const hasProgress =
    !state.isFinished && (time || laps || graceRemaining !== null);

  async function saveEntries(payload, failure) {
    try {
      await assignment.save(payload);
    } catch (err) {
      console.error(failure, err);
    }
  }

  const changeController = (controller, field, value) => {
    const row = { ...configs[controller], [field]: value || null };
    if (field === "driverId" && value) {
      const preferred = drivers.find(d => d.id === value)?.preferredCarId;
      const previous = drivers.find(d => d.id === configs[controller].driverId)?.preferredCarId;
      if (!row.carId || row.carId === previous) {
        const free = preferred && choices.some(c => c.id === preferred) &&
          !Object.entries(configs).some(([key, c]) => Number(key) !== controller && c.carId === preferred);
        row.carId = free ? preferred : null;
      }
    }
    return saveEntries(
      entriesPayload({
        ...configs,
        [controller]: row,
      }),
      "Failed to save controller config:",
    );
  };
  const copyPractice = () =>
    saveEntries(
      entriesPayload(controllerConfigsOf(practice.drivers.map((row) =>
        choices === cars || choices.some(c => c.id === row.carId) ? row : { ...row, carId: null },
      ))),
      "Failed to copy from practice:",
    );
  const reset = onReset
    ? async () => {
        if (resetPending.current) return;
        resetPending.current = true;
        setResetting(true);
        setResetError("");
        try {
          const result = await onReset(session.id);
          if (result?.success === false)
            setResetError(
              tx(
                "Zurücksetzen fehlgeschlagen. CU-Verbindung prüfen und erneut versuchen.",
              ),
            );
        } catch {
          setResetError(
            tx(
              "Zurücksetzen fehlgeschlagen. CU-Verbindung prüfen und erneut versuchen.",
            ),
          );
        } finally {
          resetPending.current = false;
          setResetting(false);
        }
      }
    : undefined;
  const warning = confirmingReset
    ? resetWarning(session, sessions, autoMode, t)
    : null;
  const withdrawn = (session.withdrawals ?? [])
    .map((w) => w.driver?.name)
    .filter(Boolean);

  const actions = (
    <SessionActions
      state={state}
      cuStart={cuStatus?.start}
      pauseDuration={live.pauseDuration}
      startBlocked={startBlocked || assignment.busy || !!assignment.error}
      onIncomplete={() =>
        sectionRef.current?.querySelector('[aria-invalid="true"]')?.focus()
      }
      deviceConnected={deviceConnected}
      hasIncompleteConfig={incomplete.length > 0}
      onStart={onStart}
      onTriggerCuStart={onTriggerCuStart}
      onPause={onPause}
      onResume={onResume}
      onStop={onStop}
      onReset={reset && (() => setConfirmingReset(true))}
      resetting={resetting}
    />
  );

  return (
    <div
      ref={sectionRef}
      data-testid="session-section"
      className="bg-card rounded-xl border border-border overflow-hidden"
    >
      <SessionHeader
        session={session}
        label={sessionLabelOf(session, sessions, t)}
        canEdit={canEdit}
        onSaveConfig={onSaveConfig}
      />

      {(state.isActive || state.isPaused || state.isFinishing) && (
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
          <DriverBar session={session.id} />
          <PhoneLinks key={session.id} session={session.id} />
          <EventBoard session={session.id} entries={entries}/>
        </div>
      )}
      {controlsAtTop && actions}

      {canEdit && (
        <div className="p-4 border-b border-border space-y-3">
          {session.type !== SessionType.BALANCING && <TemplateChoice key={session.id} session={session.id}/>}
          {session.type !== SessionType.BALANCING && <RaceOverview phase={session.type} connected={deviceConnected && socketConnected} configs={configs} automatic={autoMode} />}
          {assignment.error ? (
            <div role="alert" className="rounded-md border border-amber-500 p-2 text-sm">
              Reglerbelegung konnte nicht übernommen werden. {assignment.error}{" "}
              <button type="button" className="underline" onClick={assignment.retry}>Erneut versuchen</button>
            </div>
          ) : assignment.scale && session.trackId && (
            <p role="status" data-testid="controller-preset" className="text-xs text-muted-foreground">
              {assignment.busy ? "Reglerbelegung wird aktualisiert …" :
                `Reglerbelegung · DIGITAL ${assignment.scale === "1:32" ? "132" : "124"} · ${Object.values(configs).filter(c => c.carId).length} von 6 Fahrzeugen zugeordnet`}
            </p>
          )}
          {!assignment.busy && outside.length > 0 && (
            <p role="status" className="rounded-md border border-amber-500 p-2 text-sm" data-testid="scale-mismatch">
              {t("sessionSection.table.ctrl")} {outside.join(", ")} · {outsideMessage}
            </p>
          )}
          <fieldset className="min-w-0" disabled={assignment.busy || !!assignment.error} aria-busy={assignment.busy}>
          <ControllersTable
            session={session}
            configs={configs}
            drivers={drivers}
            cars={choices}
            incomplete={incomplete}
            onChange={changeController}
            onCopyPractice={practice ? copyPractice : undefined}
          />
          </fieldset>
          {/* A free practice has limits only in a championship */}
          {(session.type !== SessionType.PRACTICE ||
            session.championshipId) && (
            <SessionLimits
              session={session}
              maxLapTime={maxLapTime}
              onSaveConfig={onSaveConfig}
              onMaxLapTimeChange={onMaxLapTimeChange}
            />
          )}
        </div>
      )}

      {autoMode && session.type !== SessionType.PRACTICE && (
        <AutoDrivers session={session} entries={entries} canEdit={canEdit} />
      )}

      {hasProgress && (
        <SessionProgress
          time={time}
          laps={laps}
          segments={timelineSegments({
            startedAt: live.startedAt,
            pauses: live.pauses,
            finishedAt: session.finishedAt,
            now: Date.now(),
          })}
          isActive={state.isActive}
          isPaused={state.isPaused}
          gracePeriodRemaining={graceRemaining}
          gracePeriodMs={live.finishingSession?.gracePeriodMs}
        />
      )}

      {state.isFinished &&
        session.type !== SessionType.BALANCING &&
        entries.length > 0 && (
          <div className="border-b border-border">
            <Podium
              drivers={entries}
              sessionType={session.type}
              stats={{
                duration: time?.current,
                maxDuration: session.maxDuration,
                maxLaps: session.maxLaps,
                gracePeriod: session.gracePeriod,
                gracePeriodUsed: !!session.finishingAt,
              }}
            />
          </div>
        )}

      {withdrawn.length > 0 && (
        <div
          data-testid="session-withdrawn"
          className="px-4 py-2 border-b border-border flex items-center gap-2 text-sm text-muted-foreground"
        >
          <UserMinus className="size-4 text-destructive" />
          {t("sessionSection.withdrawn", { names: withdrawn.join(", ") })}
        </div>
      )}

      {!socketConnected && state.isActive && (
        <div className="px-4 py-3 bg-red-500/10 border-t border-red-500/30 flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 text-red-500" />
          <span className="text-red-500 font-medium text-sm">
            {t("sessionSection.connectionLost")}
          </span>
        </div>
      )}

      {!controlsAtTop && actions}
      {resetError && (
        <div role="alert" className="px-4 py-3 text-destructive">
          {resetError}
        </div>
      )}

      {state.isActive && <StartLights onCancel={reset} />}

      <ConfirmModal
        open={!!warning}
        onClose={() => setConfirmingReset(false)}
        onConfirm={() => {
          setConfirmingReset(false);
          reset();
        }}
        title={warning?.title}
        message={warning?.message}
        confirmLabel={warning?.action}
      />
    </div>
  );
}
