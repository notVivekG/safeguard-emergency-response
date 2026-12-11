import React, { useState, useEffect, useContext, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  AlertTriangle,
  Clock,
  Truck,
  ShieldCheck,
  CheckCircle2,
  Volume2,
  VolumeX,
  Copy,
  Check,
  MoreVertical,
  Table as TableIcon,
  Columns,
  Map as MapIcon,
  Trash2,
  UserPlus,
  Download,
} from 'lucide-react';
import api from '../../services/api';
import { SocketContext } from '../../context/SocketContext';
import { usePresence } from '../../hooks/usePresence';
import { audioService } from '../../services/audioService';
import { SOS_STATUS, SAFETY_STATUS, SOCKET_EVENTS } from '../../constants/statuses';
import MissionTimeline from '../mission/MissionTimeline';
import LiveMissionMap from '../map/LiveMissionMap';
import AssignVolunteersModal from './AssignVolunteersModal';
import CaseDetailDrawer from './CaseDetailDrawer';
import {
  KpiCard,
  FilterChip,
  SearchInput,
  StatusPill,
  VolunteerAvatarStack,
  RelativeTime,
  EmptyState,
  ConfirmDialog,
  Skeleton,
  Toast,
  useToast,
} from '../ui';

const SOS_COLUMNS = [
  { key: 'active', label: 'Active' },
  { key: 'acknowledged', label: 'Acknowledged' },
  { key: 'assigned', label: 'Assigned' },
  { key: 'en_route', label: 'En Route' },
  { key: 'on_site', label: 'On Site' },
  { key: 'resolved', label: 'Resolved' },
];

const ALLOWED_BOARD_MOVES = {
  active: ['acknowledged', 'resolved'],
  acknowledged: ['resolved'],
  assigned: ['resolved'],
  en_route: ['resolved'],
  on_site: ['resolved'],
  resolved: [],
};

