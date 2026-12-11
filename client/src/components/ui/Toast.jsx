import React, { useEffect, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, CheckCircle2, AlertTriangle, Info, XCircle } from 'lucide-react';

const TOAST_STYLES = {
  info: 'bg-blue-600 text-white',
  success: 'bg-green-600 text-white',
  warning: 'bg-amber-500 text-white',
  error: 'bg-red-600 text-white',
};

const TOAST_ICONS = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: XCircle,
};

export function Toast({ message, type = 'info', onClose, duration = 4000, actionLabel, onAction }) {
  useEffect(() => {
    if (!message) return undefined;
    const timer = setTimeout(() => {
      onClose?.();
    }, duration);
    return () => clearTimeout(timer);
  }, [message, onClose, duration]);

  const Icon = TOAST_ICONS[type] || Info;
  const styleCls = TOAST_STYLES[type] || TOAST_STYLES.info;

  return (
    <AnimatePresence>
      {message && (
        <motion.div
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: 24, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 16, scale: 0.95 }}
          className={`fixed bottom-4 right-4 z-[60] flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-xl text-sm font-medium ${styleCls}`}
        >
          <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{message}</span>
          {actionLabel && onAction && (
            <button
              type="button"
              onClick={() => {
                onAction();
                onClose?.();
              }}
              className="ml-1 px-2.5 py-1 rounded-lg bg-white/20 hover:bg-white/30 text-xs font-bold underline underline-offset-2 focus:outline-none focus:ring-2 focus:ring-white"
            >
              {actionLabel}
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Dismiss notification"
              className="ml-1 p-1 rounded-lg hover:bg-white/20 focus:outline-none focus:ring-2 focus:ring-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function useToast() {
  const [toast, setToast] = useState({ message: '', type: 'info', duration: 4000, actionLabel: '', onAction: null });

  const showToast = useCallback((message, type = 'info', options = {}) => {
    setToast({
      message,
      type,
      duration: options.duration || 4000,
      actionLabel: options.actionLabel || '',
      onAction: options.onAction || null,
    });
  }, []);

  const hideToast = useCallback(() => {
    setToast({ message: '', type: 'info', duration: 4000, actionLabel: '', onAction: null });
  }, []);

  return { toast, showToast, hideToast };
}

export default Toast;
