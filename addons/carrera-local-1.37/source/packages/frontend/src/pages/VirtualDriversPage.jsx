import { DriverSettings } from "../components/VirtualDrivers";
export default function VirtualDriversPage() {
  return (
    <div className="mx-auto w-full max-w-5xl space-y-4 p-4">
      <DriverSettings standalone />
    </div>
  );
}
