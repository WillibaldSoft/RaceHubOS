import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  useSectorTiming,
  saveSectorTiming,
} from "@addon/source/packages/frontend/src/components/race/useSectorTiming.js";
export default function SectorTimingSettings() {
  const { t } = useTranslation("sectorTiming");
  const enabled = useSectorTiming();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function change(value) {
    setBusy(true);
    setError(false);
    try {
      await saveSectorTiming(value);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {t("title")}{" "}
          <span className="text-sm font-medium text-muted-foreground">
            {busy ? "Speichert …" : "Wird sofort gespeichert"}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <label className="flex gap-2 items-center">
          <Checkbox
            data-testid="sector-enabled"
            checked={enabled}
            disabled={busy}
            onCheckedChange={change}
          />
          {t("enabled")}
        </label>
        <p>{t("help")}</p>
        <p className="text-sm text-muted-foreground">
          Fröhlichring · Gruppe 1 Start/Ziel · Gruppe 2 Zwischenzeit · Gruppe 3
          ausschließlich Cockpit-XP (Chaos), auch bei ausgeschalteter Strafe.
        </p>
        {error && <p role="alert">{t("failed")}</p>}
      </CardContent>
    </Card>
  );
}
