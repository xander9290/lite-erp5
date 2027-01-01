import { Download } from "lucide-react";
import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { HistoryButton } from "@/modules/admin";
import { BridgeForm, BridgeKey, getBridge } from "@/modules/devices";
import { AutoRefresh } from "@/ui/auto-refresh";
import { Sheet } from "@/ui/sheet";

export default async function BridgePage({ params }: PageProps<"/puentes/[id]">) {
  const ctx = await pageContext("pos.supervise");
  const { id } = await params;
  const bridge = await getBridge(ctx, id);
  if (!bridge) notFound();
  const { values, status, connected, hasKey } = bridge;
  return (
    <Sheet
      create="/puentes/nuevo"
      trail={[{ href: "/puentes", label: "Puentes" }]}
      title={values.name}
      tools={can(ctx.permissions, "audit.read") && <HistoryButton entity="bridge" id={id} />}
      below={
        <Sheet
          title="Instalación"
          tools={
            <span className={`badge badge-soft ${connected ? "badge-success" : "badge-warning"}`}>
              {status}
            </span>
          }
        >
          <AutoRefresh seconds={5} />
          <ol className="flex list-decimal flex-col gap-4 p-4 pl-9">
            <li>
              En una computadora del local que se quede encendida, instala Node 20 o posterior.
            </li>
            <li>
              <a href="/puente.mjs" download className="btn btn-secondary btn-sm">
                <Download size={15} aria-hidden="true" />
                Descargar el programa
              </a>
            </li>
            <li>
              <BridgeKey id={id} hasKey={hasKey} />
            </li>
            <li>
              En la carpeta donde lo guardaste, ejecuta <code>node puente.mjs</code>. La primera vez
              pide la dirección del ERP y la clave.
            </li>
          </ol>
        </Sheet>
      }
    >
      <BridgeForm id={id} bridge={values} />
    </Sheet>
  );
}
