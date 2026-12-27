import { useMemo, useSyncExternalStore } from "react";

// Display preference only. The power supply is adjusted by hand.
const storageKey = "racehubos-digital-scale";
export const systems = [
  { scale: "1:32", name: "132", volts: 14.8 },
  { scale: "1:24", name: "124", volts: 18 },
];

function readScale() {
  const scale = localStorage.getItem(storageKey);
  return systems.some((system) => system.scale === scale) ? scale : "";
}
function subscribe(update) {
  function fromOtherTab(event) {
    if (event.key === storageKey || event.key === null) update();
  }
  window.addEventListener("storage", fromOtherTab);
  window.addEventListener(storageKey, update);
  return () => {
    window.removeEventListener("storage", fromOtherTab);
    window.removeEventListener(storageKey, update);
  };
}
export function selectScale(scale) {
  if (scale) localStorage.setItem(storageKey, scale);
  else localStorage.removeItem(storageKey);
  window.dispatchEvent(new Event(storageKey));
}
export function useDigitalScale() {
  return useSyncExternalStore(subscribe, readScale);
}
export function matchingCars(cars, scale) {
  return scale ? cars.filter((car) => car.scale === scale) : cars;
}
export function useCarChoices(cars) {
  const scale = useDigitalScale();
  return useMemo(() => matchingCars(cars, scale), [cars, scale]);
}
