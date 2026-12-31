import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { CUSTOM_FIELD_PLACES, CUSTOM_FIELD_TYPES, listCustomFields } from "@/modules/admin";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function CustomFieldsPage({ searchParams }: PageProps<"/campos">) {
  const ctx = await pageContext("customField.write");
  const params = await listParams(searchParams, ["lugar", "estado"]);
  return (
    <Sheet
      fill
      title="Campos personalizados"
      action={{ href: "/campos/nuevo", label: "Nuevo campo" }}
    >
      <DataTable
        path="/campos"
        params={params}
        filters={[
          {
            name: "lugar",
            label: "Aparece en",
            options: [
              { value: "", label: "Contactos y productos" },
              { value: "contactos", label: "Contactos" },
              { value: "productos", label: "Productos" },
            ],
          },
          {
            name: "estado",
            label: "Estado",
            options: [
              { value: "", label: "Activos" },
              { value: "archivados", label: "Archivados" },
            ],
          },
        ]}
        {...await listCustomFields(ctx, params)}
        columns={[
          { label: "Nombre", render: (f) => f.label },
          { label: "Aparece en", render: (f) => CUSTOM_FIELD_PLACES[f.entity] },
          { label: "Tipo", render: (f) => CUSTOM_FIELD_TYPES[f.type] },
          { label: "Obligatorio", render: (f) => (f.required ? "Sí" : "No") },
          { label: "Orden", render: (f) => f.position, numeric: true },
        ]}
        rowHref={(f) => `/campos/${f.id}`}
      />
    </Sheet>
  );
}
