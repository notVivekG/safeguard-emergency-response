import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';

export function BulkActionBar({ count, actions = [], onClear }) {
  return (
    <AnimatePresence>
      {count > 0 && (
        <motion.div
          role="region"
          aria-live="polite"
          aria-label="Bulk actions"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 20 }}
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 rounded-2xl bg-navy dark:bg-navy-light text-white border border-white/15 shadow-2xl flex flex-wrap items-center gap-2 text-xs max-w-[95vw]"
        >
          <span className="font-bold px-2">{count} selected</span>
          {actions.map((act, idx) => {
            const Icon = act.icon;
            const variantCls =
              act.variant === 'danger'
                ? 'bg-red-600 hover:bg-red-700 text-white'
                : act.variant === 'success'
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : act.variant === 'warning'
                    ? 'bg-amber-500 hover:bg-amber-600 text-white'
                    : 'bg-white/10 hover:bg-white/20 text-white';

            return (
              <button
                key={act.key || act.label || idx}
                type="button"
                disabled={act.disabled}
                onClick={act.onClick}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold transition-colors disabled:opacity-50 ${variantCls}`}
              >
                {Icon && <Icon className="w-3.5 h-3.5" aria-hidden="true" />}
                <span>{act.label}</span>
              </button>
            );
          })}
          {onClear && (
            <button
              type="button"
              onClick={onClear}
              className="px-2.5 py-1.5 rounded-xl text-gray-300 hover:text-white"
            >
              Clear
            </button>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default BulkActionBar;
