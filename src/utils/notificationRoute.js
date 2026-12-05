// src/utils/notificationRoute.js
// ISSY - Grupo y destino de cada notificación según su `type` (valores reales del backend).
// FUENTE ÚNICA de rutas: la usan Actividades recientes, app/notifications.js y el toque del push
// (useNotifications.js). Para un push se llama con { type, data } tomados de content.data.

const GROUP_TYPES = {
  visit: [
    'visitor_arrived',
    'visitor_exit',
    'visitor_entry',
    'qr_shared',
    'access_request',
    'access_request_response',
    'event_guest_checkin',
    'event_guest_checkout',
    'access_request_resolved',
    'exit_pass_verified',
  ],
  report: ['incident', 'incident_comment', 'incident_status', 'incident_update', 'patrol_completed'],
  announcement: ['announcement', 'service_announcement'],
  reservation: [
    'reservation_pending',
    'reservation_approved',
    'reservation_rejected',
    'reservation',
    'reservation_status',
  ],
  payment: [
    'payment_due',
    'payment_overdue',
    'payment_reminder',
    'payment_confirmed',
    'payment_verified',
    'payment_rejected',
    'payment_reversed',
    'payment_cancelled',
    'payment_card_failed',
    'proof_submitted',
    'new_charge',
    'community_payment_success',
    'auto_payment',
    'refund',
    'payment',
    'marketplace_sale',
    'marketplace_refund',
  ],
  emergency: [
    'panic_alert',
    'panic_ack',
    'panic_cancelled',
    'panic_attended',
    'panic_escalated',
    'panic_auto_closed',
    'guard_emergency',
    'emergency',
  ],
  account: [
    'welcome',
    'member_approved',
    'member_rejected',
    'registration_pending',
    'member_pending',
    'account_suspended',
    'account_reactivated',
    'member_removed',
    'member_suspended',
    'member_role_changed',
  ],
  // Obras: estado de la obra o de un trabajador, alguien sigue dentro después de la hora,
  // y (administración) obra o trabajador por aprobar
  work: ['work_status', 'work_overstay', 'work_pending'],
};

const TYPE_TO_GROUP = Object.entries(GROUP_TYPES).reduce((acc, [group, types]) => {
  types.forEach((type) => {
    acc[type] = group;
  });
  return acc;
}, {});

// Pagos del marketplace: se agrupan como pago pero no abren la pantalla de cuotas
const NO_ROUTE_TYPES = ['marketplace_sale', 'marketplace_refund'];

const VISITS_ROUTE = { pathname: '/(tabs)/visits', params: { tab: 'visitors' } };
// Solicitudes de ingreso de mi casa (quién respondió, entrada y salida)
const REQUESTS_HISTORY_ROUTE = { pathname: '/access-requests-history', params: {} };
// Pánico / emergencia: el home muestra la alerta activa
const HOME_ROUTE = { pathname: '/(tabs)/home', params: {} };
// QR que otro residente me compartió
const SHARED_QR_ROUTE = { pathname: '/(tabs)/visits', params: { tab: 'invitations' } };

