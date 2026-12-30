# Compras

Aprobado el 2026-12-29.

## Documento
- Folio `EMP-COM-00001`; borrador, confirmada o cancelada. Se imprime como orden de compra.
- Lleva proveedor, comprador (nace con quien captura), almacén, fecha, fecha esperada, notas y líneas.
- Confirmar no mueve existencias; solo formaliza el pedido.

## Recepción
- La mercancía entra al recibirla, completa o por partes, cada vez con su folio (`EMP-REC-00001`).
- Guarda quién recibió, almacén, factura o remisión del proveedor, y lotes, series y caducidades.
- Se cuenta en la unidad del producto (piezas), aunque se haya pedido en cajas.
- No se recibe más de lo pedido. Lo que ya no llegará se cierra; se puede reabrir.
- Una recepción por error se anula y la mercancía sale de nuevo. Antes hay que anular sus devoluciones.

## Costos
- La línea propone el último costo de ese proveedor; si no hay, el costo promedio. Se puede cambiar y lleva descuento.
- Entra sin impuestos y con el descuento aplicado, y actualiza el costo promedio.
- Si la factura trae otro costo, se corrige al recibir y queda en la recepción.

## Unidades
- Cada producto puede tener equivalencias (caja = 12 piezas). Se compra en cajas y entra en piezas, con el costo dividido.
- La línea guarda su copia; cambiar una equivalencia no afecta compras anteriores.

## Devoluciones y cancelaciones
- Las devoluciones al proveedor (`EMP-DVP-00001`) salen de una recepción, al costo con que entró. Se anulan, no se borran.
- Para cancelar una compra, primero se anulan sus recepciones.

## Sugerencias
- Desde los productos bajo el mínimo de un almacén se arma un borrador con lo que falta, descontando lo que ya está pedido.

## Permisos
- Ver, editar y confirmar. Aparte, recibir mercancía y devolverla.
- Ven costos quienes editan o confirman compras, o tienen el permiso de costos. Quien solo recibe ve cantidades.

## Para Facturación (decidido el 2026-12-29)
- La deuda con el proveedor nace al registrar su factura, no al pedir ni al recibir.
- Ahí van también los pagos, vencimientos y días de crédito del proveedor, y el saldo a favor por devoluciones.

## Fuera por ahora
Dólares, repartir fletes o aduana, leer el XML, comparar cotizaciones y un pago para varias compras.
