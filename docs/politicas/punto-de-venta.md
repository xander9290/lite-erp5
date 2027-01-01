# Punto de venta

Aprobado el 2026-12-31. Programados los tres pasos del final.

Una venta de caja es una [venta](ventas.md) normal capturada en una pantalla rápida: mismos folios, precios, existencias, devoluciones y facturas. Lo propio son las cajas, los turnos y el corte.

## Cajas y turnos
- **Caja:** nombre y almacén, de donde toma su sucursal. Con un turno abierto no cambia de almacén ni se archiva.
- **Turno (`MTZ/TUR/00001`):** se abre contando el fondo inicial. Uno abierto por caja y uno por cajero. Sin turno no se cobra en caja.
- **Entradas y retiros de efectivo:** con motivo; quedan en el turno. La entrada la registra el cajero; el retiro, quien supervisa, y no pasa del efectivo que hay. Se anulan, no se borran, mientras el turno siga abierto.
- **Corte:** quien cierra cuenta el efectivo sin ver lo esperado, ni los cobros que lo revelan. Tras aceptar el conteo el turno se cierra y se muestra la diferencia. Si no cuadra se pide el motivo; mientras falte, el corte no se imprime y el cajero no abre otro turno.
- **Un turno cerrado** no se edita ni se reabre, y su corte no cambia aunque después se anule un cobro. Tarjeta, transferencia y demás se muestran por total, también hasta cerrar.

## Cobros hechos desde Ventas
- Un cobro o reembolso en efectivo entra al turno abierto de quien lo registra, si no tiene fecha anterior a la apertura. Las otras formas de pago, no; las de una venta de caja sí entran a su turno.
- Anular un cobro que está en un turno lo hace quien supervisa.

## Vender
- Con lector de código de barras, SKU o nombre; repetir el código suma uno y `3*` antes agrega tres. Todo con el teclado.
- El cliente nace "Público en general" y se puede cambiar. Necesita su lista de precios.
- El precio es el de la lista del cliente; cambiarlo o dar descuento pide el permiso de Ventas.
- La mercancía sale al cobrar, aunque el almacén surta en varias etapas. Lo que se envía se captura en Ventas.
- Una venta a medias se deja pendiente, como borrador. La retoma o descarta cualquier cajero de la sucursal.

## Cobrar
- Se cobra completo, con una o varias formas de pago. Solo el efectivo da cambio. A crédito se vende en Ventas.
- Venta, salida y cobro se guardan juntos o no se guarda nada.
- Ticket de 80 mm desde el navegador. Al reimprimirse sale marcado como copia.

## Facturas y devoluciones
- **Buscar ticket:** por folio o solo su número. Cualquier cajero de la sucursal lo abre, aunque lo haya cobrado otro.
- Con cliente y datos fiscales completos el cajero factura ahí mismo sus ventas de caja; lo demás va en la global. Sustituir y cancelar se hace en Facturación.
- Una venta a Público en general, pagada y sin factura vigente, puede cambiar de cliente para facturarse después. El cliente debe tener RFC. Cambian la venta y su cobro, no los precios.
- La devolución la registra quien supervisa. La mercancía entra al almacén de la caja y lo pagado se reembolsa de un turno abierto de la sucursal, suyo o de otro cajero, con la forma de pago que se elija. En efectivo, no más de lo que hay en la caja.
- Si la venta ya se facturó o va en una global, se avisa que falta la nota de crédito. Anular una devolución o su reembolso se hace en Ventas.

## Permisos
- **Usar la caja:** abrir, cobrar, facturar sus ventas y cerrar su propio turno, sin ver la facturación de toda la empresa.
- **Supervisar cajas:** crear cajas, ver todos los turnos de sus sucursales, cerrar los ajenos y registrar retiros, devoluciones y anulaciones. Incluye usar la caja.

## Orden
1. Cajas, turnos, movimientos de efectivo y corte. Programado.
2. Pantalla de venta, cobro y ticket. Programado.
3. Devoluciones en caja, factura desde la caja y cambio de cliente. Programado; sin probar en SW desde la caja.

## Fuera por ahora
Vender sin internet, cobro conectado a la terminal bancaria, abrir el cajón solo, básculas, propinas, puntos y promociones.
