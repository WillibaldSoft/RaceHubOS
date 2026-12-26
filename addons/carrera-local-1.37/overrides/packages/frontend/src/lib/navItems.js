export * from "@base";
import { allNavItems as base } from "@base";
import { BookOpen, Import, Bot, Smartphone, CloudRain, Gauge } from "lucide-react";
export const allNavItems = [
  {to:"/rennzentrale",labelKey:"nav.raceDesk",Icon:Gauge},
  ...base.slice(0, -1).flatMap((item) =>
    item.to === "/drivers"
      ? [
          item,
          {
            to: "/virtual-drivers",
            labelKey: "nav.virtualDrivers",
            Icon: Bot,
          },
          {
            to: "/fahrerdisplays",
            labelKey: "nav.driverDisplays",
            Icon: Smartphone,
          },
          {
            to: "/rennereignisse",
            labelKey: "nav.raceEvents",
            Icon: CloudRain,
          },
        ]
      : [item],
  ),
  { to: "/catalog", labelKey: "nav.catalog", Icon: BookOpen },
  { to: "/import", labelKey: "nav.import", Icon: Import },
  base.at(-1),
];
