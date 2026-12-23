import {DriverControl} from "@addon/source/packages/frontend/src/components/VirtualDrivers.jsx";
import {
  ChaosNotice,
  ChaosControl,
} from "@addon/source/packages/frontend/src/components/ChaosPenalty.jsx";
import { FeatureProvider } from "@addon/source/packages/frontend/src/addons/FeatureContext.jsx";
import { RaceAlertsProvider } from "@addon/source/packages/frontend/src/context/RaceAlertsContext.jsx";
import RaceSounds from "@addon/source/packages/frontend/src/components/race/RaceSounds.jsx";
import RaceStartSound from "@addon/source/packages/frontend/src/components/race/RaceStartSound.jsx";
import { BrowserRouter } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import { AppProvider } from "./context/AppContext";
import { DeviceProvider } from "./context/DeviceContext";
import { SessionProvider } from "./context/SessionContext";
import { VoiceProvider } from "./context/VoiceContext";
import { TooltipProvider } from "./components/ui/tooltip";
import AppRoutes from "./AppRoutes";

function App() {
  return (
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <AppProvider>
          <DeviceProvider>
            <VoiceProvider>
              <SessionProvider>
                <TooltipProvider>
                  <FeatureProvider>
                    <RaceAlertsProvider>
                      <RaceSounds />
                      <RaceStartSound />
                      <DriverControl />
                      <ChaosControl />
                      <ChaosNotice />
                      <AppRoutes />
                    </RaceAlertsProvider>
                  </FeatureProvider>
                </TooltipProvider>
              </SessionProvider>
            </VoiceProvider>
          </DeviceProvider>
        </AppProvider>
      </BrowserRouter>
    </MotionConfig>
  );
}

export default App;
