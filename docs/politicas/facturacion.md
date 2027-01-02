# Facturación

Aprobado el 2026-12-30. Programados los tres pasos del final.

## Proveedores
- **Factura (`FPR/00001`):** borrador, confirmada o cancelada. Se registra desde una compra, con una o varias de sus recepciones sin facturar. Lleva folio del proveedor, fecha, folio fiscal opcional y total. La deuda nace al confirmarla.
- **Límite:** cada recepción va en una sola factura vigente. No se repiten el folio con el mismo proveedor ni el folio fiscal.
- **Diferencias:** lo calculado es lo recibido menos lo devuelto, con impuestos. Si el total no coincide se pide el motivo. Se debe lo que dice la factura y el costo del inventario no cambia.
- **Vencimiento:** fecha de la factura más el plazo del proveedor, que está en su contacto. Sin plazo vence el mismo día.
- **Notas de crédito (`NCP/00001`):** bajan lo que se debe en una factura. Si ya estaba pagada, queda saldo a favor.
- **Pagos (`PAG/00001`):** parciales o totales; uno puede cubrir varias facturas del mismo proveedor y usar sus saldos a favor. Si solo toma saldo a favor, es un reembolso. Se anulan, no se borran.
- **Cancelar una factura:** antes se anulan sus pagos y notas. Sus recepciones quedan libres. Para anular una recepción facturada, primero se cancela su factura.
- **Por pagar:** lo que se le debe a cada proveedor según los días que lleva vencido (1–30, 31–60, 61–90 y más de 90). Al abrir un proveedor se ven sus facturas y se le paga; también se pueden ver todas las facturas juntas. Lo que está a favor se muestra aparte y se resta de su saldo. Lo recibido sin factura se ve aparte.

## Facturas de venta (CFDI 4.0)
- La deuda del cliente nace en la venta. Facturar no cambia su saldo.
- Una factura por venta, completa y ya confirmada. Se timbra con un botón, nunca sola al confirmar.
- **En la lista de Ventas** se ve en qué va la factura de cada una, y el filtro "Por facturar" junta las que faltan y las rechazadas. No incluye las que van en la global ni las devueltas por completo.
- **Forma de pago:** ya cobrada sale en una exhibición (PUE), aunque se haya cobrado en varias partes; se propone la forma que suma más. Si debe algo sale en parcialidades (PPD) y cada cobro posterior lleva su complemento.
- **Datos fiscales:** empresa y cliente llevan régimen y código postal fiscal; el cliente, también uso de CFDI. Productos, unidades, impuestos y formas de pago llevan su clave del SAT. Si falta algo se avisa todo junto antes de enviar. El código postal del cliente es el de su dirección fiscal. Al cobrar se distingue tarjeta de crédito y de débito; con "Otro" se elige la clave al timbrar.
- **Estados (`FAC/00001`):** sin respuesta, rechazada, timbrada, cancelación en proceso y cancelada. Una rechazada se corrige y se timbra con el mismo folio.
- **Todavía no se facturan:** al RFC genérico (van en la global), con importes en cero o con IVA e IEPS a la vez.
- **Complementos (`CPG/00001`):** uno por cobro, desde el cobro, con todas las facturas en parcialidades que cubre. Una venta que se factura después lleva el suyo aparte. El SAT pide timbrarlo a más tardar el día 5 del mes siguiente al cobro. Un cobro con complemento no se anula sin cancelarlo antes.
- **Devoluciones (`NCV/00001`):** si la venta ya se facturó, se ofrece timbrar la nota de crédito. Una devolución anterior a la factura también: la factura sale completa. El reembolso se registra en la venta y una devolución con nota no se anula sin cancelarla antes.
- **Orden:** los complementos y notas de una factura en parcialidades se timbran en el orden en que se registraron, porque cada uno parte del saldo anterior.
- **Factura global (`FGL/00001`):** por día, semana o mes ya terminado, con las ventas cobradas de clientes sin RFC que no se han facturado, menos lo que ya devolvieron. Una semana termina con su mes. El SAT pide timbrarla en las 24 horas siguientes al cierre. No admite ventas con retenciones.
- **Venta de una global que pide factura:** se cancela la global con el motivo 04, se factura esa venta a su cliente y se timbra la global de nuevo con las demás.
- **Cancelar una factura con complementos o notas:** primero se cancelan esos.
- **Sustituir:** para corregir una timbrada se timbra otra que la reemplaza y luego se cancela la primera con el motivo 01.
- **Cancelar:** pide el motivo del SAT y solo cuenta cuando el SAT responde. Una venta facturada no se cancela sin cancelar antes su factura.
- **Sin duplicados:** si se corta la conexión se repite el mismo envío. A las 70 horas deja de ser seguro repetirlo: se busca en el portal de SW y se puede descartar.
- **Timbrado:** SW sapien. El token va en la configuración del servidor, nunca en la base ni en el repositorio.

## Permisos
- Facturas de proveedor: ver, editar y confirmar (también cancela confirmadas y registra notas de crédito). Quien las ve, ve sus importes.
- Especiales: pagar a proveedores, timbrar y cancelar ante el SAT.

## Orden
1. Facturas de proveedor, notas, pagos y "Por pagar". Programado.
2. Datos fiscales, timbrar ventas y cancelar. Programado; probado en SW: factura en parcialidades y cancelación.
3. Complementos de pago, notas de crédito de venta y factura global. Programado; probado en SW: complemento, nota de crédito y global. Faltan el complemento de varias facturas, las retenciones, el IVA 0 % y sustituir.

## Fuera por ahora
Gastos sin compra (luz, renta), leer el XML del proveedor, anticipos, otras monedas, contabilidad y envío por correo.
