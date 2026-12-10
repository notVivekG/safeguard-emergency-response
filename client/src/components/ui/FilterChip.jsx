import React from 'react';

export function FilterChip({
  label,
  count,
  active = false,
  onClick,
  className = '',
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors focus:outline-none focus:ring-2 focus:ring-primary shrink-0 ${
        active
          ? 'bg-primary text-white border-primary shadow-sm'
          : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50 dark:bg-navy-light dark:text-gray-300 dark:border-white/10 dark:hover:bg-white/5'
      } ${className}`}
    >
      <span>{label}</span>
      {typeof count === 'number' && (
        <span
          className={`px-1.5 py-0.2 rounded-full text-[11px] font-bold ${
            active
              ? 'bg-white/20 text-white'
              : 'bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300'
          }`}
        >
          {count}
        </span>
      )}
    </button>
  );
}

export default FilterChip;
