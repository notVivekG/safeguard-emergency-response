import React, { useState, useEffect, useContext, useMemo, useCallback } from 'react';
import { motion } from 'framer-motion';
import { Trash2 } from 'lucide-react';
import { SocketContext } from '../context/SocketContext';
import api from '../services/api';
import PageWrapper from '../components/PageWrapper';
import Toast from '../components/Toast';
import IncidentsTab from '../components/admin/IncidentsTab';
import SOSAlertsTab from '../components/admin/SOSAlertsTab';
import { usePresence } from '../hooks/usePresence';
import { PresenceDot, FilterChip, SearchInput, Toast as UiToast, useToast } from '../components/ui';
import { useBulkSelection } from '../components/admin/bulk/useBulkSelection';
import { SelectAllCheckbox, SelectAllBanner } from '../components/admin/bulk/SelectAllCheckbox';
import { BulkActionBar } from '../components/admin/bulk/BulkActionBar';
import { BulkDeleteDialog } from '../components/admin/bulk/BulkDeleteDialog';
import { useUndoDelete } from '../components/admin/bulk/useUndoDelete';

// ── Shared table styles ────────────────────────────────────────────
const thCls = 'px-4 py-3 text-left text-xs font-bold text-gray-500 uppercase tracking-wider';
const tdCls = 'px-4 py-3 text-sm text-gray-700 dark:text-gray-300 whitespace-nowrap';

