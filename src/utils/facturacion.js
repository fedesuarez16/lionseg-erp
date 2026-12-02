// Reglas de facturación mensual compartidas por el panel.
// Es la MISMA regla que usa el backend (lionseg-back/facturacion/mensual.js)
// para no facturar dos veces: si cambia allá, tiene que cambiar acá.

export const TIME_ZONE = 'America/Argentina/Buenos_Aires';

// 'YYYY-MM' del mes en hora argentina.
export const periodoDe = (fecha = new Date()) => {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(fecha);
  const get = (tipo) => partes.find((p) => p.type === tipo).value;
  return `${get('year')}-${get('month')}`;
};

// Nombre del mes en curso: "diciembre".
export const nombreMes = (fecha = new Date()) =>
  fecha.toLocaleDateString('es-AR', { timeZone: TIME_ZONE, month: 'long' });

// Cuenta como facturada en el mes si la hizo el cron para ese período, o si
// se generó a mano (botón "Enviar Factura") durante ese mes.
export const esDelPeriodo = (factura, periodo) => {
  if (factura.periodo) return factura.periodo === periodo;
  return Boolean(factura.registrationDate) && periodoDe(new Date(factura.registrationDate)) === periodo;
};

// Resumen de la factura más reciente del mes, o null si no hay.
export const facturaDelMes = (cliente, periodo = periodoDe()) => {
  const f = (cliente.invoiceLinks || [])
    .filter((x) => esDelPeriodo(x, periodo))
    .sort((a, b) => new Date(b.registrationDate || 0) - new Date(a.registrationDate || 0))[0];
  if (!f) return null;
  return {
    fecha: f.registrationDate,
    total: f.total,
    origen: f.periodo ? 'Automática' : 'Manual',
    pagada: f.state === 'paid',
    whatsapp: f.whatsapp?.status,
  };
};

export const ESTADO_WHATSAPP = {
  accepted: { texto: 'WhatsApp enviando', clase: 'text-gray-500' },
  sent: { texto: 'WhatsApp enviado', clase: 'text-gray-600' },
  delivered: { texto: 'WhatsApp entregado', clase: 'text-green-700' },
  read: { texto: 'WhatsApp leído', clase: 'text-green-700' },
  failed: { texto: 'WhatsApp falló', clase: 'text-red-600' },
};
