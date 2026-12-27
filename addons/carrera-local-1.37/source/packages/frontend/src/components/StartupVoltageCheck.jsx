import { useEffect, useState } from "react";
import { Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDevice } from "@/context/DeviceContext";
import {
  systems,
  selectScale,
  useDigitalScale,
  useApprovedScale,
  VoltageSession,
} from "../lib/digitalScale";
import { useVoltageCheck } from "./DigitalScale";

// Keep the device connection alive while the controls and draft editor wait.
export default function StartupVoltageCheck({ children }) {
  const { serverId } = useDevice();
  const selected = useDigitalScale();
  const [lastServer, setLastServer] = useState(null);
  const session = serverId || lastServer;
  const approved = useApprovedScale(session);
  useEffect(() => {
    if (serverId) setLastServer(serverId);
  }, [serverId]);

  // A reload starts with an empty device snapshot. Do not flash a dialog
  // or unmount active controls during a temporary CU disconnect.
  if (!session)
    return (
      <main className="grid min-h-dvh place-items-center" role="status">
        RaceHubOS …
      </main>
    );
  if (approved && (!selected || selected === approved))
    return (
      <VoltageSession.Provider value={session}>
        {children}
      </VoltageSession.Provider>
    );
  return (
    <VoltageSelection
      key={session + selected}
      selected={selected}
      onConfirm={(scale) => selectScale(scale, session)}
    />
  );
}

function VoltageSelection({ selected, onConfirm }) {
  const { check, voltageLabel } = useVoltageCheck();
  const [choice, setChoice] = useState(selected);
  const system = systems.find(({ scale }) => scale === choice);
  const voltage = system && voltageLabel(system.volts);
  return (
    <main className="grid min-h-dvh place-items-center bg-muted/50 p-4">
      <section
        data-testid="startup-voltage"
        role="alertdialog"
        aria-labelledby="startup-title"
        aria-describedby="startup-question startup-hint"
        className="w-full max-w-md space-y-5 rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-6"
      >
        <div className="flex items-center gap-3">
          <img src="/logo.png" alt="" className="size-12 object-contain" />
          <div>
            <p className="text-sm font-medium text-muted-foreground">
              RaceHubOS
            </p>
            <h1 id="startup-title" className="text-xl font-semibold">
              {check.title}
            </h1>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {systems.map(({ scale, name, volts }) => (
            <button
              type="button"
              key={scale}
              data-testid={"startup-" + name}
              aria-pressed={choice === scale}
              onClick={() => setChoice(scale)}
              className="rounded-lg border p-3 text-sm font-medium hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary aria-pressed:ring-1 aria-pressed:ring-primary"
            >
              DIGITAL {name}
              <strong className="block text-2xl tabular-nums">
                {voltageLabel(volts)}
              </strong>
            </button>
          ))}
        </div>
        <div className="space-y-2">
          <p
            id="startup-question"
            aria-live="polite"
            className="text-lg font-semibold leading-snug"
          >
            {system ? check.question(voltage) : check.choose}
          </p>
          <p id="startup-hint" className="text-sm text-muted-foreground">
            {check.hint}
          </p>
        </div>
        <Button
          className="w-full"
          size="lg"
          type="button"
          disabled={!system}
          onClick={() => onConfirm(system.scale)}
        >
          <Zap aria-hidden="true" />
          {system ? check.confirm(voltage) : check.confirmLabel}
        </Button>
      </section>
    </main>
  );
}
