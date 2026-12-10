import { useContext, useEffect } from 'react';
import { SocketContext } from '../context/SocketContext';

export const useSocket = () => {
  return useContext(SocketContext) || { socket: null, connected: false, onReconnect: () => () => {} };
};

const useSocketEvent = (eventName, callback) => {
  const { socket } = useSocket();

  useEffect(() => {
    if (!socket) return;
    socket.on(eventName, callback);
    return () => {
      socket.off(eventName, callback);
    };
  }, [socket, eventName, callback]);
};

export default useSocketEvent;
