# Carta Porte

Aprobado el 2026-12-31. Programados los pasos 1 y 2.

Basado en la sección 2.7.7 de la Resolución Miscelánea Fiscal 2026 y el complemento 3.1. Antes del paso 3 hay que revisar las reglas de 2027.

## Cuándo se necesita
Mercancía propia en vehículos propios lleva un CFDI de traslado, en ceros y con el RFC de la empresa como emisor y receptor. Si usa paquetería o fletera, la Carta Porte la emite el transportista.

| Ruta | VL o C2 | C3 |
|---|---|---|
| Sin carretera federal | Sin Carta Porte | Sin Carta Porte |
| Tramo federal dentro de 30 km, del origen al destino final | Sin Carta Porte | Con Carta Porte |
| Tramo federal de más de 30 km | Con Carta Porte | Con Carta Porte |

Los medicamentos siempre la necesitan.

## Reglas
- **Una por viaje**, con folio `CPO/00001`. Sale de una sola sucursal y cada parada, pedido o traspaso, es un destino. Con mercancía de varias sucursales se hace un viaje por cada una.
- **Carretera federal:** cada viaje dice "No", "Hasta 30 km" o "Más de 30 km". Con eso y el vehículo, el sistema dice si hace falta.
- **Se timbra con un botón antes de salir.** Lo que falte se avisa todo junto.
- **Salir sin ella cuando hace falta:** el chofer no puede; la oficina sí, con un motivo que queda en el historial.
- **Ya timbrada, el viaje no se edita.** Para cambiar chofer, vehículo, ruta o carga se timbra otra que la sustituye y se cancela la anterior.
- **Lo no entregado regresa con la misma**, si es la misma mercancía y no aumenta la cantidad.
- **Cancelar el viaje** pide cancelar antes su Carta Porte.
- **Hoja imprimible**, también en el celular del chofer.
- **Si no hace falta,** el mismo botón timbra el traslado sin complemento. Es opcional y no detiene la salida.
- **Permiso especial:** "Timbrar Carta Porte", aparte del de facturas.

## Datos
- **Producto:** peso en kg por unidad, con su empaque, y si es material peligroso o medicamento. Los servicios no los llevan.
- **Dirección del contacto y sucursal:** estado, elegido de la lista del SAT, y código postal. Colonia, municipio y localidad no son obligatorios. En una dirección de otro país, el estado queda vacío.
- **Vehículo y chofer:** ver [flota.md](flota.md). Sin permiso SICT, o con uno local o estatal, se elige TPXX00.
- **Viaje:** kilómetros desde la parada anterior y hora estimada de salida y de cada llegada. Una llegada con hora menor que la anterior es del día siguiente.
- **Dirección del pedido:** la copia de la venta; si le falta estado o código postal, se toman de la dirección actual del cliente.
- Son opcionales al capturar; se exigen al timbrar. El borrador del viaje lista lo que falta, con enlace a cada registro.

## Pasos
1. Datos del producto, las direcciones, la sucursal y el vehículo. Programado.
2. Carretera federal, kilómetros y horarios en el viaje, con aviso de lo que falta. Programado; la salida todavía no lo revisa.
3. Timbrar, sustituir, cancelar e imprimir.

## Por confirmar con el contador
- Si un traslado por viaje cubre también la mercancía ya facturada a distintos clientes.
- Si en entregas locales basta la factura de venta.
- Si se puede usar el RFC genérico para clientes sin RFC.

## Fuera por ahora
Material peligroso, medicamentos, remolques, vehículos rentados, comercio exterior y fletes a terceros. Un viaje con material peligroso o medicamentos no se timbra, y dice por qué.
