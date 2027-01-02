# Modo restaurante

Aprobado y programado el 2027-01-01.

Es la misma [caja](punto-de-venta.md), con otra pantalla: turnos, corte, cobro, ticket, factura y devoluciones no cambian.

## Activarlo
- Cada caja es **Miscelánea** o **Restaurante**. No cambia con un turno abierto.
- Lo propio de restaurante aparece en Productos solo si la empresa tiene una caja activa en ese modo.

## Productos
- **Platillo:** es un servicio: no lleva existencias, pero su receta saca los ingredientes. Un refresco embotellado es un bien.
- **Botones:** categoría, subcategoría y producto, en el orden que elijas. El color es de la categoría y lo heredan sus subcategorías y productos. Una categoría o producto se puede ocultar de la caja.
- **Agotado:** por sucursal. Quien usa la caja lo marca y lo reactiva. Ya no se agrega, pero lo que estaba en una venta se cobra.

## Modificadores
- Van en grupos que se usan en varios productos, con un mínimo y un máximo: "Término" elige 1, "Extras" de 0 a 3, "Sin…" los que quieras.
- El costo extra se captura **con impuestos**, como lo ve el cliente, y lleva los impuestos del producto. Cambiarlo pide el permiso de precios.
- El extra se suma al precio de su producto, y un descuento de la línea también lo alcanza. Se detalla en el ticket y la comanda; en la factura va dentro del importe.
- La venta guarda su copia del nombre y el costo. Un borrador toma el costo actual.
- También hay una nota libre, sin costo.

## Cuentas
- De mesa, para llevar o a domicilio, con mesero y número de personas. Para llevar pide un nombre; a domicilio, también la dirección.
- Es una venta en borrador: nace al guardar el primer producto, y desde ahí la mesa está ocupada. En Ventas se consulta, pero no se edita.
- El mesero levanta pedidos sin turno; solo cobrar lo pide. Permiso "Tomar pedidos", que ya trae quien usa la caja. El mesero es quien la abrió, y sigue en el ticket aunque cobre otro.
- Una cuenta por mesa, y la mesa es de una sucursal. Una mesa con cuenta abierta no se archiva.
- Cambiar a una mesa ocupada junta las cuentas: queda la que ya estaba ahí, con su cliente; los precios ya puestos no cambian.
- **Cambiar de servicio:** una cuenta abierta pasa entre mesa, para llevar y a domicilio, con los datos que pida el nuevo. Su mesa queda libre y lo enviado a la cocina sigue igual. Si un repartidor ya la lleva, primero se marca como no entregada.
- **Número de orden:** cada cuenta o venta directa lleva el suyo: Orden 1, 2, 3… Es uno por sucursal, compartido por sus cajas de restaurante, y vuelve a 1 al abrir turno sin otro abierto. El de una cuenta que siga abierta no se repite. Sale en la cocina, la comanda, la cuenta y el ticket; el folio de la venta no cambia.
- **Avance:** cada cuenta muestra cuánto de lo enviado ya está listo, como "2 de 4 listos · 50 %", contando piezas.
- Si dos equipos cambian la misma cuenta, el segundo debe abrirla de nuevo: no se pisa lo del primero.
- Al cerrar un turno se avisa cuántas quedan abiertas; las cobra el siguiente.
- La cuenta se puede imprimir antes de cobrar.
- **Dividir por productos:** crea una venta por persona, cada una con su factura. Se separa lo de una persona a la vez, todo o parte de cada producto, y la nueva queda en la misma mesa como "Mesa 2 · cuenta 2". La mesa se libera al cobrar la última. Para deshacerlo se cambia a su misma mesa y se juntan.
- Lo enviado conserva su comanda: la cocina no la ve duplicada, y sigue en la cuenta original.
- **En partes iguales:** es una sola venta con varios pagos, hasta 30, y una sola factura. Se divide al cobrar; el último pago lleva los centavos que sobran.

## Clientes a domicilio
- Se busca al cliente por teléfono o nombre. Al elegirlo se llenan su nombre, teléfono y domicilio; entre varios domicilios, se elige.
- Si no existe se registra ahí mismo, con teléfono, nombre, calle, colonia y referencias. Si existe pero no tiene domicilio, se le pide. Lo hace quien toma pedidos, sin permiso de Contactos.
- El registrado así toma la lista de precios de Público en general. Un teléfono repetido avisa y deja continuar.
- La cuenta guarda el domicilio como estaba. También se puede escribir a mano, sin registrar a nadie.

