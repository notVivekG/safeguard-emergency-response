import React from 'react';
import { RelativeTime } from './RelativeTime';

const DOT_STYLES = {
  online: 'bg-green-500 ring-green-500/30',
  available: 'bg-green-500 ring-green-500/30',
  on_mission: 'bg-blue-500 ring-blue-500/30',
  busy: 'bg-amber-500 ring-amber-500/30',
  away: 'bg-amber-500 ring-amber-500/30',
  offline: 'bg-gray-400 dark:bg-gray-500 ring-gray-400/20',
};

const LABELS = {
  online: 'Online',
  available: 'Available',
  on_mission: 'On mission',
  busy: 'Busy',
  away: 'Away',
  offline: 'Offline',
};

export function PresenceDot({
  state = 'offline',
  lastSeenAt = null,
  showLabel = false,
  size = 'sm',
  className = '',
}) {
  const key = typeof state === 'string' ? state.toLowerCase() : 'offline';
  const dotCls = DOT_STYLES[key] || DOT_STYLES.offline;
  const label = LABELS[key] || 'Offline';
  const sizeCls = size === 'md' ? 'w-3 h-3' : 'w-2.5 h-2.5';

  const tooltip =
    key === 'offline' && lastSeenAt
      ? `${label} · last seen ${new Date(lastSeenAt).toLocaleString()}`
      : label;

  return (
    <span
      className={`inline-flex items-center gap-1.5 ${className}`}
      title={tooltip}
    >
      <span
        className={`inline-block rounded-full ring-2 shrink-0 ${sizeCls} ${dotCls}`}
        aria-label={label}
      />
      {showLabel && (
        <span className="text-xs font-medium text-gray-700 dark:text-gray-300">
          {label}
          {key === 'offline' && lastSeenAt && (
            <span className="text-gray-400 dark:text-gray-500 font-normal">
              {' '}· last seen <RelativeTime date={lastSeenAt} />
            </span>
          )}
        </span>
      )}
    </span>
  );
}

export default PresenceDot;
