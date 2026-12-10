import React from 'react';
import {
  AlertTriangle,
  Eye,
  Search,
  UserCheck,
  CheckCircle2,
  Navigation,
  MapPin,
  CheckCheck,
  CheckCircle,
  XCircle,
  Ban,
  ShieldCheck,
  HelpCircle,
  AlertOctagon,
  ShieldAlert,
  CircleDot,
  Clock,
  Moon,
  WifiOff,
  Circle,
} from 'lucide-react';
import { getStatusMeta } from '../../constants/statuses';

const ICONS = {
  AlertTriangle,
  Eye,
  Search,
  UserCheck,
  CheckCircle2,
  Navigation,
  MapPin,
  CheckCheck,
  CheckCircle,
  XCircle,
  Ban,
  ShieldCheck,
  HelpCircle,
  AlertOctagon,
  ShieldAlert,
  CircleDot,
  Clock,
  Moon,
  WifiOff,
  Circle,
};

const COLOR_STYLES = {
  red: 'bg-red-100 text-red-800 border-red-200 dark:bg-red-900/30 dark:text-red-300 dark:border-red-800/60',
  amber: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800/60',
  green: 'bg-green-100 text-green-800 border-green-200 dark:bg-green-900/30 dark:text-green-300 dark:border-green-800/60',
  blue: 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-900/30 dark:text-blue-300 dark:border-blue-800/60',
  indigo: 'bg-indigo-100 text-indigo-800 border-indigo-200 dark:bg-indigo-900/30 dark:text-indigo-300 dark:border-indigo-800/60',
  purple: 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-900/30 dark:text-purple-300 dark:border-purple-800/60',
  cyan: 'bg-cyan-100 text-cyan-800 border-cyan-200 dark:bg-cyan-900/30 dark:text-cyan-300 dark:border-cyan-800/60',
  teal: 'bg-teal-100 text-teal-800 border-teal-200 dark:bg-teal-900/30 dark:text-teal-300 dark:border-teal-800/60',
  gray: 'bg-gray-100 text-gray-700 border-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700',
};

export function StatusPill({ status, label, pulse = false, size = 'sm', className = '' }) {
  const meta = getStatusMeta(status);
  const Icon = ICONS[meta.icon] || Circle;
  const colorCls = COLOR_STYLES[meta.color] || COLOR_STYLES.gray;
  const sizeCls = size === 'md' ? 'px-3 py-1 text-xs gap-1.5' : 'px-2.5 py-0.5 text-xs gap-1';

  return (
    <span
      className={`inline-flex items-center font-semibold rounded-full border ${colorCls} ${sizeCls} ${className}`}
    >
      {pulse ? (
        <span className="relative flex h-2 w-2">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-current opacity-75" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-current" />
        </span>
      ) : (
        <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      )}
      <span>{label || meta.label}</span>
    </span>
  );
}

export default StatusPill;