// ── Users Tab ─────────────────────────────────────────────────────
const UsersTab = () => {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/admin/users').then(res => {
      setUsers(res.data?.users || res.data || []);
    }).catch(console.error).finally(() => setLoading(false));
  }, []);

  const handleRoleChange = async (id, role) => {
    try {
      const { data } = await api.put(`/admin/users/${id}/role`, { role });
      setUsers(prev => prev.map(u => u._id === id ? { ...u, role: data.role } : u));
    } catch (e) { console.error(e); }
  };

  const roleColor = { admin: 'text-red-600', volunteer: 'text-blue-600', user: 'text-gray-600' };

  return (
    <div>
      <h2 className="text-2xl font-bold text-navy dark:text-white mb-4">Users</h2>
      {loading ? (
        <div className="space-y-3">
          {[1,2,3,4,5].map(i => (
            <div key={i} className="h-12 bg-gray-200 dark:bg-gray-700 rounded animate-pulse"></div>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-700">
          <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
            <thead className="bg-gray-50 dark:bg-navy">
              <tr>
                {['Name', 'Email', 'Role', 'Joined', 'Actions'].map(h => (
                  <th key={h} className={thCls}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="bg-white dark:bg-navy-light divide-y divide-gray-100 dark:divide-gray-800">
              {users.length === 0 ? (
                <tr><td colSpan={5} className="text-center py-8 text-gray-400">No users found</td></tr>
              ) : users.map(u => (
                <tr key={u._id} className="hover:bg-gray-50 dark:hover:bg-navy transition-colors">
                  <td className={`${tdCls} font-medium`}>{u.name}</td>
                  <td className={tdCls}>{u.email}</td>
                  <td className={tdCls}>
                    <span className={`font-bold capitalize text-xs ${roleColor[u.role]}`}>{u.role}</span>
                  </td>
                  <td className={tdCls}>{new Date(u.createdAt).toLocaleDateString()}</td>
                  <td className={tdCls}>
                    <select
                      value={u.role}
                      onChange={e => handleRoleChange(u._id, e.target.value)}
                      className="text-xs border border-gray-300 dark:border-gray-600 rounded px-2 py-1 bg-white dark:bg-navy dark:text-white outline-none focus:ring-1 focus:ring-primary"
                    >
                      <option value="user">User</option>
                      <option value="volunteer">Volunteer</option>
                      <option value="admin">Admin</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

// ── Broadcast Tab ─────────────────────────────────────────────────
const BroadcastTab = () => {
  const { socket } = useContext(SocketContext);
  const { toast, showToast, hideToast } = useToast();
  const [form, setForm] = useState({ title: '', message: '' });
  const [sending, setSending] = useState(false);
  const [success, setSuccess] = useState(false);
  const [broadcasts, setBroadcasts] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [search, setSearch] = useState('');
  const [dateRange, setDateRange] = useState('all');

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteLabels, setDeleteLabels] = useState([]);
  const [deletePayload, setDeletePayload] = useState(null);
  const [deleteCountState, setDeleteCountState] = useState(0);
  const [deleteAllMatching, setDeleteAllMatching] = useState(false);
  const [deleteResult, setDeleteResult] = useState(null);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  const selectionRef = React.useRef(null);

  const fetchBroadcasts = useCallback(async () => {
    try {
      const { data } = await api.get('/notifications/broadcasts');
      setBroadcasts(data || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    fetchBroadcasts();
  }, [fetchBroadcasts]);

  // Live sync: remove broadcasts deleted anywhere, refetch on restore
  useEffect(() => {
    if (!socket) return undefined;
    const handleDeleted = (payload) => {
      const ids = (payload?.ids || []).map(String);
      if (!ids.length) return;
      setBroadcasts((prev) => prev.filter((b) => !ids.includes(String(b._id))));
      selectionRef.current?.deselect?.(ids);
    };
    const handleRestored = () => fetchBroadcasts();
    socket.on('broadcast:deleted', handleDeleted);
    socket.on('broadcast:restored', handleRestored);
    return () => {
      socket.off('broadcast:deleted', handleDeleted);
      socket.off('broadcast:restored', handleRestored);
    };
  }, [socket, fetchBroadcasts]);

  const filteredBroadcasts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const now = Date.now();
    const cutoff =
      dateRange === 'today' ? now - 86400000
      : dateRange === '7d' ? now - 7 * 86400000
      : dateRange === '30d' ? now - 30 * 86400000
      : 0;
    return broadcasts.filter((b) => {
      if (q && !b.title?.toLowerCase().includes(q) && !b.body?.toLowerCase().includes(q)) return false;
      if (cutoff && new Date(b.createdAt).getTime() < cutoff) return false;
      return true;
    });
  }, [broadcasts, search, dateRange]);

  const filteredIds = useMemo(() => filteredBroadcasts.map((b) => b._id), [filteredBroadcasts]);
  const selection = useBulkSelection({
    pageIds: filteredIds,
    total: filteredBroadcasts.length,
    filtersKey: JSON.stringify([search, dateRange]),
  });
  useEffect(() => {
    selectionRef.current = selection;
  });

  const { triggerUndoToast } = useUndoDelete({
    resource: 'broadcasts',
    showToast,
    onRestored: () => fetchBroadcasts(),
  });

  const buildSelectionPayload = useCallback((extra = {}) => {
    const filters = { q: search, dateRange };
    const coversAll =
      selection.allMatching ||
      (filteredBroadcasts.length > 0 && selection.selectedIds.length === filteredBroadcasts.length);
    if (coversAll) {
      return {
        selectAllMatching: true,
        filters,
        excludeIds: selection.allMatching ? selection.excludeIds : [],
        ...extra,
      };
    }
    return { ids: selection.selectedIds, ...extra };
  }, [selection, filteredBroadcasts.length, search, dateRange]);

  const openDeleteDialog = useCallback(async (payload, labels = [], count = 0, allMatching = false) => {
    setDeleteLabels(labels);
    setDeleteCountState(count);
    setDeleteAllMatching(allMatching);
    setDeleteResult(null);
    setDeletePayload({ ...payload, preview: true });
    setDeleteOpen(true);
    try {
      await api.post('/admin/broadcasts/bulk-delete', { ...payload, preview: true });
    } catch {
      // Preview is best-effort
    }
  }, []);

  const openBulkDelete = useCallback(() => {
    const labels = filteredBroadcasts
      .filter((b) => selection.isSelected(b._id))
      .slice(0, 8)
      .map((b) => b.title || String(b._id));
    const payload = buildSelectionPayload();
    openDeleteDialog(payload, labels, selection.count, Boolean(payload.selectAllMatching));
  }, [filteredBroadcasts, selection, buildSelectionPayload, openDeleteDialog]);

  const openSingleDelete = useCallback(
    (item) => openDeleteDialog({ ids: [String(item._id)] }, [item.title || String(item._id)], 1, false),
    [openDeleteDialog]
  );

  const confirmBulkDelete = useCallback(async () => {
    if (!deletePayload) return;
    const payload = { ...deletePayload };
    delete payload.preview;
    setBulkDeleting(true);
    try {
      const { data } = await api.post('/admin/broadcasts/bulk-delete', payload);
      setBulkDeleting(false);
      selection.clear();
      if (data.undoToken) {
        triggerUndoToast({ deletedCount: data.deleted, undoToken: data.undoToken });
      }
      if (data.deleted > 0) {
        showToast(`Deleted ${data.deleted} broadcast(s)`, data.skipped?.length ? 'warning' : 'success');
      }
      if (data.skipped?.length || data.capped) {
        setDeleteResult(data);
      } else {
        setDeleteOpen(false);
      }
    } catch (err) {
      setBulkDeleting(false);
      showToast(err.response?.data?.message || 'Failed to delete broadcasts', 'error');
    }
  }, [deletePayload, selection, triggerUndoToast, showToast]);

  const deleteCount = deleteResult ? deleteResult.deleted : deleteCountState;
  const deleteWarnings = [
    'Push notifications that were already delivered cannot be recalled.',
    'Deleted broadcasts are removed from the public alerts feed and notification bells.',
  ];

  const handleSend = async () => {
    if (!form.title || !form.message) return alert('Please fill title and message');
    setSending(true);
    try {
      await api.post('/admin/broadcast', form);
      setSuccess(true);
      setForm({ title: '', message: '' });
      await fetchBroadcasts();
      setTimeout(() => setSuccess(false), 4000);
    } catch (e) {
      alert(e.response?.data?.message || 'Failed to send broadcast');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="max-w-2xl">
      <h2 className="text-2xl font-bold text-navy dark:text-white mb-6">Broadcast Notification</h2>
      {success && (
        <motion.div
          initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
          className="mb-4 p-4 bg-green-100 border border-green-300 text-green-800 rounded-lg flex items-center gap-2"
        >
          <span className="text-xl">✅</span> Notification sent to all users successfully!
        </motion.div>
      )}
      <div className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Title</label>
          <input
            value={form.title}
            onChange={e => setForm({ ...form, title: e.target.value })}
            placeholder="e.g., Emergency Alert"
            className="w-full min-h-[44px] rounded-lg border border-gray-300 bg-white p-3 outline-none focus:ring-2 focus:ring-primary dark:border-gray-600 dark:bg-navy dark:text-white"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Message</label>
          <textarea
            rows={5}
            value={form.message}
            onChange={e => setForm({ ...form, message: e.target.value })}
            placeholder="Write your broadcast message here..."
            className="w-full min-h-[44px] rounded-lg border border-gray-300 bg-white p-3 outline-none focus:ring-2 focus:ring-primary resize-none dark:border-gray-600 dark:bg-navy dark:text-white"
          />
        </div>
        <button
          onClick={handleSend}
          disabled={sending}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-primary py-3 font-bold text-white transition-colors hover:bg-primary-dark disabled:opacity-70"
        >
          {sending ? 'Sending...' : '📢 Send Notification to All Users'}
        </button>
      </div>
      <div className="mt-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
          <h3 className="text-lg font-bold text-navy dark:text-white">Broadcast History</h3>
          <div className="flex items-center gap-2">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search broadcasts..."
              className="w-full sm:w-48"
            />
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
          </div>
        </div>

        {!loadingHistory && filteredBroadcasts.length > 0 && (
          <div className="space-y-2 mb-3">
            <div className="flex items-center gap-3 px-1">
              <SelectAllCheckbox
                checked={selection.isAllPageSelected}
                indeterminate={selection.isIndeterminate}
                onChange={selection.togglePage}
                ariaLabel="Select all broadcasts on this page"
              />
              <span className="text-xs font-semibold text-gray-500 dark:text-gray-400" aria-live="polite">
                {selection.count > 0 ? `${selection.count} selected` : 'Select broadcasts'}
              </span>
            </div>
            <SelectAllBanner
              pageCount={filteredBroadcasts.length}
              totalCount={filteredBroadcasts.length}
              isAllPageSelected={selection.isAllPageSelected}
              allMatching={selection.allMatching}
              onSelectAllMatching={selection.selectAllMatching}
              onClear={selection.clear}
            />
          </div>
        )}

        {loadingHistory ? (
          <div className="space-y-3">
            {[1, 2, 3].map((item) => (
              <div key={item} className="h-24 rounded-lg bg-gray-200 animate-pulse dark:bg-gray-700" />
            ))}
          </div>
        ) : filteredBroadcasts.length === 0 ? (
          <div className="text-sm text-gray-400">
            {broadcasts.length === 0 ? 'No broadcasts yet.' : 'No broadcasts match your filters.'}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredBroadcasts.map(item => (
              <div
                key={item._id}
                className={`p-4 rounded-lg border bg-gray-50 dark:bg-navy transition-colors ${
                  selection.isSelected(item._id)
                    ? 'border-primary ring-1 ring-primary'
                    : 'border-gray-200 dark:border-gray-700'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={selection.isSelected(item._id)}
                      onClick={(e) => {
                        e.stopPropagation();
                        selection.toggle(item._id, e.shiftKey);
                      }}
                      onChange={() => {}}
                      aria-label={`Select broadcast ${item.title || ''}`}
                      className="mt-1 rounded text-primary focus:ring-primary"
                    />
                    <div className="min-w-0">
                      <p className="font-semibold text-navy dark:text-white">{item.title}</p>
                      <p className="text-sm text-gray-600 dark:text-gray-300 mt-1 break-words">{item.body}</p>
                      <p className="text-xs text-gray-400 mt-2">{new Date(item.createdAt).toLocaleString()}</p>
                    </div>
                  </div>
                  <button
                    onClick={() => openSingleDelete(item)}
                    className="min-h-[44px] shrink-0 rounded bg-red-100 px-3 py-1 text-xs font-bold text-red-600 transition-colors hover:bg-red-200 inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <BulkActionBar
        count={selection.count}
        onClear={selection.clear}
        actions={[
          { key: 'delete', label: 'Delete', icon: Trash2, variant: 'danger', onClick: openBulkDelete },
        ]}
      />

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

      <UiToast {...toast} onClose={hideToast} />
    </div>
  );
};

// ── Volunteers Tab ────────────────────────────────────────────────
const VolunteersTab = () => {
  const { socket } = useContext(SocketContext);
  const { volunteers, loading, refresh } = usePresence(true);
  const [presenceFilter, setPresenceFilter] = useState('all');
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });

  useEffect(() => {
    if (!socket) return;
    const handleAvailabilityUpdated = () => refresh();
    socket.on('volunteer:availabilityUpdated', handleAvailabilityUpdated);
    return () => {
      socket.off('volunteer:availabilityUpdated', handleAvailabilityUpdated);
    };
  }, [socket, refresh]);

  const handleApprove = async (id) => {
    try {
      await api.patch(`/admin/volunteers/${id}/approve`);
      refresh();
      setToast({ show: true, message: 'Volunteer approved successfully!', type: 'success' });
    } catch (e) {
      setToast({ show: true, message: e.response?.data?.message || 'Approval failed', type: 'error' });
    }
  };

  const handleReject = async (id) => {
    try {
      await api.patch(`/admin/volunteers/${id}/reject`);
      refresh();
      setToast({ show: true, message: 'Volunteer application rejected.', type: 'success' });
    } catch (e) {
      setToast({ show: true, message: e.response?.data?.message || 'Rejection failed', type: 'error' });
    }
  };

  const statusColors = {
    pending: 'bg-yellow-100 text-yellow-850 dark:bg-yellow-950/20 dark:text-yellow-400',
    approved: 'bg-green-100 text-green-850 dark:bg-green-950/20 dark:text-green-400',
    rejected: 'bg-red-100 text-red-850 dark:bg-red-950/20 dark:text-red-400'
  };

  const onlineCount = volunteers.filter((v) => v.presence === 'online').length;
  const awayCount = volunteers.filter((v) => v.presence === 'away').length;
  const offlineCount = volunteers.filter((v) => !v.presence || v.presence === 'offline').length;

  const filteredVolunteers = volunteers
    .filter((v) => {
      const p = v.presence || 'offline';
      if (presenceFilter === 'all') return true;
      return p === presenceFilter;
    })
    .sort((a, b) => {
      const rank = { online: 0, away: 1, offline: 2 };
      return (rank[a.presence || 'offline'] ?? 2) - (rank[b.presence || 'offline'] ?? 2);
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-navy dark:text-white">Volunteers</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            <span className="font-bold text-green-600 dark:text-green-400">{onlineCount} online</span> of {volunteers.length} volunteers
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <FilterChip label="All" count={volunteers.length} active={presenceFilter === 'all'} onClick={() => setPresenceFilter('all')} />
          <FilterChip label="Online" count={onlineCount} active={presenceFilter === 'online'} onClick={() => setPresenceFilter('online')} />
          <FilterChip label="Away" count={awayCount} active={presenceFilter === 'away'} onClick={() => setPresenceFilter('away')} />
          <FilterChip label="Offline" count={offlineCount} active={presenceFilter === 'offline'} onClick={() => setPresenceFilter('offline')} />
        </div>
      </div>

      {toast.show && (
        <Toast message={toast.message} type={toast.type} onClose={() => setToast({ show: false, message: '', type: 'success' })} />
      )}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4, 5].map(i => (
            <div key={i} className="h-12 bg-gray-200 dark:bg-gray-700 rounded animate-pulse"></div>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-700">
          <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
            <thead className="bg-gray-50 dark:bg-navy">
              <tr>
                {['Name', 'Email', 'Skills', 'Live Presence', 'Application', 'Actions'].map(h => (
                  <th key={h} className={thCls}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="bg-white dark:bg-navy-light divide-y divide-gray-100 dark:divide-gray-800">
              {filteredVolunteers.length === 0 ? (
                <tr><td colSpan={6} className="text-center py-8 text-gray-400">No volunteers match this filter</td></tr>
              ) : filteredVolunteers.map(v => (
                <tr key={v._id} className="hover:bg-gray-50 dark:hover:bg-navy transition-colors">
                  <td className={`${tdCls} font-medium`}>{v.user?.name || '—'}</td>
                  <td className={tdCls}>{v.user?.email || '—'}</td>
                  <td className={tdCls}>
                    <div className="flex flex-wrap gap-1 max-w-[200px]">
                      {v.skills && v.skills.length > 0 ? v.skills.map((s, idx) => (
                        <span key={idx} className="px-2 py-0.5 bg-gray-100 dark:bg-navy text-gray-800 dark:text-gray-200 text-xs rounded font-semibold">
                          {s}
                        </span>
                      )) : '—'}
                    </div>
                  </td>
                  <td className={tdCls}>
                    <PresenceDot
                      presence={v.presence}
                      effectiveState={v.effectiveState}
                      lastSeenAt={v.lastSeenAt}
                      showLabel
                    />
                  </td>
                  <td className={tdCls}>
                    <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold uppercase ${statusColors[v.status] || 'bg-gray-100 text-gray-850'}`}>
                      {v.status}
                    </span>
                  </td>
                  <td className={tdCls}>
                    {v.status === 'pending' ? (
                      <div className="flex gap-2">
                        <button
                          onClick={() => handleApprove(v._id)}
                          className="px-3 py-1.5 bg-green-600 text-white rounded hover:bg-green-700 text-xs font-bold transition-colors"
                        >
                          Approve
                        </button>
                        <button
                          onClick={() => handleReject(v._id)}
                          className="px-3 py-1.5 bg-red-600 text-white rounded hover:bg-red-700 text-xs font-bold transition-colors"
                        >
                          Reject
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-gray-400 capitalize">{v.status}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

// ── Main Admin Page ───────────────────────────────────────────────
const Admin = () => {
  const [activeTab, setActiveTab] = useState('incidents');
  const [showSidebar, setShowSidebar] = useState(false);

  useEffect(() => { document.title = 'Admin Panel — SafeGuard'; }, []);

  const tabs = [
    { id: 'incidents',  icon: '🚨', label: 'Incidents' },
    { id: 'users',      icon: '👥', label: 'Users' },
    { id: 'volunteers', icon: '🤝', label: 'Volunteers' },
    { id: 'sos-alerts', icon: '🆘', label: 'SOS Alerts' },
    { id: 'broadcast',  icon: '📢', label: 'Broadcast' },
  ];

  return (
    <PageWrapper className="flex min-h-[calc(100vh-64px)] overflow-hidden">
      {/* Mobile toggle button */}
      <button
        className="md:hidden absolute top-4 left-4 z-20 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-primary text-white shadow-lg"
        onClick={() => setShowSidebar(!showSidebar)}
        aria-label="Toggle sidebar"
      >
        {showSidebar ? '✕' : '☰'}
      </button>

      {/* Sidebar */}
      <div className={`${showSidebar ? 'block' : 'hidden'} md:block w-56 bg-navy text-white rounded-xl shadow-lg p-4 flex flex-col shrink-0`}>
        <h2 className="font-bold text-lg mb-6 flex items-center gap-2 px-2">
          <svg className="w-5 h-5 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
          </svg>
          Admin Panel
        </h2>
        <nav className="flex flex-col gap-1 flex-1">
          {tabs.map(tab => (
            <button
              key={tab.id}
              onClick={() => {
                setActiveTab(tab.id);
                setShowSidebar(false);
              }}
              className={`text-left px-4 py-2.5 rounded-lg font-medium transition-colors flex items-center gap-2 text-sm ${activeTab === tab.id ? 'bg-primary text-white' : 'text-gray-400 hover:bg-gray-800 hover:text-white'}`}
            >
              <span>{tab.icon}</span> {tab.label}
            </button>
          ))}
        </nav>
      </div>

      {/* Main Content */}
      <div className="flex-1 bg-white dark:bg-navy-light rounded-xl shadow p-6 overflow-y-auto">
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.15 }}
        >
          {activeTab === 'incidents' && <IncidentsTab />}
          {activeTab === 'users' && <UsersTab />}
          {activeTab === 'volunteers' && <VolunteersTab />}
          {activeTab === 'sos-alerts' && <SOSAlertsTab />}
          {activeTab === 'broadcast' && <BroadcastTab />}
        </motion.div>
      </div>
    </PageWrapper>
  );
};

export default Admin;
