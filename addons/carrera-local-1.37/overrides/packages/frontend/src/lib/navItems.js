export * from "@base";
import { allNavItems as base } from "@base";
import { BookOpen, Import, Bot } from "lucide-react";
export const allNavItems = [
  ...base
    .slice(0, -1)
    .flatMap((item) =>
      item.to === "/drivers"
        ? [
            item,
            {
              to: "/virtual-drivers",
              labelKey: "nav.virtualDrivers",
              Icon: Bot,
            },
          ]
        : [item],
    ),
  { to: "/catalog", labelKey: "nav.catalog", Icon: BookOpen },
  { to: "/import", labelKey: "nav.import", Icon: Import },
  base.at(-1),
];
