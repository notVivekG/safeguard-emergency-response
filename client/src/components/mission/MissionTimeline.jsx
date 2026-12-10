import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Check, XCircle, Ban, ShieldCheck } from 'lucide-react';

const SENDER_STAGES = [
  { key: 'received', label: 'Received', matchStatuses: ['active', 'acknowledged', 'assigned', 'accepted', 'en_route', 'on_site', 'completed', 'resolved'] },
  { key: 'assigned', label: 'Help assigned', matchStatuses: ['assigned', 'accepted', 'en_route', 'on_site', 'completed', 'resolved'] },
  { key: 'en_route', label: 'On the way', matchStatuses: ['en_route', 'travelling', 'in-progress', 'on_site', 'completed', 'resolved'] },
  { key: 'on_site', label: 'Arrived', matchStatuses: ['on_site', 'reached', 'helping', 'completed', 'resolved'] },
  { key: 'resolved', label: 'Resolved', matchStatuses: ['completed', 'resolved'] },
];

const MISSION_STAGES = [
  { key: 'assigned', label: 'Assigned', matchStatuses: ['assigned', 'accepted', 'en_route', 'travelling', 'in-progress', 'on_site', 'reached', 'helping', 'completed', 'resolved'] },
  { key: 'accepted', label: 'Accepted', matchStatuses: ['accepted', 'en_route', 'travelling', 'in-progress', 'on_site', 'reached', 'helping', 'completed', 'resolved'] },
  { key: 'en_route', label: 'En route', matchStatuses: ['en_route', 'travelling', 'in-progress', 'on_site', 'reached', 'helping', 'completed', 'resolved'] },
  { key: 'on_site', label: 'On site', matchStatuses: ['on_site', 'reached', 'helping', 'completed', 'resolved'] },
  { key: 'completed', label: 'Completed', matchStatuses: ['completed', 'resolved'] },
];

const BRANCH_META = {
  declined: { label: 'Declined', color: 'red', icon: XCircle },
  cancelled: { label: 'Cancelled', color: 'gray', icon: Ban },
  stood_down: { label: 'Stood down', color: 'teal', icon: ShieldCheck },
};

function normalizeStatus(status) {
  if (status === 'travelling' || status === 'in-progress') return 'en_route';
  if (status === 'reached' || status === 'helping') return 'on_site';
  return status;
}

function buildSteps({ steps, statusHistory = [], currentStatus, audience }) {
  if (Array.isArray(steps) && steps.length > 0) {
    return {
      stages: steps,
      branch: null,
    };
  }

  const normCurrent = normalizeStatus(currentStatus || statusHistory[statusHistory.length - 1]?.status || 'assigned');
  const isBranch = Boolean(BRANCH_META[normCurrent]);
  const template = audience === 'sender' ? SENDER_STAGES : MISSION_STAGES;

  // Map history entries by normalized status
  const historyByStatus = {};
  for (const entry of statusHistory) {
    const k = normalizeStatus(entry.status);
    if (!historyByStatus[k]) {
      historyByStatus[k] = entry;
    }
  }

  // Determine highest reached index
  let reachedIdx = -1;
  if (isBranch) {
    // Find last non-branch status in history
    for (let i = statusHistory.length - 1; i >= 0; i -= 1) {
      const s = normalizeStatus(statusHistory[i].status);
      if (!BRANCH_META[s]) {
        reachedIdx = template.reduce((acc, st, idx) => (st.matchStatuses.includes(s) ? idx : acc), -1);
        break;
      }
    }
  } else {
    reachedIdx = template.reduce((acc, st, idx) => (st.matchStatuses.includes(normCurrent) ? idx : acc), 0);
  }

  const stages = template.map((st, idx) => {
    // Pick matching timestamp from history
    const histEntry =
      historyByStatus[st.key] ||
      (st.key === 'received' ? (historyByStatus.active || historyByStatus.acknowledged) : null) ||
      (st.key === 'assigned' ? historyByStatus.assigned : null) ||
      (st.key === 'resolved' ? (historyByStatus.resolved || historyByStatus.completed) : null);

    const completed = isBranch ? idx <= reachedIdx : idx < reachedIdx || (idx === reachedIdx && ['completed', 'resolved'].includes(normCurrent));
    const current = !isBranch && idx === reachedIdx && !['completed', 'resolved'].includes(normCurrent);

    return {
      key: st.key,
      label: st.label,
      completed,
      current,
      at: histEntry?.at || null,
      by: histEntry?.by || null,
      note: histEntry?.note || null,
    };
  });

  let branch = null;
  if (isBranch) {
    const meta = BRANCH_META[normCurrent];
    const histEntry = historyByStatus[normCurrent];
    branch = {
      key: normCurrent,
      label: meta.label,
      color: meta.color,
      icon: meta.icon,
      at: histEntry?.at || null,
      by: histEntry?.by || null,
      note: histEntry?.note || null,
    };
  }

  return { stages, branch };
}

