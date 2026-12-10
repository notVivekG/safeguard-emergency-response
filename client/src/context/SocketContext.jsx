import React, { createContext, useContext, useEffect, useState, useRef, useCallback } from 'react';
import { socket } from '../services/socket';
import { AuthContext } from './AuthContext';
import { SOCKET_EVENTS } from '../constants/statuses';
import { usePresenceHeartbeat } from '../hooks/usePresenceHeartbeat';

export const SocketContext = createContext();

export const SocketProvider = ({ children }) => {
  const { user, setUser, token } = useContext(AuthContext);
  const [connected, setConnected] = useState(false);
  const reconnectCallbacksRef = useRef(new Set());
  const hasConnectedOnceRef = useRef(false);
  const prevTokenRef = useRef(token);

  const onReconnect = useCallback((cb) => {
    if (typeof cb !== 'function') return () => {};
    reconnectCallbacksRef.current.add(cb);
    return () => {
      reconnectCallbacksRef.current.delete(cb);
    };
  }, []);

  useEffect(() => {
    const handleConnect = () => {
      setConnected(true);
      if (hasConnectedOnceRef.current) {
        for (const cb of reconnectCallbacksRef.current) {
          try {
            cb();
          } catch (err) {
            console.error('onReconnect callback error:', err);
          }
        }
      } else {
        hasConnectedOnceRef.current = true;
      }
    };

    const handleDisconnect = () => setConnected(false);

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.connect();

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.disconnect();
    };
  }, []);

  // Re-authenticate socket when JWT token changes (login/logout)
  useEffect(() => {
    if (prevTokenRef.current === token) return;
    const hadToken = Boolean(prevTokenRef.current);
    prevTokenRef.current = token;

    if (hadToken && !token && socket.connected) {
      socket.emit(SOCKET_EVENTS.PRESENCE_OFFLINE);
    }

    if (socket.connected) {
      socket.disconnect();
    }
    socket.connect();
  }, [token]);

  // Mount volunteer presence heartbeat
  usePresenceHeartbeat(socket, connected, user);

  useEffect(() => {
    if (connected && user?._id) {
      socket.emit('join:user', user._id);
    }
    if (connected && user?.role === 'admin') {
      socket.emit('join:admin');
    }
  }, [connected, user]);

  // Real-time role update — if this user's role changed, update auth state
  useEffect(() => {
    const handleRoleUpdate = ({ userId, role, newRole }) => {
      const nextRole = role || newRole;
      if (nextRole && (user?._id === userId || user?._id === String(userId))) {
        setUser((prev) => ({ ...prev, role: nextRole }));
      }
    };
    socket.on('user:roleUpdated', handleRoleUpdate);
    return () => socket.off('user:roleUpdated', handleRoleUpdate);
  }, [user, setUser]);

  return (
    <SocketContext.Provider value={{ socket, connected, onReconnect }}>
      {children}
    </SocketContext.Provider>
  );
};
