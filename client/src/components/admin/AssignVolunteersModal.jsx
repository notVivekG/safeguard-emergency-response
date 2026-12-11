import React, { useState, useEffect, useMemo } from 'react';
import { Sparkles, X, AlertTriangle, MapPin, Check } from 'lucide-react';
import api from '../../services/api';
import { usePresence } from '../../hooks/usePresence';
import {
  Modal,
  SearchInput,
  SeverityBadge,
  PresenceDot,
  FilterChip,
  Skeleton,
} from '../ui';

// Editable mapping from incident/SOS type to recommended volunteer skills
export const INCIDENT_SKILL_MAP = {
  fire: ['Firefighting', 'Search & Rescue', 'First Aid', 'Evacuation'],
  flood: ['Flood Relief', 'Boat Rescue', 'Evacuation', 'First Aid'],
  earthquake: ['Search & Rescue', 'Medical Aid', 'First Aid', 'Logistics'],
  accident: ['First Aid', 'Medical Aid', 'Traffic Control'],
  medical: ['Medical Aid', 'First Aid', 'Paramedic'],
  sos: ['Search & Rescue', 'First Aid', 'Evacuation', 'Medical Aid'],
  other: ['Logistics', 'First Aid', 'Relief'],
};

function haversineKm(lat1, lng1, lat2, lng2) {
  if ([lat1, lng1, lat2, lng2].some((v) => typeof v !== 'number' || Number.isNaN(v))) {
    return null;
  }
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getCaseCoords(item) {
  if (!item) return null;
  const lat = item.lastKnownLocation?.lat ?? item.location?.coordinates?.[1];
  const lng = item.lastKnownLocation?.lng ?? item.location?.coordinates?.[0];
  if (typeof lat === 'number' && typeof lng === 'number') return { lat, lng };
  return null;
}

export default function AssignVolunteersModal({
  open,
  onClose,
  sourceType, // 'sos' | 'incident'
  item,       // SOSAlert or Incident
  onAssigned, // callback({ missions, parentStatus, selectedVolunteers })
  onError,
}) {
  const { volunteers: rawVolunteers, loading } = usePresence(open);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('medium');
  const [search, setSearch] = useState('');
  const [selectedSkill, setSelectedSkill] = useState('');
  const [availableOnly, setAvailableOnly] = useState(false);
  const [includeOffline, setIncludeOffline] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  // Initialize form & pre-selected volunteers when item changes
  useEffect(() => {
    if (!open || !item) return;
    if (sourceType === 'sos') {
      const area = item.address ? item.address.split(',')[0] : 'SOS location';
      setTitle(`SOS rescue at ${area}`);
      setDescription('');
      setPriority('critical');
    } else {
      setTitle(item.title ? `Respond: ${item.title}` : '');
      setDescription('');
      setPriority(item.severity || 'medium');
    }
    const existing = (item.assignedVolunteers || []).map((v) => String(v._id || v));
    setSelectedIds(existing);
    setSearch('');
    setSelectedSkill('');
    setAvailableOnly(false);
    setIncludeOffline(false);
  }, [open, item, sourceType]);

  const caseCoords = useMemo(() => getCaseCoords(item), [item]);
  const caseType = sourceType === 'sos' ? 'sos' : (item?.type || 'other');
  const targetSkills = useMemo(
    () => (INCIDENT_SKILL_MAP[caseType] || INCIDENT_SKILL_MAP.other).map((s) => s.toLowerCase()),
    [caseType]
  );

  // Approved volunteers enriched with distance, skill match, and effectiveState
  const enrichedVolunteers = useMemo(() => {
    return (rawVolunteers || [])
      .filter((v) => v.status === 'approved' && v.user)
      .map((v) => {
        const uid = String(v.user._id || v.user);
        const vLng = v.location?.coordinates?.[0];
        const vLat = v.location?.coordinates?.[1];
        const distanceKm = caseCoords ? haversineKm(caseCoords.lat, caseCoords.lng, vLat, vLng) : null;
        const skills = v.skills || [];
        const matchedSkills = skills.filter((s) =>
          targetSkills.some((ts) => s.toLowerCase().includes(ts) || ts.includes(s.toLowerCase()))
        );
        const effectiveState = v.effectiveState || (v.presence === 'offline' ? 'offline' : 'available');
        const isOffline = effectiveState === 'offline';

        return {
          ...v,
          uid,
          name: v.user.name || 'Volunteer',
          email: v.user.email || '',
          distanceKm,
          matchedSkills,
          effectiveState,
          isOffline,
        };
      });
  }, [rawVolunteers, caseCoords, targetSkills]);

  const allSkills = useMemo(() => {
    const set = new Set();
    enrichedVolunteers.forEach((v) => (v.skills || []).forEach((s) => set.add(s)));
    return Array.from(set).sort();
  }, [enrichedVolunteers]);

  const filteredVolunteers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedVolunteers
      .filter((v) => {
        if (q && !v.name.toLowerCase().includes(q) && !v.skills.some((s) => s.toLowerCase().includes(q))) {
          return false;
        }
        if (selectedSkill && !v.skills.includes(selectedSkill)) return false;
        if (availableOnly && v.effectiveState !== 'available') return false;
        return true;
      })
      .sort((a, b) => {
        // Offline always sorted to bottom
        if (a.isOffline !== b.isOffline) return a.isOffline ? 1 : -1;
        // Available before busy/on_mission/away
        if ((a.effectiveState === 'available') !== (b.effectiveState === 'available')) {
          return a.effectiveState === 'available' ? -1 : 1;
        }
        // Skill matches next
        if (a.matchedSkills.length !== b.matchedSkills.length) {
          return b.matchedSkills.length - a.matchedSkills.length;
        }
        // Nearest distance
        if (a.distanceKm != null && b.distanceKm != null) {
          return a.distanceKm - b.distanceKm;
        }
        if (a.distanceKm != null) return -1;
        if (b.distanceKm != null) return 1;
        return a.name.localeCompare(b.name);
      });
  }, [enrichedVolunteers, search, selectedSkill, availableOnly]);

  const toggleVolunteer = (uid, disabled) => {
    if (disabled) return;
    setSelectedIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleSuggestBest3 = () => {
    const candidates = enrichedVolunteers
      .filter((v) => !v.isOffline && v.effectiveState === 'available')
      .sort((a, b) => {
        if (a.matchedSkills.length !== b.matchedSkills.length) {
          return b.matchedSkills.length - a.matchedSkills.length;
        }
        if (a.distanceKm != null && b.distanceKm != null) {
          return a.distanceKm - b.distanceKm;
        }
        if (a.distanceKm != null) return -1;
        if (b.distanceKm != null) return 1;
        return 0;
      })
      .slice(0, 3)
      .map((v) => v.uid);

    setSelectedIds(candidates);
  };

  const handleSubmit = async () => {
    if (selectedIds.length === 0) return;
    if (sourceType === 'incident' && !title.trim()) return;
    setSubmitting(true);
    try {
      const { data } = await api.post('/missions', {
        sourceType,
        sourceId: item._id,
        volunteerIds: selectedIds,
        title: title.trim() || undefined,
        description: description.trim() || undefined,
        priority,
      });
      const selectedVolObjs = selectedIds.map(
        (uid) => enrichedVolunteers.find((v) => v.uid === uid)?.user || { _id: uid, name: 'Volunteer' }
      );
      onAssigned?.({ ...data, selectedVolunteers: selectedVolObjs });
      onClose?.();
    } catch (err) {
      onError?.(err.response?.data?.message || 'Failed to assign volunteers');
    } finally {
      setSubmitting(false);
    }
  };

  if (!item) return null;

  const selectedVols = selectedIds.map((uid) => ({
    uid,
    vol: enrichedVolunteers.find((v) => v.uid === uid),
  }));

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={sourceType === 'sos' ? 'Assign Volunteers to SOS' : 'Assign Mission to Incident'}
      subtitle={item.address || 'Location captured'}
    >
      <div className="space-y-4">
        {/* Case summary badges */}
        <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-gray-50 dark:bg-navy border border-gray-200 dark:border-white/10">
          <SeverityBadge severity={sourceType === 'sos' ? 'critical' : (item.severity || 'medium')} />
          <span className="px-2 py-0.5 rounded-md bg-gray-200/70 dark:bg-white/10 text-xs font-semibold uppercase text-navy dark:text-white">
            {sourceType === 'sos' ? 'SOS' : item.type}
          </span>
          <span className="text-xs text-gray-600 dark:text-gray-300 flex items-center gap-1 truncate">
            <MapPin className="w-3.5 h-3.5 shrink-0 text-gray-400" />
            <span className="truncate">{item.address || item.title || 'Location captured'}</span>
          </span>
        </div>

        {/* Mission fields */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
              Mission Title {sourceType === 'incident' ? '*' : ''}
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Evacuate ground floor"
              className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-white/10 bg-white dark:bg-navy text-sm text-navy dark:text-white focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
              Priority
            </label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-white/10 bg-white dark:bg-navy text-sm text-navy dark:text-white focus:outline-none focus:ring-2 focus:ring-primary"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </div>
        </div>

        {sourceType === 'incident' && (
          <div>
            <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
              Instructions / Description
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional instructions for volunteers..."
              className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-white/10 bg-white dark:bg-navy text-sm text-navy dark:text-white focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>
        )}

        {/* Search & Suggest Best 3 */}
        <div className="flex flex-col sm:flex-row gap-2">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search volunteers by name or skill..."
            className="flex-1"
          />
          <button
            type="button"
            onClick={handleSuggestBest3}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Suggest best 3</span>
          </button>
        </div>

        {/* Filter chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          <FilterChip
            label="Available only"
            active={availableOnly}
            onClick={() => setAvailableOnly((v) => !v)}
          />
          {allSkills.slice(0, 6).map((skill) => (
            <FilterChip
              key={skill}
              label={skill}
              active={selectedSkill === skill}
              onClick={() => setSelectedSkill(selectedSkill === skill ? '' : skill)}
            />
          ))}
        </div>

        {/* Include offline toggle */}
        <div className="flex items-center justify-between gap-2 text-xs">
          <label className="inline-flex items-center gap-2 cursor-pointer text-gray-600 dark:text-gray-300">
            <input
              type="checkbox"
              checked={includeOffline}
              onChange={(e) => setIncludeOffline(e.target.checked)}
              className="rounded text-primary focus:ring-primary"
            />
            <span>Include offline volunteers (push notification only)</span>
          </label>
        </div>

        {includeOffline && (
          <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Offline volunteers may not see this mission until they reopen SafeGuard.</span>
          </div>
        )}

        {/* Volunteer list */}
        <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
          {loading ? (
            <div className="space-y-2">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : filteredVolunteers.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-6">
              No matching approved volunteers found.
            </p>
          ) : (
            filteredVolunteers.map((v) => {
              const checked = selectedIds.includes(v.uid);
              const disabled = v.isOffline && !includeOffline;

              return (
                <label
                  key={v.uid}
                  className={`flex items-center gap-3 p-3 rounded-xl border transition-colors ${
                    disabled
                      ? 'opacity-50 cursor-not-allowed bg-gray-100 dark:bg-navy/50 border-gray-200 dark:border-white/5'
                      : checked
                        ? 'cursor-pointer bg-blue-50/70 dark:bg-blue-950/30 border-blue-400 dark:border-blue-700'
                        : 'cursor-pointer bg-white dark:bg-navy border-gray-200 dark:border-white/10 hover:border-gray-300 dark:hover:border-white/20'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={() => toggleVolunteer(v.uid, disabled)}
                    className="w-4 h-4 rounded text-primary focus:ring-primary"
                  />

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-navy dark:text-white truncate">
                        {v.name}
                      </span>
                      {v.distanceKm != null && (
                        <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 shrink-0">
                          {v.distanceKm.toFixed(1)} km away
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1 mt-1">
                      {v.matchedSkills.length > 0 && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                          <Check className="w-2.5 h-2.5" />
                          matches: {v.matchedSkills[0]}
                        </span>
                      )}
                      {v.skills.slice(0, 3).map((s) => (
                        <span
                          key={s}
                          className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-white/10 text-gray-600 dark:text-gray-300 text-[10px]"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>

                  <PresenceDot
                    presence={v.presence}
                    effectiveState={v.effectiveState}
                    lastSeenAt={v.lastSeenAt}
                    showLabel
                  />
                </label>
              );
            })
          )}
        </div>

        {/* Sticky footer */}
        <div className="pt-3 border-t border-gray-200 dark:border-white/10 space-y-2.5">
          {selectedVols.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {selectedVols.map(({ uid, vol }) => {
                const wentOffline = vol?.isOffline;
                return (
                  <span
                    key={uid}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold ${
                      wentOffline
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                        : 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                    }`}
                  >
                    <span>{vol?.name || 'Volunteer'}</span>
                    {wentOffline && <span className="text-[10px]">(Offline)</span>}
                    <button
                      type="button"
                      onClick={() => setSelectedIds((prev) => prev.filter((id) => id !== uid))}
                      className="hover:opacity-75"
                      aria-label="Remove volunteer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                );
              })}
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">
              {selectedIds.length} selected
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-sm font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={selectedIds.length === 0 || submitting || (sourceType === 'incident' && !title.trim())}
                onClick={handleSubmit}
                className="px-5 py-2 rounded-xl bg-primary hover:bg-primary-dark text-white text-sm font-bold disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {submitting ? 'Assigning...' : `Assign (${selectedIds.length})`}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
