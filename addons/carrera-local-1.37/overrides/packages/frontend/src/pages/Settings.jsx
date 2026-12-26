import { EventSettings } from "@addon/source/packages/frontend/src/components/RaceEvents.jsx";
import { DriverSettings } from "@addon/source/packages/frontend/src/components/VirtualDrivers.jsx";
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
import { useState, useEffect } from "react";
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
        <h2 className="text-base font-semibold">{title}</h2>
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

import { Link } from "react-router-dom";
import {
  Search,
  Smartphone,
  Flag,
  Gauge,
  Wrench,
  Settings2,
  Monitor,
  ArrowRight,
} from "lucide-react";

const groups = [
  [
    "Rennbetrieb",
    Flag,
    [
      [
        "Chaos-Strafe und Überwachung",
        "Auslöser, Zusatzstrafe, Reparatur, Strafrunden und Notstopp",
        ChaosSettings,
      ],
      [
        "Zufällige Rennereignisse",
        "Regen, Reifen, Motorprobleme, Reparaturzeit und Geschwindigkeit",
        EventSettings,
      ],
      [
        "Virtuelle Fahrer",
        "Fahrprofil, Regler, Auto anlernen, Weichen und Tankstopps",
        DriverSettings,
      ],
      [
        "Fahrerdisplays",
        "Handy per QR-Code verbinden, Anzeigen auswählen und Verbindung trennen",
        "/fahrerdisplays",
      ],
    ],
  ],
  [
    "Boxengasse und Zeitmessung",
    Gauge,
    [
      [
        "Boxenhinweise",
        "Tankempfehlungen und verfügbare Tankplätze",
        PitAdviceSettings,
      ],
      [
        "Tankwarnungen und Unterbrechungen",
        "Tankstand, Reserve und Warnungen",
        RaceAlertsSettings,
        true,
      ],
      ["Sektorzeiten", "Zwischenzeit und Messstellen", SectorTimingSettings],
    ],
  ],
  [
    "Anzeigen und Ton",
    Monitor,
    [
      ["Rennbildschirm", "Live-Anzeige und Layout", RaceScreenSettingsCard],
      [
        "Renngeräusche",
        "Soundeffekte und Lautstärke",
        RaceSoundsSettings,
        true,
      ],
      [
        "Navigationssymbole anpassen",
        "Hauptmenü, Farben und Icons",
        NavigationSettings,
        true,
      ],
      [
        "Design",
        "Sprache, Darstellung und Standardansicht",
        AppearanceSettings,
      ],
      ["Sprachansagen", "Stimme, Ansagen und Bestzeiten", VoiceSettings],
    ],
  ],
  [
    "Verbindung und Diagnose",
    Wrench,
    [
      [
        "Control Unit",
        "CU, USB, Bluetooth und automatische Verbindung",
        ConnectionPanel,
      ],
      [
        "Chaos-Diagnose",
        "Cockpit-XP, Weichentaste und USB-Signale prüfen",
        ChaosDiagnosis,
      ],
      [
        "Virtueller Handregler",
        "Gasimpuls und Reglerzuordnung über USB testen",
        VirtualController,
      ],
    ],
  ],
  [
    "System und Daten",
    Settings2,
    [
      ["Referenzfahrer", "Fahrzeugabgleich", ReferenceDriverSettings],
      [
        "Add-ons",
        "Erweiterungen aktivieren und deaktivieren",
        FeatureSettings,
        true,
      ],
      ["Katalog", "Fahrzeugkatalog und Import", CatalogAddonSettings, true],
      [
        "Datensicherung und Rücksicherung",
        "Backup, Export und Wiederherstellung",
        DataSettings,
        true,
      ],
      ["Anwendung", "Version und Updates", ApplicationPanel],
    ],
  ],
];
const aliases = new Map([
  [
    ChaosSettings,
    "Chaos Auslöser Verursacher übertragen Notstopp Weichentaste Strafe Drosselung Strafzeit Reparaturzeit",
  ],
  [
    DriverSettings,
    "Dom Fritz KI Bot Autopilot Bremse Tempo Geschwindigkeit Boxengasse Tankplatz Belegung Weiche Gas K1",
  ],
  [
    EventSettings,
    "Wetter Regen Regenreifen Schäden Defekt Boxengasse Service Motorproblem",
  ],
  [PitAdviceSettings, "Boxengasse Tanken Tankplatz Tankplätze"],
  [ChaosDiagnosis, "Weichentaste Platine Cockpit XP Klick"],
  ["/fahrerdisplays", "Telefon Smartphone QR Code Display WLAN"],
  [DataSettings, "Sichern Wiederherstellen Datenbank"],
]);
const normalize = (value) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]/g, "");
export default function Settings() {
  const { t } = useTranslation("settings");
  useExtensions();
  const [query, search] = useState("");
  const [category, choose] = useState("");
  useEffect(() => {
    if (window.location.hash === "#chaos") {
      const section = document.getElementById("chaos");
      if (section) {
        section.open = true;
        section.scrollIntoView({ block: "start" });
        section.querySelector("summary")?.focus({ preventScroll: true });
      }
    }
  }, []);
  const terms = query.trim().split(/\s+/).map(normalize);
  const matches = (group, [title, hint, Panel]) =>
    (!category || category === group) &&
    terms.every((word) =>
      normalize(
        [group, title, hint, tx(title), aliases.get(Panel)].join(" "),
      ).includes(word),
    );
  const reset = () => {
    choose("");
    search("");
  };
  const count = groups.reduce(
    (n, [group, , items]) =>
      n + items.filter((item) => matches(group, item)).length,
    0,
  );
  return (
    <div className="@container mx-auto max-w-6xl space-y-6 p-4">
      <div className="space-y-3">
        <label className="flex items-center gap-3 rounded-xl border bg-card px-4 focus-within:ring-2 focus-within:ring-ring">
          <Search size={20} aria-hidden="true" />
          <input
            className="w-full bg-transparent py-3 outline-none"
            type="search"
            aria-label="Einstellungen suchen"
            placeholder="Einstellungen suchen … z. B. Regen, Tankplatz, QR-Code"
            value={query}
            onChange={(e) => {
              search(e.target.value);
              choose("");
            }}
          />
        </label>
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label="Bereiche"
        >
          {["", ...groups.map((g) => g[0])].map((g) => (
            <button
              key={g}
              type="button"
              aria-pressed={category === g && !query}
              className="rounded-full border px-3 py-2 text-sm hover:bg-accent aria-pressed:bg-primary aria-pressed:text-primary-foreground"
              onClick={() => {
                search("");
                choose(g);
              }}
            >
              {g || "Alle"}
            </button>
          ))}
        </div>
        {!!query && !!count && (
          <div
            role="status"
            className="flex items-center justify-between text-sm text-muted-foreground"
          >
            {count} Treffer
            <button type="button" className="underline" onClick={reset}>
              Suche löschen
            </button>
          </div>
        )}
        {!count && (
          <p role="status">
            Keine passende Einstellung gefunden.{" "}
            <button className="underline" onClick={reset}>
              Alle anzeigen
            </button>
          </p>
        )}
      </div>
      {groups.map(([group, Icon, items]) => (
        <section
          key={group}
          hidden={!items.some((item) => matches(group, item))}
        >
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
            <Icon size={20} />
            {group}
          </h2>
          <div className="grid items-start gap-4 @4xl:grid-cols-2">
            {items.map((item) => {
              const [title, hint, Panel, wrap] = item;
              const caption =
                title === "Add-ons"
                  ? t("addons:title")
                  : title === "Katalog"
                    ? t("catalogAddon:title")
                    : tx(title);
              return (
                <div
                  key={title}
                  hidden={!matches(group, item)}
                  className="min-w-0 has-[>details[open]]:col-span-full"
                >
                  {typeof Panel === "string" ? (
                    <Link
                      className="flex items-center gap-3 rounded-xl border bg-card p-5 hover:bg-accent"
                      to={Panel}
                    >
                      <Smartphone />
                      <span className="font-semibold">{title}</span>
                      <ArrowRight className="ml-auto" />
                    </Link>
                  ) : wrap ? (
                    <SettingsSection title={caption}>
                      <Panel />
                    </SettingsSection>
                  ) : (
                    <Panel />
                  )}
                  <p className="px-2 pt-1.5 text-sm text-muted-foreground">
                    {hint}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
