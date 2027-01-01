# Distribución

Aprobado el 2026-12-31. Programadas las formas de envío, las etapas 1 a 4 y los traspasos en viaje.

## Formas de envío
- Se crean en Ventas › Configuración, con nombre y tipo. El tipo decide qué pide la venta y no cambia si ya se usó.
- **Servicio en tienda:** cliente aquí y cliente recoge. No piden nada más.
- **Logístico:** local y foráneo. Piden una dirección de entrega del cliente; se propone solo si tiene una; entre varias, la elige el vendedor. Sin ella se guarda el borrador, pero no se confirma.
- La forma de envío es obligatoria para confirmar. El cliente no tiene una habitual: el vendedor la elige cada vez, para no equivocarse por omisión.
- Al confirmar se guarda una copia de la dirección.
- El envío se cobra como un servicio en las líneas.

## Existencias
- Confirmar la venta **aparta** la mercancía; sale del almacén al **surtir**. La entrega solo registra en qué va el pedido.
- En un almacén de 1 etapa, "Cliente aquí" sale al confirmar.
- **Deshacer el surtido** regresa la mercancía al almacén, otra vez apartada. Si después de surtir hubo devoluciones, se anulan primero.
- Las reglas de lo apartado están en `inventario.md`.

## Etapa 1: surtido y entrega (programada)
- Los pasos dependen de las etapas del almacén ([sucursales](sucursales.md)): por surtir, surtido, revisado y entregado. Si va en un viaje, también "en ruta".
- Una venta sin mercancía queda entregada al confirmar.
- Se surte y se entrega el pedido completo, sin lo que ya se haya devuelto. Un pedido devuelto por completo deja de estar pendiente.
- Cada paso guarda quién y cuándo; la hora es la del registro. La entrega pide quién recibió; las notas son opcionales.
- **Deshacer** regresa una etapa, para corregir errores, y queda en el historial.
- La factura va aparte: puede timbrarse antes o después de entregar.
- **Pedidos:** lista de lo pendiente, primero lo más antiguo, sin precios. La hoja de surtido se imprime desde cada uno, en el orden de las ubicaciones si el almacén las usa.
- **Ubicaciones:** el pedido y su hoja dicen cuántas piezas tomar de cada una. Si el surtidor las tomó de otra, lo corrige con "Surtir de otra ubicación"; debe sumar lo que se surte y haber existencia ahí. Ya surtido, el pedido muestra de dónde salieron.
- **Cancelar la venta:** no se puede si ya está surtida o entregada; se deshace el surtido o se registra una devolución. Las entregadas al confirmar se cancelan como siempre.
- Las ventas confirmadas antes de esta etapa quedaron como entregadas.
- **Permisos:** ver y editar.

## Etapa 2: viajes y bitácora (programada)
- **Viaje:** folio, vehículo, chofer (se propone el habitual), fecha y pedidos en orden de entrega. Opcionales: hora de salida, carretera federal, y kilómetros y hora de llegada de cada entrega; los usa la [Carta Porte](carta-porte.md). Borrador, en ruta, terminado o cancelado.
- Solo lleva pedidos surtidos (o revisados, con 4 etapas), locales o foráneos, y cada uno en un solo viaje a la vez. Un pedido suelto se puede seguir entregando sin viaje.
- **Salida y regreso** guardan hora (la del registro) y kilometraje. El regreso no puede ser menor que la salida, y sube el del vehículo.
- Un vehículo o un chofer no puede estar en dos viajes en ruta a la vez.
- Licencia o póliza vencida, o un kilometraje menor al último del vehículo: avisa y deja continuar; quien lo aceptó queda en el historial.
- **Hoja de ruta:** direcciones, teléfonos, notas, mercancía y lo que se debe de cada venta, con su vencimiento si es a crédito.
- **No entregado:** pide motivo y el pedido regresa a surtido o revisado, para otro viaje. **Rechazo parcial:** se registra como entregado y se hace la devolución en la venta.
- El viaje termina cuando todos sus pedidos tienen resultado.
- **Deshacer:** la salida, mientras no haya entregas; una entrega, mientras el viaje siga en ruta. Si ya terminó, se deshace en el pedido y la bitácora lo muestra como no entregado.
- Solo se cancela un borrador. Una venta en ruta no se cancela.
- **Bitácora:** por chofer y fechas, qué llevó, a qué hora salió y qué pasó con cada pedido. La última entrega y el recorrido se ven en Viajes.
- **Permisos:** los mismos de Distribución.

## Etapa 3: pantalla del chofer (programada)
- **Mis viajes**, para el celular. Permiso especial "Ver sus viajes como chofer y registrar sus entregas"; no da acceso a nada más.
- El usuario se liga al chofer en Flota › Choferes. Ve solo sus viajes: por salir, en ruta y los últimos 10 terminados.
- Registra salida, entregas y regreso, y puede deshacer una entrega mientras siga en ruta. Las reglas son las mismas de la oficina.
- **Licencia o póliza vencida:** el chofer no puede aceptar el aviso; la salida la registra la oficina.
- Ve dirección, teléfono, notas, mercancía y lo que se debe de cada venta. "Ver mapa" abre la dirección en Google Maps.
- No cambia pedidos ni cancela viajes. Los cobros y las devoluciones se registran en la oficina.
- Necesita conexión a internet.

## Etapa 4: foto, firma y ubicación (programada)
- Las captura el chofer en Mis viajes. Todas son **opcionales**, para no detener una entrega. Lo no entregado lleva foto y ubicación, pero no firma.
- La foto se reduce en el celular antes de subirla. La ubicación es la del momento de registrar, con su margen de error.
- Se ven en el viaje y en el pedido, con el permiso de Distribución. El chofer solo ve las de sus viajes.
- **Cloudinary**, con la cuenta de la empresa: guarda las imágenes en privado y el sistema revisa el permiso cada vez que se abren. Sin configurarlo (`CLOUDINARY_URL`), se registra igual y solo se guarda la ubicación.
- **Se conservan sin límite.** Al deshacer una entrega dejan de verse; la imagen sigue en Cloudinary hasta que se registre otra en su lugar.

## Traspasos en viaje (programada)
- Un viaje lleva pedidos y **traspasos a otra sucursal**, en el orden que se elija. Un traspaso se puede seguir enviando sin viaje.
- Solo sube lo que ya se envió y sigue en tránsito. La salida del viaje no envía el traspaso ni mueve existencias.
- **Entregarlo solo registra que llegó:** quién recibió, con foto, firma y ubicación opcionales del chofer. La mercancía entra cuando la sucursal la cuenta y la recibe.
- **Entregado sin recibir:** Movimientos muestra la hora de entrega mientras la sucursal no lo reciba.
- **No entregado:** pide motivo y sigue en tránsito, para otro viaje. Lo que faltó por recibir también puede ir en otro.
- **En ruta no se cancela ni se cierra el traspaso:** primero se registra qué pasó. Si se canceló o se recibió antes de salir, el viaje pide quitarlo.
- **Deshacer la entrega:** con el viaje en ruta y si la sucursal aún no lo recibe.
- La hoja de ruta lleva su mercancía y la dirección de la sucursal; la hoja de traspaso, el viaje, el chofer y el vehículo.
- **Permisos:** los mismos de Distribución; no piden ninguno de Inventario.

## Después
- **Paquetería:** tipo fletera, con número de guía y rastreo.
- **Carta Porte:** ver [carta-porte.md](carta-porte.md).

## Fuera por ahora
Surtido o entrega parcial, rastreo por GPS, optimización de rutas y peso de la carga.
