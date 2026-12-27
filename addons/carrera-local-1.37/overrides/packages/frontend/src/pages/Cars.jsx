import { useDigitalScale } from "@addon/source/packages/frontend/src/lib/digitalScale.js";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Car } from "lucide-react";
import { DivisionScope } from "@racehubos/shared";
import { ListPage } from "@/components/ui/list-page";
import { ColumnFilterContext } from "@/components/crud/columnFilterContext";
import { divisionFilterOptions } from "@/components/division/divisionFilterOptions";
import { useDivisions } from "@/hooks/useDivisions";
import { filterParams, hasColumnFilters } from "@/lib/listFilters";
import CarCard from "@/components/car/CarCard";
import CarFormModal from "@/components/car/CarFormModal";
import { carColumns } from "@/components/car/carColumns";
import { usePagedList } from "@/hooks/usePagedList";
import { pictureName, withViewTransition } from "@/lib/viewTransition";

const EMPTY_FILTERS = { divisionId: [], scale: [] };

/** Every car, filtered by category. */
export default function Cars() {
  const scale = useDigitalScale();
  // Reset page, selected rows and any previous column-scale filter together.
  return <CarList key={scale} scale={scale} />;
}
function CarList({ scale }) {
  const { t } = useTranslation("cars");
  const navigate = useNavigate();
  // The picture flies from its line or card to the header of the profile
  const open = (id) =>
    withViewTransition(() => navigate(`/cars/${id}`), pictureName("car", id));
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const list = usePagedList(
    "/api/cars",
    filterParams(scale ? { ...filters, scale: [scale] } : filters),
  );
  const categories = useDivisions(DivisionScope.CAR);

  const filterContext = useMemo(
    () => ({
      filters,
      setFilter: (key, values) => setFilters((f) => ({ ...f, [key]: values })),
      options: {
        divisionId: divisionFilterOptions(
          categories,
          t("divisions:noCategory"),
        ),
        scale: (list.metadata.scales || []).map((scale) => ({
          value: scale,
          label: scale,
        })),
      },
    }),
    [filters, categories, list.metadata.scales, t],
  );
  // null: closed; { car: null }: a new car; { car }: editing it
  const [form, setForm] = useState(null);

  const columns = useMemo(
    () =>
      carColumns(t, { onEdit: (car) => setForm({ car }) }).map((column) =>
        scale && column.id === "scale"
          ? { ...column, header: t("fields.scale") }
          : column,
      ),
    [t, scale],
  );

  return (
    <ColumnFilterContext.Provider value={filterContext}>
      <ListPage
        {...list.listProps}
        title={t("glossary:car", { count: 2 })}
        icon={<Car />}
        color="green"
        preferenceKey="cars"
        columns={columns}
        searchPlaceholder={t("searchPlaceholder")}
        addLabel={t("addLabel")}
        onAdd={() => setForm({ car: null })}
        onRowClick={(row) => !list.showDeleted && open(row.id)}
        renderGrid={(data) => (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(11.5rem,1fr))] gap-3">
            {data.map((car) => (
              <CarCard key={car.id} car={car} onClick={() => open(car.id)} />
            ))}
          </div>
        )}
        deleteEndpoint="/api/cars"
        exportEndpoint="/api/cars/export"
        emptyTitle={t("emptyTitle")}
        emptyMessage={t("emptyMessage")}
        hasActiveFilters={
          !!scale || hasColumnFilters(filters) || list.showDeleted
        }
      >
        {form && (
          <CarFormModal
            car={form.car}
            onClose={() => {
              setForm(null);
              list.reload();
            }}
          />
        )}
      </ListPage>
    </ColumnFilterContext.Provider>
  );
}

export { default as CarFormModal } from "../components/car/CarFormModal";
