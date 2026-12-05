// src/utils/exitPass.js
// ISSY - Pase de salida (qr_type 'exit_pass', código SAL-): reglas y formatos del lado de la app.
// El backend (POST /api/exit-passes) valida lo mismo; aquí solo se adelanta el mensaje.
// Estados que manda el backend: pending | used | expired | cancelled.

export const EXIT_PASS_LIMITS = {
  maxItems: 20,
  maxPhotosPerItem: 3,
  maxDescription: 120,
  maxQuantity: 999,
  maxName: 120,
  maxIdNumber: 40,
  maxPlate: 15,
  maxWindowMs: 24 * 60 * 60 * 1000,
  maxDaysAhead: 30,
};

export const EXIT_PASS_STATUSES = ['pending', 'used', 'expired', 'cancelled'];

// Color de cada estado (mismos tonos que la app)
export const exitPassStatusColor = (status, colors) => ({
  pending: colors.teal,
  used: colors.textMuted,
  expired: colors.amber,
  cancelled: colors.coral,
}[status] || colors.textMuted);

export const exitPassStatusLabel = (status, t) => ({
  pending: t('exitPass.status.pending', 'Pendiente'),
  used: t('exitPass.status.used', 'Usado'),
  expired: t('exitPass.status.expired', 'Vencido'),
  cancelled: t('exitPass.status.cancelled', 'Cancelado'),
}[status] || status);

// "Lavadora ×1, Sillas ×4"
export const itemsSummary = (items = [], max = 3) => {
  const parts = items.slice(0, max).map((i) => `${i.description} ×${i.quantity}`);
  const rest = items.length - max;
  return rest > 0 ? `${parts.join(', ')} +${rest}` : parts.join(', ');
};

const LOCALES = { es: 'es-HN', en: 'en-US', fr: 'fr-FR', pt: 'pt-BR' };
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

// "Vie 5 dic · 2:00 p. m. – 5:00 p. m." (si termina otro día: "… – sáb 6 dic 1:00 a. m.")
export const formatExitWindow = (validFrom, validUntil, language = 'es') => {
  const locale = LOCALES[language] || 'es-HN';
  const from = validFrom ? new Date(validFrom) : null;
  const until = validUntil ? new Date(validUntil) : null;
  if (!from || !until || isNaN(from) || isNaN(until)) return '';
  const day = (d) => cap(d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' }).replace(/[,.]/g, ''));
  const time = (d) => d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', hour12: true });
  const sameDay = from.toDateString() === until.toDateString();
  return sameDay
    ? `${day(from)} · ${time(from)} – ${time(until)}`
    : `${day(from)} · ${time(from)} – ${language === 'en' ? day(until) : day(until).toLowerCase()} ${time(until)}`;
};

export const formatDateTime = (value, language = 'es') => {
  const d = value ? new Date(value) : null;
  if (!d || isNaN(d)) return '';
  const locale = LOCALES[language] || 'es-HN';
  return `${cap(d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' }).replace(/[,.]/g, ''))} · ${d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', hour12: true })}`;
};

// Une fecha (día) con la hora de otro Date, en hora local del teléfono
export const combineDateTime = (day, time) => {
  const d = new Date(day);
  d.setHours(time.getHours(), time.getMinutes(), 0, 0);
  return d;
};

// Fin de la ventana: si la hora de fin es igual o anterior a la de inicio, termina al día siguiente
export const windowFromPickers = (day, startTime, endTime) => {
  const from = combineDateTime(day, startTime);
  let until = combineDateTime(day, endTime);
  if (until <= from) until = new Date(until.getTime() + 24 * 60 * 60 * 1000);
  return { from, until };
};

/**
 * Valida el formulario. Devuelve { errors: { campo: mensaje }, payload } (payload null si hay errores).
 * items: [{ description, quantity (texto o número), photos: [{ path, uploading, error }] }]
 */
export const buildExitPassPayload = ({ locationId, carrierName, carrierId, plate, from, until, items }, t, now = new Date()) => {
  const L = EXIT_PASS_LIMITS;
  const errors = {};
  const name = (carrierName || '').trim();
  if (!name) errors.carrierName = t('exitPass.errors.carrierRequired', 'Indica quién lleva los artículos');
  else if (name.length > L.maxName) errors.carrierName = t('exitPass.errors.tooLong', 'Texto muy largo');
  const idNumber = (carrierId || '').trim();
  if (idNumber.length > L.maxIdNumber) errors.carrierId = t('exitPass.errors.tooLong', 'Texto muy largo');
  const plateValue = (plate || '').trim().toUpperCase();
  if (plateValue.length > L.maxPlate) errors.plate = t('exitPass.errors.tooLong', 'Texto muy largo');

  if (!(from instanceof Date) || !(until instanceof Date) || isNaN(from) || isNaN(until)) {
    errors.window = t('exitPass.errors.window', 'Revisa la fecha y las horas');
  } else if (until - from > L.maxWindowMs) {
    errors.window = t('exitPass.errors.windowTooLong', 'La ventana es de máximo 24 horas');
  } else if (until <= now) {
    errors.window = t('exitPass.errors.windowPast', 'La hora de fin ya pasó');
  } else if (from.getTime() > now.getTime() + L.maxDaysAhead * 24 * 60 * 60 * 1000) {
    errors.window = t('exitPass.errors.windowTooFar', 'Solo hasta 30 días adelante');
  }

  const list = Array.isArray(items) ? items : [];
  const filled = list.filter((i) => (i.description || '').trim() || (i.photos || []).length);
  if (filled.length === 0) errors.items = t('exitPass.errors.itemsRequired', 'Agrega al menos un artículo');
  else if (filled.length > L.maxItems) errors.items = t('exitPass.errors.tooManyItems', 'Máximo 20 artículos');
  const itemErrors = {};
  filled.forEach((item, index) => {
    const description = (item.description || '').trim();
    const qty = Number(String(item.quantity ?? '').trim());
    if (!description) itemErrors[index] = t('exitPass.errors.itemDescription', 'Describe el artículo');
    else if (description.length > L.maxDescription) itemErrors[index] = t('exitPass.errors.tooLong', 'Texto muy largo');
    else if (!Number.isInteger(qty) || qty < 1 || qty > L.maxQuantity) itemErrors[index] = t('exitPass.errors.quantity', 'Cantidad entre 1 y 999');
    else if ((item.photos || []).some((p) => p.uploading)) itemErrors[index] = t('exitPass.errors.photoUploading', 'Espera a que terminen de subir las fotos');
  });
  if (Object.keys(itemErrors).length) errors.itemErrors = itemErrors;

  if (Object.keys(errors).length) return { errors, payload: null };
  return {
    errors: {},
    payload: {
      location_id: locationId,
      carrier_name: name,
      carrier_id_number: idNumber || null,
      vehicle_plate: plateValue || null,
      valid_from: from.toISOString(),
      valid_until: until.toISOString(),
      items: filled.map((i) => ({
        description: i.description.trim(),
        quantity: Number(String(i.quantity).trim()),
        photo_paths: (i.photos || []).filter((p) => p.path && !p.error).map((p) => p.path),
      })),
    },
  };
};

// Pase del backend → props del "qr" de VisitPassCard (rama exit_pass)
export const toPassCardQr = (pass) => ({
  id: pass.id,
  qr_type: 'exit_pass',
  qr_code: pass.qr_code,
  visitor_name: pass.carrier_name,
  valid_from: pass.valid_from,
  valid_until: pass.valid_until,
  carrier_id_number: pass.carrier_id_number,
  vehicle_plate: pass.vehicle_plate,
  items: pass.items || [],
});
