import Link from "next/link";
import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { getPriceList, listItems, PriceListForm, priceListOptions } from "@/modules/price-lists";
import { DataTable } from "@/ui/data-table";
import { HistoryButton } from "@/modules/admin";
import { Sheet } from "@/ui/sheet";

export default async function PriceListPage(props: PageProps<"/listas/[id]">) {
  const ctx = await pageContext("priceList.read");
  const { id } = await props.params;
  const list = await getPriceList(ctx, id);
  if (!list) notFound();
  const params = await listParams(props.searchParams);
  const path = `/listas/${id}`;
  const canWrite = can(ctx.permissions, "product.price");
  const items = await listItems(ctx, id, params);
  return (
    <Sheet
      below={
        <>
          <Sheet
            fill
            title="Precios fijos"
            action={canWrite && { href: `${path}/precios/nuevo`, label: "Agregar producto" }}
            tools={
              canWrite &&
              items.total > 0 && (
                <Link href={`${path}/ajustar`} className="btn btn-secondary btn-sm">
                  Subir o bajar precios
                </Link>
              )
            }
          >
            <DataTable
              path={path}
              params={params}
              {...items}
              columns={[
                { label: "Producto", render: (i) => i.name },
                { label: "SKU", render: (i) => i.sku },
                { label: "Precio base", render: (i) => i.base, numeric: true },
                { label: "Desde", render: (i) => i.from, numeric: true },
                { label: "Precio", render: (i) => i.price, numeric: true },
              ]}
              rowHref={(i) => `${path}/precios/${i.productId}`}
            />
          </Sheet>
        </>
      }
      create={can(ctx.permissions, "product.price") && "/listas/nuevo"}
      title={list.values.name}
      tools={can(ctx.permissions, "audit.read") && <HistoryButton entity="priceList" id={id} />}
      trail={[{ href: "/listas", label: "Listas de precios" }]}
    >
      <PriceListForm
        id={id}
        list={list.values}
        customers={list.customers}
        others={(await priceListOptions(ctx)).filter((o) => o.value !== id)}
        readOnly={!canWrite}
      />
    </Sheet>
  );
}
