import { useState, useEffect, useCallback } from 'react';
import api from '../services/api';
import { useSocket } from './useSocket';
import { SOCKET_EVENTS } from '../constants/statuses';

/**
 * Admin presence store: seeds from REST, applies live `presence:update` events,
 * and re-fetches on socket reconnect.
 */
export function usePresence(enabled = true) {
  const { socket, onReconnect } = useSocket();
  const [volunteers, setVolunteers] = useState([]);
  const [presenceByUserId, setPresenceByUserId] = useState({});
  const [loading, setLoading] = useState(true);

  const fetchVolunteers = useCallback(async () => {
    if (!enabled) return;
    try {
      const { data } = await api.get('/admin/volunteers');
      const list = Array.isArray(data) ? data : [];
      setVolunteers(list);

      const map = {};
      for (const v of list) {
        const uid = typeof v.user === 'object' ? v.user?._id : v.user;
        if (uid) {
          map[String(uid)] = {
            presence: v.presence || 'offline',
            effectiveState: v.effectiveState || 'offline',
            lastSeenAt: v.lastSeenAt || null,
          };
        }
      }
      setPresenceByUserId(map);
    } catch (err) {
      console.error('usePresence fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    fetchVolunteers();
  }, [fetchVolunteers]);

  useEffect(() => {
    if (!enabled || !socket) return undefined;

    const handlePresenceUpdate = ({ userId, presence, effectiveState, lastSeenAt }) => {
      if (!userId) return;
      const uid = String(userId);
      setPresenceByUserId((prev) => ({
        ...prev,
        [uid]: { presence, effectiveState, lastSeenAt },
      }));
      setVolunteers((prev) =>
        prev.map((v) => {
          const vUid = typeof v.user === 'object' ? v.user?._id : v.user;
          if (String(vUid) !== uid) return v;
          return { ...v, presence, effectiveState, lastSeenAt };
        })
      );
    };

    socket.on(SOCKET_EVENTS.PRESENCE_UPDATE, handlePresenceUpdate);
    return () => {
      socket.off(SOCKET_EVENTS.PRESENCE_UPDATE, handlePresenceUpdate);
    };
  }, [socket, enabled]);

  useEffect(() => {
    if (!enabled || !onReconnect) return undefined;
    return onReconnect(() => {
      fetchVolunteers();
    });
  }, [enabled, onReconnect, fetchVolunteers]);

  return {
    volunteers,
    presenceByUserId,
    loading,
    refresh: fetchVolunteers,
  };
}

export default usePresence;
