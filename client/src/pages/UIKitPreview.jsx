import React, { useState } from 'react';
import { AlertTriangle, Users, CheckCircle, Shield, Plus } from 'lucide-react';
import {
  StatusPill,
  SeverityBadge,
  VolunteerAvatarStack,
  KpiCard,
  FilterChip,
  SearchInput,
  Skeleton,
  SkeletonRow,
  SkeletonCard,
  EmptyState,
  ConfirmDialog,
  Drawer,
  Modal,
  Toast,
  useToast,
  RelativeTime,
  IconButton,
  PresenceDot,
} from '../components/ui';

export default function UIKitPreview() {
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState('all');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const { toast, showToast, hideToast } = useToast();

  const sampleDate = new Date(Date.now() - 12 * 60 * 1000).toISOString();

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-navy dark:text-white">SafeGuard UI Kit Preview</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Development-only showcase for Phase 0 shared components.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="px-4 py-2 rounded-xl bg-navy text-white text-sm font-semibold dark:bg-white dark:text-navy"
          >
            Open Drawer
          </button>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="px-4 py-2 rounded-xl bg-primary text-white text-sm font-semibold"
          >
            Open Modal
          </button>
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            className="px-4 py-2 rounded-xl border border-red-300 text-red-600 text-sm font-semibold"
          >
            Confirm Dialog
          </button>
          <button
            type="button"
            onClick={() => showToast('Live status updated successfully', 'success')}
            className="px-4 py-2 rounded-xl border border-gray-300 dark:border-white/10 text-sm font-semibold"
          >
            Trigger Toast
          </button>
        </div>
      </div>

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Active SOS" value={4} subtext="2 awaiting" icon={AlertTriangle} accent="red" active />
        <KpiCard label="Volunteers Online" value={7} subtext="of 12 total" icon={Users} accent="green" />
        <KpiCard label="Resolved Today" value={18} icon={CheckCircle} accent="blue" />
        <KpiCard label="Sender Safe" value={2} icon={Shield} accent="purple" />
      </section>

      <section className="rounded-2xl p-5 bg-white dark:bg-navy-light border border-gray-200 dark:border-white/5 space-y-4">
        <h2 className="text-sm font-bold uppercase tracking-wider text-gray-500">StatusPills, Severity & Presence</h2>
        <div className="flex flex-wrap gap-2">
          <StatusPill status="active" pulse />
          <StatusPill status="acknowledged" />
          <StatusPill status="assigned" />
          <StatusPill status="en_route" />
          <StatusPill status="on_site" />
          <StatusPill status="resolved" />
          <StatusPill status="safe_no_help" />
          <StatusPill status="safe_needs_help" />
          <StatusPill status="stood_down" />
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <SeverityBadge severity="critical" />
          <SeverityBadge severity="high" />
          <SeverityBadge severity="medium" />
          <SeverityBadge severity="low" />
          <PresenceDot state="online" showLabel />
          <PresenceDot state="away" showLabel />
          <PresenceDot state="on_mission" showLabel />
          <PresenceDot state="offline" lastSeenAt={sampleDate} showLabel />
        </div>
        <div className="flex flex-wrap items-center gap-6">
          <VolunteerAvatarStack
            volunteers={[
              { id: '1', name: 'Priya Kumar', effectiveState: 'available', missionStatus: 'en_route' },
              { id: '2', name: 'Aman Verma', effectiveState: 'on_mission', missionStatus: 'on_site' },
              { id: '3', name: 'Riya Singh', effectiveState: 'offline' },
              { id: '4', name: 'Karan Patel', effectiveState: 'away' },
            ]}
          />
          <RelativeTime date={sampleDate} prefix="Updated" className="text-xs text-gray-500" />
          <IconButton icon={Plus} label="Add item" variant="subtle" onClick={() => showToast('Clicked!', 'info')} />
        </div>
      </section>

      <section className="rounded-2xl p-5 bg-white dark:bg-navy-light border border-gray-200 dark:border-white/5 space-y-4">
        <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
          <div className="flex flex-wrap gap-2">
            {['all', 'active', 'en_route', 'resolved'].map((f) => (
              <FilterChip
                key={f}
                label={f}
                count={f === 'all' ? 12 : 4}
                active={activeFilter === f}
                onClick={() => setActiveFilter(f)}
              />
            ))}
          </div>
          <SearchInput value={search} onChange={setSearch} placeholder="Filter items..." className="sm:w-64" />
        </div>
        <SkeletonRow cols={4} />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <SkeletonCard />
          <EmptyState title="No matching alerts" description="Try clearing your filters or search query." />
        </div>
      </section>

      <Drawer open={drawerOpen} onClose={() => setDrawerOpen(false)} title="Case Details" subtitle="SOS #4021 · Bareilly">
        <p className="text-sm text-gray-600 dark:text-gray-300">Drawer content goes here. Press Esc to close.</p>
      </Drawer>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Assign Volunteers" subtitle="Select available responders">
        <p className="text-sm text-gray-600 dark:text-gray-300">Modal content goes here. Press Esc to close.</p>
      </Modal>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          showToast('Confirmed!', 'warning');
        }}
        title="Delete incident?"
        description="This action cannot be undone."
        requireText="DELETE"
      />

      <Toast message={toast.message} type={toast.type} onClose={hideToast} />
    </div>
  );
}
