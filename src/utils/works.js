// src/utils/works.js
// ISSY - Obras (contratistas y trabajadores por casa): reglas y formatos del lado de la app.
// El backend (utils/works.js validateWorkFields / validateWorkerFields) valida lo mismo; aquí solo
// se adelanta el mensaje. Estados de la obra: pending | active | suspended | finished | rejected
// (+ "paused" que solo trae el detalle: la casa está en mora / No aportante).
// Fechas 'YYYY-MM-DD' y horas 'HH:MM' en hora de Honduras (todas las residenciales, UTC-6 sin horario de verano).

export const WORK_LIMITS = {
  minTitle: 2,
  maxTitle: 120,
  maxContractor: 120,
  minPhone: 6,
  maxPhone: 20,
  maxDurationDays: 366,
  maxDaysAhead: 180,
  maxWorkers: 60,
  maxOpenWorks: 5,
  maxWorkerName: 120,
  maxIdNumber: 40,
  maxWorkerPhone: 20,
  maxTrade: 60,
};

export const DAY_ORDER = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
export const WORK_STATUSES = ['pending', 'active', 'suspended', 'finished', 'rejected'];
export const OPEN_STATUSES = ['pending', 'active', 'suspended'];
export const EDITABLE_STATUSES = ['pending', 'active'];

const HN_OFFSET_MS = 6 * 60 * 60 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n) => String(n).padStart(2, '0');
const clean = (v) => (v === null || v === undefined ? '' : String(v).trim());

// Hoy en Honduras ('YYYY-MM-DD'), igual que hondurasDateString del backend
export const hondurasToday = (now = new Date()) => new Date(now.getTime() - HN_OFFSET_MS).toISOString().slice(0, 10);

