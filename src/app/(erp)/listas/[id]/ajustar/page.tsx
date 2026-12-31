import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { ApplyAdjustment, getPriceList, listItems, percentSchema } from "@/modules/price-lists";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function AdjustPage(props: PageProps<"/listas/[id]/ajustar">) {
  const ctx = await pageContext("priceList.read", "product.price");
  const { id } = await props.params;
  const list = await getPriceList(ctx, id);
  if (!list) notFound();
  const path = `/listas/${id}/ajustar`;
  const params = await listParams(props.searchParams, ["porcentaje"]);
  const { porcentaje } = params.filters;
  const percent = porcentaje ? percentSchema.safeParse(porcentaje) : null;
  return (
    <Sheet
      fill
      trail={[
        { href: "/listas", label: "Listas de precios" },
        { href: `/listas/${id}`, label: list.values.name },
      ]}
      title="Subir o bajar precios"
    >
      <form action={path} className="flex flex-col gap-1 border-b border-base-300 p-4 text-sm">
        <label htmlFor="porcentaje" className="font-medium">
          Porcentaje
        </label>
        <div className="flex gap-2">
          <input
            key={porcentaje}
            id="porcentaje"
            name="porcentaje"
            defaultValue={porcentaje}
            className="input input-sm"
            aria-describedby="porcentaje-info"
          />
          <button className="btn btn-secondary btn-sm">Vista previa</button>
        </div>
        <p
          id="porcentaje-info"
          className={`text-xs ${percent?.error ? "text-error" : "opacity-70"}`}
        >
          {percent?.error?.issues[0].message ??
            "Negativo para bajar. Cambia solo los precios fijos, no el descuento general."}
        </p>
      </form>
      {percent?.success && (
        <>
          <DataTable
            path={path}
            params={params}
            {...await listItems(ctx, id, params, percent.data)}
            columns={[
              { label: "Producto", render: (i) => i.name },
              { label: "Desde", render: (i) => i.from, numeric: true },
              { label: "Precio actual", render: (i) => i.price, numeric: true },
              { label: "Precio nuevo", render: (i) => i.adjusted, numeric: true },
            ]}
          />
          <ApplyAdjustment id={id} percent={percent.data} />
        </>
      )}
    </Sheet>
  );
}
