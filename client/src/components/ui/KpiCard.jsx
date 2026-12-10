import React from 'react';

const ACCENT_CLASSES = {
  red: 'text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20',
  amber: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20',
  green: 'text-green-600 dark:text-green-400 bg-green-50 dark:bg-green-900/20',
  blue: 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20',
  purple: 'text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-900/20',
  slate: 'text-navy dark:text-gray-200 bg-gray-100 dark:bg-white/5',
};

export function KpiCard({
  label,
  value,
  subtext,
  icon: Icon,
  accent = 'slate',
  onClick,
  active = false,
  className = '',
}) {
  const accentCls = ACCENT_CLASSES[accent] || ACCENT_CLASSES.slate;
  const Tag = onClick ? 'button' : 'div';

  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`text-left w-full rounded-2xl p-4 bg-white dark:bg-navy-light border transition-all shadow-sm ${
        active
          ? 'border-primary ring-2 ring-primary/20'
          : 'border-gray-200 dark:border-white/5 hover:border-gray-300 dark:hover:border-white/10'
      } ${onClick ? 'cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary' : ''} ${className}`}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
          {label}
        </span>
        {Icon && (
          <span className={`p-2 rounded-xl ${accentCls}`}>
            <Icon className="w-4 h-4" aria-hidden="true" />
          </span>
        )}
      </div>
      <div className="mt-2 flex items-baseline gap-2">
        <span className="text-2xl font-bold text-navy dark:text-white">
          {value ?? '—'}
        </span>
        {subtext && (
          <span className="text-xs text-gray-500 dark:text-gray-400">{subtext}</span>
        )}
      </div>
    </Tag>
  );
}

export default KpiCard;