function formatShortTime(dateValue) {
  if (!dateValue) return '';
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function MissionTimeline({
  steps,
  statusHistory = [],
  currentStatus,
  variant = 'vertical',
  audience = 'volunteer',
  className = '',
}) {
  const prefersReducedMotion = useReducedMotion();
  const { stages, branch } = buildSteps({ steps, statusHistory, currentStatus, audience });

  // Compact variant: thin segmented progress bar
  if (variant === 'compact') {
    const branchColor =
      branch?.color === 'red'
        ? 'bg-red-500'
        : branch?.color === 'teal'
          ? 'bg-teal-500'
          : 'bg-gray-400';

    return (
      <div className={`w-full ${className}`} aria-label="Mission progress">
        <div className="flex items-center gap-1">
          {stages.map((stage) => {
            let barClass = 'bg-gray-200 dark:bg-white/10';
            if (stage.completed) barClass = 'bg-green-500';
            else if (stage.current) barClass = 'bg-primary animate-pulse';

            return (
              <div
                key={stage.key}
                title={stage.label}
                className={`h-1.5 flex-1 rounded-full transition-colors ${barClass}`}
              />
            );
          })}
          {branch && (
            <div
              title={branch.label}
              className={`h-1.5 flex-1 rounded-full ${branchColor}`}
            />
          )}
        </div>
      </div>
    );
  }

  // Horizontal variant
  if (variant === 'horizontal') {
    const completedCount = stages.filter((s) => s.completed).length;
    const progressPct = stages.length > 1 ? Math.min(100, (completedCount / (stages.length - 1)) * 100) : 0;

    return (
      <div className={`w-full ${className}`}>
        <div className="relative flex items-start justify-between">
          {/* Background track */}
          <div className="absolute top-3.5 left-4 right-4 h-0.5 bg-gray-200 dark:bg-white/10" />
          {/* Animated progress track */}
          <motion.div
            className="absolute top-3.5 left-4 h-0.5 bg-green-500 origin-left"
            initial={prefersReducedMotion ? false : { width: 0 }}
            animate={{ width: `calc(${progressPct}% - 1rem)` }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.4, ease: 'easeOut' }}
          />

          {stages.map((stage, idx) => (
            <div key={stage.key} className="relative z-10 flex flex-col items-center text-center flex-1 px-1">
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-colors ${
                  stage.completed
                    ? 'bg-green-500 text-white'
                    : stage.current
                      ? 'bg-primary text-white ring-4 ring-primary/20 animate-pulse'
                      : 'bg-gray-200 dark:bg-white/10 text-gray-500 dark:text-gray-400'
                }`}
              >
                {stage.completed ? <Check className="w-3.5 h-3.5" /> : idx + 1}
              </div>
              <span
                className={`mt-1.5 text-[11px] font-semibold leading-tight ${
                  stage.completed || stage.current
                    ? 'text-navy dark:text-white'
                    : 'text-gray-400 dark:text-gray-500'
                }`}
              >
                {stage.label}
              </span>
              {stage.at && (
                <span className="text-[10px] text-gray-400 dark:text-gray-500 mt-0.5">
                  {formatShortTime(stage.at)}
                </span>
              )}
              {audience === 'admin' && stage.by?.name && (
                <span className="text-[10px] text-gray-500 dark:text-gray-400 truncate max-w-[80px]">
                  {stage.by.name}
                </span>
              )}
            </div>
          ))}
        </div>

        {branch && (
          <div
            className={`mt-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold ${
              branch.color === 'red'
                ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                : branch.color === 'teal'
                  ? 'bg-teal-500/15 text-teal-600 dark:text-teal-400'
                  : 'bg-gray-500/15 text-gray-600 dark:text-gray-400'
            }`}
          >
            <branch.icon className="w-3.5 h-3.5" />
            <span>{branch.label}</span>
            {branch.at && <span className="opacity-75">· {formatShortTime(branch.at)}</span>}
            {audience === 'admin' && branch.by?.name && <span className="opacity-75">by {branch.by.name}</span>}
          </div>
        )}
      </div>
    );
  }

  // Vertical variant (default)
  return (
    <div className={`space-y-0 ${className}`}>
      {stages.map((stage, idx) => {
        const isLast = idx === stages.length - 1 && !branch;
        return (
          <div key={stage.key} className="relative flex gap-3 pb-4 last:pb-0">
            {!isLast && (
              <div className="absolute left-3.5 top-7 bottom-0 w-0.5 bg-gray-200 dark:bg-white/10 overflow-hidden">
                {stage.completed && (
                  <motion.div
                    className="w-full bg-green-500 origin-top"
                    initial={prefersReducedMotion ? false : { height: 0 }}
                    animate={{ height: '100%' }}
                    transition={{ duration: prefersReducedMotion ? 0 : 0.35 }}
                  />
                )}
              </div>
            )}

            <div
              className={`relative z-10 w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-xs font-bold ${
                stage.completed
                  ? 'bg-green-500 text-white'
                  : stage.current
                    ? 'bg-primary text-white ring-4 ring-primary/20 animate-pulse'
                    : 'bg-gray-100 dark:bg-white/10 text-gray-400'
              }`}
            >
              {stage.completed ? <Check className="w-3.5 h-3.5" /> : idx + 1}
            </div>

            <div className="flex-1 min-w-0 pt-0.5">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-sm font-semibold ${
                    stage.completed || stage.current
                      ? 'text-navy dark:text-white'
                      : 'text-gray-400 dark:text-gray-500'
                  }`}
                >
                  {stage.label}
                </span>
                {stage.at && (
                  <span className="text-xs text-gray-400 dark:text-gray-500 shrink-0">
                    {formatShortTime(stage.at)}
                  </span>
                )}
              </div>

              {audience === 'admin' && (stage.by?.name || stage.note) && (
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  {stage.by?.name ? `By ${stage.by.name}` : ''}
                  {stage.by?.name && stage.note ? ' · ' : ''}
                  {stage.note || ''}
                </p>
              )}
            </div>
          </div>
        );
      })}

      {branch && (
        <div className="relative flex gap-3 pt-1">
          <div
            className={`relative z-10 w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
              branch.color === 'red'
                ? 'bg-red-500 text-white'
                : branch.color === 'teal'
                  ? 'bg-teal-500 text-white'
                  : 'bg-gray-500 text-white'
            }`}
          >
            <branch.icon className="w-3.5 h-3.5" />
          </div>
          <div className="flex-1 min-w-0 pt-0.5">
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-sm font-bold ${
                  branch.color === 'red'
                    ? 'text-red-600 dark:text-red-400'
                    : branch.color === 'teal'
                      ? 'text-teal-600 dark:text-teal-400'
                      : 'text-gray-500 dark:text-gray-400'
                }`}
              >
                {branch.label}
              </span>
              {branch.at && (
                <span className="text-xs text-gray-400 dark:text-gray-500 shrink-0">
                  {formatShortTime(branch.at)}
                </span>
              )}
            </div>
            {(branch.note || (audience === 'admin' && branch.by?.name)) && (
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                {audience === 'admin' && branch.by?.name ? `By ${branch.by.name}` : ''}
                {audience === 'admin' && branch.by?.name && branch.note ? ' · ' : ''}
                {branch.note || ''}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
