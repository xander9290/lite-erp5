# Sucursales, almacenes y etapas de surtido

Aprobado el 2026-12-31. Cuatro niveles: empresa → sucursal → almacén → ubicación.

## Ya programado: sucursales
- Cada empresa nace con la sucursal "Matriz" (`MTZ`) y su "Almacén principal". Las que ya existían la recibieron con todos sus almacenes.
- **Datos:** nombre, código, dirección, estado, código postal y almacenes. Dirección, estado y código postal son opcionales.
- **Un documento es de la sucursal de su almacén.** Si el almacén pasa a otra sucursal, sus documentos pasan con él, y la sucursal anterior deja de verlos; los folios no cambian.
- **Folios:** ventas, compras, recepciones, devoluciones y movimientos llevan la sucursal y numeración propia, como `MTZ/VTA/00001`. Los de la empresa (cobros, facturas, pagos y viajes) van sin ella, como `COB/00001`. Los folios anteriores, como `EMP-VTA-00001`, no cambian.
- **Sucursal activa:** se elige arriba, junto a la empresa, si el usuario trabaja en más de una. Ahí nacen los documentos. Al cambiarla se queda en la misma pantalla; al cambiar de empresa, en la misma sección.
- **Usuarios:** trabajan en todas las sucursales o solo en las que se les den, al menos una. Nadie da acceso a una donde no trabaja.
- **Entre sucursales:** cada quien ve lo de las suyas, y solo captura, confirma o cancela quien trabaja en la sucursal.
  - **Listas:** Ventas, Compras, Movimientos y Pedidos muestran la sucursal activa, igual que los contadores de productos y contactos. Quien trabaja en toda la empresa puede pedir "Todas las sucursales", que incluye las archivadas.
  - **Abrir o imprimir un documento** pide trabajar en su sucursal. Quien ve la facturación de clientes abre las ventas de todas, y quien ve facturas de proveedor, las compras.
  - **Traspasos:** los ven las dos sucursales.
  - **De toda la empresa:** Facturación completa, límite de crédito, existencias, viajes, catálogos y auditoría. Los documentos de otra sucursal aparecen ahí sin enlace o no se abren.
- **Traspaso:** sale de un almacén propio y entra a cualquiera de la empresa. A otra sucursal queda en tránsito hasta que allá lo reciben; ver [inventario.md](inventario.md).
- **Facturas:** el lugar de expedición es el código postal de la sucursal de la venta o, si no tiene, el de la empresa. La factura global y los complementos de pago usan el de la empresa.
- Clientes, productos y precios se comparten entre las sucursales de una empresa, no entre empresas del grupo.
- Se archiva una sucursal sin almacenes activos, y siempre queda una. Quien solo trabajaba en ella pierde el acceso hasta que se le dé otra.
- Usa el permiso de editar la empresa.
- **Distribución:** solo surte, revisa y entrega quien trabaja en la sucursal del pedido. Los viajes son de toda la empresa, porque pueden llevar pedidos de varias; ahí registra la entrega quien lleva el viaje.

## Ya programado: apartado
Al confirmar la venta se aparta la mercancía y sale al surtirse. Las reglas están en [inventario.md](inventario.md).

## Ya programado: etapas de surtido
- Cada almacén elige una forma de surtir, de una lista fija. Los almacenes empiezan en 1 etapa.
  - **1 etapa:** confirmar la venta entrega la mercancía.
  - **2 etapas:** el mostrador vende; el almacén surte y entrega en un solo paso.
  - **3 etapas:** se surte y luego se entrega, en pasos separados.
  - **4 etapas:** además se revisa o empaca antes de entregar.
- **Mínimos por forma de envío:** lo que el cliente recoge después lleva al menos 2 etapas, y lo que se envía, 3. "Cliente aquí" sigue las del almacén.
- La venta guarda sus etapas al confirmar. Cambiar el almacén solo afecta a las siguientes.
- Una venta sin mercancía queda entregada al confirmar.
- Lo que va en viaje sale ya surtido y, con 4 etapas, revisado. Si no se entrega, regresa a esa misma etapa.
- Cada paso guarda quién y cuándo, y se puede deshacer. No se exige que sean personas distintas.
- Todos los pasos usan el permiso de editar Distribución.

## Ya programado: ubicaciones
- Opcionales por almacén, como `A-01-03`. Cada almacén define las suyas y lleva la existencia en cada una. Las reglas están en [inventario.md](inventario.md).

## Fuera de alcance
- Ventas entre empresas del grupo.
- Un diseñador libre de etapas.
