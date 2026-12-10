import { useEffect, useRef } from 'react';
import { SOCKET_EVENTS } from '../constants/statuses';

const HEARTBEAT_INTERVAL_MS = 25_000;
const AWAY_THRESHOLD_MS = 3 * 60 * 1000; // 3 minutes

/**
 * Mounted for logged-in volunteers to maintain live online/away presence.
 */
export function usePresenceHeartbeat(socket, connected, user) {
  const awayTimerRef = useRef(null);
  const isAwayRef = useRef(false);

  useEffect(() => {
    if (!socket || !connected || user?.role !== 'volunteer') {
      return undefined;
    }

    // Re-announce immediately on connect/reconnect
    socket.emit(SOCKET_EVENTS.PRESENCE_PING);
    if (document.visibilityState === 'visible') {
      isAwayRef.current = false;
      socket.emit(SOCKET_EVENTS.PRESENCE_VISIBILITY, { hidden: false });
    }

    const pingTimer = setInterval(() => {
      if (socket.connected) {
        socket.emit(SOCKET_EVENTS.PRESENCE_PING);
      }
    }, HEARTBEAT_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (awayTimerRef.current) clearTimeout(awayTimerRef.current);
        awayTimerRef.current = setTimeout(() => {
          isAwayRef.current = true;
          if (socket.connected) {
            socket.emit(SOCKET_EVENTS.PRESENCE_VISIBILITY, { hidden: true });
          }
        }, AWAY_THRESHOLD_MS);
      } else {
        if (awayTimerRef.current) {
          clearTimeout(awayTimerRef.current);
          awayTimerRef.current = null;
        }
        if (isAwayRef.current) {
          isAwayRef.current = false;
          if (socket.connected) {
            socket.emit(SOCKET_EVENTS.PRESENCE_VISIBILITY, { hidden: false });
          }
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(pingTimer);
      if (awayTimerRef.current) {
        clearTimeout(awayTimerRef.current);
        awayTimerRef.current = null;
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [socket, connected, user?._id, user?.role]);
}

export default usePresenceHeartbeat;
