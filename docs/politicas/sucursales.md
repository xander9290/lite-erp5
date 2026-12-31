# Sucursales, almacenes y etapas de surtido

Aprobado el 2026-12-31. Cuatro niveles: empresa → sucursal → almacén → ubicación.

## Ya programado: sucursales
- Cada empresa nace con la sucursal "Matriz" (`MTZ`) y su "Almacén principal". Las que ya existían la recibieron con todos sus almacenes.
- **Datos:** nombre, código, dirección, código postal y almacenes. Dirección y código postal son opcionales.
- **Un documento es de la sucursal de su almacén.** Si el almacén pasa a otra sucursal, sus documentos pasan con él; los folios no cambian.
- **Folios:** ventas, compras, recepciones, devoluciones y movimientos llevan la sucursal y numeración propia, como `EMP-MTZ-VTA-00001`. Los de la empresa (cobros, facturas, pagos y viajes) siguen igual, y los folios anteriores no cambian.
- **Sucursal activa:** se elige arriba, junto a la empresa, si el usuario trabaja en más de una. Ahí nacen los documentos.
- **Usuarios:** trabajan en todas las sucursales o solo en las que se les den, al menos una. Nadie da acceso a una donde no trabaja.
- **Entre sucursales:** se consultan los documentos y existencias de toda la empresa, pero solo captura, confirma o cancela quien trabaja en la sucursal. Cobrar y facturar es de toda la empresa.
- **Traspaso:** sale de un almacén propio y entra a cualquiera de la empresa.
- **Facturas:** el lugar de expedición es el código postal de la sucursal de la venta o, si no tiene, el de la empresa. La factura global y los complementos de pago usan el de la empresa.
- Clientes, productos y precios se comparten entre las sucursales de una empresa, no entre empresas del grupo.
- Se archiva una sucursal sin almacenes activos, y siempre queda una. Quien solo trabajaba en ella pierde el acceso hasta que se le dé otra.
- Usa el permiso de editar la empresa.
- Distribución no cambia: muestra los pedidos y viajes de toda la empresa.

## Acordado, sin programar
1. **Apartado:** al confirmar la venta se aparta la mercancía y sale al surtirse. "Disponible" descuenta lo apartado.
2. **Etapas de surtido por almacén**, de una lista fija:
   - 1 etapa: confirmar entrega la mercancía.
   - 2 etapas: el mostrador levanta el pedido; el almacén surte y entrega.
   - 3 etapas: el almacén surte y otra persona entrega.
   - 4 etapas: además, revisión o empaque.
   - Lo que va en viaje siempre se surte primero y pasa por "En ruta".
3. **Ubicaciones:** opcionales por almacén, como `A-01-03`.

## Fuera de alcance
- Ventas entre empresas del grupo.
- Mercancía en tránsito entre sucursales.
- Un diseñador libre de etapas.
