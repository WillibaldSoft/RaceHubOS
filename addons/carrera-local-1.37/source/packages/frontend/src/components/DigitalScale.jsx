import { useContext, useEffect, useState } from "react";
import { Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useTranslation } from "react-i18next";
import {
  systems,
  selectScale,
  useDigitalScale,
  useApprovedScale,
  VoltageSession,
} from "../lib/digitalScale";

const labels = {
  de: [
    "DIGITAL-Vorwahl",
    "Netzteil manuell einstellen",
    "Andere Vorwahl",
    "Gespeicherte Zuordnung außerhalb der Vorwahl. Fahrzeug wechseln oder „Alle“ wählen.",
  ],
  en: [
    "DIGITAL preset",
    "Set power supply manually",
    "Other scale",
    "Saved assignment outside the preset. Change the car or select “All”.",
  ],
  fr: [
    "Sélection DIGITAL",
    "Régler l’alimentation manuellement",
    "Autre échelle",
    "Affectation hors sélection. Changer de voiture ou choisir « Tout ».",
  ],
};
const voltageCheck = {
  de: {
    title: "Spannung prüfen",
    choose: "Wähle die Vorwahl passend zur Spannung am Labornetzteil.",
    confirmLabel: "Spannung bestätigen",
    question: (v) => `Ist das Labornetzteil auf ${v} eingestellt?`,
    hint: "Bitte prüfe die Anzeige am Netzteil. RaceHubOS kann die Spannung weder messen noch ändern.",
    confirm: (v) => `Ja, ${v} eingestellt`,
  },
  en: {
    title: "Check voltage",
    choose:
      "Select the preset that matches the voltage on the bench power supply.",
    confirmLabel: "Confirm voltage",
    question: (v) => `Is the bench power supply set to ${v}?`,
    hint: "Check the display on the power supply. RaceHubOS cannot measure or change the voltage.",
    confirm: (v) => `Yes, set to ${v}`,
  },
  fr: {
    title: "Vérifier la tension",
    choose:
      "Choisissez la présélection qui correspond à la tension de l’alimentation.",
    confirmLabel: "Confirmer la tension",
    question: (v) => `L’alimentation de laboratoire est-elle réglée sur ${v} ?`,
    hint: "Vérifiez l’affichage de l’alimentation. RaceHubOS ne peut ni mesurer ni modifier la tension.",
    confirm: (v) => `Oui, réglée sur ${v}`,
  },
};

export function useScaleLabels() {
  const { i18n } = useTranslation();
  return labels[i18n.resolvedLanguage?.split("-")[0]] || labels.de;
}

export function useVoltageCheck() {
  const { i18n } = useTranslation();
  const locale = i18n.resolvedLanguage || "de";
  return {
    check: voltageCheck[locale.split("-")[0]] || voltageCheck.de,
    voltageLabel: (volts) => volts.toLocaleString(locale) + " V",
  };
}

export default function DigitalScale() {
  const { t } = useTranslation("common");
  const { check, voltageLabel } = useVoltageCheck();
  const selected = useDigitalScale();
  const session = useContext(VoltageSession);
  const approved = useApprovedScale(session);
  const [pending, setPending] = useState(null);
  // A change in another tab also invalidates an open confirmation.
  useEffect(() => setPending(null), [selected]);
  const [title, manual] = useScaleLabels();
  const button =
    "rounded-md px-2 py-1 text-xs leading-tight hover:bg-background focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:shadow-sm";
  return (
    <div
      className="ml-auto flex flex-wrap items-center gap-x-2 gap-y-1"
      role="group"
      aria-label={title}
      data-testid="digital-scale"
    >
      <div className="text-right leading-tight">
        <div className="text-xs font-medium">{title}</div>
        <div className="text-[11px] text-muted-foreground">{manual}</div>
      </div>
      <div className="inline-flex gap-0.5 rounded-lg bg-muted p-1">
        {systems.map(({ scale, name, volts }) => {
          const voltage = voltageLabel(volts);
          return (
            <Dialog
              key={scale}
              open={pending === scale && selected !== scale}
              onOpenChange={(open) => {
                if (open && scale === approved && selected !== scale)
                  selectScale(scale);
                setPending(
                  open && selected !== scale && scale !== approved
                    ? scale
                    : null,
                );
              }}
            >
              <DialogTrigger asChild>
                <button
                  type="button"
                  className={button}
                  data-testid={"digital-" + name}
                  title={"DIGITAL " + name + " · " + scale + " · " + manual}
                  aria-pressed={selected === scale}
                >
                  <strong className="block">{name}</strong>
                  <span className="whitespace-nowrap tabular-nums">
                    {voltage}
                  </span>
                </button>
              </DialogTrigger>
              <DialogContent
                role="alertdialog"
                data-testid="voltage-check"
                showCloseButton={false}
                className="sm:max-w-md"
              >
                <DialogTitle className="flex items-center gap-2 leading-snug">
                  <Zap
                    className="size-5 shrink-0 text-amber-600 dark:text-amber-400"
                    aria-hidden="true"
                  />
                  {check.title} · DIGITAL {name}
                </DialogTitle>
                <DialogDescription asChild>
                  <div className="space-y-2">
                    <p className="text-lg font-semibold text-foreground">
                      {check.question(voltage)}
                    </p>
                    <p>{check.hint}</p>
                  </div>
                </DialogDescription>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button type="button" variant="outline">
                      {t("cancel")}
                    </Button>
                  </DialogClose>
                  <DialogClose asChild>
                    <Button
                      type="button"
                      onClick={() => selectScale(scale, session)}
                    >
                      {check.confirm(voltage)}
                    </Button>
                  </DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          );
        })}
        <button
          type="button"
          className={button}
          data-testid="digital-all"
          aria-pressed={!selected}
          onClick={() => selectScale("")}
        >
          {t("all")}
        </button>
      </div>
    </div>
  );
}
