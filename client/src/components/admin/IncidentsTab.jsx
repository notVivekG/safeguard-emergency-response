import React, { useState, useEffect, useContext, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  AlertTriangle,
  Flame,
  Search,
  CheckCircle2,
  UserX,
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
import MissionTimeline from '../mission/MissionTimeline';
import LiveMissionMap from '../map/LiveMissionMap';
import AssignVolunteersModal from './AssignVolunteersModal';
import CaseDetailDrawer from './CaseDetailDrawer';
import {
  KpiCard,
  FilterChip,
  SearchInput,
  StatusPill,
  SeverityBadge,
  VolunteerAvatarStack,
  RelativeTime,
  EmptyState,
  Skeleton,
  Toast,
  useToast,
} from '../ui';
import { useBulkSelection } from './bulk/useBulkSelection';
import { SelectAllCheckbox, SelectAllBanner } from './bulk/SelectAllCheckbox';
import { BulkActionBar } from './bulk/BulkActionBar';
import { BulkDeleteDialog } from './bulk/BulkDeleteDialog';
import { useUndoDelete } from './bulk/useUndoDelete';

const INCIDENT_COLUMNS = [
  { key: 'active', label: 'Active' },
  { key: 'investigating', label: 'Investigating' },
  { key: 'resolved', label: 'Resolved' },
];

const SEVERITY_RANK = { critical: 4, high: 3, medium: 2, low: 1 };

function isSameDay(dateStr) {
  if (!dateStr) return false;
  const d = new Date(dateStr);
  const now = new Date();
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

export default function IncidentsTab() {
  const { socket, connected, onReconnect } = useContext(SocketContext);
  const { presenceByUserId } = usePresence(true);
  const { toast, showToast, hideToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState(() => searchParams.get('incView') || 'table');
  const [search, setSearch] = useState(() => searchParams.get('incQ') || '');
  const [statusFilters, setStatusFilters] = useState(() => {
    const raw = searchParams.get('incStatus');
    return raw ? raw.split(',').filter(Boolean) : [];
  });
  const [severityFilter, setSeverityFilter] = useState(() => searchParams.get('incSev') || '');
  const [typeFilter, setTypeFilter] = useState(() => searchParams.get('incType') || '');
  const [dateRange, setDateRange] = useState(() => searchParams.get('incDate') || 'all');
  const [unassignedOnly, setUnassignedOnly] = useState(() => searchParams.get('incUnassigned') === '1');
  const [sortBy, setSortBy] = useState(() => searchParams.get('incSort') || 'newest');

  const selectionRef = React.useRef(null);
  const drawerIncIdRef = React.useRef(null);
  const [highlightedIds, setHighlightedIds] = useState({});
  const [copiedId, setCopiedId] = useState(null);
  const [openMenuId, setOpenMenuId] = useState(null);

  // Modals & Drawers
  const [drawerIncId, setDrawerIncId] = useState(null);
  const [assignInc, setAssignInc] = useState(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteLabels, setDeleteLabels] = useState([]);
  const [deletePayload, setDeletePayload] = useState(null);
  const [deleteCountState, setDeleteCountState] = useState(0);
  const [deleteAllMatching, setDeleteAllMatching] = useState(false);
  const [deletePreview, setDeletePreview] = useState(null);
  const [deleteResult, setDeleteResult] = useState(null);
  const [bulkDeleting, setBulkDeleting] = useState(false);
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

  const fetchIncidents = useCallback(async () => {
    try {
      const res = await api.get('/incidents');
      setIncidents(res.data || []);
    } catch {
      showToast('Failed to load incidents', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    fetchIncidents();
  }, [fetchIncidents]);

  useEffect(() => {
    if (!onReconnect) return undefined;
    return onReconnect(() => fetchIncidents());
  }, [onReconnect, fetchIncidents]);

  // Persist filters in URL query params
  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    if (view !== 'table') next.set('incView', view); else next.delete('incView');
    if (search) next.set('incQ', search); else next.delete('incQ');
    if (statusFilters.length) next.set('incStatus', statusFilters.join(',')); else next.delete('incStatus');
    if (severityFilter) next.set('incSev', severityFilter); else next.delete('incSev');
    if (typeFilter) next.set('incType', typeFilter); else next.delete('incType');
    if (dateRange !== 'all') next.set('incDate', dateRange); else next.delete('incDate');
    if (unassignedOnly) next.set('incUnassigned', '1'); else next.delete('incUnassigned');
    if (sortBy !== 'newest') next.set('incSort', sortBy); else next.delete('incSort');
    setSearchParams(next, { replace: true });
  }, [view, search, statusFilters, severityFilter, typeFilter, dateRange, unassignedOnly, sortBy]);

  useEffect(() => {
    if (!socket) return undefined;

    const handleNew = (inc) => {
      if (!inc?._id) return;
      setIncidents((prev) => (prev.some((i) => String(i._id) === String(inc._id)) ? prev : [inc, ...prev]));
      flashHighlight(inc._id);
    };

    const handleUpdated = (updated) => {
      const targetId = updated?._id || updated?.incidentId;
      if (!targetId) return;
      setIncidents((prev) =>
        prev.map((i) =>
          String(i._id) === String(targetId)
            ? { ...i, ...(updated.status ? { status: updated.status } : updated) }
            : i
        )
      );
      flashHighlight(targetId);
    };

    const handleDeleted = (payload) => {
      const ids = (payload?.ids || (payload?._id ? [payload._id] : [])).map(String);
      if (!ids.length) return;
      setIncidents((prev) => prev.filter((i) => !ids.includes(String(i._id))));
      selectionRef.current?.deselect?.(ids);
      if (drawerIncIdRef.current && ids.includes(String(drawerIncIdRef.current))) {
        showToast('Incident was deleted', 'info');
      }
    };

    const handleRestored = () => {
      fetchIncidents();
    };

    socket.on('incident:new', handleNew);
    socket.on('incident:updated', handleUpdated);
    socket.on('incident:deleted', handleDeleted);
    socket.on('incident:restored', handleRestored);
    return () => {
      socket.off('incident:new', handleNew);
      socket.off('incident:updated', handleUpdated);
      socket.off('incident:deleted', handleDeleted);
      socket.off('incident:restored', handleRestored);
    };
  }, [socket, flashHighlight, fetchIncidents, showToast]);

  const kpis = useMemo(() => {
    const open = incidents.filter((i) => i.status !== 'resolved').length;
    const highSev = incidents.filter((i) => i.severity === 'high' && i.status !== 'resolved').length;
    const inProgress = incidents.filter((i) => i.status === 'investigating').length;
    const resolvedToday = incidents.filter((i) => i.status === 'resolved' && isSameDay(i.updatedAt)).length;
    const unassigned = incidents.filter(
      (i) => i.status !== 'resolved' && !(i.assignedVolunteers?.length > 0) && !(i.tasks?.length > 0)
    ).length;
    return { open, highSev, inProgress, resolvedToday, unassigned };
  }, [incidents]);

  const statusCounts = useMemo(() => {
    const counts = { active: 0, investigating: 0, resolved: 0 };
    for (const i of incidents) {
      if (counts[i.status] !== undefined) counts[i.status] += 1;
    }
    return counts;
  }, [incidents]);

  const filteredIncidents = useMemo(() => {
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

    return incidents
      .filter((i) => {
        if (q && !i.title?.toLowerCase().includes(q) && !i.address?.toLowerCase().includes(q)) {
          return false;
        }
        if (statusFilters.length > 0 && !statusFilters.includes(i.status)) {
          return false;
        }
        if (severityFilter && i.severity !== severityFilter) {
          return false;
        }
        if (typeFilter && i.type !== typeFilter) {
          return false;
        }
        if (cutoff && new Date(i.createdAt).getTime() < cutoff) {
          return false;
        }
        if (unassignedOnly && ((i.assignedVolunteers?.length > 0) || (i.tasks?.length > 0))) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'severity') {
          return (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0);
        }
        if (sortBy === 'longest_waiting') {
          return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        }
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [incidents, search, statusFilters, severityFilter, typeFilter, dateRange, unassignedOnly, sortBy]);

  // ── Bulk selection & safe delete ──────────────────────────────
  const filteredIds = useMemo(() => filteredIncidents.map((i) => i._id), [filteredIncidents]);
  const selectionFiltersKey = useMemo(
    () => JSON.stringify([search, statusFilters, severityFilter, typeFilter, dateRange, unassignedOnly]),
    [search, statusFilters, severityFilter, typeFilter, dateRange, unassignedOnly]
  );
  const selection = useBulkSelection({
    pageIds: filteredIds,
    total: filteredIncidents.length,
    filtersKey: selectionFiltersKey,
  });
  useEffect(() => {
    selectionRef.current = selection;
  });

  const { triggerUndoToast } = useUndoDelete({
    resource: 'incidents',
    showToast,
    onRestored: () => fetchIncidents(),
  });

  const buildSelectionPayload = useCallback((extra = {}) => {
    const filters = {
      q: search,
      status: statusFilters,
      severity: severityFilter,
      type: typeFilter,
      dateRange,
      unassigned: unassignedOnly,
    };
    const coversAll =
      selection.allMatching ||
      (filteredIncidents.length > 0 && selection.selectedIds.length === filteredIncidents.length);
    if (coversAll) {
      return {
        selectAllMatching: true,
        filters,
        excludeIds: selection.allMatching ? selection.excludeIds : [],
        ...extra,
      };
    }
    return { ids: selection.selectedIds, ...extra };
  }, [selection, filteredIncidents.length, search, statusFilters, severityFilter, typeFilter, dateRange, unassignedOnly]);

  const openDeleteDialog = useCallback(async (payload, labels = [], count = 0, allMatching = false) => {
    setDeleteLabels(labels);
    setDeleteCountState(count);
    setDeleteAllMatching(allMatching);
    setDeleteResult(null);
    setDeletePreview(null);
    setDeletePayload({ ...payload, preview: true });
    setDeleteOpen(true);
    try {
      const { data } = await api.post('/admin/incidents/bulk-delete', { ...payload, preview: true });
      setDeletePreview(data);
    } catch {
      // Preview is best-effort; the confirm call will surface real errors
    }
  }, []);

  const openBulkDelete = useCallback(() => {
    const labels = filteredIncidents
      .filter((i) => selection.isSelected(i._id))
      .slice(0, 8)
      .map((i) => i.title || String(i._id));
    const payload = buildSelectionPayload();
    openDeleteDialog(payload, labels, selection.count, Boolean(payload.selectAllMatching));
  }, [filteredIncidents, selection, buildSelectionPayload, openDeleteDialog]);

  const openSingleDelete = useCallback(
    (inc) => {
      openDeleteDialog({ ids: [String(inc._id)] }, [inc.title || String(inc._id)], 1, false);
    },
    [openDeleteDialog]
  );

  const confirmBulkDelete = useCallback(async () => {
    if (!deletePayload) return;
    const payload = { ...deletePayload };
    delete payload.preview;
    setBulkDeleting(true);
    try {
      const { data } = await api.post('/admin/incidents/bulk-delete', payload);
      setBulkDeleting(false);
      selection.clear();
      if (data.undoToken) {
        triggerUndoToast({ deletedCount: data.deleted, undoToken: data.undoToken });
      }
      if (data.deleted > 0) {
        showToast(
          data.meta?.cancelledMissions
            ? `Deleted ${data.deleted} incident(s) · ${data.meta.cancelledMissions} mission(s) cancelled`
            : `Deleted ${data.deleted} incident(s)`,
          data.skipped?.length ? 'warning' : 'success'
        );
      }
      if (data.skipped?.length || data.capped) {
        setDeleteResult(data);
      } else {
        setDeleteOpen(false);
      }
    } catch (err) {
      setBulkDeleting(false);
      showToast(err.response?.data?.message || 'Failed to delete incidents', 'error');
    }
  }, [deletePayload, selection, triggerUndoToast, showToast]);

  const deleteCount = deleteResult ? deleteResult.deleted : deleteCountState;
  const deleteWarnings = [];
  if (deletePreview?.openMissions) {
    deleteWarnings.push(
      `This will cancel ${deletePreview.openMissions} active mission(s) and notify ${deletePreview.volunteers} volunteer(s).`
    );
  }
  deleteWarnings.push('Deleted incidents are soft-deleted and can be restored for 30 days.');

  const handleTableKeyDown = useCallback(
    (e) => {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        selection.selectPage();
      } else if (e.key === 'Delete' && selection.count > 0) {
        e.preventDefault();
        openBulkDelete();
      }
    },
    [selection, openBulkDelete]
  );

  const handleStatusChange = async (id, nextStatus) => {
    const prev = incidents;
    setIncidents((list) => list.map((i) => (String(i._id) === String(id) ? { ...i, status: nextStatus } : i)));
    try {
      await api.put(`/incidents/${id}`, { status: nextStatus });
      showToast(`Incident marked ${nextStatus}`, 'success');
    } catch (err) {
      setIncidents(prev);
      showToast(err.response?.data?.message || 'Failed to update status', 'error');
    }
  };

  const handleBulkResolve = async () => {
    for (const id of selection.selectedIds) {
      await handleStatusChange(id, 'resolved');
    }
    selection.clear();
  };

  const handleExportSelected = () => {
    const rows = filteredIncidents.filter((i) => selection.isSelected(i._id));
    const csv = [
      ['ID', 'Title', 'Type', 'Severity', 'Status', 'Address', 'CreatedAt'].join(','),
      ...rows.map((r) =>
        [r._id, `"${(r.title || '').replace(/"/g, '""')}"`, r.type, r.severity, r.status, `"${(r.address || '').replace(/"/g, '""')}"`, r.createdAt].join(',')
      ),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `incidents-export-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyAddress = (e, inc) => {
    e.stopPropagation();
    if (!inc.address) return;
    navigator.clipboard?.writeText(inc.address).then(() => {
      setCopiedId(inc._id);
      setTimeout(() => setCopiedId(null), 1500);
    });
  };

  const buildVolunteerStack = (inc) => {
    const fromTasks = (inc.tasks || []).flatMap((t) =>
      (t.assignedTo || []).map((u) => ({
        _id: String(u._id || u),
        name: u.name || 'Volunteer',
        missionStatus: t.status,
      }))
    );
    const fromDirect = (inc.assignedVolunteers || []).map((v) => ({
      _id: String(v._id || v),
      name: v.name || 'Volunteer',
    }));
    const merged = new Map();
    [...fromDirect, ...fromTasks].forEach((v) => {
      const p = presenceByUserId[v._id];
      merged.set(v._id, {
        ...v,
        presence: p?.presence || 'offline',
        effectiveState: p?.effectiveState || 'offline',
      });
    });
    return Array.from(merged.values());
  };

  const drawerIncident = useMemo(
    () => incidents.find((i) => String(i._id) === String(drawerIncId)) || null,
    [incidents, drawerIncId]
  );

  useEffect(() => {
    drawerIncIdRef.current = drawerIncId;
  }, [drawerIncId]);

  const mapTargetInc = useMemo(
    () => filteredIncidents.find((i) => String(i._id) === String(mapSelectedId)) || filteredIncidents[0] || null,
    [filteredIncidents, mapSelectedId]
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-2xl font-bold text-navy dark:text-white">Manage Incidents</h2>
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

        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search title or address..."
          className="w-full sm:w-64"
        />
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <KpiCard label="Open" value={kpis.open} icon={AlertTriangle} accent="red" />
        <KpiCard label="High Severity" value={kpis.highSev} icon={Flame} accent="amber" />
        <KpiCard label="In Progress" value={kpis.inProgress} icon={Search} accent="blue" />
        <KpiCard label="Resolved Today" value={kpis.resolvedToday} icon={CheckCircle2} accent="green" />
        <KpiCard label="Unassigned" value={kpis.unassigned} icon={UserX} accent="purple" />
      </div>

      {/* Filter Bar + View Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {INCIDENT_COLUMNS.map((col) => (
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
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl border border-gray-200 dark:border-white/10 bg-white dark:bg-navy text-xs font-semibold text-navy dark:text-white"
          >
            <option value="">All severities</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl border border-gray-200 dark:border-white/10 bg-white dark:bg-navy text-xs font-semibold text-navy dark:text-white"
          >
            <option value="">All types</option>
            <option value="fire">Fire</option>
            <option value="flood">Flood</option>
            <option value="earthquake">Earthquake</option>
            <option value="accident">Accident</option>
            <option value="medical">Medical</option>
            <option value="other">Other</option>
          </select>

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
            <option value="severity">Severity</option>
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
      ) : filteredIncidents.length === 0 ? (
        <EmptyState
          icon={AlertTriangle}
          title="No incidents match your filters"
          description="Try clearing a filter chip or changing the severity/type filter."
        />
      ) : view === 'table' ? (
        <div className="space-y-2.5" tabIndex={0} onKeyDown={handleTableKeyDown}>
          <div className="flex items-center gap-3 px-1">
            <SelectAllCheckbox
              checked={selection.isAllPageSelected}
              indeterminate={selection.isIndeterminate}
              onChange={selection.togglePage}
              ariaLabel="Select all incidents on this page"
            />
            <span className="text-xs font-semibold text-gray-500 dark:text-gray-400" aria-live="polite">
              {selection.count > 0 ? `${selection.count} selected` : 'Select incidents'}
            </span>
          </div>
          <SelectAllBanner
            pageCount={filteredIncidents.length}
            totalCount={filteredIncidents.length}
            isAllPageSelected={selection.isAllPageSelected}
            allMatching={selection.allMatching}
            onSelectAllMatching={selection.selectAllMatching}
            onClear={selection.clear}
          />
          <AnimatePresence initial={false}>
            {filteredIncidents.map((inc) => {
              const isSelected = selection.isSelected(inc._id);
              const isHighlighted = Boolean(highlightedIds[String(inc._id)]);
              const vols = buildVolunteerStack(inc);
              const isUnassigned = vols.length === 0;
              const accentBar =
                inc.severity === 'high'
                  ? 'bg-red-500'
                  : inc.severity === 'medium'
                    ? 'bg-amber-500'
                    : 'bg-blue-500';

              return (
                <motion.div
                  key={inc._id}
                  layout
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setDrawerIncId(inc._id)}
                  className={`relative rounded-2xl border bg-white dark:bg-navy p-4 pl-5 cursor-pointer transition-all hover:shadow-md ${
                    isHighlighted
                      ? 'ring-2 ring-blue-500 border-blue-500'
                      : 'border-gray-200 dark:border-white/5 hover:border-gray-300 dark:hover:border-white/15'
                  }`}
                >
                  <div className={`absolute left-0 top-2 bottom-2 w-1 rounded-r-full ${accentBar}`} />

                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    {/* Left */}
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onClick={(e) => {
                          e.stopPropagation();
                          selection.toggle(inc._id, e.shiftKey);
                        }}
                        onChange={() => {}}
                        aria-label={`Select ${inc.title || 'incident'}`}
                        className="mt-1 rounded text-primary focus:ring-primary"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm text-navy dark:text-white">{inc.title}</span>
                          <span className="px-2 py-0.5 rounded bg-gray-100 dark:bg-white/10 text-[10px] font-bold uppercase text-gray-600 dark:text-gray-300">
                            {inc.type}
                          </span>
                          <SeverityBadge severity={inc.severity} />
                        </div>
                        <div className="flex items-start gap-1.5 text-xs text-gray-500 dark:text-gray-400">
                          <span className="line-clamp-2" title={inc.address}>
                            {inc.address || 'Location captured'}
                          </span>
                          {inc.address && (
                            <button
                              type="button"
                              onClick={(e) => copyAddress(e, inc)}
                              title="Copy address"
                              className="p-0.5 rounded hover:bg-gray-100 dark:hover:bg-white/10 shrink-0"
                            >
                              {copiedId === inc._id ? (
                                <Check className="w-3.5 h-3.5 text-green-500" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Middle: Status dropdown + Timeline + Time */}
                    <div
                      className="flex flex-wrap items-center gap-4 md:w-72 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex-1 min-w-[130px] space-y-1.5">
                        <select
                          value={inc.status}
                          onChange={(e) => handleStatusChange(inc._id, e.target.value)}
                          className="px-2.5 py-1 rounded-lg border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-navy-light text-xs font-bold text-navy dark:text-white"
                        >
                          <option value="active">Active</option>
                          <option value="investigating">Investigating</option>
                          <option value="resolved">Resolved</option>
                        </select>
                        <MissionTimeline
                          variant="compact"
                          audience="admin"
                          currentStatus={inc.status}
                          statusHistory={inc.statusHistory || []}
                        />
                      </div>
                      <div className="text-right text-xs text-gray-500 dark:text-gray-400">
                        <RelativeTime date={inc.createdAt} />
                        <div className="text-[11px]">{inc.reportedBy?.name || 'Citizen'}</div>
                      </div>
                    </div>

                    {/* Right: Volunteers + Actions */}
                    <div
                      className="flex items-center justify-between md:justify-end gap-3 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <VolunteerAvatarStack volunteers={vols} />

                      <div className="flex items-center gap-1.5 relative">
                        <button
                          type="button"
                          onClick={() => {
                            if (isUnassigned || inc.status !== 'resolved') {
                              setAssignInc(inc);
                            } else {
                              setDrawerIncId(inc._id);
                            }
                          }}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold text-white transition-colors ${
                            isUnassigned || inc.status !== 'resolved'
                              ? 'bg-blue-600 hover:bg-blue-700'
                              : 'bg-gray-600 hover:bg-gray-700'
                          }`}
                        >
                          {isUnassigned || inc.status !== 'resolved' ? 'Assign' : 'View'}
                        </button>

                        <button
                          type="button"
                          onClick={() => setOpenMenuId(openMenuId === inc._id ? null : inc._id)}
                          aria-label="More actions"
                          className="p-1.5 rounded-xl hover:bg-gray-100 dark:hover:bg-white/10 text-gray-500"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>

                        {openMenuId === inc._id && (
                          <div className="absolute right-0 top-9 z-30 w-44 rounded-xl bg-white dark:bg-navy-light border border-gray-200 dark:border-white/10 shadow-xl py-1 text-xs">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                setAssignInc(inc);
                              }}
                              className="w-full text-left px-3 py-2 hover:bg-gray-100 dark:hover:bg-white/5 flex items-center gap-2"
                            >
                              <UserPlus className="w-3.5 h-3.5" /> Assign volunteers
                            </button>
                            {inc.status !== 'resolved' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  handleStatusChange(inc._id, 'resolved');
                                }}
                                className="w-full text-left px-3 py-2 hover:bg-gray-100 dark:hover:bg-white/5 text-emerald-600 flex items-center gap-2"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" /> Mark resolved
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                openSingleDelete(inc);
                              }}
                              className="w-full text-left px-3 py-2 hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600 flex items-center gap-2"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Delete incident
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
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {INCIDENT_COLUMNS.map((col) => {
            const colItems = filteredIncidents.filter((i) => i.status === col.key);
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
                  {colItems.map((i) => (
                    <motion.div
                      key={i._id}
                      layout
                      onClick={() => setDrawerIncId(i._id)}
                      className="p-3 rounded-xl bg-white dark:bg-navy-light border border-gray-200 dark:border-white/10 shadow-sm cursor-pointer space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-xs text-navy dark:text-white truncate">{i.title}</span>
                        <SeverityBadge severity={i.severity} />
                      </div>
                      <p className="text-[11px] text-gray-500 line-clamp-2">{i.address}</p>
                      <div className="flex items-center justify-between text-[10px] text-gray-400">
                        <RelativeTime date={i.createdAt} />
                        <select
                          onClick={(e) => e.stopPropagation()}
                          value={i.status}
                          onChange={(e) => handleStatusChange(i._id, e.target.value)}
                          className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-navy text-[10px] font-semibold"
                        >
                          <option value="active">active</option>
                          <option value="investigating">investigating</option>
                          <option value="resolved">resolved</option>
                        </select>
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
            {filteredIncidents.map((i) => (
              <button
                key={i._id}
                type="button"
                onClick={() => setMapSelectedId(i._id)}
                className={`w-full text-left p-3 rounded-xl border transition-colors ${
                  String(mapTargetInc?._id) === String(i._id)
                    ? 'border-primary bg-red-50/40 dark:bg-red-950/20'
                    : 'border-gray-200 dark:border-white/10 bg-white dark:bg-navy'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-sm text-navy dark:text-white truncate">{i.title}</span>
                  <StatusPill status={i.status} size="sm" />
                </div>
                <p className="text-xs text-gray-500 truncate mt-1">{i.address}</p>
              </button>
            ))}
          </div>
          <div className="lg:col-span-2">
            {mapTargetInc && (
              <LiveMissionMap
                height="480px"
                target={{
                  lat: mapTargetInc.location?.coordinates?.[1],
                  lng: mapTargetInc.location?.coordinates?.[0],
                  label: mapTargetInc.title,
                  address: mapTargetInc.address,
                }}
              />
            )}
          </div>
        </div>
      )}

      {/* Floating Bulk Action Bar */}
      <BulkActionBar
        count={selection.count}
        onClear={selection.clear}
        actions={[
          { key: 'resolve', label: 'Resolve', icon: CheckCircle2, onClick: handleBulkResolve },
          { key: 'export', label: 'Export', icon: Download, onClick: handleExportSelected },
          { key: 'delete', label: 'Delete', icon: Trash2, variant: 'danger', onClick: openBulkDelete },
        ]}
      />

      {/* Shared Detail Drawer */}
      <CaseDetailDrawer
        open={Boolean(drawerIncident)}
        onClose={() => setDrawerIncId(null)}
        sourceType="incident"
        item={drawerIncident}
        onOpenAssign={(item) => setAssignInc(item)}
        onResolve={(id) => handleStatusChange(id, 'resolved')}
        onToast={showToast}
      />

      {/* Shared Assign Volunteers Modal v2 */}
      <AssignVolunteersModal
        open={Boolean(assignInc)}
        onClose={() => setAssignInc(null)}
        sourceType="incident"
        item={assignInc}
        onAssigned={({ parentStatus, selectedVolunteers }) => {
          setIncidents((prev) =>
            prev.map((i) =>
              String(i._id) === String(assignInc._id)
                ? {
                    ...i,
                    status: parentStatus || i.status,
                    assignedVolunteers: selectedVolunteers,
                  }
                : i
            )
          );
          showToast('Mission assigned to volunteer(s)', 'success');
        }}
        onError={(msg) => showToast(msg, 'error')}
      />

      {/* Bulk / single delete dialog with preview, typed confirm & undo */}
      <BulkDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={confirmBulkDelete}
        count={deleteCount}
        allMatching={deleteAllMatching}
        previewLabels={deleteLabels}
        warnings={deleteWarnings}
        loading={bulkDeleting}
        result={deleteResult}
      />

      <Toast {...toast} onClose={hideToast} />
    </div>
  );
}
