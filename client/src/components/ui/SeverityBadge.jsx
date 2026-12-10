import React from 'react';

const SEVERITY_STYLES = {
  critical: 'bg-red-600 text-white border-red-700 dark:bg-red-600/90 dark:text-white',
  high: 'bg-red-100 text-red-800 border-red-200 dark:bg-red-900/40 dark:text-red-300 dark:border-red-800/60',
  medium: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/40 dark:text-amber-300 dark:border-amber-800/60',
  low: 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-900/40 dark:text-blue-300 dark:border-blue-800/60',
};

export function SeverityBadge({ severity, className = '' }) {
  const key = typeof severity === 'string' ? severity.toLowerCase() : 'low';
  const style = SEVERITY_STYLES[key] || SEVERITY_STYLES.low;

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wide border ${style} ${className}`}
    >
      {severity || 'low'}
    </span>
  );
}

export default SeverityBadge;
