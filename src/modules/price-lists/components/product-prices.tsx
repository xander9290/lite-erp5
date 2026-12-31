"use client";
import { ArrowLeft, Plus, Settings2, Tags, X } from "lucide-react";
import { useRef, useState } from "react";
import { leave } from "@/ui/leave-warning";
import type { ProductPrices } from "../queries";
import { PriceListForm, ProductTiersForm } from "./forms";

type Props = { productId: string; name: string; prices: ProductPrices; canEdit: boolean };
type View = { show: "all" | "new" } | { show: "prices" | "list"; id: string };

/** Ventana con el precio de un producto en cada lista, para consultarlos, cambiarlos o crear otra. */
export function ProductPricesButton({ productId, name, prices, canEdit }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<View>({ show: "all" });
  const back = () => setView({ show: "all" });
  const close = () => leave(() => dialog.current?.close(), "window");
  const list = "id" in view ? prices.lists.find((l) => l.id === view.id) : undefined;
  const title =
    view.show === "new"
      ? "Nueva lista de precios"
      : list
        ? view.show === "prices"
          ? `${name} en ${list.values.name}`
          : `Lista ${list.values.name}`
        : `Precios de ${name}`;
  return (
    <>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={() => {
          back();
          dialog.current?.showModal();
        }}
      >
        <Tags size={15} aria-hidden="true" />
        Precios por lista
      </button>
      <dialog
        ref={dialog}
        aria-label={title}
        className="modal"
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        // Al cerrarse, lo escrito en sus formularios se descarta.
        onClose={back}
      >
        <div className="modal-box max-w-2xl p-0">
          <header className="flex items-center gap-2 border-b border-base-300 px-4 py-3">
            {view.show !== "all" && (
              <button
                type="button"
                aria-label="Regresar a los precios"
                className="btn btn-square btn-ghost btn-sm"
                onClick={() => leave(back, "window")}
              >
                <ArrowLeft size={16} aria-hidden="true" />
              </button>
            )}
            <h2 className="mr-auto font-semibold">{title}</h2>
            <button
              type="button"
              aria-label="Cerrar"
              className="btn btn-square btn-ghost btn-sm"
              onClick={close}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </header>
          {view.show === "new" ? (
            <div className="p-4">
              <PriceListForm onSaved={back} />
            </div>
          ) : list && view.show === "list" ? (
            <div className="p-4">
              <PriceListForm
                id={list.id}
                list={list.values}
                customers={list.customers}
                others={prices.lists
                  .filter((l) => l.id !== list.id)
                  .map((l) => ({ value: l.id, label: l.values.name }))}
                onSaved={back}
              />
            </div>
          ) : list ? (
            <div className="p-4">
              <p className="mb-3 text-sm">
                Precio base {prices.base}. Con el descuento de la lista: {list.discounted}.
              </p>
              <ProductTiersForm
                priceListId={list.id}
                tiers={{ productId, tiers: list.tiers }}
                onSaved={back}
              />
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="table table-sm">
                  <thead>
                    <tr>
                      <th className="px-4 py-3">Lista</th>
                      <th className="px-4 py-3">Cómo se calcula</th>
                      <th className="px-4 py-3 text-right">Precio por 1 {prices.symbol}</th>
                      {canEdit && <th aria-label="Acciones" />}
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="px-4">Precio base</td>
                      <td className="px-4">En el producto</td>
                      <td className="px-4 text-right tabular-nums">{prices.base}</td>
                      {canEdit && <td />}
                    </tr>
                    {prices.lists.map((l) => (
                      <tr key={l.id}>
                        <td className="px-4">{l.values.name}</td>
                        <td className="px-4">{l.detail}</td>
                        <td className="px-4 text-right tabular-nums">{l.price}</td>
                        {canEdit && (
                          <td className="px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs"
                              onClick={() => setView({ show: "prices", id: l.id })}
                            >
                              Cambiar precios
                            </button>
                            <button
                              type="button"
                              aria-label={`Editar la lista ${l.values.name}`}
                              className="btn btn-square btn-ghost btn-xs"
                              onClick={() => setView({ show: "list", id: l.id })}
                            >
                              <Settings2 size={14} aria-hidden="true" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {canEdit && (
                <div className="border-t border-base-300 p-3">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setView({ show: "new" })}
                  >
                    <Plus size={15} aria-hidden="true" />
                    Nueva lista
                  </button>
                </div>
              )}
            </>
          )}
        </div>
        <div className="modal-backdrop">
          <button type="button" tabIndex={-1} onClick={close}>
            Cerrar
          </button>
        </div>
      </dialog>
    </>
  );
}
