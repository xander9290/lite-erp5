# Inventario

Aprobado y programado el 2026-12-29.

## Almacenes
- Varios por sucursal ([sucursales](sucursales.md)); cada empresa nace con "Almacén principal". Sin ubicaciones internas.
- **Existencias negativas:** se permiten o no en cada almacén. Al inicio, no.
- Un almacén con existencias no se archiva.

## Movimientos
- **Tipos:** entrada, salida, traspaso y ajuste, cada uno con su folio, encabezado por los códigos de la empresa y la sucursal.
- Las salidas y entradas que generan las ventas y devoluciones solo se cancelan desde Ventas.
- **Estados:** borrador, confirmado y cancelado. Solo el confirmado mueve existencias.
- Un confirmado no se edita; cancelarlo crea los movimientos inversos. Un borrador cancelado no mueve nada.
- **Traspaso:** inmediato entre dos almacenes.
- **Ajuste:** se captura lo contado y, al confirmar, se registra la diferencia. Solo afecta a los productos anotados.
- **Motivo:** obligatorio, salvo en traspasos.

## Existencias
- Se calculan por producto y almacén sumando movimientos. Los servicios no llevan.
- Cada producto puede tener un mínimo por almacén.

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
- Ver, capturar borradores y confirmar van por separado. Cancelar un confirmado usa el de confirmar.
- Los almacenes tienen su propio permiso.

## Fuera por ahora
- Reservas, ubicaciones y mercancía en tránsito.
- Equivalencias entre unidades (caja = 12 piezas): en el producto; ver `compras.md`.
