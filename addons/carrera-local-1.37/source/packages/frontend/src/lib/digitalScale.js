import { createContext, useMemo, useSyncExternalStore } from "react";

// Display preference only. The power supply is adjusted by hand.
const storageKey = "racehubos-digital-scale";
const approvalKey = "racehubos-voltage-confirmed";
export const VoltageSession = createContext(null);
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
    if (
      event.key === storageKey ||
      event.key === approvalKey ||
      event.key === null
    )
      update();
  }
  window.addEventListener("storage", fromOtherTab);
  window.addEventListener(storageKey, update);
  return () => {
    window.removeEventListener("storage", fromOtherTab);
    window.removeEventListener(storageKey, update);
  };
}
// "All" clears the vehicle filter, not the physical setting of the power supply.
function readApproval() {
  return localStorage.getItem(approvalKey);
}
export function useApprovedScale(serverId) {
  const saved = useSyncExternalStore(subscribe, readApproval);
  return (
    serverId &&
    systems.find(({ scale }) => saved === serverId + "/" + scale)?.scale
  );
}
export function selectScale(scale, serverId) {
  if (scale && serverId)
    localStorage.setItem(approvalKey, serverId + "/" + scale);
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
