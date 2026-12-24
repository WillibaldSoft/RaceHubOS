import { EventSettings } from "@addon/source/packages/frontend/src/components/RaceEvents.jsx";
import {DriverSettings} from "@addon/source/packages/frontend/src/components/VirtualDrivers.jsx";
import VirtualController from "@addon/source/packages/frontend/src/components/VirtualController.jsx";
import { ChaosSettings } from "@addon/source/packages/frontend/src/components/ChaosPenalty.jsx";
import ChaosDiagnosis from "@addon/source/packages/frontend/src/components/ChaosDiagnosis.jsx";
import { ChevronDown } from "lucide-react";
import RaceSoundsSettings from "@addon/source/packages/frontend/src/components/race/RaceSoundsSettings.jsx";
import FeatureSettings from "@addon/source/packages/frontend/src/addons/FeatureSettings.jsx";
import CatalogAddonSettings from "@addon/source/packages/frontend/src/addons/CatalogAddonSettings.jsx";
import {
  tx,
  useExtensions,
  locale,
} from "@addon/source/packages/frontend/src/i18n/extensions.js";
import NavigationSettings from "@addon/source/packages/frontend/src/components/NavigationSettings.jsx";
import SectorTimingSettings from "@addon/source/packages/frontend/src/components/race/SectorTimingSettings.jsx";
import PitAdviceSettings from "@addon/source/packages/frontend/src/components/race/PitAdviceSettings.jsx";
import RaceScreenSettingsCard from "@addon/source/packages/frontend/src/components/race/RaceScreenSettingsCard.jsx";
import RaceAlertsSettings from "@addon/source/packages/frontend/src/components/race/RaceAlertsSettings.jsx";
import DataSettings from "@addon/source/packages/frontend/src/components/DataSettings.jsx";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import AppearanceSettings from "@/components/settings/AppearanceSettings";
import ApplicationPanel from "@/components/settings/ApplicationPanel";
import ConnectionPanel from "@/components/settings/ConnectionPanel";
import ReferenceDriverSettings from "@/components/settings/ReferenceDriverSettings";
import VoiceSettings from "@/components/settings/VoiceSettings";


function SettingsSection({ title, children }) {
  // Keep the form mounted after first use to preserve unsaved changes.
  const [visited, setVisited] = useState(false);
  return (
    <details
      className="group rounded-xl border bg-card"
      onToggle={(event) => {
        if (event.currentTarget.open) setVisited(true);
      }}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-xl p-5 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <h2 className="text-xl font-semibold">{title}</h2>
        <ChevronDown
          aria-hidden="true"
          className="size-5 shrink-0 transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="border-t [&>section]:border-0 [&>section]:rounded-none">
        {visited && children}
      </div>
    </details>
  );
}

export default function Settings() {
  const { t } = useTranslation("settings");
  useExtensions();
  return (
    // Two columns once there is room: a control is never far from what it sets
    <div className="@container p-4">
      <div className="grid grid-cols-1 items-start gap-4 @4xl:grid-cols-2">
        <div className="space-y-4">
          <ConnectionPanel />
          <ChaosSettings />
          <EventSettings />
          <ChaosDiagnosis />
          <DriverSettings />
          <VirtualController />
          <ReferenceDriverSettings />
          <ApplicationPanel />
        </div>
        <div className="space-y-4">
          <AppearanceSettings />
          <VoiceSettings />
        </div>
      </div>
      <div className="mt-4 space-y-4">
        <SettingsSection title={tx("Renngeräusche")}>
          <RaceSoundsSettings />
        </SettingsSection>
        <SettingsSection title={tx("Tankwarnungen und Unterbrechungen")}>
          <RaceAlertsSettings />
        </SettingsSection>
        <SettingsSection title={t("addons:title")}>
          <FeatureSettings />
        </SettingsSection>
        <SectorTimingSettings />
        <PitAdviceSettings />
        <RaceScreenSettingsCard />
        <SettingsSection title={t("catalogAddon:title")}>
          <CatalogAddonSettings />
        </SettingsSection>
        <SettingsSection title={tx("Datensicherung und Rücksicherung")}>
          <DataSettings />
        </SettingsSection>
        <SettingsSection title={tx("Navigationssymbole anpassen")}>
          <NavigationSettings />
        </SettingsSection>
      </div>
    </div>
  );
}
