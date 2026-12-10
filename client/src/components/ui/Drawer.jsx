import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';
import { IconButton } from './IconButton';

const WIDTH_CLASSES = {
  md: 'max-w-md',
  lg: 'max-w-xl',
  xl: 'max-w-2xl',
};

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  headerExtra = null,
  footer = null,
  width = 'lg',
  children,
}) {
  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const widthCls = WIDTH_CLASSES[width] || WIDTH_CLASSES.lg;

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-labelledby={title ? 'ui-drawer-title' : undefined}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
          />

          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 280 }}
            className={`relative z-10 w-full ${widthCls} h-full bg-white dark:bg-navy-light border-l border-gray-200 dark:border-white/10 shadow-2xl flex flex-col`}
          >
            <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-gray-100 dark:border-white/10">
              <div className="min-w-0 flex-1">
                {title && (
                  <h2
                    id="ui-drawer-title"
                    className="text-lg font-bold text-navy dark:text-white truncate"
                  >
                    {title}
                  </h2>
                )}
                {subtitle && (
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 truncate">
                    {subtitle}
                  </p>
                )}
                {headerExtra && <div className="mt-2">{headerExtra}</div>}
              </div>
              {onClose && (
                <IconButton icon={X} label="Close drawer" onClick={onClose} />
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-5">{children}</div>

            {footer && (
              <div className="px-5 py-4 border-t border-gray-100 dark:border-white/10 bg-gray-50/70 dark:bg-navy/60 flex items-center justify-end gap-3">
                {footer}
              </div>
            )}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}

export default Drawer;
