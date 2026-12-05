// src/services/api.js
// ISSY Resident App - API Service con Auto-Refresh de Token

import AsyncStorage from '@react-native-async-storage/async-storage';

const API_URL = 'https://api.joinissy.com/api';

// Flag para evitar múltiples refreshes simultáneos
let isRefreshing = false;
let refreshPromise = null;

// ==========================================
// TOKEN REFRESH
// ==========================================

const refreshToken = async () => {
  // Si ya está refrescando, esperar ese proceso
  if (isRefreshing && refreshPromise) {
    return refreshPromise;
  }

  isRefreshing = true;

  refreshPromise = (async () => {
    try {
      const currentRefreshToken = await AsyncStorage.getItem('refreshToken');

      if (!currentRefreshToken) {
        // Sin refresh token: sesión muerta
        await AsyncStorage.multiRemove(['token', 'refreshToken']);
        return { success: false, authError: true, error: 'No refresh token available' };
      }

      let response;
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 15000);
        try {
          response = await fetch(`${API_URL}/auth/refresh-token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshToken: currentRefreshToken }),
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timeoutId);
        }
      } catch (netErr) {
        // Red caída / timeout / abort: NO borrar tokens, reintentable
        console.log('🌐 Refresh sin red (tokens intactos):', netErr.message);
        return { success: false, networkError: true, error: 'Sin conexión' };
      }

      let data = null;
      try { data = await response.json(); } catch (e) { data = null; }

      if (response.ok && data && (data.success || data.token || data.data?.token)) {
        const newToken = data.data?.token || data.token;
        const newRefreshToken = data.data?.refreshToken || data.refreshToken;

        await AsyncStorage.setItem('token', newToken);
        if (newRefreshToken) {
          await AsyncStorage.setItem('refreshToken', newRefreshToken);
        }
        console.log('🔄 Token refreshed successfully');
        return { success: true, token: newToken };
      }

      if (response.status === 401 || response.status === 403) {
        // Refresh token inválido/expirado: ahora sí limpiar
        await AsyncStorage.multiRemove(['token', 'refreshToken']);
        return { success: false, authError: true, error: 'Refresh token inválido' };
      }

      // 5xx u otros: transitorio, NO borrar
      console.log('⚠️ Refresh no-OK transitorio, tokens intactos. status:', response.status);
      return { success: false, serverError: true, error: 'Error del servidor al refrescar' };
    } finally {
      isRefreshing = false;
      refreshPromise = null;
    }
  })();

  return refreshPromise;
};

// ==========================================
// AUTH FETCH CON AUTO-REFRESH
// ==========================================

// options.responseType === 'text': devuelve el cuerpo como texto (solo con 200/2xx). Los errores del
// backend vienen en JSON aunque se pida texto, así que se revisa el status antes de leer el cuerpo.
// options.withHeaders (solo con 'text'): devuelve { body, headers }. options.timeoutMs: espera máxima (15 s).
export const authFetch = async (endpoint, options = {}, isRetry = false) => {
  const token = await AsyncStorage.getItem('token');
  const { responseType, withHeaders, timeoutMs, ...fetchOptions } = options;

  const config = {
    ...fetchOptions,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
      ...fetchOptions.headers,
    },
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs || 15000);
  let response;
  try {
    response = await fetch(`${API_URL}${endpoint}`, { ...config, signal: controller.signal });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('La solicitud tardó demasiado. Verifica tu conexión.');
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }

  // Si recibimos 401 y no es un retry, intentar refresh
  if (response.status === 401 && !isRetry) {
    console.log('🔐 Token expired, attempting refresh...');

    const refreshResult = await refreshToken();

    if (refreshResult.success) {
      // Reintentar la petición original con el nuevo token
      console.log('🔄 Retrying request with new token...');
      return authFetch(endpoint, options, true);
    }

    if (refreshResult.networkError || refreshResult.serverError) {
      // Fallo transitorio: NO forzar re-login, error reintentable
      const err = new Error('No se pudo renovar la sesión por un problema de conexión. Intenta de nuevo.');
      err.retryable = true;
      throw err;
    }

    // authError: sesión realmente expirada
    const error = new Error('SESSION_EXPIRED');
    error.sessionExpired = true;
    throw error;
  }

  if (responseType === 'text') {
    if (response.ok) {
      const body = await response.text();
      return withHeaders ? { body, headers: response.headers } : body;
    }
    let errData = {};
    try { errData = (await response.json()) || {}; } catch (e) { errData = {}; }
    const err = new Error(errData.error || errData.message || 'Error en la solicitud');
    err.status = response.status;
    err.code = errData.code || null;
    err.data = errData.data || errData;
    throw err;
  }

  const data = await response.json();

  if (!response.ok) {
    const err = new Error(data.error || data.message || 'Error en la solicitud');
    // Aditivo: status/código/payload del backend para que los callers decidan
    // (createPanic ya esperaba error.status/error.data; unit-locations usa code).
    err.status = response.status;
    err.code = data.code || null;
    err.data = data.data || data;
    throw err;
  }

  return data;
};

// ==========================================
// AUTH
// ==========================================

export const loginUser = async (email, password) => {
  try {
    const data = await authFetch('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    
    if (data.token) {
      await AsyncStorage.setItem('token', data.token);
    }
    
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const logoutUser = async () => {
  await AsyncStorage.removeItem('token');
};

export const updateUserProfile = async (profileData) => {
  try {
    const data = await authFetch('/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(profileData),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error updating profile:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// QR CODES
// ==========================================

// options (opcionales): includeExpired, historyLimit, includeUsage (último ingreso por QR)
export const getMyQRCodes = async (locationId, options = {}) => {
  try {
    const params = new URLSearchParams();
    if (locationId) params.append('location_id', locationId);
    if (options.includeExpired) params.append('includeExpired', 'true');
    if (options.historyLimit) params.append('history_limit', String(options.historyLimit));
    if (options.includeUsage) params.append('include_usage', 'true');
    const query = params.toString();
    const data = await authFetch(query ? `/qr?${query}` : '/qr');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching QR codes:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const generateQRCode = async (qrData) => {
  try {
    const data = await authFetch('/qr/generate', {
      method: 'POST',
      body: JSON.stringify(qrData),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error generating QR:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// Eventos con lista de invitados — POST /api/events
// { name, event_date, start_time, end_time, location_id, guests: [{first_name, last_name}] }
// → { event, qr_code, qr_code_id }
export const createEvent = async (eventData) => {
  try {
    const data = await authFetch('/events', {
      method: 'POST',
      body: JSON.stringify(eventData),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error creating event:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const generateVisitorQR = async (visitorData) => {
  try {
    const data = await authFetch('/qr/generate', {
      method: 'POST',
      body: JSON.stringify({
        visitor_name: visitorData.name,
        visitor_phone: visitorData.phone || null,
        qr_type: 'single',
        valid_from: new Date().toISOString(),
        valid_until: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      }),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error generating QR:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const deleteQRCode = async (id) => {
  try {
    await authFetch(`/qr/${id}`, { method: 'DELETE' });
    return { success: true };
  } catch (error) {
    console.error('Error deleting QR:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const getQRCodeDetail = async (id) => {
  try {
    const data = await authFetch(`/qr/${id}`);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching QR detail:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};
export const lookupUserForQR = async (phone, email) => {
  try {
    const params = new URLSearchParams();
    if (phone) params.append('phone', phone);
    if (email) params.append('email', email);
    const data = await authFetch(`/qr/lookup-user?${params.toString()}`);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error looking up user:', error);
    return { success: false, error: error.message };
  }
};

export const getReceivedQRCodes = async () => {
  try {
    const data = await authFetch('/qr/received');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching received QRs:', error);
    return { success: false, error: error.message };
  }
};

export const getUnseenQRCount = async () => {
  try {
    const data = await authFetch('/qr/received/unseen-count');
    return { success: true, count: data.data?.count || 0 };
  } catch (error) {
    return { success: false, count: 0 };
  }
};

export const getQRSharingMode = async (locationId) => {
  try {
    const url = locationId ? `/qr/sharing-mode?location_id=${locationId}` : '/qr/sharing-mode';
    const data = await authFetch(url);
    // require_visitor_id: solo cuenta si el backend lo manda en true (falso si no viene)
    // exit_pass_enabled: "Permitir pases de salida" de la residencial (falso si no viene)
    return {
      success: true,
      mode: data.data?.mode || 'any',
      requireVisitorId: data.data?.require_visitor_id === true,
      exitPassEnabled: data.data?.exit_pass_enabled === true,
      // works_enabled: "Obras" de la residencial (falso si no viene)
      worksEnabled: data.data?.works_enabled === true,
    };
  } catch (error) {
    return { success: false, mode: 'any', requireVisitorId: false, exitPassEnabled: false, worksEnabled: false };
  }
};

// ==========================================
// PASE DE SALIDA (qr_type 'exit_pass', código SAL-)
// Estados: pending | used | expired | cancelled. Errores: { success:false, error, reason }
// ==========================================

const exitPassError = (error) => ({
  success: false,
  error: error.message,
  reason: error.data?.errors?.reason || null,
  status: error.status || null,
  sessionExpired: error.sessionExpired,
});

// Una foto (data URI base64 JPG/PNG, máx. 4 MB) → { path } en el bucket privado
export const uploadExitPassPhoto = async (locationId, photo) => {
  try {
    const data = await authFetch('/exit-passes/photos', {
      method: 'POST',
      body: JSON.stringify({ location_id: locationId, photo }),
      timeoutMs: 60000,
    });
    return { success: true, path: data.data?.path };
  } catch (error) {
    console.error('Error uploading exit pass photo:', error);
    return exitPassError(error);
  }
};

// { location_id, carrier_name, carrier_id_number?, vehicle_plate?, valid_from, valid_until,
//   items: [{ description, quantity, photo_paths? }] }
export const createExitPass = async (payload) => {
  try {
    const data = await authFetch('/exit-passes', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 30000 });
    return { success: true, data: data.data };
  } catch (error) {
    console.error('Error creating exit pass:', error);
    return exitPassError(error);
  }
};

// Pases de la casa (sin fotos)
export const getExitPasses = async (locationId) => {
  try {
    const data = await authFetch(`/exit-passes?location_id=${encodeURIComponent(locationId)}&limit=100`);
    return { success: true, data: Array.isArray(data.data) ? data.data : [] };
  } catch (error) {
    console.error('Error fetching exit passes:', error);
    return { ...exitPassError(error), data: [] };
  }
};

// Detalle con fotos firmadas (1 h)
export const getExitPass = async (id) => {
  try {
    const data = await authFetch(`/exit-passes/${encodeURIComponent(id)}`);
    return { success: true, data: data.data };
  } catch (error) {
    console.error('Error fetching exit pass:', error);
    return exitPassError(error);
  }
};

export const cancelExitPass = async (id) => {
  try {
    const data = await authFetch(`/exit-passes/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
    return { success: true, data: data.data };
  } catch (error) {
    console.error('Error cancelling exit pass:', error);
    return exitPassError(error);
  }
};


// ==========================================
// OBRAS (trabajadores por casa). Estados de la obra: pending | active | suspended | finished | rejected
// Errores: { success:false, error (mensaje del backend tal cual), reason, fieldErrors:[{field,message}] }
// ==========================================

const worksError = (error) => {
  const errors = error?.data?.errors;
  return {
    success: false,
    error: error.message,
    reason: (errors && !Array.isArray(errors) && errors.reason) || null,
    fieldErrors: Array.isArray(errors) ? errors : [],
    status: error.status || null,
    sessionExpired: error.sessionExpired,
  };
};

export const getWorks = async (locationId) => {
  try {
    const data = await authFetch(`/works?location_id=${encodeURIComponent(locationId)}`);
    return { success: true, data: Array.isArray(data.data) ? data.data : [] };
  } catch (error) {
    console.error('Error fetching works:', error);
    return { ...worksError(error), data: [] };
  }
};

// Obra con trabajadores (fotos firmadas 1 h), paused, can_manage, is_admin
export const getWork = async (id) => {
  try {
    const data = await authFetch(`/works/${encodeURIComponent(id)}`);
    return { success: true, data: data.data };
  } catch (error) {
    console.error('Error fetching work:', error);
    return worksError(error);
  }
};

// { location_id, title, contractor_name?, contractor_phone?, start_date, end_date, work_days, time_start, time_end }
export const createWork = async (payload) => {
  try {
    const data = await authFetch('/works', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 30000 });
    return { success: true, data: data.data, message: data.message };
  } catch (error) {
    console.error('Error creating work:', error);
    return worksError(error);
  }
};

export const updateWork = async (id, payload) => {
  try {
    const data = await authFetch(`/works/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
      timeoutMs: 30000,
    });
    return { success: true, data: data.data, message: data.message };
  } catch (error) {
    console.error('Error updating work:', error);
    return worksError(error);
  }
};

export const finishWork = async (id) => {
  try {
    const data = await authFetch(`/works/${encodeURIComponent(id)}/finish`, { method: 'POST', body: JSON.stringify({}) });
    return { success: true, data: data.data, message: data.message };
  } catch (error) {
    console.error('Error finishing work:', error);
    return worksError(error);
  }
};

// Foto del trabajador (data URI base64 JPG/PNG, máx. 4 MB) → { path } en el bucket privado 'works'
export const uploadWorkPhoto = async (locationId, photo) => {
  try {
    const data = await authFetch('/works/photos', {
      method: 'POST',
      body: JSON.stringify({ location_id: locationId, photo }),
      timeoutMs: 60000,
    });
    return { success: true, path: data.data?.path };
  } catch (error) {
    console.error('Error uploading work photo:', error);
    return worksError(error);
  }
};

// { full_name, id_number, phone, trade?, is_foreman?, photo_path }
export const addWorkWorker = async (workId, payload) => {
  try {
    const data = await authFetch(`/works/${encodeURIComponent(workId)}/workers`, {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: 30000,
    });
    return { success: true, data: data.data, message: data.message };
  } catch (error) {
    console.error('Error adding work worker:', error);
    return worksError(error);
  }
};

export const removeWorkWorker = async (workId, workerId) => {
  try {
    const data = await authFetch(`/works/${encodeURIComponent(workId)}/workers/${encodeURIComponent(workerId)}`, {
      method: 'DELETE',
      body: JSON.stringify({}),
    });
    return { success: true, data: data.data, message: data.message };
  } catch (error) {
    console.error('Error removing work worker:', error);
    return worksError(error);
  }
};

// Entradas y salidas del día (hoy en Honduras si no se pasa date)
export const getWorkAttendance = async (workId, date) => {
  try {
    const q = date ? `?date=${encodeURIComponent(date)}` : '';
    const data = await authFetch(`/works/${encodeURIComponent(workId)}/attendance${q}`);
    return { success: true, data: data.data };
  } catch (error) {
    console.error('Error fetching work attendance:', error);
    return worksError(error);
  }
};


// Sugerencias del formulario "Nuevo QR": visitantes de mis QR anteriores.
// notSupported: backend sin GET /qr/recent-visitors (la pantalla usa los QR ya cargados)
export const getRecentVisitors = async ({ limit = 50, since } = {}) => {
  try {
    const params = new URLSearchParams({ limit: String(limit) });
    if (since) params.append('since', since);
    const data = await authFetch(`/qr/recent-visitors?${params.toString()}`);
    const list = data.data || data;
    return { success: true, data: Array.isArray(list) ? list : [] };
  } catch (error) {
    return { success: false, notSupported: error.status === 404, data: [] };
  }
};

// ==========================================
// PAGOS DE COMUNIDAD
// ==========================================

export const getMyPayments = async () => {
  try {
    const data = await authFetch('/rental/my-payments');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching payments:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const payPayment = async (paymentId, paymentMethodId) => {
  try {
    const data = await authFetch(`/rental/payments/${paymentId}/pay`, {
      method: 'POST',
      body: JSON.stringify({ payment_method_id: paymentMethodId }),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error paying:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// CONTRATOS/LEASES
// ==========================================

export const getMyLeases = async () => {
  try {
    const data = await authFetch('/rental/my-leases');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching leases:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// TICKETS DE MANTENIMIENTO
// ==========================================

export const getMyTickets = async () => {
  try {
    const data = await authFetch('/rental/my-tickets');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching tickets:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const createTicket = async (ticketData) => {
  try {
    const data = await authFetch('/rental/my-tickets', {
      method: 'POST',
      body: JSON.stringify(ticketData),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error creating ticket:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const getTicketDetail = async (id) => {
  try {
    const data = await authFetch(`/rental/my-tickets/${id}`);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching ticket:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// ANUNCIOS
// ==========================================

export const getAnnouncements = async (locationId) => {
  try {
    const url = locationId ? `/announcements?location_id=${locationId}` : '/announcements';
    const data = await authFetch(url);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching announcements:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const markAnnouncementRead = async (id) => {
  try {
    await authFetch(`/announcements/${id}/read`, { method: 'POST' });
    return { success: true };
  } catch (error) {
    console.error('Error marking announcement read:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// COMMON AREAS & RESERVATIONS
// ==========================================

export const getCommonAreas = async () => {
  try {
    const data = await authFetch('/common-areas');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching common areas:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const getCommonAreaById = async (id) => {
  try {
    const data = await authFetch(`/common-areas/${id}`);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching common area:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// Reservas por la API (bloque "Reservas por API", entrega 2). El backend aplica las mismas reglas
// que el RPC create_reservation de Supabase. Errores del backend: { success:false, error, message }
// (reservar agrega reason); aquí vuelven como { success:false, error, status, reason }.
const reservationError = (error) => ({
  success: false,
  // SESSION_EXPIRED es un código interno: la pantalla usa su texto de siempre
  error: error.sessionExpired ? null : error.message,
  status: error.status || null,
  reason: error.data?.reason || null,
  sessionExpired: error.sessionExpired,
});

// GET /reservations/my → { success, data: [ …reserva, area:{ id, name, type, image_url, rules, location_id } ] }
export const getMyReservations = async ({ locationId, status, upcoming } = {}) => {
  try {
    const qs = new URLSearchParams();
    if (locationId) qs.append('location_id', locationId);
    if (status) qs.append('status', status);
    if (upcoming) qs.append('upcoming', 'true');
    const query = qs.toString();
    const data = await authFetch(`/reservations/my${query ? `?${query}` : ''}`);
    return { success: true, data: data.data || [] };
  } catch (error) {
    console.error('Error fetching reservations:', error?.status || error?.message);
    return reservationError(error);
  }
};

// POST /reservations { area_id, reservation_date, start_time, end_time, attendees, purpose, notes }
// → { success, message, reservation_id, status, total_amount, requires_payment, data }
export const createReservation = async (reservationData) => {
  try {
    const data = await authFetch('/reservations', {
      method: 'POST',
      body: JSON.stringify(reservationData),
    });
    return { ...data, success: true };
  } catch (error) {
    console.error('Error creating reservation:', error?.status || error?.message);
    return reservationError(error);
  }
};

// PUT /reservations/:id/cancel { reason? } → { success, status:'cancelled', qr_revoked }
export const cancelReservation = async (id, reason) => {
  try {
    const data = await authFetch(`/reservations/${id}/cancel`, {
      method: 'PUT',
      body: JSON.stringify(reason ? { reason } : {}),
    });
    return { ...data, success: true };
  } catch (error) {
    console.error('Error canceling reservation:', error?.status || error?.message);
    return reservationError(error);
  }
};

// PUT /reservations/:id/reject { reason? } (admin de la residencial de la reserva)
// → { success, status:'rejected', qr_revoked }
export const rejectReservation = async (id, reason) => {
  try {
    const data = await authFetch(`/reservations/${id}/reject`, {
      method: 'PUT',
      body: JSON.stringify(reason ? { reason } : {}),
    });
    return { ...data, success: true };
  } catch (error) {
    console.error('Error rejecting reservation:', error?.status || error?.message);
    return reservationError(error);
  }
};

// GET /common-areas/:id/availability?date=YYYY-MM-DD
// → { success, availability, available, reason, slots, data, blocked_schedules }.
// `availability` es lo mismo que devolvía el RPC get_area_availability (arreglo o { slots }).
export const getAreaAvailability = async (areaId, date) => {
  try {
    const data = await authFetch(`/common-areas/${areaId}/availability?date=${encodeURIComponent(date)}`);
    return { ...data, success: true };
  } catch (error) {
    console.error('Error fetching availability:', error?.status || error?.message);
    return reservationError(error);
  }
};

// ==========================================
// FINANCE - Transacciones
// ==========================================

export const getTransactions = async (params = {}) => {
  try {
    const queryParams = new URLSearchParams();
    if (params.type) queryParams.append('type', params.type);
    if (params.category_id) queryParams.append('category_id', params.category_id);
    if (params.account_id) queryParams.append('account_id', params.account_id);
    if (params.start_date) queryParams.append('start_date', params.start_date);
    if (params.end_date) queryParams.append('end_date', params.end_date);
    if (params.limit) queryParams.append('limit', params.limit);
    if (params.offset) queryParams.append('offset', params.offset);
    
    const query = queryParams.toString();
    const endpoint = query ? `/finance/transactions?${query}` : '/finance/transactions';
    
    const data = await authFetch(endpoint);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching transactions:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const createTransaction = async (transactionData) => {
  try {
    const data = await authFetch('/finance/transactions', {
      method: 'POST',
      body: JSON.stringify(transactionData),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error creating transaction:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const updateTransaction = async (transactionId, transactionData) => {
  try {
    const data = await authFetch(`/finance/transactions/${transactionId}`, {
      method: 'PUT',
      body: JSON.stringify(transactionData),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error updating transaction:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const deleteTransaction = async (transactionId) => {
  try {
    const data = await authFetch(`/finance/transactions/${transactionId}`, {
      method: 'DELETE',
    });
    return { success: true, message: data.message };
  } catch (error) {
    console.error('Error deleting transaction:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// FINANCE - Categorías
// ==========================================

export const getCategories = async () => {
  try {
    const data = await authFetch('/finance/categories');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching categories:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const createCategory = async (categoryData) => {
  try {
    const data = await authFetch('/finance/categories', {
      method: 'POST',
      body: JSON.stringify(categoryData),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error creating category:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const deleteCategory = async (categoryId) => {
  try {
    const data = await authFetch(`/finance/categories/${categoryId}`, {
      method: 'DELETE',
    });
    return { success: true, message: data.message };
  } catch (error) {
    console.error('Error deleting category:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// FINANCE - Cuentas
// ==========================================

export const getAccounts = async () => {
  try {
    const data = await authFetch('/finance/accounts');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching accounts:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const createAccount = async (accountData) => {
  try {
    const data = await authFetch('/finance/accounts', {
      method: 'POST',
      body: JSON.stringify(accountData),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error creating account:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const updateAccount = async (accountId, accountData) => {
  try {
    const data = await authFetch(`/finance/accounts/${accountId}`, {
      method: 'PUT',
      body: JSON.stringify(accountData),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error updating account:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const deleteAccount = async (accountId) => {
  try {
    const data = await authFetch(`/finance/accounts/${accountId}`, {
      method: 'DELETE',
    });
    return { success: true, message: data.message };
  } catch (error) {
    console.error('Error deleting account:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// FINANCE - Dashboard/Summary
// ==========================================

export const getFinanceSummary = async (period = 'month') => {
  try {
    const data = await authFetch(`/finance/summary?period=${period}`);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching summary:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const getFinanceStats = async () => {
  try {
    const data = await authFetch('/finance/stats');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching stats:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// Dashboard combinado para finances.js
export const getFinanceDashboard = async () => {
  try {
    const data = await authFetch('/finance/dashboard');
    return { 
      success: true, 
      data: data.data || data
    };
  } catch (error) {
    console.error('Error fetching finance dashboard:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// FINANCE - Metas de Ahorro
// ==========================================

export const getSavingsGoals = async () => {
  try {
    const data = await authFetch('/finance/goals');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching savings goals:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// Alias para finances.js
export const getFinanceGoals = async () => {
  try {
    const data = await authFetch('/finance/goals');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching finance goals:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const createSavingsGoal = async (goalData) => {
  try {
    const data = await authFetch('/finance/goals', {
      method: 'POST',
      body: JSON.stringify(goalData),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error creating savings goal:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const updateSavingsGoal = async (goalId, goalData) => {
  try {
    const data = await authFetch(`/finance/goals/${goalId}`, {
      method: 'PUT',
      body: JSON.stringify(goalData),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error updating savings goal:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const deleteSavingsGoal = async (goalId) => {
  try {
    const data = await authFetch(`/finance/goals/${goalId}`, {
      method: 'DELETE',
    });
    return { success: true, message: data.message };
  } catch (error) {
    console.error('Error deleting savings goal:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const addSavingsContribution = async (goalId, amount) => {
  try {
    const data = await authFetch(`/finance/goals/${goalId}/contributions`, {
      method: 'POST',
      body: JSON.stringify({ amount }),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error adding contribution:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// FINANCE - Tips
// ==========================================

export const getTips = async () => {
  try {
    const data = await authFetch('/finance/tips');
    return { success: true, data: data.data || data };
  } catch (error) {
    // Tips es opcional, retornar array vacío si no existe
    console.log('Tips endpoint not available:', error.message);
    return { success: true, data: [] };
  }
};

// ==========================================
// FINANCE - Invoices
// ==========================================

export const getInvoices = async (params = {}) => {
  try {
    const queryParams = new URLSearchParams();
    if (params.status) queryParams.append('status', params.status);
    if (params.limit) queryParams.append('limit', params.limit);
    
    const query = queryParams.toString();
    const endpoint = query ? `/finance/invoices?${query}` : '/finance/invoices';
    
    const data = await authFetch(endpoint);
    return { success: true, data: data.data || data };
  } catch (error) {
    // Invoices puede no existir aún
    console.log('Invoices endpoint not available:', error.message);
    return { success: true, data: [] };
  }
};

// ==========================================
// FINANCE - Gamificación
// ==========================================

export const getGamificationStats = async () => {
  try {
    const data = await authFetch('/finance/gamification/stats');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching gamification stats:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const getAchievements = async () => {
  try {
    const data = await authFetch('/finance/gamification/achievements');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching achievements:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const getStreakInfo = async () => {
  try {
    const data = await authFetch('/finance/gamification/streak');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching streak info:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const getDailyChallenges = async () => {
  try {
    const data = await authFetch('/finance/gamification/challenges');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching daily challenges:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// FINANCE - Recordatorios
// ==========================================

export const getReminders = async () => {
  try {
    const data = await authFetch('/finance/reminders');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching reminders:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const createReminder = async (reminderData) => {
  try {
    const data = await authFetch('/finance/reminders', {
      method: 'POST',
      body: JSON.stringify(reminderData),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error creating reminder:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const deleteReminder = async (reminderId) => {
  try {
    const data = await authFetch(`/finance/reminders/${reminderId}`, {
      method: 'DELETE',
    });
    return { success: true, message: data.message };
  } catch (error) {
    console.error('Error deleting reminder:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// FINANCE - Presupuestos
// ==========================================

export const getBudgets = async () => {
  try {
    const data = await authFetch('/finance/budgets');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching budgets:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const getBudgetsStatus = async () => {
  try {
    const data = await authFetch('/finance/budgets/status');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching budgets status:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const createBudget = async (budgetData) => {
  try {
    const data = await authFetch('/finance/budgets', {
      method: 'POST',
      body: JSON.stringify(budgetData),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error creating budget:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const deleteBudget = async (budgetId) => {
  try {
    const data = await authFetch(`/finance/budgets/${budgetId}`, {
      method: 'DELETE',
    });
    return { success: true, message: data.message };
  } catch (error) {
    console.error('Error deleting budget:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// FINANCE - Suscripciones y Planes
// ==========================================

export const getFinancePlans = async () => {
  try {
    const data = await authFetch('/finance/plans');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching finance plans:', error);
    return { success: true, data: [] };
  }
};

// Alias para finances.js
export const getPlans = async () => {
  try {
    const data = await authFetch('/finance/plans');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.log('Plans endpoint not available:', error.message);
    return { success: true, data: [] };
  }
};

export const getFinanceSubscription = async () => {
  try {
    const data = await authFetch('/finance/subscription');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching subscription:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const getFinanceUsageLimits = async () => {
  try {
    const data = await authFetch('/finance/subscription/limits');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching usage limits:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// Alias para finances.js
export const getLimits = async () => {
  try {
    const data = await authFetch('/finance/subscription/limits');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.log('Limits endpoint not available:', error.message);
    return { success: true, data: { transactions: { used: 0, limit: 100 } } };
  }
};

export const upgradeFinancePlan = async (planName, paymentMethod) => {
  try {
    const data = await authFetch('/finance/subscription/upgrade', {
      method: 'POST',
      body: JSON.stringify({ plan_name: planName, payment_method: paymentMethod }),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error upgrading plan:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// INCIDENTS
// ==========================================

export const createIncident = async (incidentData) => {
  try {
    const data = await authFetch('/incidents', {
      method: 'POST',
      body: JSON.stringify(incidentData),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error creating incident:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// PANIC / EMERGENCIA
// ==========================================
export const createPanic = async ({ locationId } = {}) => {
  try {
    const headers = locationId ? { 'X-Location-Id': locationId } : {};
    const data = await authFetch('/panic', {
      method: 'POST',
      headers,
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error creating panic event:', error);
    // 409 = ya hay una emergencia activa. Devolvemos la info para que la UI la maneje.
    if (error.status === 409 || error.statusCode === 409) {
      return {
        success: false,
        alreadyActive: true,
        existingEventId: error.data?.existing_event_id || null,
        existingEvent: error.data?.existing_event || null,
        error: error.message,
        sessionExpired: error.sessionExpired,
      };
    }
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const getMyActivePanic = async ({ locationId } = {}) => {
  try {
    // X-Location-Id igual que createPanic: el backend calcula has_home_pin
    // para esa membresía (si no se manda, usa la primera).
    const headers = locationId ? { 'X-Location-Id': locationId } : {};
    const data = await authFetch('/panic/my-active', { method: 'GET', headers });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching my active panic:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const cancelPanic = async (eventId, { reason } = {}) => {
  try {
    const data = await authFetch(`/panic/${eventId}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason: reason || 'otro' }),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error cancelling panic event:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// UBICACIÓN DE MI CASA (unit-locations)
// ==========================================
// Contrato: GET/PUT /unit-locations/mine, DELETE /unit-locations/:location_id/:unit_number.
// Errores con code: INVALID_COORDS (400), NOT_MEMBER (404), LOW_ACCURACY (422),
// PIN_OWNED_BY_OTHER (403). Devolvemos code/status para que la UI decida.
const unitLocationError = (error, logLabel) => {
  console.error(logLabel, error);
  return {
    success: false,
    error: error.message,
    code: error.code || null,
    status: error.status || null,
    sessionExpired: error.sessionExpired,
  };
};

export const getMyUnitLocations = async () => {
  try {
    const data = await authFetch('/unit-locations/mine', { method: 'GET' });
    return { success: true, data: data.data || data };
  } catch (error) {
    return unitLocationError(error, 'Error fetching my unit locations:');
  }
};

export const setMyUnitLocation = async (payload) => {
  try {
    const data = await authFetch('/unit-locations/mine', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    return unitLocationError(error, 'Error setting my unit location:');
  }
};

export const deleteUnitLocation = async (locationId, unitNumber) => {
  try {
    const data = await authFetch(
      `/unit-locations/${encodeURIComponent(locationId)}/${encodeURIComponent(unitNumber)}`,
      { method: 'DELETE' }
    );
    return { success: true, data: data.data || data };
  } catch (error) {
    return unitLocationError(error, 'Error deleting unit location:');
  }
};

// ==========================================
// CONTACTOS DE EMERGENCIA (Fase 3.1)
// ==========================================
export const getMyEmergencyContacts = async () => {
  try {
    const data = await authFetch('/users/me/emergency-contacts', { method: 'GET' });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching emergency contacts:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const addEmergencyContact = async ({ contactUserId, relationship } = {}) => {
  try {
    const data = await authFetch('/users/me/emergency-contacts', {
      method: 'POST',
      body: JSON.stringify({
        contact_user_id: contactUserId,
        relationship: relationship || null,
      }),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error adding emergency contact:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const removeEmergencyContact = async (contactUserId) => {
  try {
    const data = await authFetch(`/users/me/emergency-contacts/${contactUserId}`, {
      method: 'DELETE',
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error removing emergency contact:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const searchUsersForEmergencyContact = async (query) => {
  try {
    const q = encodeURIComponent((query || '').trim());
    const data = await authFetch(`/users/search-for-contact?q=${q}`, { method: 'GET' });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error searching users:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const getIncidents = async (params = {}) => {
  try {
    const queryParams = new URLSearchParams();
    if (params.status) queryParams.append('status', params.status);
    if (params.severity) queryParams.append('severity', params.severity);
    if (params.limit) queryParams.append('limit', params.limit);
    if (params.offset) queryParams.append('offset', params.offset);
    if (params.my_incidents) queryParams.append('my_incidents', params.my_incidents);
    if (params.location_id) queryParams.append('location_id', params.location_id);
    
    const query = queryParams.toString();
    const endpoint = query ? `/incidents?${query}` : '/incidents';
    
    const data = await authFetch(endpoint);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching incidents:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const getIncidentById = async (id) => {
  try {
    const data = await authFetch(`/incidents/${id}`);
    return { success: true, data: data.data || data };
  } catch (error) {
    // 404 (borrado) y 403 (sin acceso) son estados esperados, no errores
    if (error.status === 404 || error.status === 403) {
      console.log(`Incident ${id} no disponible (${error.status})`);
    } else {
      console.error('Error fetching incident:', error);
    }
    // status: 404 (no existe) / 403 (sin acceso) para mostrar un aviso amable
    return { success: false, error: error.message, status: error.status, sessionExpired: error.sessionExpired };
  }
};

export const addIncidentComment = async (incidentId, comment) => {
  try {
    const data = await authFetch(`/incidents/${incidentId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error adding comment:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const updateIncidentStatus = async (incidentId, status, resolutionNotes = null) => {
  try {
    const data = await authFetch(`/incidents/${incidentId}/status`, {
      method: 'PUT',
      body: JSON.stringify({ status, resolution_notes: resolutionNotes }),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error updating incident status:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const deleteIncident = async (incidentId) => {
  try {
    const data = await authFetch(`/incidents/${incidentId}`, {
      method: 'DELETE',
    });
    return { success: true, message: data.message };
  } catch (error) {
    console.error('Error deleting incident:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// ACCOUNT MANAGEMENT
// ==========================================

export const deleteUserAccount = async (password) => {
  try {
    const data = await authFetch('/auth/delete-account', {
      method: 'DELETE',
      body: JSON.stringify({ password }),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error deleting account:', error);
    throw error;
  }
};

// ==========================================
// COMMUNITY/ORGANIZATION MANAGEMENT
// ==========================================

export const getOrganizationStats = async (locationId) => {
  try {
    const data = await authFetch(`/invitations/organization/${locationId}/stats`);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching organization stats:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const getOrganizationMembers = async (locationId, status = 'all') => {
  try {
    const endpoint = status === 'all' 
      ? `/invitations/organization/${locationId}/members`
      : `/invitations/organization/${locationId}/members?status=${status}`;
    const data = await authFetch(endpoint);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching organization members:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const getPendingMembers = async (locationId) => {
  try {
    const data = await authFetch(`/invitations/organization/${locationId}/pending`);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching pending members:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const approveMember = async (membershipId) => {
  try {
    const data = await authFetch(`/invitations/organization/members/${membershipId}/approve`, {
      method: 'POST',
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error approving member:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const rejectMember = async (membershipId) => {
  try {
    const data = await authFetch(`/invitations/organization/members/${membershipId}/reject`, {
      method: 'POST',
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error rejecting member:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const approveAllMembers = async (locationId) => {
  try {
    const data = await authFetch(`/invitations/organization/${locationId}/approve-all`, {
      method: 'POST',
    });
    return { success: true, data: data.data || data, count: data.count };
  } catch (error) {
    console.error('Error approving all members:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const updateMemberStatus = async (membershipId, isActive, deactivationReason = null) => {
  try {
    const data = await authFetch(`/invitations/organization/members/${membershipId}`, {
      method: 'PUT',
      body: JSON.stringify({ 
        is_active: isActive,
        deactivation_reason: deactivationReason 
      }),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error updating member status:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const updateMemberInfo = async (membershipId, updates) => {
  try {
    const data = await authFetch(`/invitations/organization/members/${membershipId}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error updating member info:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const getOrganizationSettings = async (locationId) => {
  try {
    const data = await authFetch(`/invitations/organization/${locationId}/settings`);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching organization settings:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const updateOrganizationSettings = async (locationId, settings) => {
  try {
    const data = await authFetch(`/invitations/organization/${locationId}/settings`, {
      method: 'PUT',
      body: JSON.stringify({ settings }),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error updating organization settings:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const getLocations = async () => {
  try {
    const data = await authFetch('/locations');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching locations:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// SUBSCRIPTIONS & PAYMENT METHODS
// ==========================================

export const getMySubscriptions = async () => {
  try {
    const data = await authFetch('/subscriptions/my');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.log('Subscriptions not available:', error.message);
    return { success: true, data: [] };
  }
};

export const getVerticalPlans = async () => {
  try {
    const data = await authFetch('/subscriptions/plans');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.log('Plans not available:', error.message);
    return { success: true, data: [] };
  }
};

export const startTrial = async (planId) => {
  try {
    const data = await authFetch("/subscriptions/trial", {
      method: "POST",
      body: JSON.stringify({ planId: planId })
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error("Error starting trial:", error);
    return { success: false, error: error.message };
  }
};


// ==========================================
// PAYMENT METHODS (Clinpays)
// ==========================================

/**
 * Get payment methods for user
 * @param {string|null} locationId - null for ISSY, UUID for community
 */
export const getPaymentMethods = async (locationId = null) => {
  try {
    const params = locationId ? `?locationId=${locationId}` : "";
    const data = await authFetch(`/clinpays/methods${params}`);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.log("Payment methods not available:", error.message);
    return { success: true, data: [] };
  }
};

/**
 * Add payment method
 * @param {object} paymentMethodData - Card data including optional locationId
 */
export const addPaymentMethod = async (paymentMethodData) => {
  try {
    const data = await authFetch("/clinpays/methods", {
      method: "POST",
      body: JSON.stringify(paymentMethodData),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error("Error adding payment method:", error);
    return { success: false, error: error.message || "Error al agregar tarjeta" };
  }
};

export const deletePaymentMethod = async (paymentMethodId) => {
  try {
    const data = await authFetch(`/clinpays/methods/${paymentMethodId}`, {
      method: "DELETE",
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error("Error deleting payment method:", error);
    return { success: false, error: error.message || "Error al eliminar tarjeta" };
  }
};

export const setDefaultPaymentMethod = async (paymentMethodId) => {
  try {
    const data = await authFetch(`/clinpays/methods/${paymentMethodId}/default`, {
      method: "PATCH",
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error("Error setting default payment method:", error);
    return { success: false, error: error.message || "Error al actualizar tarjeta" };
  }
};

/**
 * Process payment with saved card
 */
export const processPaymentWithSavedCard = async (paymentData) => {
  try {
    const data = await authFetch("/clinpays/process", {
      method: "POST",
      body: JSON.stringify(paymentData),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error("Error processing payment:", error);
    return { success: false, error: error.message || "Error al procesar pago" };
  }
};

/**
 * Process one-time payment with new card
 */
export const processOneTimePayment = async (paymentData) => {
  try {
    const data = await authFetch("/clinpays/process-new", {
      method: "POST",
      body: JSON.stringify(paymentData),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error("Error processing one-time payment:", error);
    return { success: false, error: error.message || "Error al procesar pago" };
  }
};
export const subscribeToPlan = async (planId, paymentMethodId) => {
  try {
    const data = await authFetch('/subscriptions/subscribe', {
      method: 'POST',
      body: JSON.stringify({ 
        planId: planId, 
        payment_method_id: paymentMethodId 
      }),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error subscribing to plan:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const cancelSubscription = async (subscriptionId) => {
  try {
    const data = await authFetch(`/subscriptions/${subscriptionId}/cancel`, {
      method: 'POST',
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error canceling subscription:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// FINANCE - Funciones adicionales para finances.js
// ==========================================

// Alias: getPersonalizedTips -> getTips
export const getPersonalizedTips = async (language = 'es') => {
  try {
    const data = await authFetch(`/finance/tips/personalized?lang=${language}`);
    return { success: true, data: data.data || data };
  } catch (error) {
    // Fallback to regular tips
    try {
      const fallbackData = await authFetch(`/finance/tips?lang=${language}`);
      return { success: true, data: fallbackData.data || fallbackData || [] };
    } catch (e) {
      console.log('Tips endpoint not available:', error.message);
      return { success: true, data: [] };
    }
  }
};

// Alias: createFinanceGoal -> createSavingsGoal
export const createFinanceGoal = async (goalData) => {
  try {
    const data = await authFetch('/finance/goals', {
      method: 'POST',
      body: JSON.stringify(goalData),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error creating finance goal:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// Alias: addGoalContribution -> addSavingsContribution
export const addGoalContribution = async (goalId, contributionData) => {
  try {
    // contributionData puede ser un objeto {amount: X} o solo el amount
    const body = typeof contributionData === 'object' ? contributionData : { amount: contributionData };
    const data = await authFetch(`/finance/goals/${goalId}/contributions`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error adding goal contribution:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// Mark tip as read
export const markTipAsRead = async (tipId) => {
  try {
    const data = await authFetch(`/finance/tips/${tipId}/read`, {
      method: 'POST',
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.log('Mark tip as read not available:', error.message);
    return { success: true };
  }
};

// Send tip feedback
export const sendTipFeedback = async (tipId, feedback) => {
  try {
    const data = await authFetch(`/finance/tips/${tipId}/feedback`, {
      method: 'POST',
      body: JSON.stringify({ feedback }),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.log('Tip feedback not available:', error.message);
    return { success: true };
  }
};

// Get upcoming invoices with days parameter
export const getUpcomingInvoices = async (days = 30) => {
  try {
    const data = await authFetch(`/finance/invoices/upcoming?days=${days}`);
    return { success: true, data: data.data || data };
  } catch (error) {
    // Try regular invoices endpoint as fallback
    try {
      const fallbackData = await authFetch('/finance/invoices?status=pending');
      return { success: true, data: fallbackData.data || fallbackData || [] };
    } catch (fallbackError) {
      console.log('Upcoming invoices not available:', error.message);
      return { success: true, data: [] };
    }
  }
};

// Create invoice
// Upload receipt image to Storage
export const uploadReceiptImage = async (base64Image) => {
  try {
    const token = await AsyncStorage.getItem("token");
    const response = await fetch(`${API_URL}/finance/upload-receipt`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ base64Image }),
    });
    return await response.json();
  } catch (error) {
    console.error("Error uploading receipt:", error);
    return { success: false, error: error.message };
  }
};
export const createInvoice = async (invoiceData) => {
  try {
    const data = await authFetch('/finance/invoices', {
      method: 'POST',
      body: JSON.stringify(invoiceData),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error creating invoice:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// Mark invoice as paid
export const markInvoicePaid = async (invoiceId, paymentData = {}) => {
  try {
    const data = await authFetch(`/finance/invoices/${invoiceId}/pay`, {
      method: 'POST',
      body: JSON.stringify(paymentData),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error marking invoice as paid:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// PMS - Property Management System (Rental)
// ==========================================

// Dashboard KPIs
export const getPMSDashboard = async () => {
  try {
    const data = await authFetch('/rental/dashboard');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching PMS dashboard:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// Properties
export const getPMSProperties = async () => {
  try {
    const data = await authFetch('/rental/properties');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching PMS properties:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const createPMSProperty = async (propertyData) => {
  try {
    const data = await authFetch('/rental/properties', {
      method: 'POST',
      body: JSON.stringify({
        name: propertyData.name,
        address: propertyData.address,
        property_type: propertyData.type || 'apartment',
        city: propertyData.city,
        country: propertyData.country || 'Honduras',
      }),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error creating PMS property:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const updatePMSProperty = async (propertyId, propertyData) => {
  try {
    const data = await authFetch(`/rental/properties/${propertyId}`, {
      method: 'PUT',
      body: JSON.stringify(propertyData),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error updating PMS property:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const deletePMSProperty = async (propertyId) => {
  try {
    const data = await authFetch(`/rental/properties/${propertyId}`, {
      method: 'DELETE',
    });
    return { success: true, message: data.message };
  } catch (error) {
    console.error('Error deleting PMS property:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// Units
export const getPMSUnits = async (propertyId = null) => {
  try {
    const endpoint = propertyId ? `/rental/units?property_id=${propertyId}` : '/rental/units';
    const data = await authFetch(endpoint);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching PMS units:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const createPMSUnit = async (unitData) => {
  try {
    const data = await authFetch('/rental/units', {
      method: 'POST',
      body: JSON.stringify(unitData),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error creating PMS unit:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// Tenants
export const getPMSTenants = async () => {
  try {
    const data = await authFetch('/rental/tenants');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching PMS tenants:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const createPMSTenant = async (tenantData) => {
  try {
    const data = await authFetch('/rental/tenants', {
      method: 'POST',
      body: JSON.stringify(tenantData),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error creating PMS tenant:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// Leases
export const getPMSLeases = async () => {
  try {
    const data = await authFetch('/rental/leases');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching PMS leases:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const createPMSLease = async (leaseData) => {
  try {
    const data = await authFetch('/rental/leases', {
      method: 'POST',
      body: JSON.stringify(leaseData),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error creating PMS lease:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// Payments
export const getPMSPayments = async (params = {}) => {
  try {
    const queryParams = new URLSearchParams();
    if (params.status) queryParams.append('status', params.status);
    if (params.property_id) queryParams.append('property_id', params.property_id);
    
    const query = queryParams.toString();
    const endpoint = query ? `/rental/payments?${query}` : '/rental/payments';
    
    const data = await authFetch(endpoint);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching PMS payments:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const recordPMSPayment = async (paymentId, paymentData = {}) => {
  try {
    const data = await authFetch(`/rental/payments/${paymentId}/record`, {
      method: 'POST',
      body: JSON.stringify(paymentData),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error recording PMS payment:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const generatePMSMonthlyPayments = async () => {
  try {
    const data = await authFetch('/rental/payments/generate', {
      method: 'POST',
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error generating monthly payments:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// Maintenance
export const getPMSMaintenance = async (params = {}) => {
  try {
    const queryParams = new URLSearchParams();
    if (params.status) queryParams.append('status', params.status);
    if (params.property_id) queryParams.append('property_id', params.property_id);
    
    const query = queryParams.toString();
    const endpoint = query ? `/rental/maintenance?${query}` : '/rental/maintenance';
    
    const data = await authFetch(endpoint);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching PMS maintenance:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const createPMSMaintenanceTicket = async (ticketData) => {
  try {
    const data = await authFetch('/rental/maintenance', {
      method: 'POST',
      body: JSON.stringify(ticketData),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error creating PMS maintenance ticket:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const updatePMSMaintenanceTicket = async (ticketId, ticketData) => {
  try {
    const data = await authFetch(`/rental/maintenance/${ticketId}`, {
      method: 'PUT',
      body: JSON.stringify(ticketData),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error updating PMS maintenance ticket:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// Expenses
export const getPMSExpenses = async (params = {}) => {
  try {
    const queryParams = new URLSearchParams();
    if (params.property_id) queryParams.append('property_id', params.property_id);
    
    const query = queryParams.toString();
    const endpoint = query ? `/rental/expenses?${query}` : '/rental/expenses';
    
    const data = await authFetch(endpoint);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching PMS expenses:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const createPMSExpense = async (expenseData) => {
  try {
    const data = await authFetch('/rental/expenses', {
      method: 'POST',
      body: JSON.stringify(expenseData),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error creating PMS expense:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// Invitations (Tenant Portal)
export const getPMSInvitations = async () => {
  try {
    const data = await authFetch('/rental/invitations');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching PMS invitations:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const createPMSInvitation = async (invitationData) => {
  try {
    const data = await authFetch('/rental/invitations', {
      method: 'POST',
      body: JSON.stringify(invitationData),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error creating PMS invitation:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ============================================
// ORGANIZATIONS / MY UNIT
// ============================================

export const getMyOrganizations = async () => {
  try {
    const data = await authFetch('/invitations/my-organizations');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.log('Organizations not available:', error.message);
    return { success: true, data: [] };
  }
};

export const switchOrganization = async (locationId) => {
  try {
    const data = await authFetch(`/invitations/switch-organization/${locationId}`, {
      method: 'POST',
      body: JSON.stringify({ location_id: locationId }),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error switching organization:', error);
    return { success: false, error: error.message || 'No se pudo cambiar de comunidad' };
  }
};
// ==========================================
// RESIDENT QR (TOTP)
// ==========================================

export const getResidentQRSecret = async (locationId) => {
  try {
    const url = locationId ? `/resident-qr/secret?location_id=${locationId}` : '/resident-qr/secret';
    const data = await authFetch(url);
    return { success: true, data: data.data || data };
  } catch (error) {
    // 403 "No tienes un hogar registrado en esta comunidad": estado normal, no un error
    const noHome = error.status === 403 && /hogar/i.test(error.message || '');
    if (noHome) {
      console.log('Resident QR: sin casa registrada en esta residencial');
    } else {
      console.error('Error fetching resident QR secret:', error);
    }
    return {
      success: false,
      error: error.message,
      noHome,
      reason: error.data?.reason,
      // 403 del backend (cuenta suspendida, QR bloqueado, sin membresía…): su mensaje se muestra tal cual
      forbidden: error.status === 403,
      sessionExpired: error.sessionExpired,
    };
  }
};

export const getResidentQRLogs = async (limit = 20) => {
  try {
    const data = await authFetch(`/resident-qr/logs?limit=${limit}`);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching resident QR logs:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const regenerateResidentQRSecret = async () => {
  try {
    const data = await authFetch('/resident-qr/regenerate', {
      method: 'POST',
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error regenerating resident QR secret:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};
// ==========================================
// AGREGAR ESTO AL FINAL DE src/services/api.js
// ==========================================

import { supabase } from '../config/supabase';

/**
 * Sube una imagen de avatar a Supabase Storage
 * @param {string} uri - URI local de la imagen
 * @param {string} userId - ID del usuario
 */
export const uploadAvatar = async (uri, userId) => {
  try {
    const fileExt = uri.split('.').pop()?.toLowerCase() || 'jpg';
    const fileName = `${userId}-${Date.now()}.${fileExt}`;
    const filePath = `avatars/${fileName}`;

    // Convertir URI a blob
    const response = await fetch(uri);
    const blob = await response.blob();
    const arrayBuffer = await new Response(blob).arrayBuffer();

    // Subir a Supabase Storage
    const { data, error } = await supabase.storage
      .from('avatars')
      .upload(filePath, arrayBuffer, {
        contentType: `image/${fileExt}`,
        upsert: true,
      });

    if (error) {
      console.error('Supabase upload error:', error);
      return { success: false, error: error.message };
    }

    // Obtener URL pública
    const { data: urlData } = supabase.storage
      .from('avatars')
      .getPublicUrl(filePath);

    return { success: true, url: urlData.publicUrl };
  } catch (error) {
    console.error('Error uploading avatar:', error);
    return { success: false, error: error.message };
  }
};
// ==========================================
// INVITATIONS - Join Community
// ==========================================

/**
 * Helper to get auth headers with token from AsyncStorage
 */
const getAuthHeaders = async () => {
  const token = await AsyncStorage.getItem('token');
  const headers = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
};

/**
 * Verificar código de invitación personal
 */
export const verifyInvitationCode = async (code) => {
  try {
    const response = await fetch(`${API_URL}/invitations/verify/${code}`, {
      method: 'GET',
      headers: await getAuthHeaders(),
    });
    const data = await response.json();
    return data;
  } catch (error) {
    console.error('Error verifying invitation:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Aceptar código de invitación personal
 */
export const acceptInvitationCode = async (code) => {
  try {
    const response = await fetch(`${API_URL}/invitations/accept/${code}`, {
      method: 'POST',
      headers: await getAuthHeaders(),
    });
    const data = await response.json();
    return data;
  } catch (error) {
    console.error('Error accepting invitation:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Verificar código público de comunidad
 */
export const verifyPublicCode = async (code) => {
  try {
    const response = await fetch(`${API_URL}/invitations/public/${code}`, {
      method: 'GET',
      headers: await getAuthHeaders(),
    });
    const data = await response.json();
    return data;
  } catch (error) {
    console.error('Error verifying public code:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Unirse a comunidad con código público
 */
export const joinWithPublicCode = async (code, unitDetails, unitNumber = null) => {
  try {
    const body = { unit_details: unitDetails };
    if (unitNumber) body.unit_number = unitNumber;

    const response = await fetch(`${API_URL}/invitations/join-public/${code}`, {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify(body),
    });
    const data = await response.json();
    return data;
  } catch (error) {
    console.error('Error joining with public code:', error);
    return { success: false, error: error.message };
  }
};
// ==========================================
// COMMUNITY PAYMENTS
// Add these functions to src/services/api.js
// ==========================================

/**
 * Get my pending charges and payment history
 */
export const getMyCommunityCharges = async () => {
  try {
    const data = await authFetch('/community-payments/my-charges');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching community charges:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

/**
 * Get payment settings for location (bank info, allowed methods)
 */
export const getCommunityPaymentSettings = async () => {
  try {
    const data = await authFetch('/community-payments/settings');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching payment settings:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

/**
 * Submit proof of payment
 */
export const submitPaymentProof = async (chargeId, proofData) => {
  try {
    const data = await authFetch(`/community-payments/${chargeId}/submit-proof`, {
      method: 'POST',
      body: JSON.stringify(proofData),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error submitting proof:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

/**
 * Pay with card
 */
export const payCommunityChargeWithCard = async (chargeId, paymentMethodId) => {
  try {
    const data = await authFetch(`/community-payments/${chargeId}/pay-card`, {
      method: 'POST',
      body: JSON.stringify({ payment_method_id: paymentMethodId }),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error paying with card:', error);
    return { success: false, error: error.message, code: error.code || null, status: error.status, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// ADMIN - COMMUNITY PAYMENTS
// ==========================================

/**
 * Get all charges for location (Admin)
 */
export const getAdminCommunityCharges = async (status = 'active') => {
  try {
    const data = await authFetch(`/community-payments/admin/charges?status=${status}`);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching admin charges:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

/**
 * Create new charge (Admin)
 */
export const createCommunityCharge = async (chargeData) => {
  try {
    const data = await authFetch('/community-payments/admin/charges', {
      method: 'POST',
      body: JSON.stringify(chargeData),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error creating charge:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

/**
 * Cancel/delete charge (Admin)
 */
export const cancelCommunityCharge = async (chargeId) => {
  try {
    const data = await authFetch(`/community-payments/admin/charges/${chargeId}`, {
      method: 'DELETE',
    });
    return { success: true, message: data.message };
  } catch (error) {
    console.error('Error canceling charge:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

/**
 * Sprint 3 D7: generar link de pago Clinpays (Option Lite).
 * POST /api/community-payments/admin/payments/:paymentId/create-link
 *
 * @param {string} paymentId - UUID del community_payment
 * @param {{ sendEmail?: boolean }} [options]
 * @param {string|null} [locationId] - Hotfix sistémico super admin:
 *   incluir en body para que getAdminLocationId() lo resuelva. Sin esto,
 *   super admin (req.user.location_id = null) recibe error 404.
 * @returns {Promise<{ success, data?, error?, sessionExpired? }>}
 */
export const createPaymentLink = async (paymentId, options = {}, locationId = null) => {
  try {
    const body = {};
    if (options.sendEmail === false) body.sendEmail = false;
    // Si sendEmail no se pasa o es true → backend default true (no enviar el flag)
    if (locationId) body.location_id = locationId;
    const data = await authFetch(
      `/community-payments/admin/payments/${paymentId}/create-link`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    );
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error creating payment link:', error);
    return {
      success: false,
      error: error.message,
      sessionExpired: error.sessionExpired,
    };
  }
};

/**
 * Sprint 3 D6: enviar recordatorio push al residente.
 * POST /api/community-payments/admin/payments/:paymentId/send-reminder
 *
 * El mensaje se construye server-side desde charge + payment.
 * Throttle backend: máx 1 recordatorio por día UTC por payment.
 *
 * @param {string} paymentId - UUID del community_payment
 * @param {string|null} [locationId] - Hotfix sistémico super admin: incluir
 *   en body para que getAdminLocationId() lo resuelva. Antes mandaba sin
 *   body y super admin recibía "Payment not found in this location".
 * @returns {Promise<{ success, data?, error?, sessionExpired? }>}
 */
export const sendPaymentReminder = async (paymentId, locationId = null) => {
  try {
    const body = locationId ? { location_id: locationId } : undefined;
    const data = await authFetch(
      `/community-payments/admin/payments/${paymentId}/send-reminder`,
      body
        ? { method: 'POST', body: JSON.stringify(body) }
        : { method: 'POST' }
    );
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error sending payment reminder:', error);
    return {
      success: false,
      error: error.message,
      sessionExpired: error.sessionExpired,
    };
  }
};

/**
 * Sprint 3 D5: registrar un pago en efectivo (manual, admin-side).
 * POST /api/community-payments/admin/payments/:paymentId/register-cash
 *
 * @param {string} paymentId - UUID del community_payment
 * @param {{ amount: number, notes?: string }} body
 * @param {string|null} [locationId] - Hotfix sistémico super admin: incluir
 *   en body para que getAdminLocationId() lo resuelva.
 * @returns {Promise<{ success, data?, error?, sessionExpired? }>}
 */
export const registerCashPayment = async (paymentId, body, locationId = null) => {
  try {
    const finalBody = locationId ? { ...body, location_id: locationId } : body;
    const data = await authFetch(
      `/community-payments/admin/payments/${paymentId}/register-cash`,
      { method: 'POST', body: JSON.stringify(finalBody) }
    );
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error registering cash payment:', error);
    return {
      success: false,
      error: error.message,
      sessionExpired: error.sessionExpired,
    };
  }
};

/**
 * Get all payments (Admin).
 *
 * Sprint 3 D3 (frontend) ⇄ D2 (backend): soporta los 13 query params del
 * endpoint /admin/payments (status, search, date_field, from_date, to_date,
 * min_amount, max_amount, charge_id, user_id, unit_number, payment_method,
 * limit, offset). Compat con callers legacy (StatementModal.js, etc.) que
 * pasan solo status/charge_id/user_id se preserva — params extra que no
 * vienen no se appendean.
 *
 * Return shape:
 *   - success: boolean
 *   - data: array de payments (con joins charge/user/unit/verifier post-D2)
 *   - pagination: { total, limit, offset } (nuevo, post-D2)
 *   - error / sessionExpired: en caso de fallo
 */
export const getAdminCommunityPayments = async (params = {}) => {
  try {
    const queryParams = new URLSearchParams();
    // Hotfix super admin: el backend usa req.user.location_id como scope
    // por default, pero un super admin tiene location_id=null y el query
    // cae a un fallback que devuelve 0 resultados. El frontend debe
    // mandar location_id explícito cuando el caller lo provee (mismo
    // patrón que useCharges.js:69 y useBankAccounts).
    if (params.location_id) queryParams.append('location_id', params.location_id);
    if (params.status) queryParams.append('status', params.status);
    if (params.search) queryParams.append('search', params.search);
    if (params.date_field) queryParams.append('date_field', params.date_field);
    if (params.from_date) queryParams.append('from_date', params.from_date);
    if (params.to_date) queryParams.append('to_date', params.to_date);
    if (params.min_amount !== undefined && params.min_amount !== null && params.min_amount !== '') {
      queryParams.append('min_amount', String(params.min_amount));
    }
    if (params.max_amount !== undefined && params.max_amount !== null && params.max_amount !== '') {
      queryParams.append('max_amount', String(params.max_amount));
    }
    if (params.charge_id) queryParams.append('charge_id', params.charge_id);
    if (params.user_id) queryParams.append('user_id', params.user_id);
    if (params.unit_number) queryParams.append('unit_number', params.unit_number);
    if (params.payment_method) queryParams.append('payment_method', params.payment_method);
    if (params.limit !== undefined && params.limit !== null) {
      queryParams.append('limit', String(params.limit));
    }
    if (params.offset !== undefined && params.offset !== null) {
      queryParams.append('offset', String(params.offset));
    }

    const query = queryParams.toString();
    const endpoint = query
      ? `/community-payments/admin/payments?${query}`
      : '/community-payments/admin/payments';

    const data = await authFetch(endpoint);
    return {
      success: true,
      data: data.data || [],
      pagination: data.pagination || { total: 0, limit: null, offset: 0 },
    };
  } catch (error) {
    console.error('Error fetching admin payments:', error);
    return {
      success: false,
      error: error.message,
      sessionExpired: error.sessionExpired,
      data: [],
      pagination: { total: 0, limit: null, offset: 0 },
    };
  }
};

// Sprint 3 D13: helper getPendingPaymentProofs eliminado (era el único
// cliente del endpoint /admin/pending-proofs, pero NO tenía callers en todo
// el codebase — huérfano). El endpoint backend también se eliminó en D13.
// El listado de proofs sale de getAdminCommunityPayments con
// status='proof_submitted' desde post-D11.

/**
 * Sprint 3 hotfix commit 2: cancelar UN payment individual (1 residente).
 * POST /api/community-payments/admin/payments/:paymentId/cancel
 *
 * Soft-cancel: el backend marca status='cancelled' + cancelled_at + cancelled_by
 * + cancellation_reason, preservando el row. NO afecta a los demás payments
 * del mismo charge padre. Para cancelar todos los residentes de un charge,
 * usar DELETE /admin/charges/:chargeId (useCharges.cancelCharge).
 *
 * @param {string} paymentId - UUID del community_payment
 * @param {string} reason - razón opcional (puede ser '')
 * @param {string|null} [locationId] - Hotfix sistémico super admin.
 * @returns {Promise<{ success, data?, error?, sessionExpired? }>}
 */
export const cancelPayment = async (paymentId, reason, locationId = null) => {
  try {
    const body = { reason: reason || '' };
    if (locationId) body.location_id = locationId;
    const data = await authFetch(
      `/community-payments/admin/payments/${paymentId}/cancel`,
      { method: 'POST', body: JSON.stringify(body) }
    );
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error cancelling payment:', error);
    return {
      success: false,
      error: error.message,
      sessionExpired: error.sessionExpired,
    };
  }
};

/**
 * Verify/approve proof of payment (Admin)
 */
export const verifyPaymentProof = async (paymentId, verifyData = {}) => {
  try {
    const data = await authFetch(`/community-payments/admin/payments/${paymentId}/verify`, {
      method: 'POST',
      body: JSON.stringify(verifyData),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error verifying proof:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

/**
 * Reject proof of payment (Admin)
 */
export const rejectPaymentProof = async (paymentId, reason) => {
  try {
    const data = await authFetch(`/community-payments/admin/payments/${paymentId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error rejecting proof:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

/**
 * Get residents for charge creation (Admin)
 */
export const getResidentsForCharge = async (search = '') => {
  try {
    const endpoint = search 
      ? `/community-payments/admin/residents?search=${encodeURIComponent(search)}`
      : '/community-payments/admin/residents';
    const data = await authFetch(endpoint);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching residents:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

/**
 * Get payment statistics (Admin)
 */
export const getCommunityPaymentStats = async () => {
  try {
    const data = await authFetch('/community-payments/admin/stats');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching payment stats:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};
// ==========================================
// DEMO REQUESTS
// ==========================================
export const createDemoRequest = async (data) => {
  try {
    const response = await fetch(`${API_URL}/demo-requests`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(data)
    });
    const result = await response.json();
   console.log('Response status:', response.status, 'Result:', JSON.stringify(result));
    if (!response.ok) {
      throw new Error(result.error || 'Error al enviar solicitud');
    }
    return { success: true, data: result.data, message: result.message };
  } catch (error) {
    console.error('Error creating demo request:', error);
    return { success: false, error: error.message };
  }
};
// ==========================================
// FINANCE - BUDGET ASSISTANT
// ==========================================
export const getBudgetAssistant = async (monthlyIncome = null) => {
  try {
    const endpoint = monthlyIncome 
      ? `/finance/budget-assistant?monthly_income=${monthlyIncome}`
      : '/finance/budget-assistant';
    const data = await authFetch(endpoint);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching budget assistant:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const applyBudgetSuggestion = async (rule, monthlyIncome) => {
  try {
    const data = await authFetch('/finance/budget-assistant/apply', {
      method: 'POST',
      body: JSON.stringify({ rule, monthly_income: monthlyIncome })
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error applying budget suggestion:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// FINANCE - REPORTS & CHARTS
// ==========================================
export const getReportSummary = async (months = 6) => {
  try {
    const data = await authFetch(`/finance/reports/summary?months=${months}`);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching report summary:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const getReportByCategory = async (type = 'expense', startDate = null, endDate = null) => {
  try {
    let endpoint = `/finance/reports/by-category?type=${type}`;
    if (startDate) endpoint += `&start_date=${startDate}`;
    if (endDate) endpoint += `&end_date=${endDate}`;
    const data = await authFetch(endpoint);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching report by category:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const getReportTrends = async (category = null, months = 6) => {
  try {
    let endpoint = `/finance/reports/trends?months=${months}`;
    if (category) endpoint += `&category=${category}`;
    const data = await authFetch(endpoint);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching report trends:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const getMonthComparison = async () => {
  try {
    const data = await authFetch('/finance/reports/comparison');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching month comparison:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// FINANCE - GOAL PROJECTIONS
// ==========================================
export const getGoalProjection = async (goalId) => {
  try {
    const data = await authFetch(`/finance/goals/${goalId}/projection`);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching goal projection:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const calculateGoalPlan = async (targetAmount, currentAmount = 0, deadline = null, monthlyCapacity = null) => {
  try {
    const data = await authFetch('/finance/goals/calculate', {
      method: 'POST',
      body: JSON.stringify({ 
        target_amount: targetAmount, 
        current_amount: currentAmount,
        deadline,
        monthly_capacity: monthlyCapacity
      })
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error calculating goal plan:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// FINANCE - SUBSCRIPTIONS (RECURRING PAYMENTS)
// ==========================================
export const getSubscriptions = async (activeOnly = false) => {
  try {
    const endpoint = activeOnly ? '/finance/subscriptions?active_only=true' : '/finance/subscriptions';
    const data = await authFetch(endpoint);
    return { success: true, data: data.data || data, summary: data.summary };
  } catch (error) {
    console.error('Error fetching subscriptions:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const createSubscription = async (subscriptionData) => {
  try {
    const data = await authFetch('/finance/subscriptions', {
      method: 'POST',
      body: JSON.stringify(subscriptionData)
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error creating subscription:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const updateSubscription = async (id, updates) => {
  try {
    const data = await authFetch(`/finance/subscriptions/${id}`, {
      method: 'PUT',
      body: JSON.stringify(updates)
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error updating subscription:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const deleteSubscription = async (id) => {
  try {
    const data = await authFetch(`/finance/subscriptions/${id}`, {
      method: 'DELETE'
    });
    return { success: true, message: data.message };
  } catch (error) {
    console.error('Error deleting subscription:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const markSubscriptionPaid = async (id, registerTransaction = true) => {
  try {
    const data = await authFetch(`/finance/subscriptions/${id}/pay`, {
      method: 'POST',
      body: JSON.stringify({ register_transaction: registerTransaction })
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error marking subscription paid:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// FINANCE - RECEIVABLES (ACCOUNTS RECEIVABLE)
// ==========================================
export const getReceivables = async (status = null) => {
  try {
    const endpoint = status ? `/finance/receivables?status=${status}` : '/finance/receivables';
    const data = await authFetch(endpoint);
    return { success: true, data: data.data || data, summary: data.summary };
  } catch (error) {
    console.error('Error fetching receivables:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const createReceivable = async (receivableData) => {
  try {
    const data = await authFetch('/finance/receivables', {
      method: 'POST',
      body: JSON.stringify(receivableData)
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error creating receivable:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const updateReceivable = async (id, updates) => {
  try {
    const data = await authFetch(`/finance/receivables/${id}`, {
      method: 'PUT',
      body: JSON.stringify(updates)
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error updating receivable:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const deleteReceivable = async (id) => {
  try {
    const data = await authFetch(`/finance/receivables/${id}`, {
      method: 'DELETE'
    });
    return { success: true, message: data.message };
  } catch (error) {
    console.error('Error deleting receivable:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const markReceivableCollected = async (id, registerIncome = true, paymentMethod = null) => {
  try {
    const data = await authFetch(`/finance/receivables/${id}/collect`, {
      method: 'POST',
      body: JSON.stringify({ register_income: registerIncome, payment_method: paymentMethod })
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error marking receivable collected:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const addReceivablePayment = async (id, amount, paymentMethod = null, notes = null, registerIncome = true) => {
  try {
    const data = await authFetch(`/finance/receivables/${id}/payment`, {
      method: 'POST',
      body: JSON.stringify({ amount, payment_method: paymentMethod, notes, register_income: registerIncome })
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error adding receivable payment:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

export const getReceivablePayments = async (id) => {
  try {
    const data = await authFetch(`/finance/receivables/${id}/payments`);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching receivable payments:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};
// ============================================
// Configuración del Usuario - Finanzas
// ============================================
export const getFinanceSettings = async () => {
  try {
    const response = await api.get('/finance/settings');
    return response.data;
  } catch (error) {
    console.error('Error getting finance settings:', error);
    return { success: false, error: error.message };
  }
};

export const updateFinanceSettings = async (settings) => {
  try {
    const response = await api.put('/finance/settings', settings);
    return response.data;
  } catch (error) {
    console.error('Error updating finance settings:', error);
    return { success: false, error: error.message };
  }
};

// ==========================================
// RESET FINANZAS PERSONALES
// ==========================================
export const resetFinances = async () => {
  try {
    const data = await authFetch('/finance/reset', { method: 'DELETE' });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error resetting finances:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// CURRENCY PREFERENCE
// ==========================================

export const updatePreferredCurrency = async (currency) => {
  try {
    const data = await authFetch('/finance/currency', {
      method: 'PATCH',
      body: JSON.stringify({ currency })
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error updating currency preference:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// BANK ACCOUNTS - Multiple accounts per location
// ==========================================

/**
 * Get bank accounts for payment (public view for residents)
 */
export const getPublicBankAccounts = async () => {
  try {
    const data = await authFetch('/bank-accounts/public');
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching public bank accounts:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

/**
 * Get all bank accounts for location (Admin)
 */
export const getBankAccounts = async (locationId = null) => {
  try {
    const endpoint = locationId 
      ? `/bank-accounts?location_id=${locationId}` 
      : '/bank-accounts';
    const data = await authFetch(endpoint);
    return { success: true, data: data.data || data };
  } catch (error) {
    console.error('Error fetching bank accounts:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

/**
 * Create bank account (Admin)
 */
export const createBankAccount = async (accountData) => {
  try {
    const data = await authFetch('/bank-accounts', {
      method: 'POST',
      body: JSON.stringify(accountData),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error creating bank account:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

/**
 * Update bank account (Admin)
 */
export const updateBankAccount = async (accountId, accountData) => {
  try {
    const data = await authFetch(`/bank-accounts/${accountId}`, {
      method: 'PUT',
      body: JSON.stringify(accountData),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error updating bank account:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

/**
 * Delete bank account (Admin)
 */
export const deleteBankAccount = async (accountId) => {
  try {
    const data = await authFetch(`/bank-accounts/${accountId}`, {
      method: 'DELETE',
    });
    return { success: true, message: data.message };
  } catch (error) {
    console.error('Error deleting bank account:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

/**
 * Set bank account as default (Admin)
 */
export const setDefaultBankAccount = async (accountId) => {
  try {
    const data = await authFetch(`/bank-accounts/${accountId}/default`, {
      method: 'PATCH',
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error setting default bank account:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// CAMBIAR CONTRASEÑA (usuario autenticado)
// ==========================================
export const changePassword = async (currentPassword, newPassword) => {
  try {
    const data = await authFetch('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    return { success: true, data: data.data || data, message: data.message };
  } catch (error) {
    console.error('Error changing password:', error);
    return { success: false, error: error.message, sessionExpired: error.sessionExpired };
  }
};

// ==========================================
// SOLICITUDES DE INGRESO (Requerir ingreso v2)
// ==========================================

// Errores de authFetch: error.status (HTTP), error.data (payload). Sin status = sin conexión.
const accessRequestError = (error) => ({
  success: false,
  status: error.status || 0,
  offline: !error.status && !error.sessionExpired,
  error: error.message,
  data: error.data || null,
  sessionExpired: error.sessionExpired,
});

export const getAccessRequest = async (id) => {
  try {
    const data = await authFetch(`/access-requests/${id}`, { method: 'GET' });
    return { success: true, data: data.data || data };
  } catch (error) {
    return accessRequestError(error);
  }
};

export const respondAccessRequest = async (id, action, rejectionReason) => {
  try {
    const body = { action };
    if (action === 'rejected' && rejectionReason && rejectionReason.trim()) {
      body.rejection_reason = rejectionReason.trim();
    }
    const data = await authFetch(`/access-requests/${id}/respond`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    return accessRequestError(error);
  }
};

// Pendientes de MI casa en la residencial activa (X-Location-Id)
export const getMyPendingAccessRequests = async ({ locationId } = {}) => {
  try {
    const headers = locationId ? { 'X-Location-Id': locationId } : {};
    const data = await authFetch('/access-requests/my-pending', { method: 'GET', headers });
    const list = data.data || data;
    return { success: true, data: Array.isArray(list) ? list : [] };
  } catch (error) {
    return accessRequestError(error);
  }
};

// Admin: interruptor "Solicitudes de ingreso sin QR" → { require_resident_approval, guard_app_allows, effective }
export const getResidentApprovalSetting = async (locationId) => {
  try {
    const data = await authFetch(`/admin/settings/location/${locationId}/resident-approval`, { method: 'GET' });
    return { success: true, data: data.data || data };
  } catch (error) {
    return accessRequestError(error);
  }
};

export const setResidentApprovalSetting = async (locationId, enabled) => {
  try {
    const data = await authFetch(`/admin/settings/location/${locationId}/resident-approval`, {
      method: 'PUT',
      body: JSON.stringify({ enabled }),
    });
    return { success: true, data: data.data || data };
  } catch (error) {
    return accessRequestError(error);
  }
};

// ── Identificación de casas para el guardia (admin) ──
const houseAdminCall = async (path, method = 'GET', body) => {
  try {
    const data = await authFetch(path, { method, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    return { success: true, data: data.data || data };
  } catch (error) {
    return accessRequestError(error);
  }
};

// → { mode: 'unit'|'code'|'name', show_resident_name, code_length, suggested_length }
export const getHouseIdentification = (locationId) =>
  houseAdminCall(`/admin/settings/location/${locationId}/house-identification`);

export const setHouseIdentification = (locationId, changes) =>
  houseAdminCall(`/admin/settings/location/${locationId}/house-identification`, 'PUT', changes);

// → { code_length, suggested_length, houses: [{ house_key, unit, code, members_count }] }
export const getHouseCodes = (locationId) =>
  houseAdminCall(`/admin/settings/location/${locationId}/house-codes`);

export const setHouseCode = (locationId, houseKey, code) =>
  houseAdminCall(`/admin/settings/location/${locationId}/house-codes/${encodeURIComponent(houseKey)}`, 'PUT', { code });

export const regenerateHouseCode = (locationId, houseKey) =>
  houseAdminCall(`/admin/settings/location/${locationId}/house-codes/${encodeURIComponent(houseKey)}/regenerate`, 'POST', {});

export const regenerateAllHouseCodes = (locationId, length) =>
  houseAdminCall(`/admin/settings/location/${locationId}/house-codes/regenerate-all`, 'POST', { length });

// Residente: → { mode, code, unit, location_name } (code es null si el modo no es 'code')
export const getMyHouseCode = async ({ locationId } = {}) => {
  try {
    const headers = locationId ? { 'X-Location-Id': locationId } : {};
    const data = await authFetch('/units/my-house-code', { method: 'GET', headers });
    return { success: true, data: data.data || data };
  } catch (error) {
    return accessRequestError(error);
  }
};

// ==========================================
// RECIBOS DEL RESIDENTE Y DATOS PARA RECIBOS (W9/W10)
// ==========================================

// Error común: status (404, 400…), sesión terminada o problema de red (sin datos personales en logs)
const receiptsError = (error) => ({
  success: false,
  error: error?.message || 'Error en la solicitud',
  status: error?.status || null,
  sessionExpired: !!error?.sessionExpired,
});

const withLocation = (path, locationId) =>
  (locationId ? `${path}?location_id=${encodeURIComponent(locationId)}` : path);

// Mis recibos de la residencial → [{ id, receipt_number, receipt_type, payment_id, concept, total_amount, status, … }]
export const getMyReceipts = async (locationId) => {
  try {
    const data = await authFetch(withLocation('/accounting/my-receipts', locationId));
    return { success: true, data: Array.isArray(data?.data) ? data.data : [] };
  } catch (error) {
    return receiptsError(error);
  }
};

// Un recibo mío → { receipt, business } (404 si no existe o no es mío)
export const getMyReceipt = async (receiptId) => {
  try {
    const data = await authFetch(`/accounting/my-receipts/${encodeURIComponent(receiptId)}`);
    return { success: true, data: data?.data || null };
  } catch (error) {
    return receiptsError(error);
  }
};

// HTML del recibo (diseño único del backend)
export const getMyReceiptHtml = async (receiptId) => {
  try {
    const html = await authFetch(`/accounting/my-receipts/${encodeURIComponent(receiptId)}/html`, {
      responseType: 'text',
      headers: { Accept: 'text/html' },
    });
    return { success: true, data: html };
  } catch (error) {
    return receiptsError(error);
  }
};

// Mis datos para recibos → { billing_name, tax_id, resident_name, has_profile, … }
export const getMyBilling = async (locationId) => {
  try {
    const data = await authFetch(withLocation('/accounting/my-billing', locationId));
    return { success: true, data: data?.data || null };
  } catch (error) {
    return receiptsError(error);
  }
};

export const updateMyBilling = async ({ locationId, billingName, taxId }) => {
  try {
    const data = await authFetch('/accounting/my-billing', {
      method: 'PUT',
      body: JSON.stringify({ location_id: locationId, billing_name: billingName, tax_id: taxId }),
    });
    return { success: true, data: data?.data || null };
  } catch (error) {
    return receiptsError(error);
  }
};

// ==========================================
// REPORTE DE USO (admin): GET /admin/reports/usage
// ==========================================

// HTML del reporte listo para imprimir (lo arma y escapa el backend) y el nombre sugerido del PDF
// (encabezado X-Report-Filename). Errores: { success:false, status, error (message del servidor) }.
export const getUsageReportHtml = async ({ locationId, from, to, names }) => {
  const query = [
    `location_id=${encodeURIComponent(locationId)}`,
    `from=${encodeURIComponent(from)}`,
    `to=${encodeURIComponent(to)}`,
    `names=${names ? '1' : '0'}`,
    'format=html',
  ].join('&');
  try {
    const { body, headers } = await authFetch(`/admin/reports/usage?${query}`, {
      responseType: 'text',
      withHeaders: true,
      timeoutMs: 60000,
      headers: { Accept: 'text/html' },
    });
    return { success: true, data: body, fileName: headers?.get?.('x-report-filename') || '' };
  } catch (error) {
    return {
      success: false,
      status: error?.status || null,
      error: (error?.status && (error.data?.message || error.data?.error)) || '',
      sessionExpired: !!error?.sessionExpired,
    };
  }
};
