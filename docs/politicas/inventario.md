# Inventario

Aprobado y programado el 2026-12-29.

## Almacenes
- Varios por sucursal ([sucursales](sucursales.md)); cada empresa nace con "Almacén principal".
- **Existencias negativas:** se permiten o no en cada almacén. Al inicio, no.
- Un almacén con existencias no se archiva.

## Ubicaciones
- Cada almacén decide si las usa y define las suyas, como `A-01-03`. Al inicio, no.
- Se crean y editan en el almacén o en Configuración → Ubicaciones, donde cada una muestra los productos que contiene. Una ubicación no cambia de almacén.
- La existencia se lleva en cada una. Lo que no tiene queda **sin ubicación**: así empieza lo que ya había al encenderlas.
- **Entradas:** sin indicarla, van a la ubicación habitual del producto en ese almacén, si tiene. Al recibir una compra ya viene propuesta; si se borra, entra sin ubicación.
- **Devoluciones:** se puede elegir una sola ubicación para todo lo que entra o sale.
- **Surtido:** el sistema propone y el surtidor solo corrige; ver [distribución](distribucion.md).
- **Salidas:** sin indicarla, se toman en el orden de los códigos (A-2 antes que A-10) y al final lo que no tiene ubicación.
- **Ajustes:** se cuenta cada ubicación por separado.
- **Mover piezas** dentro del almacén es un traspaso inmediato; pide el permiso de confirmar.
- Una ubicación nunca queda en negativo. El faltante se anota sin ubicación y lo cubre lo primero que entra, aunque se indique dónde.
- Lo apartado es por almacén: vender no compromete una ubicación.
- Cancelar regresa las piezas a donde estaban; si ya se movieron, las toma de donde estén.
- La que ya se usó no se quita, se archiva; con existencias, tampoco se archiva.
- Si el almacén deja de usarlas se ocultan, sin borrarse.

## Movimientos
- **Tipos:** entrada, salida, traspaso, ajuste y preparación, cada uno con su folio, encabezado por el código de la sucursal.
- Las salidas y entradas que generan las ventas y devoluciones solo se cancelan desde Ventas.
- **Estados:** borrador, confirmado y cancelado. Solo el confirmado mueve existencias.
- Un confirmado no se edita; cancelarlo crea los movimientos inversos. Un borrador cancelado no mueve nada.
- **Traspaso:** inmediato entre almacenes de la misma sucursal. A otra sucursal va en dos tiempos:
  - **Enviar** saca la mercancía y la deja **en tránsito**. No está en ningún almacén ni se puede vender, pero sigue contando en el valor, el costo promedio y el mínimo del almacén que la espera.
  - **Recibir** la hace la sucursal de destino, con lo que de verdad llegó, completo o por partes. No se puede recibir más de lo enviado.
  - **Lo que falta** sigue en tránsito. La sucursal que envió puede **cerrar el traspaso** y eso regresa a su existencia; si se perdió, lo registra con un ajuste.
  - **Cancelar el envío** solo se puede mientras no haya llegado nada. Lo ya recibido se regresa con otro traspaso.
  - Puede ir en un viaje; ver [distribucion.md](distribucion.md).
  - **Hoja de traspaso:** se imprime ya enviado y acompaña la mercancía. Sin costos; con espacio para anotar lo que llegó y firmas de quien entrega, transporta y recibe.
  - Un almacén con traspasos en tránsito no se archiva.
  - Los que se confirmaron antes de esta regla quedaron como estaban.
- **Ajuste:** se captura lo contado y, al confirmar, se registra la diferencia. Solo afecta a los productos anotados.
- **Preparación:** hace un bien con su receta, desde el botón Preparar del producto o en Nuevo movimiento. Aprobada el 2027-01-01.
  - Se anotan las tandas y cuánto salió; vacío toma lo que rinde la receta.
  - Saca los ingredientes y mete lo hecho en el mismo almacén, al costo de lo que se usó. Si rinde menos, cada uno cuesta más.
  - No hay borrador: se confirma al guardar y pide ese permiso. Cancelarla lo regresa todo.
  - Un preparado puede llevar otro; cada uno se prepara por separado.
- **Motivo:** obligatorio, salvo en traspasos y preparaciones.

## Existencias
- Se calculan por producto y almacén sumando movimientos. Los servicios no llevan.
- Cada producto puede tener un mínimo por almacén.

## Apartado
- Lo vendido y sin surtir sigue en la existencia, pero no está **disponible**. En productos con lote o serie se aparta el elegido.
- Lo apartado no se puede vender ni sacar con una salida, traspaso, devolución a proveedor o cancelación, salvo que el almacén permita negativos. Un lote o serie nunca.
- Un **ajuste** sí puede dejar menos de lo apartado, porque registra lo contado: avisa, y se surte lo que alcance.
- Se aparta al confirmar la venta. Se libera al surtir, devolver o cancelar. No vence.
- El mínimo y la sugerencia de compra se comparan con lo disponible.
- Un almacén con pedidos por surtir no se archiva.

## Lotes y series
- Opción por producto: ninguno, por lote (con caducidad opcional) o por número de serie.
- Un lote o serie nunca queda en negativo, aunque el almacén lo permita.
- Una serie es una sola pieza y solo puede estar en un almacén.
- Tipo, unidad y seguimiento del producto no cambian cuando ya tiene movimientos.

## Costo
- Promedio ponderado por empresa y producto. Lo actualizan las entradas.
- Entrada sin costo capturado: toma el promedio actual.
- Si la existencia era cero o negativa, el costo de la entrada pasa a ser el promedio.
- Ver y capturar costos es un permiso especial.

## Permisos
- Ver, capturar borradores y confirmar van por separado. Cancelar un confirmado, enviar y recibir traspasos usan el de confirmar.
- Los almacenes tienen su propio permiso.

## Fuera por ahora
- Equivalencias entre unidades (caja = 12 piezas): en el producto; ver `compras.md`.
