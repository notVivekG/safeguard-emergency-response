import React from 'react';

function getInitials(name) {
  if (!name) return '?';
  const parts = String(name).trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function VolunteerAvatarStack({ volunteers = [], max = 3, size = 'sm' }) {
  if (!volunteers || volunteers.length === 0) {
    return <span className="text-xs text-gray-400 dark:text-gray-500">Unassigned</span>;
  }

  const visible = volunteers.slice(0, max);
  const overflow = volunteers.length - visible.length;
  const sizeCls = size === 'md' ? 'w-8 h-8 text-xs' : 'w-7 h-7 text-[11px]';

  return (
    <div className="flex items-center -space-x-2">
      {visible.map((v, idx) => {
        const name = v?.name || v?.user?.name || 'Volunteer';
        const state = v?.effectiveState || v?.presence || 'online';
        const isOffline = state === 'offline';
        const statusText = v?.missionStatus ? ` · ${v.missionStatus}` : '';
        const tooltip = `${name} (${state}${statusText})`;

        return (
          <div
            key={v?._id || v?.id || idx}
            title={tooltip}
            className={`${sizeCls} rounded-full flex items-center justify-center font-bold border-2 transition-transform hover:scale-110 hover:z-10 ${
              isOffline
                ? 'bg-gray-200 text-gray-500 border-gray-400 dark:bg-gray-800 dark:text-gray-400 dark:border-gray-600'
                : 'bg-navy text-white border-white dark:bg-primary/90 dark:border-navy-light'
            }`}
          >
            {getInitials(name)}
          </div>
        );
      })}
      {overflow > 0 && (
        <div
          className={`${sizeCls} rounded-full flex items-center justify-center font-bold bg-gray-100 text-gray-700 border-2 border-white dark:bg-gray-700 dark:text-gray-200 dark:border-navy-light`}
          title={`${overflow} more volunteer(s)`}
        >
          +{overflow}
        </div>
      )}
    </div>
  );
}

export default VolunteerAvatarStack;
