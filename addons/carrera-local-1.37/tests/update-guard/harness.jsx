import SessionLeaderboard from "./components/race/SessionLeaderboard";
import { DriverFuelContext } from "../../../addons/carrera-local/source/packages/frontend/src/components/race/FuelPanel.jsx";
import { FeatureContext } from "../../../addons/carrera-local/source/packages/frontend/src/addons/FeatureState.js";
import { MemoryRouter } from "react-router-dom";
import DigitalScale from "../../../addons/carrera-local/source/packages/frontend/src/components/DigitalScale.jsx";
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
import BackendStatusPopup from "./components/BackendStatusPopup";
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
  model: "Carrera Testauto", scale: "1:32",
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
function StatusTest() {
  const [open, setOpen] = useState(true);
  const [device, setDevice] = useState({
    socketConnected: true, connectionState: "live", deviceType: "controlUnit",
    deviceAddress: "usb:/dev/ttyUSB0",
    subscribeDeviceEvents(handlers) {
      window.statusEvents = handlers;
      return () => { window.statusEvents = null; };
    },
  });
  window.showStatus = setOpen;
  window.changeDevice = (patch) => setDevice((prev) => ({...prev, ...patch}));
  return <DeviceContext.Provider value={device}>
    <BackendStatusPopup isOpen={open} onClose={() => setOpen(false)} />
  </DeviceContext.Provider>;
}
function Harness() {
  const [mode, setMode] = useState("blocked");
  window.renderCase = setMode;
  if (mode==="board2" || mode==="board6"){
    const rows=["Andi","Fritz","Dom","Felix","Oskar","Marika"].slice(0,mode==="board2"?2:6).map((name,i)=>({
      id:String(i),controller:i,driver:{...driver,name,id:String(i),img:null},car:{brand:"Porsche",model:"911"},stats:{laps:11,lastLap:9990,bestLap:8900,totalTime:110000+i*300}
    }));
    const cars=rows.map(({controller:id})=>({id,task:"engine",working:true,remaining:5,limit:7,base:10,options:[{key:"engine",label:"Motorreparatur",seconds:10}]}));
    return <FeatureContext.Provider value={{speed:{},speedReady:false}}>
      <DeviceContext.Provider value={{connected:true,raceEvents:{session:"grid",cars}}}>
       <SessionContext.Provider value={{session:{id:"grid",status:"active"}}}>
         <DriverFuelContext.Provider value={rows.map(()=>({available:true,enabled:true,raw:4,mode:"on"}))}>
           <div style={{padding:"260px 20px 0"}}>
             <EventBoard session="grid" entries={rows}/>
             <SessionLeaderboard entries={rows} sessionStatus="active" expanded showSectors={false}/>
           </div>
         </DriverFuelContext.Provider>
       </SessionContext.Provider>
      </DeviceContext.Provider>
    </FeatureContext.Provider>
  }
  if (mode === "status") return <StatusTest />;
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
        <DigitalScale />
        <SessionSection
          key={mode}
          session={session}
          drivers={[driver,{id:"extra",name:"Weitere Person",preferredCarId:"second"}]}
          cars={[car,{id:"second",brand:"Ford",model:"GT",scale:"1:24"}]}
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
    <MemoryRouter><Harness /></MemoryRouter>
  </AppProvider>,
);
window.harnessReady = true;
