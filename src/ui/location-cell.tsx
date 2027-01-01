"use client";
import { useWatch, type FieldValues, type Path, type UseFormReturn } from "react-hook-form";
import { SearchField } from "./search-field";

export type LocationOption = { value: string; label: string; warehouseId: string };

type Props<T extends FieldValues> = {
  form: UseFormReturn<T>;
  name: Path<T>;
  /** Campo con el almacén: solo se ofrecen sus ubicaciones. */
  warehouse: Path<T>;
  locations: LocationOption[];
  accessibleLabel: string;
};

/** Celda para elegir una ubicación en las líneas de un formulario. */
export function LocationCell<T extends FieldValues>({
  form,
  name,
  warehouse,
  locations,
  accessibleLabel,
}: Props<T>) {
  const warehouseId = useWatch({ control: form.control, name: warehouse });
  const options = locations.filter((l) => l.warehouseId === warehouseId);
  return (
    <SearchField
      form={form}
      name={name}
      options={options}
      disabled={!options.length}
      accessibleLabel={accessibleLabel}
      invalid={!!form.getFieldState(name, form.formState).error}
    />
  );
}
