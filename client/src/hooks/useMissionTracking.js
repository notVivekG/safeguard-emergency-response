import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useSocket } from './useSocket';
import { MISSION_STATUS, SOCKET_EVENTS } from '../constants/statuses';

const CONSENT_KEY = 'safeguard_location_consent';
const MIN_EMIT_INTERVAL_MS = 4000;
const HEARTBEAT_INTERVAL_MS = 30000;
const MIN_DISTANCE_METERS = 10;

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function useMissionTracking(missions = []) {
  const { socket, connected } = useSocket();

  const activeTrackingMissions = useMemo(
    () =>
      (missions || []).filter((m) =>
        [MISSION_STATUS.EN_ROUTE, MISSION_STATUS.ON_SITE].includes(m.status)
      ),
    [missions]
  );

  const hasActiveMission = activeTrackingMissions.length > 0;

  const [hasConsent, setHasConsent] = useState(() => {
    try {
      return localStorage.getItem(CONSENT_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [consentDeclined, setConsentDeclined] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [error, setError] = useState('');
  const [lastSentAt, setLastSentAt] = useState(null);
  const [wakeLockActive, setWakeLockActive] = useState(false);

  const watchIdRef = useRef(null);
  const wakeLockRef = useRef(null);
  const lastSentRef = useRef({ lat: null, lng: null, ts: 0 });
  const activeMissionsRef = useRef(activeTrackingMissions);
  activeMissionsRef.current = activeTrackingMissions;

  const consentNeeded = hasActiveMission && !hasConsent && !consentDeclined;
  const shouldTrack = hasActiveMission && hasConsent && !isPaused;

  const grantConsent = useCallback(() => {
    try {
      localStorage.setItem(CONSENT_KEY, 'true');
    } catch {
      // ignore storage errors
    }
    setHasConsent(true);
    setConsentDeclined(false);
    setIsPaused(false);
    setError('');
  }, []);

  const declineConsent = useCallback(() => {
    setConsentDeclined(true);
    setIsPaused(true);
  }, []);

  const pauseTracking = useCallback(() => {
    setIsPaused(true);
  }, []);

  const resumeTracking = useCallback(() => {
    setIsPaused(false);
    setConsentDeclined(false);
    setError('');
  }, []);

  // Reset decline flag when all active missions end
  useEffect(() => {
    if (!hasActiveMission) {
      setConsentDeclined(false);
      setIsPaused(false);
      setError('');
    }
  }, [hasActiveMission]);

  // Screen Wake Lock
  useEffect(() => {
    let cancelled = false;

    async function acquireWakeLock() {
      if (!shouldTrack || !('wakeLock' in navigator)) return;
      try {
        const lock = await navigator.wakeLock.request('screen');
        if (cancelled) {
          lock.release().catch(() => {});
          return;
        }
        wakeLockRef.current = lock;
        setWakeLockActive(true);
        lock.addEventListener('release', () => {
          setWakeLockActive(false);
        });
      } catch {
        setWakeLockActive(false);
      }
    }

    function releaseWakeLock() {
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      setWakeLockActive(false);
    }

    if (shouldTrack) {
      acquireWakeLock();
    } else {
      releaseWakeLock();
    }

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && shouldTrack && !wakeLockRef.current) {
        acquireWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      releaseWakeLock();
    };
  }, [shouldTrack]);

  // Geolocation watchPosition
  useEffect(() => {
    if (!shouldTrack) {
      if (watchIdRef.current !== null && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      return undefined;
    }

    if (!('geolocation' in navigator)) {
      setError('Geolocation is not supported by your browser.');
      return undefined;
    }

    const emitPosition = (pos) => {
      if (!socket || !connected) return;
      const { latitude: lat, longitude: lng, accuracy, heading, speed } = pos.coords;
      const now = Date.now();
      const prev = lastSentRef.current;

      const elapsed = now - prev.ts;
      const moved =
        prev.lat != null && prev.lng != null
          ? haversineMeters(prev.lat, prev.lng, lat, lng)
          : Infinity;

      const shouldEmit =
        (elapsed >= MIN_EMIT_INTERVAL_MS && moved > MIN_DISTANCE_METERS) ||
        elapsed >= HEARTBEAT_INTERVAL_MS;

      if (!shouldEmit) return;

      lastSentRef.current = { lat, lng, ts: now };
      setLastSentAt(new Date(now));
      setError('');

      for (const m of activeMissionsRef.current) {
        socket.emit(SOCKET_EVENTS.VOLUNTEER_LOCATION, {
          missionId: m._id,
          lat,
          lng,
          accuracy: accuracy ?? undefined,
          heading: heading ?? undefined,
          speed: speed ?? undefined,
        });
      }
    };

    const handleError = (err) => {
      if (err.code === 1) {
        setError('Location permission denied. Please enable GPS access in your browser settings.');
      } else if (err.code === 2) {
        setError('Location unavailable. Check your device GPS signal.');
      } else if (err.code === 3) {
        setError('Location request timed out. Retrying...');
      } else {
        setError('Unable to read your location.');
      }
    };

    watchIdRef.current = navigator.geolocation.watchPosition(emitPosition, handleError, {
      enableHighAccuracy: true,
      maximumAge: 5000,
      timeout: 15000,
    });

    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [shouldTrack, socket, connected]);

  return {
    activeTrackingMissions,
    isTracking: shouldTrack && !error,
    isPaused,
    pauseTracking,
    resumeTracking,
    consentNeeded,
    grantConsent,
    declineConsent,
    error,
    lastSentAt,
    wakeLockActive,
  };
}
