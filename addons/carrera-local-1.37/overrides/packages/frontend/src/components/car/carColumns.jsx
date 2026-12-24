export * from "@base";
import { carColumns as base } from "@base";
import { filteredColumn } from "@/components/crud/filteredColumn";
export function carColumns(t, options) {
  const columns = base(t, options);
  columns.splice(
    2,
    0,
    filteredColumn(
      "scale",
      "scale",
      t("fields.scale"),
      (row) => row.scale || "",
      ({ row }) => (
        <span className="text-muted-foreground">
          {row.original.scale || "-"}
        </span>
      ),
    ),
  );
  return columns;
}
