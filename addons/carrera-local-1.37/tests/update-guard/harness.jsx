import { EventBoard } from "../../../addons/carrera-local/source/packages/frontend/src/components/RaceEvents.jsx";
import { DriverControl, DriverBar } from "../../../addons/carrera-local/source/packages/frontend/src/components/VirtualDrivers.jsx";
import DriverFuel from "../../../addons/carrera-local/source/packages/frontend/src/components/race/FuelPanel.jsx";
import PhoneLinks from "../../../addons/carrera-local/source/packages/frontend/src/components/PhoneLinks.jsx";
import { AppProvider } from "./context/AppContext";
import LapAnalysis from "./components/lapAnalysis/LapAnalysis";
import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import i18n from "./i18n";
import DeviceContext from "./context/DeviceContext";
import SessionContext from "./context/SessionContext";
import SessionSection from "./components/championship/SessionSection";
import DriverCard from "./components/driver/DriverCard";
import { driverColumns } from "./components/driver/driverColumns";
import { usePagedList } from "./hooks/usePagedList";
import "./index.css";
await i18n.changeLanguage("de");
const driver = {
  id: "d",
  name: "Testfahrer", preferredCarId: "c",
  color: "#222222",
  bestLap: 9123,
  img: "/broken-driver.png",
};
const car = {
  id: "c",
  brand: "Carrera",
  model: "Carrera Testauto",
  img: "/broken-car.png",
};
window.calls = { start: 0, reset: 0 };
function ListTest() {
  const [query, setQuery] = useState("initial");
  const list = usePagedList("/regression-data", { query });
  window.setQuery = setQuery;
  window.loadMore = list.listProps.onLoadMore;
  return (
    <pre data-testid="list-result">
      {JSON.stringify({
        ids: list.items.map((x) => x.id),
        metadata: list.metadata,
        loadingMore: list.listProps.loadingMore,
      })}
    </pre>
  );
}
function Harness() {
  const [mode, setMode] = useState("blocked");
  window.renderCase = setMode;
  if(mode==="service"||mode==="working"){
    const car={id:0,tyres:"Trockenreifen",limit:7,base:10,task:"wet",working:mode==="working",remaining:4,rainLeft:39,options:[{key:"wet",label:"Regenreifen",seconds:6}]};
    return <DeviceContext.Provider value={{raceEvents:{cars:[car],session:"event",rain:true}}}>
      <EventBoard session="event" entries={[{controller:0,driver}]}/>
    </DeviceContext.Provider>;
  }
  if (mode === "analysis")
    return (
      <LapAnalysis
        sessionType="race"
        entries={[
          {
            controller: 0,
            driver: { name: "Ana", color: "#222222" },
            laps: [9000, 9200, 15050, 9100, 9000].map((lapTime, i) => ({
              lapNumber: i + 1,
              lapTime,
            })),
          },
          {
            controller: 1,
            driver: { name: "Ben", color: "#006699" },
            laps: [12000, 12100, 12200, 12000].map((lapTime, i) => ({
              lapNumber: i + 1,
              lapTime,
            })),
          },
        ]}
      />
    );
  if (mode === "list") return <ListTest />;
  if (mode === "decimal") {
    const c = driverColumns(i18n.t.bind(i18n), { onEdit() {} }).find(
      (c) => c.id === "bestLap",
    );
    return (
      <>
        <DriverCard driver={driver} />
        <div data-testid="decimal-cell">
          {c.cell({ row: { original: driver } })}
        </div>
      </>
    );
  }
  if (mode === "virtual") return (
    <DeviceContext.Provider value={{connected:true}}>
      <SessionContext.Provider value={{session:{id:"grid",status:"active"}}}>
        <DriverControl>
          <DriverBar session="grid"/>
          <DriverFuel controller={0} name="Andi"/>
          <DriverFuel controller={1} name="Fritz"/>
          <DriverFuel controller={2} name="Dom"/>
          <input aria-label="Testeingabe"/>
          <PhoneLinks session="grid"/>
        </DriverControl>
      </SessionContext.Provider>
    </DeviceContext.Provider>
  );
  const finished = mode === "reset";
  const session = {
    id: "test",
    type: "race",
    status: finished ? "finished" : "draft",
    drivers: finished ? [] : [{ driverId: "d", carId: "c", controller: 0 }],
    name: "Testlauf",
  };
  return (
    <DeviceContext.Provider
      value={{
        connected: mode !== "offline",
        socketConnected: true,
        cuStatus: { start: 0 },
        devices: [
          { address: "MOCK-CU", name: "Test-CU", type: "control-unit" },
        ],
        scanResults: [],
        connect: async () => {
          window.calls.connect = (window.calls.connect || 0) + 1;
          return { success: true };
        },
        scan: async () => [],
      }}
    >
      <SessionContext.Provider
        value={{
          elapsed: 0,
          totalPauseDuration: 0,
          pauses: [],
          maxLapsCompleted: 0,
        }}
      >
        <SessionSection
          key={mode}
          session={session}
          drivers={[driver,{id:"extra",name:"Weitere Person",preferredCarId:"second"}]}
          cars={[car,{id:"second",brand:"Ford",model:"GT"}]}
          controlsAtTop
          startBlocked={mode === "blocked"}
          onStart={() => window.calls.start++}
          onSaveConfig={(config) => {window.calls.saved=config}}
          onReset={() => {
            window.calls.reset++;
            return new Promise((resolve) => {
              window.resolveReset = resolve;
            });
          }}
        />
      </SessionContext.Provider>
    </DeviceContext.Provider>
  );
}
createRoot(document.getElementById("root")).render(
  <AppProvider>
    <Harness />
  </AppProvider>,
);
window.harnessReady = true;
