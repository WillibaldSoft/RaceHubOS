import { cuStartState } from "@racehubos/shared";
import { formatDecimal } from "@addon/source/packages/frontend/src/lib/formatDecimal.js";
import { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useDevice, SIMULATOR_ADDRESS } from "../context/DeviceContext";
import { Server, Zap, Wifi, WifiOff, Trash2 } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

const API_URL = import.meta.env.VITE_API_URL || "";

const LOG_TYPES = ["info", "warn", "error", "debug"];

const LOG_COLORS = {
  error: "text-red-400",
  warn: "text-yellow-400",
  info: "text-blue-400",
  debug: "text-muted-foreground",
};

function cuStateLabel(t, start) {
  if (start === 0) return t("cuState.racing");
  if (start >= 1 && start <= 6)
    return t("cuState.lights", { n: cuStartState(start).count });
  if (start === 7) return t("cuState.go");
  if (start === 8 || start === 9) return t("cuState.stopped");
  return t("footer.unknown");
}

export default function BackendStatusPopup({ isOpen, onClose }) {
  const { t, i18n } = useTranslation("layout");
  const [backendStatus, setBackendStatus] = useState(null);
  const {
    deviceAddress,
    deviceType,
    connectionState,
    socketConnected,
    subscribeDeviceEvents,
  } = useDevice();
  const simulator =
    deviceType === "simulator" || deviceAddress === SIMULATOR_ADDRESS;
  const usb = deviceAddress?.startsWith("usb:");
  const deviceLabel = simulator
    ? t("glossary:simulator")
    : usb
      ? `${t("footer.cu")}-USB · ${deviceAddress.slice(4)}`
      : deviceAddress
        ? t("statusPopup.cuBluetooth")
        : t("glossary:system.controlUnit");
  const cuOnline = connectionState !== "cuDisconnected";
  const lastSocket = useRef(null);
  const lastDevice = useRef(null);
  const [simulatorStatus, setSimulatorStatus] = useState(null);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("all");
  const logsEndRef = useRef(null);
  const logsContainerRef = useRef(null);
  const [autoScroll, setAutoScroll] = useState(true);

  useEffect(() => {
    if (!isOpen) return;

    const controller = new AbortController();
    const read = async (path) => {
      const res = await fetch(API_URL + path, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    };
    const fetchStatus = async () => {
      setLoading(true);
      try {
        const [health, sim] = await Promise.all([
          read("/health"),
          simulator ? read("/api/simulator") : null,
        ]);
        if (controller.signal.aborted) return;
        setBackendStatus(health);
        setSimulatorStatus(sim);
        addLog("info", t("statusPopup.logs.backendStatus", health));
        if (sim) {
          addLog(
            "info",
            t("statusPopup.logs.simulatorMode", {
              state: sim.running
                ? t("glossary:status.running")
                : t("glossary:status.stopped"),
            }),
          );
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        addLog(
          "error",
          t("statusPopup.logs.backendError", { message: error.message }),
        );
        setBackendStatus(null);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void fetchStatus();
    return () => controller.abort();
  }, [isOpen, simulator, socketConnected, t]);

  useEffect(() => {
    if (!isOpen || lastSocket.current === socketConnected) return;
    lastSocket.current = socketConnected;
    const message = t(
      socketConnected
        ? "statusPopup.logs.wsConnected"
        : "statusPopup.logs.wsDisconnected",
    );
    addLog(socketConnected ? "info" : "warn", `${message} (Browser ↔ Server)`);
  }, [isOpen, socketConnected, t]);

  useEffect(() => {
    // Socket loss alone says nothing about the server's physical CU connection.
    if (!isOpen || !socketConnected) return;
    const current = simulator
      ? "simulator"
      : cuOnline
        ? deviceAddress || "cu"
        : "offline";
    if (lastDevice.current === current) return;
    const previous = lastDevice.current;
    lastDevice.current = current;
    if (simulator) return;
    if (cuOnline)
      addLog("info", `${t("statusPopup.logs.cuConnected")} · ${deviceLabel}`);
    else
      addLog(
        "warn",
        t(
          previous
            ? "statusPopup.logs.cuDisconnected"
            : "statusPopup.logs.cuNotConnected",
        ),
      );
  }, [
    isOpen,
    socketConnected,
    simulator,
    cuOnline,
    deviceAddress,
    deviceLabel,
    t,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    return subscribeDeviceEvents({
      "cu:status": (status) => {
        if (status.start == null) return;
        addLog(
          "debug",
          t("statusPopup.logs.cuStatus", {
            state: cuStateLabel(t, status.start),
            mode: status.mode,
          }),
        );
      },
      "cu:timer": (data) =>
        addLog(
          "debug",
          t("statusPopup.logs.timer", {
            kind: data.isFinishLine
              ? t("statusPopup.logs.timerFinish")
              : t("statusPopup.logs.timerSector", { sector: data.sector }),
            controller: data.controller,
            lapTime: data.lapTime,
          }),
        ),
      "lap:completed": (lap) =>
        addLog(
          "info",
          t("statusPopup.logs.lap", {
            label: lap.driver?.name || `Ctrl ${lap.controller}`,
            time: formatDecimal(lap.lapTime / 1000),
          }),
        ),
      "session:started": ({ sessionId }) =>
        addLog(
          "info",
          t("statusPopup.logs.sessionStarted", {
            id: sessionId.substring(0, 8),
          }),
        ),
      "session:stopped": ({ sessionId }) =>
        addLog(
          "info",
          t("statusPopup.logs.sessionStopped", {
            id: sessionId.substring(0, 8),
          }),
        ),
    });
  }, [isOpen, subscribeDeviceEvents, t]);

  const handleScroll = () => {
    if (!logsContainerRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = logsContainerRef.current;
    setAutoScroll(scrollHeight - scrollTop - clientHeight < 50);
  };

  useEffect(() => {
    if (autoScroll) logsEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs, autoScroll]);

  const addLog = (level, message) => {
    const timestamp = new Date().toLocaleTimeString(i18n.language, {
      hour12: false,
    });
    setLogs((prev) => [...prev, { timestamp, level, message }]);
  };

  const filteredLogs =
    filter === "all" ? logs : logs.filter((l) => l.level === filter);

  const statusItems = [
    {
      label: t("statusPopup.status.backend"),
      icon: Server,
      ok: !!backendStatus,
      detail: backendStatus
        ? `v${backendStatus.version}`
        : t("glossary:status.disconnected"),
    },
    {
      label: simulator
        ? t("glossary:simulator")
        : t("glossary:system.controlUnit"),
      icon: Zap,
      ok: !socketConnected
        ? null
        : simulator
          ? simulatorStatus?.running
          : cuOnline,
      detail: !socketConnected
        ? t("footer.unknown")
        : simulator
          ? t(
              simulatorStatus?.running
                ? "glossary:status.running"
                : "glossary:status.stopped",
            )
          : t(
              cuOnline
                ? "glossary:status.connected"
                : "glossary:status.disconnected",
            ),
    },
    {
      label: t("glossary:system.websocket"),
      icon: socketConnected ? Wifi : WifiOff,
      ok: socketConnected,
      detail: socketConnected
        ? t("glossary:status.connected")
        : t("glossary:status.disconnected"),
    },
  ];

  return (
    <Sheet open={isOpen} onOpenChange={onClose}>
      <SheetContent
        side="right"
        className="data-[side=right]:sm:max-w-3xl flex flex-col p-0"
      >
        <SheetHeader className="px-4 pt-4 pb-2">
          <SheetTitle className="flex items-center gap-2">
            <Server className="size-4 text-blue-500" />
            {t("statusPopup.title")}
          </SheetTitle>
          <SheetDescription>
            {backendStatus ? `v${backendStatus.version}` : "..."} ·{" "}
            {deviceLabel}
          </SheetDescription>
        </SheetHeader>

        {/* Status Cards */}
        <div className="grid grid-cols-3 gap-2 px-4">
          {statusItems.map((s) => (
            <div
              key={s.label}
              className="rounded-lg border border-border p-2.5"
            >
              <div className="flex items-center gap-1.5 mb-1">
                <div
                  className={`size-1.5 rounded-full ${s.ok == null ? "bg-muted-foreground" : s.ok ? "bg-green-500" : "bg-red-500"}`}
                />
                <span className="text-xs font-medium truncate">{s.label}</span>
              </div>
              <p className="text-[10px] text-muted-foreground">{s.detail}</p>
            </div>
          ))}
        </div>

        {/* Log toolbar */}
        <div className="flex items-center justify-between px-4 py-2 border-y border-border">
          <span className="text-xs text-muted-foreground">
            {t("statusPopup.logsCount", { count: filteredLogs.length })}
          </span>
          <div className="flex items-center gap-1.5">
            {["all", ...LOG_TYPES].map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`px-1.5 py-0.5 text-[10px] rounded transition-colors ${filter === f ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
              >
                {f === "all" ? t("statusPopup.filterAll") : f}
              </button>
            ))}
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => {
                setLogs([]);
                addLog("info", t("statusPopup.logsCleared"));
              }}
              title={t("common:clear")}
            >
              <Trash2 className="size-3" />
            </Button>
          </div>
        </div>

        {/* Logs */}
        <div
          ref={logsContainerRef}
          onScroll={handleScroll}
          className="flex-1 overflow-auto px-4 py-2 font-mono text-[11px] bg-muted/30"
        >
          {loading ? (
            <p className="text-muted-foreground text-center py-8">
              {t("statusPopup.loading")}
            </p>
          ) : filteredLogs.length === 0 ? (
            <p className="text-muted-foreground text-center py-8">
              {t("statusPopup.noLogs")}
            </p>
          ) : (
            filteredLogs.map((log, i) => (
              <div key={i} className="flex gap-2 py-0.5">
                <span className="text-muted-foreground/60 shrink-0">
                  {log.timestamp}
                </span>
                <span
                  className={`shrink-0 uppercase w-10 ${LOG_COLORS[log.level]}`}
                >
                  [{log.level}]
                </span>
                <span>{log.message}</span>
              </div>
            ))
          )}
          <div ref={logsEndRef} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