function isSameDay(dateStr) {
  if (!dateStr) return false;
  const d = new Date(dateStr);
  const now = new Date();
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

export default function SOSAlertsTab() {
  const { socket, connected, onReconnect } = useContext(SocketContext);
  const { presenceByUserId } = usePresence(true);
  const { toast, showToast, hideToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState(() => searchParams.get('sosView') || 'table');
  const [search, setSearch] = useState(() => searchParams.get('sosQ') || '');
  const [statusFilters, setStatusFilters] = useState(() => {
    const raw = searchParams.get('sosStatus');
    return raw ? raw.split(',').filter(Boolean) : [];
  });
  const [dateRange, setDateRange] = useState(() => searchParams.get('sosDate') || 'all');
  const [unassignedOnly, setUnassignedOnly] = useState(() => searchParams.get('sosUnassigned') === '1');
  const [safeOnly, setSafeOnly] = useState(() => searchParams.get('sosSafe') === '1');
  const [sortBy, setSortBy] = useState(() => searchParams.get('sosSort') || 'newest');

  const [muted, setMuted] = useState(() => {
    try {
      return localStorage.getItem('safeguard_admin_muted') === 'true';
    } catch {
      return false;
    }
  });

  const [selectedIds, setSelectedIds] = useState([]);
  const [highlightedIds, setHighlightedIds] = useState({});
  const [copiedId, setCopiedId] = useState(null);
  const [openMenuId, setOpenMenuId] = useState(null);

  // Modals & Drawers
  const [drawerAlertId, setDrawerAlertId] = useState(null);
  const [assignAlert, setAssignAlert] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [mapSelectedId, setMapSelectedId] = useState(null);

  const flashHighlight = useCallback((id) => {
    const key = String(id);
    setHighlightedIds((prev) => ({ ...prev, [key]: true }));
    setTimeout(() => {
      setHighlightedIds((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }, 1500);
  }, []);

  const fetchAlerts = useCallback(async () => {
    try {
      const res = await api.get('/sos');
      setAlerts(res.data || []);
    } catch {
      showToast('Failed to load SOS alerts', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    fetchAlerts();
  }, [fetchAlerts]);

  useEffect(() => {
    if (!onReconnect) return undefined;
    return onReconnect(() => fetchAlerts());
  }, [onReconnect, fetchAlerts]);

  // Persist filters in URL query params
  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    if (view !== 'table') next.set('sosView', view); else next.delete('sosView');
    if (search) next.set('sosQ', search); else next.delete('sosQ');
    if (statusFilters.length) next.set('sosStatus', statusFilters.join(',')); else next.delete('sosStatus');
    if (dateRange !== 'all') next.set('sosDate', dateRange); else next.delete('sosDate');
    if (unassignedOnly) next.set('sosUnassigned', '1'); else next.delete('sosUnassigned');
    if (safeOnly) next.set('sosSafe', '1'); else next.delete('sosSafe');
    if (sortBy !== 'newest') next.set('sosSort', sortBy); else next.delete('sosSort');
    setSearchParams(next, { replace: true });
  }, [view, search, statusFilters, dateRange, unassignedOnly, safeOnly, sortBy]);

  // Browser tab title badge for active SOS count
  useEffect(() => {
    const activeCount = alerts.filter((a) => !['resolved', 'cancelled'].includes(a.status)).length;
    document.title = activeCount > 0 ? `(${activeCount}) SafeGuard Admin` : 'Admin Panel — SafeGuard';
  }, [alerts]);

  // Real-time socket listeners
  useEffect(() => {
    if (!socket) return undefined;

    const handleSosAlert = (payload) => {
      if (!payload?._id) return;
      setAlerts((prev) => {
        if (prev.some((a) => String(a._id) === String(payload._id))) return prev;
        return [{ ...payload, status: payload.status || 'active', createdAt: payload.createdAt || payload.timestamp || new Date().toISOString() }, ...prev];
      });
      flashHighlight(payload._id);
      if (!muted) {
        audioService.playAlertSound?.();
      }
      showToast(`New SOS from ${payload.userName || 'Citizen'}`, 'error');
    };

    const handleSosStatus = (data) => {
      if (!data?.sosId) return;
      setAlerts((prev) =>
        prev.map((a) =>
          String(a._id) === String(data.sosId)
            ? { ...a, status: data.status, resolvedReason: data.resolvedReason || a.resolvedReason }
            : a
        )
      );
      flashHighlight(data.sosId);
    };

    const handleSosSafety = (data) => {
      if (!data?.sosId) return;
      setAlerts((prev) =>
        prev.map((a) =>
          String(a._id) === String(data.sosId)
            ? { ...a, safetyStatus: data.safetyStatus, safetyNote: data.note, safetyUpdatedAt: data.at }
            : a
        )
      );
      flashHighlight(data.sosId);
    };

    const handleSosUpdated = (updated) => {
      if (!updated?._id) return;
      setAlerts((prev) => prev.map((a) => (String(a._id) === String(updated._id) ? updated : a)));
      flashHighlight(updated._id);
    };

    const handleSosDeleted = ({ sosId }) => {
      setAlerts((prev) => prev.filter((a) => String(a._id) !== String(sosId)));
      setSelectedIds((prev) => prev.filter((id) => String(id) !== String(sosId)));
    };

    socket.on(SOCKET_EVENTS.SOS_ALERT, handleSosAlert);
    socket.on(SOCKET_EVENTS.SOS_STATUS, handleSosStatus);
    socket.on(SOCKET_EVENTS.SOS_SAFETY, handleSosSafety);
    socket.on('sos:updated', handleSosUpdated);
    socket.on('sos:deleted', handleSosDeleted);

    return () => {
      socket.off(SOCKET_EVENTS.SOS_ALERT, handleSosAlert);
      socket.off(SOCKET_EVENTS.SOS_STATUS, handleSosStatus);
      socket.off(SOCKET_EVENTS.SOS_SAFETY, handleSosSafety);
      socket.off('sos:updated', handleSosUpdated);
      socket.off('sos:deleted', handleSosDeleted);
    };
  }, [socket, muted, flashHighlight, showToast]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    try {
      localStorage.setItem('safeguard_admin_muted', String(next));
    } catch {
      // ignore
    }
  };

  // KPI metrics
  const kpis = useMemo(() => {
    const active = alerts.filter((a) => !['resolved', 'cancelled'].includes(a.status)).length;
    const awaiting = alerts.filter((a) => a.status === 'active').length;
    const enRoute = alerts.filter((a) => a.status === 'en_route').length;
    const safeFlagged = alerts.filter((a) => a.safetyStatus === SAFETY_STATUS.SAFE_NO_HELP && a.status !== 'resolved').length;
    const resolvedToday = alerts.filter((a) => a.status === 'resolved' && isSameDay(a.clearedAt || a.updatedAt)).length;

    const ackTimes = alerts
      .filter((a) => a.acknowledgedAt && a.createdAt)
      .map((a) => (new Date(a.acknowledgedAt).getTime() - new Date(a.createdAt).getTime()) / 60000)
      .filter((m) => m >= 0 && m < 1440);
    const avgMin = ackTimes.length ? `${Math.max(1, Math.round(ackTimes.reduce((s, v) => s + v, 0) / ackTimes.length))}m` : '—';

    return { active, awaiting, enRoute, safeFlagged, resolvedToday, avgMin };
  }, [alerts]);

  const statusCounts = useMemo(() => {
    const counts = {};
    for (const col of SOS_COLUMNS) counts[col.key] = 0;
    for (const a of alerts) {
      if (counts[a.status] !== undefined) counts[a.status] += 1;
    }
    return counts;
  }, [alerts]);

  const filteredAlerts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const now = Date.now();
    const cutoff =
      dateRange === 'today'
        ? now - 86400000
        : dateRange === '7d'
          ? now - 7 * 86400000
          : dateRange === '30d'
            ? now - 30 * 86400000
            : 0;

    return alerts
      .filter((a) => {
        if (q && !a.userName?.toLowerCase().includes(q) && !a.address?.toLowerCase().includes(q)) {
          return false;
        }
        if (statusFilters.length > 0 && !statusFilters.includes(a.status)) {
          return false;
        }
        if (cutoff && new Date(a.createdAt).getTime() < cutoff) {
          return false;
        }
        if (unassignedOnly && (a.assignedVolunteers?.length > 0 || a.acceptedBy?.length > 0)) {
          return false;
        }
        if (safeOnly && a.safetyStatus !== SAFETY_STATUS.SAFE_NO_HELP) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'longest_waiting') {
          return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        }
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [alerts, search, statusFilters, dateRange, unassignedOnly, safeOnly, sortBy]);

  // Actions with optimistic UI + rollback
  const handleAcknowledge = async (id) => {
    const prevAlerts = alerts;
    setAlerts((prev) => prev.map((a) => (String(a._id) === String(id) ? { ...a, status: 'acknowledged' } : a)));
    try {
      await api.post(`/sos/${id}/acknowledge`);
      showToast('SOS acknowledged', 'success');
    } catch (err) {
      setAlerts(prevAlerts);
      showToast(err.response?.data?.message || 'Failed to acknowledge', 'error');
    }
  };

  const handleResolve = async (id) => {
    const prevAlerts = alerts;
    setAlerts((prev) => prev.map((a) => (String(a._id) === String(id) ? { ...a, status: 'resolved' } : a)));
    try {
      await api.patch(`/sos/${id}/resolve`);
      showToast('SOS marked resolved', 'success');
    } catch (err) {
      setAlerts(prevAlerts);
      showToast(err.response?.data?.message || 'Failed to resolve SOS', 'error');
    }
  };

  const handleStandDown = async (id) => {
    try {
      await api.post(`/sos/${id}/stand-down`);
      setAlerts((prev) =>
        prev.map((a) => (String(a._id) === String(id) ? { ...a, status: 'resolved', resolvedReason: 'sender_safe' } : a))
      );
      showToast('Volunteers stood down and SOS resolved', 'success');
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to stand down', 'error');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/sos/${deleteTarget._id}`);
      setAlerts((prev) => prev.filter((a) => String(a._id) !== String(deleteTarget._id)));
      setDeleteTarget(null);
      showToast('SOS alert deleted', 'success');
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to delete SOS', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleBoardMove = async (alert, targetStatus) => {
    const allowed = ALLOWED_BOARD_MOVES[alert.status] || [];
    if (!allowed.includes(targetStatus)) {
      showToast(`Cannot move SOS from ${alert.status} to ${targetStatus} directly`, 'error');
      return;
    }
    if (targetStatus === 'acknowledged') await handleAcknowledge(alert._id);
    else if (targetStatus === 'resolved') await handleResolve(alert._id);
  };

  const handleBulkResolve = async () => {
    for (const id of selectedIds) {
      await handleResolve(id);
    }
    setSelectedIds([]);
  };

  const handleBulkAcknowledge = async () => {
    for (const id of selectedIds) {
      const item = alerts.find((a) => String(a._id) === String(id));
      if (item?.status === 'active') await handleAcknowledge(id);
    }
    setSelectedIds([]);
  };

  const handleExportSelected = () => {
    const rows = alerts.filter((a) => selectedIds.includes(a._id));
    const csv = [
      ['ID', 'Name', 'Status', 'Safety', 'Address', 'CreatedAt'].join(','),
      ...rows.map((r) =>
        [r._id, `"${r.userName || ''}"`, r.status, r.safetyStatus || '', `"${(r.address || '').replace(/"/g, '""')}"`, r.createdAt].join(',')
      ),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sos-export-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyAddress = (e, alert) => {
    e.stopPropagation();
    const text = alert.address || '';
    if (!text) return;
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(alert._id);
      setTimeout(() => setCopiedId(null), 1500);
    });
  };

  const mapTargetAlert = useMemo(() => {
    return filteredAlerts.find((a) => String(a._id) === String(mapSelectedId)) || filteredAlerts[0] || null;
  }, [filteredAlerts, mapSelectedId]);

  const drawerAlert = useMemo(
    () => alerts.find((a) => String(a._id) === String(drawerAlertId)) || null,
    [alerts, drawerAlertId]
  );

  const buildVolunteerStack = (alert) => {
    return (alert.assignedVolunteers || []).map((v) => {
      const uid = String(v._id || v);
      const p = presenceByUserId[uid];
      const acceptedEntry = (alert.acceptedBy || []).find((e) => String(e.volunteer?._id || e.volunteer) === uid);
      return {
        _id: uid,
        name: v.name || acceptedEntry?.volunteer?.name || 'Volunteer',
        presence: p?.presence || 'offline',
        effectiveState: p?.effectiveState || 'offline',
        missionStatus: acceptedEntry?.status || 'assigned',
      };
    });
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-2xl font-bold text-navy dark:text-white">SOS Alerts</h2>
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ${
              connected
                ? 'bg-green-500/15 text-green-600 dark:text-green-400'
                : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${connected ? 'bg-green-500 animate-pulse' : 'bg-amber-500'}`} />
            {connected ? 'Live' : 'Reconnecting'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search name or address..."
            className="w-full sm:w-64"
          />
          <button
            type="button"
            onClick={toggleMute}
            title={muted ? 'Unmute SOS sound' : 'Mute SOS sound'}
            aria-label={muted ? 'Unmute SOS sound' : 'Mute SOS sound'}
            className="p-2.5 rounded-xl border border-gray-200 dark:border-white/10 bg-white dark:bg-navy text-navy dark:text-white hover:bg-gray-100 dark:hover:bg-white/5"
          >
            {muted ? <VolumeX className="w-4 h-4 text-gray-400" /> : <Volume2 className="w-4 h-4 text-primary" />}
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <KpiCard label="Active" value={kpis.active} icon={AlertTriangle} accent="red" />
        <KpiCard label="Awaiting" value={kpis.awaiting} icon={Clock} accent="amber" />
        <KpiCard label="En Route" value={kpis.enRoute} icon={Truck} accent="purple" />
        <KpiCard label="Sender Safe" value={kpis.safeFlagged} icon={ShieldCheck} accent="green" />
        <KpiCard label="Resolved Today" value={kpis.resolvedToday} icon={CheckCircle2} accent="blue" />
        <KpiCard label="Avg Response" value={kpis.avgMin} icon={Clock} accent="slate" />
      </div>

      {/* Filter Bar + View Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {SOS_COLUMNS.map((col) => (
            <FilterChip
              key={col.key}
              label={col.label}
              count={statusCounts[col.key]}
              active={statusFilters.includes(col.key)}
              onClick={() =>
                setStatusFilters((prev) =>
                  prev.includes(col.key) ? prev.filter((s) => s !== col.key) : [...prev, col.key]
                )
              }
            />
          ))}
          <FilterChip
            label="Unassigned"
            active={unassignedOnly}
            onClick={() => setUnassignedOnly((v) => !v)}
          />
          <FilterChip
            label="Sender safe"
            active={safeOnly}
            onClick={() => setSafeOnly((v) => !v)}
          />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <select
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl border border-gray-200 dark:border-white/10 bg-white dark:bg-navy text-xs font-semibold text-navy dark:text-white"
          >
            <option value="all">All dates</option>
            <option value="today">Today</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl border border-gray-200 dark:border-white/10 bg-white dark:bg-navy text-xs font-semibold text-navy dark:text-white"
          >
            <option value="newest">Newest</option>
            <option value="longest_waiting">Longest waiting</option>
          </select>

          <div className="inline-flex rounded-xl bg-gray-100 dark:bg-navy p-1 border border-gray-200 dark:border-white/10">
            {[
              { id: 'table', icon: TableIcon, label: 'Table' },
              { id: 'board', icon: Columns, label: 'Board' },
              { id: 'map', icon: MapIcon, label: 'Map' },
            ].map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setView(v.id)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition-colors ${
                  view === v.id
                    ? 'bg-white dark:bg-navy-light text-navy dark:text-white shadow-sm'
                    : 'text-gray-500 hover:text-navy dark:hover:text-white'
                }`}
              >
                <v.icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{v.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Content */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-20 w-full rounded-2xl" />)}
        </div>
      ) : filteredAlerts.length === 0 ? (
        <EmptyState
          icon={AlertTriangle}
          title="No SOS alerts match your filters"
          description="Try clearing a filter chip or changing the date range."
        />
      ) : view === 'table' ? (
        <div className="space-y-2.5">
          <AnimatePresence initial={false}>
            {filteredAlerts.map((alert) => {
              const isSelected = selectedIds.includes(alert._id);
              const isHighlighted = Boolean(highlightedIds[String(alert._id)]);
              const ageMin = Math.floor((Date.now() - new Date(alert.createdAt).getTime()) / 60000);
              const isUnackUrgent = alert.status === 'active' && ageMin >= 2;
              const vols = buildVolunteerStack(alert);
              const isUnassigned = vols.length === 0;
              const primaryLabel =
                alert.status === 'active'
                  ? 'Acknowledge'
                  : isUnassigned
                    ? 'Assign'
                    : alert.status !== 'resolved'
                      ? 'Resolve'
                      : 'View';

              return (
                <motion.div
                  key={alert._id}
                  layout
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setDrawerAlertId(alert._id)}
                  className={`relative rounded-2xl border bg-white dark:bg-navy p-4 pl-5 cursor-pointer transition-all hover:shadow-md ${
                    isHighlighted
                      ? 'ring-2 ring-blue-500 border-blue-500'
                      : isUnackUrgent
                        ? 'border-red-500/50 shadow-[0_0_15px_rgba(239,68,68,0.18)]'
                        : 'border-gray-200 dark:border-white/5 hover:border-gray-300 dark:hover:border-white/15'
                  }`}
                >
                  {/* Left severity accent bar */}
                  <div
                    className={`absolute left-0 top-2 bottom-2 w-1 rounded-r-full ${
                      alert.status === 'resolved'
                        ? 'bg-green-500'
                        : isUnackUrgent
                          ? 'bg-red-500 animate-pulse'
                          : 'bg-red-500'
                    }`}
                  />

                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    {/* Left: Checkbox + Name + Address */}
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() =>
                          setSelectedIds((prev) =>
                            prev.includes(alert._id) ? prev.filter((i) => i !== alert._id) : [...prev, alert._id]
                          )
                        }
                        className="mt-1 rounded text-primary focus:ring-primary"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm text-navy dark:text-white">
                            {alert.userName || 'Unknown'}
                          </span>
                          {alert.safetyStatus === SAFETY_STATUS.SAFE_NO_HELP && (
                            <span className="px-2 py-0.5 rounded-full bg-green-500/15 text-green-600 dark:text-green-400 text-[11px] font-bold">
                              Sender safe
                            </span>
                          )}
                          {alert.safetyStatus === SAFETY_STATUS.SAFE_NEEDS_HELP && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[11px] font-bold">
                              Safe, needs help
                            </span>
                          )}
                        </div>
                        <div className="flex items-start gap-1.5 text-xs text-gray-500 dark:text-gray-400">
                          <span className="line-clamp-2" title={alert.address}>
                            {alert.address || 'Location captured'}
                          </span>
                          {alert.address && (
                            <button
                              type="button"
                              onClick={(e) => copyAddress(e, alert)}
                              title="Copy address"
                              className="p-0.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 shrink-0"
                            >
                              {copiedId === alert._id ? (
                                <Check className="w-3.5 h-3.5 text-green-500" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Middle: Status + Compact Timeline + Time */}
                    <div className="flex flex-wrap items-center gap-4 md:w-72 shrink-0">
                      <div className="flex-1 min-w-[120px] space-y-1.5">
                        <StatusPill status={alert.status} pulse={alert.status === 'active'} size="sm" />
                        <MissionTimeline
                          variant="compact"
                          audience="admin"
                          currentStatus={alert.status}
                          statusHistory={alert.statusHistory || []}
                        />
                      </div>
                      <div className="text-right text-xs">
                        <div className="text-gray-600 dark:text-gray-300 font-medium">
                          <RelativeTime date={alert.createdAt} />
                        </div>
                        {isUnassigned && alert.status !== 'resolved' && ageMin >= 1 && (
                          <div className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold">
                            waiting {ageMin}m
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right: Volunteers + Primary Action + Overflow */}
                    <div
                      className="flex items-center justify-between md:justify-end gap-3 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <VolunteerAvatarStack volunteers={vols} />

                      <div className="flex items-center gap-1.5 relative">
                        <button
                          type="button"
                          onClick={() => {
                            if (primaryLabel === 'Acknowledge') handleAcknowledge(alert._id);
                            else if (primaryLabel === 'Assign') setAssignAlert(alert);
                            else if (primaryLabel === 'Resolve') handleResolve(alert._id);
                            else setDrawerAlertId(alert._id);
                          }}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold text-white transition-colors ${
                            primaryLabel === 'Acknowledge'
                              ? 'bg-amber-500 hover:bg-amber-600'
                              : primaryLabel === 'Assign'
                                ? 'bg-blue-600 hover:bg-blue-700'
                                : primaryLabel === 'Resolve'
                                  ? 'bg-emerald-600 hover:bg-emerald-700'
                                  : 'bg-gray-600 hover:bg-gray-700'
                          }`}
                        >
                          {primaryLabel}
                        </button>

                        <button
                          type="button"
                          onClick={() => setOpenMenuId(openMenuId === alert._id ? null : alert._id)}
                          aria-label="More actions"
                          className="p-1.5 rounded-xl hover:bg-gray-100 dark:hover:bg-white/10 text-gray-500"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>

                        {openMenuId === alert._id && (
                          <div className="absolute right-0 top-9 z-30 w-44 rounded-xl bg-white dark:bg-navy-light border border-gray-200 dark:border-white/10 shadow-xl py-1 text-xs">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                setAssignAlert(alert);
                              }}
                              className="w-full text-left px-3 py-2 hover:bg-gray-100 dark:hover:bg-white/5 flex items-center gap-2"
                            >
                              <UserPlus className="w-3.5 h-3.5" /> Assign volunteers
                            </button>
                            {alert.safetyStatus === SAFETY_STATUS.SAFE_NO_HELP && alert.status !== 'resolved' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  handleStandDown(alert._id);
                                }}
                                className="w-full text-left px-3 py-2 hover:bg-gray-100 dark:hover:bg-white/5 text-emerald-600 flex items-center gap-2"
                              >
                                <ShieldCheck className="w-3.5 h-3.5" /> Stand down
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                setDeleteTarget(alert);
                              }}
                              className="w-full text-left px-3 py-2 hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600 flex items-center gap-2"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Delete SOS
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      ) : view === 'board' ? (
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3 overflow-x-auto">
          {SOS_COLUMNS.map((col) => {
            const colItems = filteredAlerts.filter((a) => a.status === col.key);
            return (
              <div
                key={col.key}
                className="rounded-2xl bg-gray-100/80 dark:bg-navy border border-gray-200 dark:border-white/5 p-3 space-y-2.5 min-h-[260px]"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300">
                    {col.label}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-white dark:bg-navy-light text-xs font-bold">
                    {colItems.length}
                  </span>
                </div>
                <div className="space-y-2">
                  {colItems.map((a) => (
                    <motion.div
                      key={a._id}
                      layout
                      onClick={() => setDrawerAlertId(a._id)}
                      className="p-3 rounded-xl bg-white dark:bg-navy-light border border-gray-200 dark:border-white/10 shadow-sm cursor-pointer space-y-2"
                    >
                      <div className="font-bold text-xs text-navy dark:text-white truncate">{a.userName}</div>
                      <p className="text-[11px] text-gray-500 line-clamp-2">{a.address}</p>
                      <div className="flex items-center justify-between text-[10px] text-gray-400">
                        <RelativeTime date={a.createdAt} />
                        {(ALLOWED_BOARD_MOVES[a.status] || []).length > 0 && (
                          <select
                            onClick={(e) => e.stopPropagation()}
                            defaultValue=""
                            onChange={(e) => {
                              if (e.target.value) handleBoardMove(a, e.target.value);
                            }}
                            className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-navy text-[10px] font-semibold"
                          >
                            <option value="">Move to…</option>
                            {ALLOWED_BOARD_MOVES[a.status].map((target) => (
                              <option key={target} value={target}>{target}</option>
                            ))}
                          </select>
                        )}
                      </div>
                    </motion.div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Map split view */
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
            {filteredAlerts.map((a) => (
              <button
                key={a._id}
                type="button"
                onClick={() => setMapSelectedId(a._id)}
                className={`w-full text-left p-3 rounded-xl border transition-colors ${
                  String(mapTargetAlert?._id) === String(a._id)
                    ? 'border-primary bg-red-50/40 dark:bg-red-950/20'
                    : 'border-gray-200 dark:border-white/10 bg-white dark:bg-navy'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-sm text-navy dark:text-white truncate">{a.userName}</span>
                  <StatusPill status={a.status} size="sm" />
                </div>
                <p className="text-xs text-gray-500 truncate mt-1">{a.address}</p>
              </button>
            ))}
          </div>
          <div className="lg:col-span-2">
            {mapTargetAlert && (
              <LiveMissionMap
                height="480px"
                target={{
                  lat: mapTargetAlert.lastKnownLocation?.lat ?? mapTargetAlert.location?.coordinates?.[1],
                  lng: mapTargetAlert.lastKnownLocation?.lng ?? mapTargetAlert.location?.coordinates?.[0],
                  label: mapTargetAlert.userName,
                  address: mapTargetAlert.address,
                }}
              />
            )}
          </div>
        </div>
      )}

      {/* Floating Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 rounded-2xl bg-navy dark:bg-navy-light text-white border border-white/15 shadow-2xl flex flex-wrap items-center gap-2 text-xs">
          <span className="font-bold px-2">{selectedIds.length} selected</span>
          <button
            type="button"
            onClick={handleBulkAcknowledge}
            className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 font-bold"
          >
            Mark acknowledged
          </button>
          <button
            type="button"
            onClick={handleBulkResolve}
            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 font-bold"
          >
            Resolve
          </button>
          <button
            type="button"
            onClick={handleExportSelected}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 font-semibold"
          >
            <Download className="w-3.5 h-3.5" /> Export
          </button>
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            className="px-2.5 py-1.5 rounded-xl text-gray-300 hover:text-white"
          >
            Clear
          </button>
        </div>
      )}

      {/* Shared Detail Drawer */}
      <CaseDetailDrawer
        open={Boolean(drawerAlert)}
        onClose={() => setDrawerAlertId(null)}
        sourceType="sos"
        item={drawerAlert}
        onOpenAssign={(item) => setAssignAlert(item)}
        onAcknowledge={handleAcknowledge}
        onResolve={handleResolve}
        onStandDown={handleStandDown}
        onToast={showToast}
      />

      {/* Shared Assign Volunteers Modal v2 */}
      <AssignVolunteersModal
        open={Boolean(assignAlert)}
        onClose={() => setAssignAlert(null)}
        sourceType="sos"
        item={assignAlert}
        onAssigned={({ parentStatus, selectedVolunteers }) => {
          setAlerts((prev) =>
            prev.map((a) =>
              String(a._id) === String(assignAlert._id)
                ? {
                    ...a,
                    status: parentStatus || 'assigned',
                    assignedVolunteers: selectedVolunteers,
                  }
                : a
            )
          );
          showToast('Volunteers assigned to SOS', 'success');
        }}
        onError={(msg) => showToast(msg, 'error')}
      />

      {/* Delete ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete SOS Alert?"
        description={`This will permanently delete the SOS alert from ${deleteTarget?.userName || 'this user'}.`}
        confirmLabel="Delete SOS"
        variant="danger"
        loading={deleting}
      />

      <Toast {...toast} onClose={hideToast} />
    </div>
  );
}
