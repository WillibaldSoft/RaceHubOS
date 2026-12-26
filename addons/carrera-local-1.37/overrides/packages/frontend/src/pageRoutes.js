export * from "@base";
import { PAGE_ROUTES as base } from "@base";
import { lazy } from "react";
export const PAGE_ROUTES = [
  ...base,
  {path:"rennzentrale",Page:lazy(()=>import("@addon/source/packages/frontend/src/pages/RaceDeskPage.jsx"))},
  {
    path: "rennereignisse",
    Page: lazy(
      () =>
        import("@addon/source/packages/frontend/src/pages/RaceEventsPage.jsx"),
    ),
  },
  {
    path: "fahrerdisplays",
    Page: lazy(
      () =>
        import("@addon/source/packages/frontend/src/pages/DriverDisplays.jsx"),
    ),
  },
  {
    path: "virtual-drivers",
    Page: lazy(
      () =>
        import("@addon/source/packages/frontend/src/pages/VirtualDriversPage.jsx"),
    ),
  },
  {
    path: "catalog",
    Page: lazy(
      () => import("@addon/source/packages/frontend/src/pages/Catalog.jsx"),
    ),
  },
  {
    path: "import",
    Page: lazy(
      () => import("@addon/source/packages/frontend/src/pages/Import.jsx"),
    ),
  },
  {
    path: "settings/race-screen",
    Page: lazy(
      () =>
        import("@addon/source/packages/frontend/src/pages/RaceScreenSettings.jsx"),
    ),
  },
];