export const addDays = (ymd, days) => {
  const d = new Date(`${ymd}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export const daysBetween = (a, b) => Math.round((new Date(`${b}T12:00:00Z`) - new Date(`${a}T12:00:00Z`)) / 86400000);

// Date del selector (día del calendario del teléfono) ↔ 'YYYY-MM-DD'
export const dateToYmd = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
export const ymdToDate = (ymd) => {
  if (!DATE_RE.test(clean(ymd))) return new Date();
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
};

// Date del selector de hora ↔ 'HH:MM'
export const timeToHHMM = (date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;
export const hhmmToDate = (hhmm) => {
  const d = new Date();
  const m = /^(\d{1,2}):(\d{2})/.exec(clean(hhmm));
  d.setHours(m ? Number(m[1]) : 7, m ? Number(m[2]) : 0, 0, 0);
  return d;
};

export const toMinutes = (hhmm) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(clean(hhmm));
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
};

// "7:00 a. m." (es) / "7:00 AM" (en)
export const formatTime12 = (hhmm, language = 'es') => {
  const mins = toMinutes(hhmm);
  if (mins === null) return clean(hhmm);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const suffix = language === 'en' ? (h < 12 ? 'AM' : 'PM') : (h < 12 ? 'a. m.' : 'p. m.');
  return `${h12}:${pad(m)} ${suffix}`;
};

export const formatSchedule = (timeStart, timeEnd, language = 'es') =>
  timeStart && timeEnd ? `${formatTime12(timeStart, language)} – ${formatTime12(timeEnd, language)}` : '';

const MONTHS = {
  es: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
};

// '2026-12-05' → "5 dic 2026" (es) / "Dec 5, 2026" (en); sin año si es el año en curso (withYear=false)
export const formatWorkDate = (ymd, language = 'es', withYear = true) => {
  if (!DATE_RE.test(clean(ymd))) return clean(ymd);
  const [y, m, d] = ymd.split('-').map(Number);
  const month = (MONTHS[language] || MONTHS.es)[m - 1];
  if (language === 'en') return withYear ? `${month} ${d}, ${y}` : `${month} ${d}`;
  return withYear ? `${d} ${month} ${y}` : `${d} ${month}`;
};

// "5 dic – 20 ene 2027" (el año del inicio solo si es distinto del fin)
export const formatWorkDates = (start, end, language = 'es') => {
  if (!start || !end) return '';
  if (start === end) return formatWorkDate(start, language);
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  return `${formatWorkDate(start, language, !sameYear)} – ${formatWorkDate(end, language)}`;
};

/**
 * Días de trabajo en texto: "Todos los días", "Lun – Vie" (3 o más seguidos) o "Lun, Mié, Vie".
 * labels: { monday: 'Lun', ... }, everyDay: texto para los 7.
 */
export const formatWorkDays = (days, labels, everyDay) => {
  const set = new Set(Array.isArray(days) ? days : []);
  const idx = DAY_ORDER.map((d, i) => (set.has(d) ? i : -1)).filter((i) => i >= 0);
  if (idx.length === 0) return '';
  if (idx.length === 7) return everyDay;
  const runs = [];
  idx.forEach((i) => {
    const last = runs[runs.length - 1];
    if (last && last[1] === i - 1) last[1] = i;
    else runs.push([i, i]);
  });
  const name = (i) => labels[DAY_ORDER[i]] || DAY_ORDER[i];
  return runs
    .map(([a, b]) => (b - a >= 2 ? `${name(a)} – ${name(b)}` : a === b ? name(a) : `${name(a)}, ${name(b)}`))
    .join(', ');
};

// { monday: 'Lun', ... } desde i18n (works.daysShort.*)
export const dayShortLabels = (t) =>
  DAY_ORDER.reduce((acc, d) => ({ ...acc, [d]: t(`works.daysShort.${d}`) }), {});

// Estado visible: la pausa (mora / No aportante) manda sobre "Activa" o "Pendiente"
export const workDisplayStatus = (work) => {
  if (!work) return null;
  if (work.paused === true && OPEN_STATUSES.includes(work.status)) return 'paused';
  return work.status;
};

export const workStatusColor = (status, colors) => ({
  pending: colors.amber,
  active: colors.teal,
  paused: colors.amber,
  suspended: colors.coral,
  finished: colors.textMuted,
  rejected: colors.coral,
}[status] || colors.textMuted);

export const workStatusLabel = (status, t) => ({
  pending: t('works.status.pending', 'Pendiente'),
  active: t('works.status.active', 'Activa'),
  paused: t('works.status.paused', 'Pausada'),
  suspended: t('works.status.suspended', 'Suspendida'),
  finished: t('works.status.finished', 'Terminada'),
  rejected: t('works.status.rejected', 'Rechazada'),
}[status] || status);

export const workerStatusColor = (status, colors) => ({
  pending: colors.amber,
  approved: colors.teal,
  rejected: colors.coral,
}[status] || colors.textMuted);

export const workerStatusLabel = (status, t) => ({
  pending: t('works.workerStatus.pending', 'Pendiente'),
  approved: t('works.workerStatus.approved', 'Aprobado'),
  rejected: t('works.workerStatus.rejected', 'Rechazado'),
}[status] || status);

// Obra pendiente sin encargado activo: la administración no puede aprobarla
export const needsForeman = (work) =>
  !!work && work.status === 'pending' &&
  !(work.workers || []).some((w) => w.is_active !== false && w.is_foreman === true);

/**
 * Valida el formulario de la obra (crear o editar). Devuelve { errors: { campo: mensaje }, payload }.
 * form: { title, contractorName, contractorPhone, startDate, endDate ('YYYY-MM-DD'), workDays [], timeStart, timeEnd ('HH:MM') }
 * current: la obra que se edita (permite dejar una fecha de inicio ya pasada si no cambia).
 */
export const validateWorkForm = (form, t, { now = new Date(), current = null } = {}) => {
  const L = WORK_LIMITS;
  const errors = {};
  const title = clean(form.title);
  if (title.length < L.minTitle) errors.title = t('works.errors.title', 'Describe la obra (por ejemplo: Ampliación de cocina)');
  else if (title.length > L.maxTitle) errors.title = t('works.errors.tooLong', 'Texto muy largo');

  const contractorName = clean(form.contractorName);
  if (contractorName.length > L.maxContractor) errors.contractorName = t('works.errors.tooLong', 'Texto muy largo');
  const contractorPhone = clean(form.contractorPhone);
  if (contractorPhone && (contractorPhone.length < L.minPhone || contractorPhone.length > L.maxPhone)) {
    errors.contractorPhone = t('works.errors.phone', 'Teléfono inválido');
  }

  const start = clean(form.startDate);
  const end = clean(form.endDate);
  const today = hondurasToday(now);
  if (!DATE_RE.test(start)) errors.startDate = t('works.errors.startDate', 'Elige la fecha de inicio');
  if (!DATE_RE.test(end)) errors.endDate = t('works.errors.endDate', 'Elige la fecha de fin');
  if (!errors.startDate && !errors.endDate) {
    const keepsStart = current && current.start_date === start;
    if (start < today && !keepsStart) errors.startDate = t('works.errors.startPast', 'La fecha de inicio no puede ser anterior a hoy');
    else if (start > addDays(today, L.maxDaysAhead)) errors.startDate = t('works.errors.startTooFar', 'Solo hasta 6 meses adelante');
    if (end < start) errors.endDate = t('works.errors.endBeforeStart', 'La fecha de fin debe ser igual o posterior al inicio');
    else if (daysBetween(start, end) > L.maxDurationDays) errors.endDate = t('works.errors.tooLongDuration', 'Una obra dura como máximo un año; después se registra otra');
    else if (end < today) errors.endDate = t('works.errors.endPast', 'La fecha de fin ya pasó');
  }

  const chosen = new Set((Array.isArray(form.workDays) ? form.workDays : []).map((d) => clean(d).toLowerCase()));
  const workDays = DAY_ORDER.filter((d) => chosen.has(d));
  if (workDays.length === 0) errors.workDays = t('works.errors.days', 'Elige al menos un día');

  const ts = toMinutes(form.timeStart);
  const te = toMinutes(form.timeEnd);
  if (ts === null || te === null) errors.time = t('works.errors.time', 'Revisa las horas');
  else if (te <= ts) errors.time = t('works.errors.timeOrder', 'La hora de fin debe ser después de la de inicio (turnos de noche todavía no)');

  if (Object.keys(errors).length) return { errors, payload: null };
  return {
    errors: {},
    payload: {
      title,
      contractor_name: contractorName || null,
      contractor_phone: contractorPhone || null,
      start_date: start,
      end_date: end,
      work_days: workDays,
      time_start: `${pad(Math.floor(ts / 60))}:${pad(ts % 60)}`,
      time_end: `${pad(Math.floor(te / 60))}:${pad(te % 60)}`,
    },
  };
};

// ¿El cambio toca fechas, días u horario? (una obra activa vuelve a esperar aprobación)
export const scheduleChanged = (current, payload) => {
  if (!current || !payload) return false;
  if (payload.start_date !== current.start_date || payload.end_date !== current.end_date) return true;
  if (toMinutes(payload.time_start) !== toMinutes(current.time_start)) return true;
  if (toMinutes(payload.time_end) !== toMinutes(current.time_end)) return true;
  const a = [...(current.work_days || [])].sort().join(',');
  const b = [...(payload.work_days || [])].sort().join(',');
  return a !== b;
};

const idDigits = (v) => clean(v).toUpperCase().replace(/[^0-9A-Z]/g, '');
const phoneDigits = (v) => clean(v).replace(/\D/g, '');

/**
 * Valida el formulario del trabajador. Devuelve { errors, payload }.
 * form: { fullName, idNumber, phone, trade, isForeman, photo: { path, uploading, error } | null }
 */
export const validateWorkerForm = (form, t) => {
  const L = WORK_LIMITS;
  const errors = {};
  const fullName = clean(form.fullName).replace(/\s+/g, ' ');
  if (fullName.length < 2) errors.fullName = t('works.errors.workerName', 'Escribe el nombre completo');
  else if (fullName.length > L.maxWorkerName) errors.fullName = t('works.errors.tooLong', 'Texto muy largo');
  const idNumber = clean(form.idNumber);
  if (idDigits(idNumber).length < 4) errors.idNumber = t('works.errors.workerId', 'Escribe el número de identidad');
  else if (idNumber.length > L.maxIdNumber) errors.idNumber = t('works.errors.tooLong', 'Texto muy largo');
  const phone = clean(form.phone);
  if (phoneDigits(phone).length < 8) errors.phone = t('works.errors.workerPhone', 'Escribe el teléfono (8 dígitos)');
  else if (phone.length > L.maxWorkerPhone) errors.phone = t('works.errors.tooLong', 'Texto muy largo');
  const trade = clean(form.trade);
  if (trade.length > L.maxTrade) errors.trade = t('works.errors.tooLong', 'Texto muy largo');
  const photo = form.photo;
  if (!photo) errors.photo = t('works.errors.photoRequired', 'La foto del trabajador es obligatoria');
  else if (photo.uploading) errors.photo = t('works.errors.photoUploading', 'Espera a que termine de subir la foto');
  else if (!photo.path) errors.photo = t('works.errors.photoFailed', 'La foto no se subió. Quítala y vuelve a intentarlo.');

  if (Object.keys(errors).length) return { errors, payload: null };
  return {
    errors: {},
    payload: {
      full_name: fullName,
      id_number: idNumber,
      phone,
      trade: trade || null,
      is_foreman: form.isForeman === true,
      photo_path: photo.path,
    },
  };
};

// Errores de campo del backend ([{ field, message }]) → claves del formulario
const FIELD_MAP = {
  title: 'title',
  contractor_name: 'contractorName',
  contractor_phone: 'contractorPhone',
  start_date: 'startDate',
  end_date: 'endDate',
  work_days: 'workDays',
  time_start: 'time',
  time_end: 'time',
  full_name: 'fullName',
  id_number: 'idNumber',
  phone: 'phone',
  trade: 'trade',
  photo_path: 'photo',
};
export const mapFieldErrors = (fieldErrors) => {
  const out = {};
  (Array.isArray(fieldErrors) ? fieldErrors : []).forEach((e) => {
    const key = FIELD_MAP[e?.field];
    if (key && !out[key]) out[key] = e.message;
  });
  return out;
};

// Hora de un registro (ISO) en hora local del teléfono: "7:05 a. m."
export const formatClock = (iso, language = 'es') => {
  const d = iso ? new Date(iso) : null;
  if (!d || isNaN(d)) return '';
  return formatTime12(`${pad(d.getHours())}:${pad(d.getMinutes())}`, language);
};
