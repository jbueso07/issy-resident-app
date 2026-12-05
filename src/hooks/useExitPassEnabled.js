// src/hooks/useExitPassEnabled.js
// ISSY - ¿La residencial permite pases de salida? (GET /qr/sharing-mode → exit_pass_enabled)
// Sin respuesta o sin el campo = false. Se guarda por residencial unos segundos para no repetir
// la consulta en cada pantalla; `refreshKey` (p. ej. abrir la hoja "Nuevo QR") la vuelve a pedir
// si ya pasó ese tiempo.

import { useEffect, useState } from 'react';
import { getQRSharingMode } from '../services/api';

const TTL_MS = 30 * 1000;
const cache = new Map(); // locationId -> { value, at }

export function useExitPassEnabled(locationId, refreshKey) {
  const cached = locationId ? cache.get(locationId) : null;
  const [enabled, setEnabled] = useState(cached ? cached.value : false);

  useEffect(() => {
    let cancelled = false;
    if (!locationId) {
      setEnabled(false);
      return undefined;
    }
    const hit = cache.get(locationId);
    setEnabled(hit ? hit.value : false);
    if (hit && Date.now() - hit.at < TTL_MS) return undefined;
    getQRSharingMode(locationId).then((result) => {
      if (cancelled) return;
      const value = result?.success ? result.exitPassEnabled === true : (hit ? hit.value : false);
      if (result?.success) cache.set(locationId, { value, at: Date.now() });
      setEnabled(value);
    });
    return () => {
      cancelled = true;
    };
  }, [locationId, refreshKey]);

  return enabled;
}

export default useExitPassEnabled;
