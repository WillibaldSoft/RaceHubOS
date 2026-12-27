import { useScaleLabels } from "@addon/source/packages/frontend/src/components/DigitalScale.jsx";
import { GalleryButton } from "@addon/source/packages/frontend/src/components/CarGallery.jsx";
import { useState } from "react";
import { Car, UserRound } from "lucide-react";
import { getImgUrl } from "@/utils/image";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Copy } from "lucide-react";
import { SessionType } from "@racehubos/shared";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CONTROLLER_COLORS } from "@/lib/colors";
import { CONTROLLERS, availableFor } from "./controllerConfigs";

function AssignmentPicture({ item, car = false }) {
  const [failed, setFailed] = useState(null);
  const Icon = car ? Car : UserRound;
  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden border border-border ${car ? "h-10 w-20 rounded-lg bg-white" : "size-10 rounded-full bg-muted"}`}
    >
      <Icon className="size-5 text-muted-foreground" aria-hidden="true" />
      {item?.img && failed !== item.img && (
        <img
          src={getImgUrl(item.img)}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed(item.img)}
          className={`absolute inset-0 h-full w-full ${car ? "object-contain p-1 bg-white" : "object-cover bg-muted"}`}
        />
      )}
    </span>
  );
}
function AssignmentChoice({ item, car = false }) {
  const model = item?.model || "",
    brand = item?.brand || "";
  const carLabel =
    brand && model.toLowerCase().startsWith(brand.toLowerCase())
      ? model
      : `${brand} ${model}`.trim();
  const label = !item ? "---" : car ? carLabel : item.name;
  return (
    <span className="flex min-w-0 items-center gap-3 text-left">
      <AssignmentPicture item={item} car={car} />
      <span className="min-w-0 truncate leading-snug" title={label}>
        {label}
      </span>
    </span>
  );
}

const NONE = "_none";
const CELL =
  "w-full h-8 text-xs border-none shadow-none bg-transparent hover:bg-muted/50 transition-colors";

function Picker({ value, items, label, invalid, onChange, car = false }) {
  // Radix also mounts closed menus. Keep only the selected entry until interaction.
  const [open, setOpen] = useState(false);
  const [, , otherScale] = useScaleLabels();
  const [keyboard, setKeyboard] = useState(false);
  const options =
    open || keyboard ? items : items.filter((item) => item.id === value);
  return (
    <Select
      open={open}
      onOpenChange={setOpen}
      value={value || NONE}
      onValueChange={(v) => onChange(v === NONE ? "" : v)}
    >
      <SelectTrigger
        onFocus={(e) => setKeyboard(e.currentTarget.matches(":focus-visible"))}
        onBlur={() => setKeyboard(false)}
        className={CELL}
        aria-invalid={invalid || undefined}
      >
        <SelectValue placeholder="---">
          {car && value && !items.some((item) => item.id === value) ? otherScale : undefined}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>---</SelectItem>
        {options.map((item) => (
          <SelectItem key={item.id} value={item.id}>
            {label(item)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * The six controllers of a draft: driver, car and grid place of each (cars only in balancing),
 * what is half set, and a copy of the free practice's when there is one.
 */
export default function ControllersTable({
  session,
  configs,
  drivers,
  cars,
  incomplete,
  onChange,
  onCopyPractice,
}) {
  const { t } = useTranslation("championships");
  const withDrivers = session.type !== SessionType.BALANCING;
  // What a half-set controller lacks: its empty field is marked, and takes the focus when the start is asked
  const missing = (ctrl) => {
    const half = incomplete.find((entry) => entry.controller === ctrl);
    return half && (half.hasDriver ? "car" : "driver");
  };

  return (
    <>
      {onCopyPractice && (
        <div className="flex justify-end">
          <button
            onClick={onCopyPractice}
            className="flex items-center gap-1 text-xs text-blue-500 hover:text-blue-600"
          >
            <Copy className="size-3" /> {t("sessionSection.copyFromPractice")}
          </button>
        </div>
      )}
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-muted-foreground text-xs uppercase">
            <th className="px-2 pb-2 font-medium w-12">
              {t("sessionSection.table.ctrl")}
            </th>
            {withDrivers && (
              <th className="px-2 pb-2 font-medium">
                {t("sessionSection.table.driver")}
              </th>
            )}
            <th className="px-2 pb-2 font-medium">
              {t("sessionSection.table.car")}
            </th>
            {withDrivers && (
              <th className="px-2 pb-2 font-medium w-16">
                {t("sessionSection.table.grid")}
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {CONTROLLERS.map((ctrl) => (
            <tr key={ctrl} className="text-foreground">
              <td className="px-2 py-2">
                <span
                  className={`inline-flex items-center justify-center size-6 rounded-full text-white text-xs font-bold ${CONTROLLER_COLORS[ctrl]}`}
                >
                  {ctrl + 1}
                </span>
              </td>
              {withDrivers && (
                <td className="px-2 py-2">
                  <Picker
                    value={configs[ctrl].driverId}
                    items={availableFor(drivers, configs, ctrl, "driverId")}
                    label={(d) => <AssignmentChoice item={d} />}
                    invalid={missing(ctrl) === "driver"}
                    onChange={(v) => onChange(ctrl, "driverId", v)}
                  />
                </td>
              )}
              <td className="px-2 py-2">
                <div className="flex items-center gap-1"><div className="min-w-0 flex-1">
                <Picker
                  car
                  value={configs[ctrl].carId}
                  items={availableFor(cars, configs, ctrl, "carId")}
                  label={(c) => <AssignmentChoice item={c} car />}
                  invalid={missing(ctrl) === "car"}
                  onChange={(v) => onChange(ctrl, "carId", v)}
                />
                </div>
                {withDrivers && <GalleryButton
                  label={"Regler " + (ctrl + 1)}
                  cars={availableFor(cars, configs, ctrl, "carId")}
                  value={configs[ctrl].carId}
                  choose={(id) => onChange(ctrl, "carId", id)}
                />}
                </div>
              </td>
              {withDrivers && (
                <td className="px-2 py-2">
                  <Input
                    key={`grid-${ctrl}-${configs[ctrl].gridPos}`}
                    type="number"
                    min="1"
                    max="6"
                    defaultValue={configs[ctrl].gridPos || ""}
                    onBlur={(e) =>
                      onChange(
                        ctrl,
                        "gridPos",
                        e.target.value ? Number(e.target.value) : null,
                      )
                    }
                    placeholder="-"
                    className="text-center h-8 w-16 border-none shadow-none bg-transparent hover:bg-muted/50 transition-colors"
                  />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      {incomplete.length > 0 && (
        <div className="p-2 bg-orange-500/10 border border-orange-500/30 rounded-lg flex items-start gap-2">
          <AlertTriangle className="size-4 text-orange-500 shrink-0 mt-0.5" />
          <p className="text-xs text-orange-600">
            {incomplete
              .map(({ controller, hasDriver }) =>
                t(
                  hasDriver
                    ? "sessionSection.incompleteDriverNoCar"
                    : "sessionSection.incompleteCarNoDriver",
                  {
                    n: controller + 1,
                  },
                ),
              )
              .join(" · ")}
          </p>
        </div>
      )}
    </>
  );
}
