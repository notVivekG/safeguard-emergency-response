import React, { useEffect, useState } from 'react';

function formatRelative(date) {
  if (!date) return 'never';
  const ts = new Date(date).getTime();
  if (Number.isNaN(ts)) return 'unknown';
  const diffSec = Math.round((Date.now() - ts) / 1000);
  if (diffSec < 10) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString();
}

export function RelativeTime({ date, prefix = '', className = '' }) {
  const [, setTick] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  if (!date) return <span className={className}>—</span>;
  const exact = new Date(date).toLocaleString();

  return (
    <time
      dateTime={new Date(date).toISOString()}
      title={exact}
      className={className}
    >
      {prefix ? `${prefix} ` : ''}
      {formatRelative(date)}
    </time>
  );
}

export default RelativeTime;
