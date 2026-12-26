import { useDevice } from "@/context/DeviceContext";
import { EventBoard, EventSettings } from "../components/RaceEvents";
export default function RaceEventsPage() {
  const { raceEvents } = useDevice();
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4">
      <h2 className="text-2xl font-bold">Wetter und Schäden</h2>
      {raceEvents?.session && <EventBoard session={raceEvents.session} />}
      <p>
        Vor dem Start festlegen, wann es regnen kann und welche Schäden
        auftreten dürfen. Die Zeit bis zum nächsten Ereignis wird zufällig
        zwischen den beiden Zeitgrenzen gewählt.
      </p>
      <EventSettings expanded />
    </div>
  );
}
