# Ventas

Aprobado y programado el 2026-12-29.

## Documento
- Un solo documento: borrador, confirmado o cancelado. El borrador se imprime como cotización.
- **Folio:** código de la sucursal, tipo y consecutivo, como `MTZ/VTA/00001`. Los cobros y facturas van sin [sucursal](sucursales.md). El código se define en Sucursales; cambiarlo solo afecta folios nuevos.
- **Vendedor:** el asignado al cliente; si no tiene, quien captura.
- **Atendió:** quien atendió esa venta, que puede ser otro vendedor o de otra sucursal. Nace con quien captura.
- **Uso de CFDI:** nace con el habitual del cliente y el vendedor lo cambia si pidió otro para esa venta. Se propone al facturar, donde todavía puede cambiarse. No aparece en ventas que van en la factura global.
- Al confirmar guarda su propia copia de cliente, precios e impuestos.

- **Distribución:** forma de envío y dirección de entrega, en [Distribución](distribucion.md).

## Precio y descuento
- La línea nace con el precio de la lista del cliente. Una columna permite elegir otra lista activa o el precio base.
- La línea guarda el precio y de qué lista salió. El volumen cuenta la suma del producto en toda la venta.
- Precio escrito a mano y descuento por línea: requieren un permiso especial. Sin él se conservan los ya autorizados mientras no cambien el cliente, el producto ni la cantidad.
- Sin lista de precios en el cliente, la venta se guarda como borrador pero no se confirma. Aplica también a Público en general.
- Si un precio o impuesto cambió desde el borrador, al confirmar se avisa y se usa el actual.
- Vender por debajo del costo requiere autorización.

## Existencias
- Confirmar aparta la mercancía en el almacén de la venta y surtir la descuenta; si el almacén trabaja en 1 etapa, "Cliente aquí" sale al confirmar. No hay entregas parciales.
- "Disponible" es la existencia menos lo apartado por otras ventas.
- El costo de la venta es el promedio al surtir; hasta entonces, el del momento de confirmar.
- Los negativos siguen el ajuste del almacén. Los servicios no descuentan.
- En productos con lote o serie se elige cuál; se sugiere el que caduca antes.

## Crédito y cobros
- Sin crédito es de contado: vence el mismo día y se puede confirmar sin cobrar. Con crédito vence según el plazo de pago del cliente.
- Ventas y Por cobrar se pueden filtrar por contado o crédito: de crédito es la que vence después de su fecha.
- Superar el límite requiere autorización: cuenta lo que debe más la venta nueva.
- Cobros parciales o totales, con fecha, forma de pago y referencia. Se anulan, no se borran.
- Un cobro puede cubrir varias ventas del mismo cliente. Se reparte primero a la que vence antes y se puede ajustar; no pasa de lo que debe cada una, así que no hay anticipos. Se anula completo, no por venta.
- Si una devolución deja saldo a favor, se registra el reembolso.
- **Por cobrar:** en Facturación, lo que debe cada cliente según los días que lleva vencido (1–30, 31–60, 61–90 y más de 90), facturado o no. Al abrir un cliente se ven sus ventas y se le cobra; también se pueden ver todas las ventas juntas. Lo que está a favor del cliente se muestra aparte y se resta de su saldo.

## Autorizaciones
- Quien tiene el permiso confirma tras un aviso y queda en la auditoría. Quien no lo tiene deja el borrador.

## Cancelaciones y devoluciones
- Cancelar regresa la mercancía o, si no se ha surtido, la deja disponible. Antes hay que anular sus cobros y devoluciones.
- Devoluciones parciales o totales, ligadas a la venta: regresan la mercancía al costo con que salió y bajan el saldo. Pueden entrar a otro almacén. Antes de surtir no entra nada: solo se libera lo apartado.

## Permisos
- Ver, editar y confirmar.
- Especiales: precio libre y descuento, vender bajo costo, superar crédito, registrar cobros y ver márgenes.

## Fuera por ahora
Entregas parciales, comisiones, otras monedas y promociones con fechas (irán separadas de las listas).