// Algunos registros guardan `data` como texto JSON en vez de objeto
export const parseNotificationData = (data) => {
  if (!data) return {};
  if (typeof data === 'string') {
    try {
      const parsed = JSON.parse(data);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof data === 'object' ? data : {};
};

// visit | report | announcement | reservation | payment | emergency | work | account (tipos desconocidos)
export const getNotificationGroup = (type) => TYPE_TO_GROUP[type] || 'account';

// Residencial a la que pertenece la notificación (data.location_id del backend, o la fila ya resuelta por la API)
export const getNotificationLocationId = (notification) => {
  const data = parseNotificationData(notification?.data);
  return data.location_id || notification?.location_id || null;
};

export const getNotificationRoute = (notification, { isAdmin = false } = {}) => {
  if (!notification?.type) return null;
  const { type } = notification;
  const data = parseNotificationData(notification.data);

  if (NO_ROUTE_TYPES.includes(type)) return null;

  // Mismos parámetros que useNotifications.js al tocar el push
  if (type === 'access_request') {
    if (!data.access_request_id) return VISITS_ROUTE;
    return {
      pathname: '/access-approval',
      params: {
        id: data.access_request_id,
        visitor_name: data.visitor_name || '',
        guard_name: data.guard_name || '',
        expires_at: data.expires_at || '',
      },
    };
  }

  if (type === 'qr_shared') return SHARED_QR_ROUTE;

  // El guardia verificó la salida de un pase de mi casa: abre el detalle del pase (id = qr_code_id)
  if (type === 'exit_pass_verified') {
    return data.qr_code_id
      ? { pathname: '/exit-pass/[id]', params: { id: String(data.qr_code_id) } }
      : VISITS_ROUTE;
  }

  // Obras: abre el detalle de la obra (data.work_id). Sin work_id, Mis obras.
  if (TYPE_TO_GROUP[type] === 'work') {
    return data.work_id
      ? { pathname: '/works/[id]', params: { id: String(data.work_id) } }
      : { pathname: '/works', params: {} };
  }

  // Pago verificado/confirmado con recibo nuevo (W9): abre ese recibo. Sin receipt_id, a Pagos como antes.
  if ((type === 'payment_verified' || type === 'payment_confirmed') && data.receipt_id) {
    return { pathname: '/receipt-detail', params: { id: String(data.receipt_id) } };
  }

  // Otro miembro de la casa respondió / se canceló: va al historial de solicitudes
  if (type === 'access_request_resolved') return REQUESTS_HISTORY_ROUTE;

  if (type === 'registration_pending' || type === 'member_pending') {
    return isAdmin ? { pathname: '/admin/community-management', params: {} } : null;
  }

  // Aprobado o reactivado: ya puede usar la app, el home es su punto de partida
  if (type === 'member_approved' || type === 'account_reactivated') return HOME_ROUTE;

  // Desactivado por Falta de pago (data.kind 'unpaid') o No aportante ('non_contributor'): su QR de
  // residente de ESA residencial sigue funcionando. location_id va a la pantalla, que elige la
  // residencial SOLO en el app (ahí no existe /auth/switch-location). Sin kind (otros motivos o backend
  // viejo): como siempre, sin pantalla.
  if (type === 'member_suspended' && (data.kind === 'unpaid' || data.kind === 'non_contributor')) {
    return {
      pathname: '/(tabs)/visits',
      params: data.location_id ? { tab: 'myqr', location_id: String(data.location_id) } : { tab: 'myqr' },
    };
  }

  // Patrulla terminada: el backend solo la manda a admins
  if (type === 'patrol_completed') {
    return isAdmin ? { pathname: '/admin/patrol-reports', params: {} } : null;
  }

  // member_rejected / member_removed / member_suspended (sin kind 'unpaid' ni 'non_contributor') / member_role_changed, welcome y
  // account_suspended: sin pantalla propia a propósito. El push cae en Notificaciones (ya es
  // la lista donde está el aviso) y tocar la fila en la lista no hace nada, así no se apila
  // otra copia de /notifications. Mi unidad no aplica: el usuario rechazado/dado de baja
  // puede ya no tener unidad en esa residencial.

  switch (TYPE_TO_GROUP[type]) {
    case 'visit':
      return VISITS_ROUTE;
    case 'report': {
      const incidentId = data.incident_id;
      if (isAdmin) {
        return { pathname: '/admin/incidents', params: incidentId ? { openId: String(incidentId) } : {} };
      }
      return incidentId
        ? { pathname: '/incident-detail', params: { id: String(incidentId) } }
        : { pathname: '/incidents', params: {} };
    }
    case 'announcement':
      // No existe /announcements/[id]; el id va como parámetro para cuando la pantalla lo lea
      return {
        pathname: '/announcements',
        params: data.announcement_id ? { id: String(data.announcement_id) } : {},
      };
    case 'reservation':
      return { pathname: '/reservations', params: {} };
    case 'payment':
      return { pathname: '/(tabs)/payments', params: {} };
    case 'emergency':
      return HOME_ROUTE;
    default:
      // Cuenta y tipos desconocidos: sin pantalla propia (el push cae en Notificaciones)
      return null;
  }
};

// Pantallas que sí funcionan en una residencial en mora (Falta de pago): QR de residente, Pagos y Recibos.
// Cualquier otra notificación de esa residencial cae en Notificaciones, sin cambiar de residencial.
export const isRouteAllowedWhenUnpaid = (route) => {
  if (!route?.pathname) return false;
  if (route.pathname === '/(tabs)/visits') return route.params?.tab === 'myqr';
  return ['/(tabs)/payments', '/receipts', '/receipt-detail'].includes(route.pathname);
};

export default getNotificationRoute;