## Repartidores
- Tablero Domicilios, en Punto de venta y con acceso desde Pedidos de Distribución: tarjetas de la sucursal, primero la más antigua, con el tiempo desde que se levantó el pedido. Se ve ámbar a los 30 minutos y rojo a los 45.
- Etapas: en preparación, listo y en camino. Un repartidor lleva varios pedidos. Son los choferes de Flota, sin viaje, vehículo ni kilometraje.
- Quien toma pedidos marca lo que sale. Con algo sin enviar a la cocina no sale; si la cocina no lo marca listo, avisa.
- En camino, la cuenta no se edita. Si no se entregó, se marca y vuelve a las que esperan.
- El cliente paga en efectivo al recibir. La tarjeta se queda hasta que el repartidor regresa y se liquida: todo lo que lleva se cobra en efectivo en el turno abierto de quien lo recibe, y desaparece. Abre el cajón una vez y no imprime tickets; se repiten desde cada venta.
- Lo que se cobra antes de salir desaparece del tablero.
- El envío es un cargo opcional, como un producto. El cambio que se le da al salir queda fuera por ahora.

## Comandas
- Las áreas de preparación las define cada empresa: empieza con Cocina y Barra, y se agregan las que haga falta, como Postres. Cada una tiene su pantalla y, si se elige, sus impresoras.
- Cada categoría va a un área. Sin elegir usa la de su categoría superior y, si no hay, la primera área: nada deja de prepararse por un olvido. Lo que no se prepara, como un refresco, se apaga en su categoría. Solo se envía lo nuevo.
- Un área en uso por una categoría o con comandas pendientes no se archiva, ni la última.
- En Cuentas y Domicilios, un pedido ya enviado se consulta en una ventana con lo que lleva y en qué va cada platillo; desde ahí se abre para cambiarlo.
- Cobrar envía lo que faltaba, también en una venta directa de la caja.
- Lo enviado no se edita. Cancelarlo, todo o en parte, pide supervisor y motivo, y la cocina lo ve tachado. Si no queda nada, la cuenta se cancela.
- La pantalla de cocina muestra lo pendiente de su sucursal y el tiempo de espera. Se marca listo por platillo o la comanda completa, y una terminada se puede regresar. Permiso propio: "Pantalla de cocina".
- Sin una impresora elegida para su área, las comandas solo se ven en pantalla.

## Propina
- Voluntaria, fuera de la venta y de la factura. El corte la muestra aparte, por mesero. Entregarla en efectivo es una salida del turno.
- Se escribe en cada pago, con su misma forma de pago, y el importe la incluye: con tarjeta es lo que se cobra en la terminal. Si sale del cambio, el cambio baja.
- Es de quien abrió la cuenta. La de efectivo cuenta en lo que debe haber en la caja hasta que se entrega.
- Quien supervisa la entrega desde el turno, con un botón por mesero: sale en efectivo todo lo pendiente, también lo de tarjeta. Anular ese retiro la regresa a lo pendiente.
- Una mal escrita se anula mientras el turno siga abierto y no se haya entregado. Al cerrar se avisa si quedan propinas sin entregar. Una devolución no la cambia.

## Recetas
- Se capturan en el producto: cuánto gasta un platillo de cada ingrediente, en la unidad del ingrediente. Un ingrediente es un bien sin lote ni serie.
- Un **preparado**, como un aderezo de la casa, es un bien con su propia receta; ver [Inventario](inventario.md). El platillo gasta el preparado, no lo que lleva dentro.
- Un extra puede gastar un ingrediente: "Más queso", 0.030 kg. Los "Sin…" no descuentan menos.
- Al cobrar salen los ingredientes y los de sus extras, del almacén de la caja y con la receta de ese momento. No se apartan antes.
- Si no alcanzan, manda el almacén: con existencias negativas permitidas se cobra; si no, se detiene el cobro. Para una cocina conviene permitirlas.
- El costo de la receta cuenta en el margen y en el aviso de venta por debajo del costo.
- **Devolver** un platillo no regresa sus ingredientes; **cancelar** la venta completa, sí.
- **Merma:** al cancelar lo enviado, lo que la cocina marcó listo o quien cancela indica que ya se preparó sale con el motivo "Merma de…". Un refresco no cuenta: regresa a la barra. Si fue un error, se cancela en Movimientos.
- Un ingrediente en uso no se archiva ni cambia de tipo, unidad o seguimiento.
- Solo descuenta lo que se entrega al momento. Una venta hecha en Ventas que se surte por etapas no saca ingredientes.

## Orden
1. Modificadores y pantalla de botones. Programado.
2. Cuentas, mesas, comandas y pantalla de cocina. Programado.
3. Puente de dispositivos: impresoras, cajón y báscula. Programado. Ver [Punto de venta](punto-de-venta.md).
4. Dividir cuentas y propinas. Programado.
5. Recetas y mermas. Programado.
6. Clientes a domicilio. Programado.
7. Tablero de repartidores y su liquidación. Programado.
