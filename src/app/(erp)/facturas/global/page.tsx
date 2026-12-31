import { pageContext } from "@/core/context";
import { addDays, isIsoDate, today } from "@/core/dates";
import { listParams } from "@/core/list";
import { PERIODICITIES, type Periodicity } from "@/core/sat";
import { globalPreview, Missing, PeriodForm, StampGlobalForm } from "@/modules/invoicing";
import { Amounts, Facts, Rows } from "@/ui/document-view";
import { Sheet } from "@/ui/sheet";

export default async function GlobalInvoicePage({ searchParams }: PageProps<"/facturas/global">) {
  const ctx = await pageContext("sale.stamp");
  const { filters } = await listParams(searchParams, ["periodo", "desde"]);
  const { periodo, desde } = filters;
  const periodicity = (periodo in PERIODICITIES ? periodo : "01") as Periodicity;
  const day = isIsoDate(desde) ? desde : addDays(today(), -1);
  const preview = await globalPreview(ctx, { periodicity, day });
  const { sales, missing, error } = preview;
  return (
    <Sheet
      trail={[{ href: "/facturas", label: "Facturas de venta" }]}
      title="Factura global"
      below={
        <Sheet title={`Ventas del ${preview.from} al ${preview.to}`}>
          <Facts
            items={[
              ["Ventas", String(sales.length)],
              ["Total", preview.total],
            ]}
          />
          {error ? (
            <p role="alert" className="m-3 alert alert-warning">
              {error}
            </p>
          ) : sales.length === 0 ? (
            <p className="p-3 text-sm">
              No hay ventas cobradas de clientes sin RFC que falte facturar en estos días.
            </p>
          ) : missing.length > 0 ? (
            <Missing items={missing} />
          ) : (
            <StampGlobalForm
              key={`${periodicity}${day}${preview.expected}`}
              periodicity={periodicity}
              day={day}
              expected={preview.expected}
              paymentForm={preview.paymentForm}
            />
          )}
          {sales.length > 0 && (
            <>
              <Rows
                rows={sales}
                columns={[
                  { label: "Venta", render: (s) => s.folio },
                  { label: "Fecha", render: (s) => s.date },
                  { label: "Cliente", render: (s) => s.customer },
                  { label: "Total", render: (s) => s.total, numeric: true },
                ]}
              />
              <Amounts items={[{ name: "Total", amount: preview.total }]} />
            </>
          )}
        </Sheet>
      }
    >
      <PeriodForm key={`${periodicity}${day}`} periodicity={periodicity} day={day} />
    </Sheet>
  );
}
