export * from "@base";
import Base from "@base";
import { useTranslation } from "react-i18next";
import { SessionType } from "@racehubos/shared";
import { useSectorTiming } from "@addon/source/packages/frontend/src/components/race/useSectorTiming.js";
import { screenTime } from "@addon/source/packages/frontend/src/lib/raceScreen.js";

/** Keep the new driver comparison and the local per-lap sector measurements together. */
export default function SessionLapHistory({ session }) {
  const enabled = useSectorTiming();
  const { t, i18n } = useTranslation("sessions");
  return (
    <>
      <Base session={session} />
      {enabled &&
        session.type !== SessionType.BALANCING &&
        session.laps?.length > 0 && (
          <section
            data-testid="session-sector-history"
            className="rounded-xl border border-border bg-card overflow-auto"
          >
            <h3 className="px-4 py-3 font-semibold text-sm">
              {t("sectorTiming:title")}
            </h3>
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="px-4 py-2">
                    {t("glossary:lap", { count: 1 })}
                  </th>
                  <th className="px-4 py-2">
                    {t("glossary:driver", { count: 1 })}
                  </th>
                  {[1, 2, 3].map((n) => (
                    <th key={n} className="px-4 py-2 text-right">
                      {t("sectorTiming:sector", { number: n })}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {session.laps.map((lap, i) => {
                  const entry = session.drivers?.find(
                    (d) => d.controller === lap.controller,
                  );
                  return (
                    <tr key={lap.id || i} className="border-t border-border">
                      <td className="px-4 py-1.5 tabular-nums">
                        {lap.lapNumber}
                      </td>
                      <td className="px-4 py-1.5">
                        {entry?.driver?.name || `Ctrl ${lap.controller + 1}`}
                      </td>
                      {[1, 2, 3].map((n) => (
                        <td
                          key={n}
                          className="px-4 py-1.5 text-right font-mono"
                        >
                          {screenTime(lap[`sector${n}`], i18n.resolvedLanguage)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        )}
    </>
  );
}
