# Punto de venta

Aprobado el 2026-12-31. Programados los tres pasos del final.

Una venta de caja es una [venta](ventas.md) normal capturada en una pantalla rápida: mismos folios, precios, existencias, devoluciones y facturas. Lo propio son las cajas, los turnos y el corte. Una caja de restaurante usa otra pantalla: [Modo restaurante](restaurante.md).

## Cajas y turnos
- **Caja:** nombre y almacén, de donde toma su sucursal. Con un turno abierto no cambia de almacén ni se archiva.
- **Turno (`MTZ/TUR/00001`):** se abre contando el fondo inicial. Uno abierto por caja y uno por cajero. Sin turno no se cobra en caja.
- **Entradas y retiros de efectivo:** con motivo; quedan en el turno. La entrada la registra el cajero; el retiro, quien supervisa, y no pasa del efectivo que hay. Se anulan, no se borran, mientras el turno siga abierto.
- **Corte:** quien cierra cuenta el efectivo sin ver lo esperado, ni los cobros que lo revelan. Tras aceptar el conteo el turno se cierra y se muestra la diferencia. Si no cuadra se pide el motivo; mientras falte, el corte no se imprime y el cajero no abre otro turno.
- **Un turno cerrado** no se edita ni se reabre, y su corte no cambia aunque después se anule un cobro. Tarjeta, transferencia y demás se muestran por total, también hasta cerrar. Las [propinas](restaurante.md) van aparte.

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

## Puente de dispositivos
Programado el 2027-01-01; probado con equipos simulados, falta con reales. Sirve a los dos modos.
- **Puente:** programa propio (`public/puente.mjs`, Node sin paquetes) instalado en el local. Pregunta al ERP qué hay por hacer y habla con los equipos. Uno en la red basta para las impresoras de red; lo conectado por puerto serie necesita el suyo en esa computadora.
- Es de una sucursal y entra con su propia clave, que solo se ve al crearla. Cambiarla deja fuera a la anterior. Solo habla con equipos de la red del local.
- **Impresoras:** ESC/POS de red, de 80 o 58 mm. Cada caja elige la de sus tickets; las de comandas y cuentas son de la sucursal. Sin impresora se sigue imprimiendo desde el navegador.
- Si una falla, la venta sigue: lo que falte espera en "Sin imprimir", con el motivo, y se reintenta cada 10 segundos hasta por 12 horas. Se puede descartar.
- **Comandas:** salen al enviar. Lo cancelado sale aparte como CANCELADO, con su motivo. Un cambio de mesa solo se ve en la pantalla.
- **Cajón:** lo abre la impresora de la caja con un cobro o reembolso en efectivo, una entrada o un retiro. Abrirlo sin eso es de quien supervisa, o con su clave; pide motivo y queda en el historial del turno. Si pasan 15 segundos sin poder, ya no se abre.
- **Báscula conectada:** por puerto serie o red. En un producto cuya unidad es el kilogramo del SAT (KGM), la cantidad se toma del peso ya estable. Si no responde, se escribe a mano.
- **Báscula que imprime etiquetas:** no usa el puente. El formato va en Empresa, como `20PPPPPKKKKKC`: P es el SKU, K el peso en gramos o I el importe en centavos, y C el control.

## Clave de supervisor
- Cada quien que supervisa crea la suya en el menú de su nombre, con su contraseña: de 4 a 8 números, sin repetidos ni seguidos. Es por empresa, se guarda cifrada y nadie más la ve ni la cambia.
- Abre el cajón del turno del cajero, desde Vender o su turno: pide motivo, quién autoriza y su clave. El historial del turno guarda los tres datos, menos la clave.
- Cinco fallos seguidos la bloquean 15 minutos, y queda en el historial de su usuario desde qué sesión fue.
- Solo autoriza quien conserva el permiso y trabaja en la sucursal. Quien supervisa y usa su propia sesión no necesita la clave.

## Monitor de ventas
- Por día o turno, de la sucursal activa: total vendido, por forma de pago, por servicio (mostrador, comedor, para llevar y a domicilio) y por repartidor, con pedidos e importe.
- **Pendiente por cobrar:** aparte del total, lo que suman ahora las cuentas abiertas y las ventas pendientes de la sucursal, por servicio. Solo al ver hoy o un turno abierto.
- **Retiros de caja:** cada uno con hora, caja, motivo, quién e importe, sin los anulados. Incluye las propinas entregadas.
- El total es solo de ventas de caja ya cobradas; las de Ventas y las cuentas abiertas no cuentan. Sin canceladas, y con lo devuelto descontado del día de la venta. Las propinas van aparte.
- Pide su propio permiso, que incluye supervisar, y la clave de quien consulta cada vez, porque revela lo que el corte a ciegas esconde. Se oculta solo a los 5 minutos.

## Permisos
- **Usar la caja:** abrir, cobrar, facturar sus ventas y cerrar su propio turno, sin ver la facturación de toda la empresa.
- **Supervisar cajas:** crear cajas, ver todos los turnos de sus sucursales, cerrar los ajenos y registrar retiros, devoluciones y anulaciones. Incluye usar la caja.
- **Monitor de ventas:** ver lo vendido, con su clave. Incluye supervisar cajas.

## Orden
1. Cajas, turnos, movimientos de efectivo y corte. Programado.
2. Pantalla de venta, cobro y ticket. Programado.
3. Devoluciones en caja, factura desde la caja y cambio de cliente. Programado; la factura de una venta de caja, probada en SW.
4. Clave de supervisor para el cajón. Programado.
5. Monitor de ventas. Programado.

## Fuera por ahora
Vender sin internet, cobro conectado a la terminal bancaria, puntos y promociones.
