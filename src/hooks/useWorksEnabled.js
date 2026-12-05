// src/hooks/useWorksEnabled.js
// ISSY - ¿La residencial tiene "Obras"? (GET /qr/sharing-mode → works_enabled)
// Mismo molde que useExitPassEnabled: sin respuesta o sin el campo = false; caché de 30 s por
// residencial; `refreshKey` la vuelve a pedir si ya pasó ese tiempo.

import { useEffect, useState } from 'react';
import { getQRSharingMode } from '../services/api';

const TTL_MS = 30 * 1000;
const cache = new Map(); // locationId -> { value, at }

export function useWorksEnabled(locationId, refreshKey) {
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
      const value = result?.success ? result.worksEnabled === true : (hit ? hit.value : false);
      if (result?.success) cache.set(locationId, { value, at: Date.now() });
      setEnabled(value);
    });
    return () => {
      cancelled = true;
    };
  }, [locationId, refreshKey]);

  return enabled;
}

export default useWorksEnabled;
