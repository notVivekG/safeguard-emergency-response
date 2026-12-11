import React, { useState, useEffect, useContext } from 'react';
import {
  MapPin,
  Copy,
  Check,
  Send,
  ShieldCheck,
  XCircle,
  UserPlus,
  Clock,
  Phone,
} from 'lucide-react';
import api from '../../services/api';
import { SocketContext } from '../../context/SocketContext';
import { SOCKET_EVENTS, SAFETY_STATUS } from '../../constants/statuses';
import MissionTimeline from '../mission/MissionTimeline';
import LiveMissionMap from '../map/LiveMissionMap';
import {
  Drawer,
  StatusPill,
  SeverityBadge,
  PresenceDot,
  RelativeTime,
} from '../ui';

const QUICK_MESSAGES = [
  'Help is on the way',
  'Stay where you are',
  'Move to open ground',
  'Call 112 if you can',
];

export default function CaseDetailDrawer({
  open,
  onClose,
  sourceType, // 'sos' | 'incident'
  item,
  onOpenAssign,
  onStandDown,
  onResolve,
  onAcknowledge,
  onToast,
}) {
  const { socket } = useContext(SocketContext);
  const [activeSection, setActiveSection] = useState('overview');
  const [missions, setMissions] = useState([]);
  const [routeGeometry, setRouteGeometry] = useState(null);
  const [copied, setCopied] = useState(false);
  const [customMsg, setCustomMsg] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  useEffect(() => {
    if (!open || !item?._id) {
      setMissions([]);
      setRouteGeometry(null);
      return;
    }
    setActiveSection('overview');
    api.get(`/missions/by-source/${sourceType}/${item._id}`)
      .then((res) => setMissions(res.data || []))
      .catch(() => setMissions([]));
  }, [open, item?._id, sourceType]);

  useEffect(() => {
    if (!socket || !open || !item?._id) return undefined;

    const handleLocation = (data) => {
      if (String(data.sourceId) !== String(item._id)) return;
      if (data.routeGeometry) setRouteGeometry(data.routeGeometry);
      setMissions((prev) =>
        prev.map((m) =>
          String(m._id) === String(data.missionId)
            ? {
                ...m,
                etaSeconds: data.etaSeconds ?? m.etaSeconds,
                distanceMeters: data.distanceMeters ?? m.distanceMeters,
                volunteerLocation: {
                  lat: data.lat,
                  lng: data.lng,
                  heading: data.heading,
                  updatedAt: data.updatedAt,
                },
              }
            : m
        )
      );
    };

    const handleMissionStatus = (data) => {
      if (String(data.sourceId) !== String(item._id)) return;
      api.get(`/missions/by-source/${sourceType}/${item._id}`)
        .then((res) => setMissions(res.data || []))
        .catch(() => {});
    };

    socket.on(SOCKET_EVENTS.MISSION_LOCATION, handleLocation);
    socket.on(SOCKET_EVENTS.MISSION_STATUS, handleMissionStatus);
    return () => {
      socket.off(SOCKET_EVENTS.MISSION_LOCATION, handleLocation);
      socket.off(SOCKET_EVENTS.MISSION_STATUS, handleMissionStatus);
    };
  }, [socket, open, item?._id, sourceType]);

  if (!item) return null;

  const isSos = sourceType === 'sos';
  const title = isSos ? `SOS: ${item.userName || 'Emergency'}` : item.title;
  const lat = item.lastKnownLocation?.lat ?? item.location?.coordinates?.[1];
  const lng = item.lastKnownLocation?.lng ?? item.location?.coordinates?.[0];
  const hasCoords = typeof lat === 'number' && typeof lng === 'number';

  const handleCopyAddress = () => {
    const text = item.address || `${lat}, ${lng}`;
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const handleSendMessage = async (text) => {
    const trimmed = String(text || '').trim();
    if (!trimmed || !isSos) return;
    setSendingMsg(true);
    try {
      await api.post(`/sos/${item._id}/message`, { text: trimmed.slice(0, 140) });
      setCustomMsg('');
      onToast?.('Message sent to SOS sender', 'success');
    } catch (err) {
      onToast?.(err.response?.data?.message || 'Failed to send message', 'error');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleCancelMission = async (missionId) => {
    try {
      await api.patch(`/missions/${missionId}/status`, {
        status: 'cancelled',
        note: 'Cancelled by admin from detail drawer',
      });
      setMissions((prev) =>
        prev.map((m) => (String(m._id) === String(missionId) ? { ...m, status: 'cancelled' } : m))
      );
      onToast?.('Mission cancelled', 'success');
    } catch (err) {
      onToast?.(err.response?.data?.message || 'Failed to cancel mission', 'error');
    }
  };

  const tabs = [
    { id: 'overview', label: 'Overview' },
    { id: 'map', label: 'Live Map' },
    { id: 'timeline', label: 'Timeline' },
    { id: 'volunteers', label: `Volunteers (${missions.length})` },
    ...(isSos ? [{ id: 'messages', label: 'Messages & Safety' }] : []),
    { id: 'audit', label: 'Activity Log' },
  ];

  const activityEntries = isSos
    ? item.statusHistory || []
    : (item.statusHistory?.length ? item.statusHistory : (item.timeline || []).map((t) => ({
        status: t.action,
        at: t.timestamp,
        by: t.performedBy,
      })));

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="xl"
      title={title}
      subtitle={item.address || 'Location captured'}
      headerExtra={
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill status={item.status} pulse={item.status === 'active'} />
          <SeverityBadge severity={isSos ? 'critical' : item.severity} />
          {isSos && item.safetyStatus === SAFETY_STATUS.SAFE_NO_HELP && (
            <span className="px-2.5 py-0.5 rounded-full bg-green-500/15 text-green-600 dark:text-green-400 text-xs font-bold">
              Sender reports SAFE
            </span>
          )}
        </div>
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {isSos && item.status === 'active' && onAcknowledge && (
              <button
                type="button"
                onClick={() => onAcknowledge(item._id)}
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold"
              >
                Acknowledge
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenAssign?.(item)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Assign Volunteers</span>
            </button>
          </div>
          {item.status !== 'resolved' && item.status !== 'cancelled' && onResolve && (
            <button
              type="button"
              onClick={() => onResolve(item._id)}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
            >
              Mark Resolved
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-4">
        {/* Section Tabs */}
        <div className="flex gap-1 overflow-x-auto pb-1 border-b border-gray-200 dark:border-white/10">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveSection(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                activeSection === t.id
                  ? 'bg-primary text-white'
                  : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/5'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* 1. Overview */}
        {activeSection === 'overview' && (
          <div className="space-y-4 text-sm">
            <div className="p-4 rounded-xl bg-gray-50 dark:bg-navy border border-gray-200 dark:border-white/10 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  <MapPin className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-navy dark:text-white">
                      {item.address || 'Location captured'}
                    </p>
                    {hasCoords && (
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {lat.toFixed(5)}, {lng.toFixed(5)}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyAddress}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-navy-light border border-gray-200 dark:border-white/10 text-xs font-semibold"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-gray-200 dark:border-white/10 text-xs">
                <div>
                  <span className="text-gray-500 dark:text-gray-400">Reporter / Sender</span>
                  <p className="font-semibold text-navy dark:text-white mt-0.5">
                    {isSos ? item.userName : (item.reportedBy?.name || 'Citizen')}
                  </p>
                  {(item.userId?.phone || item.reportedBy?.phone) && (
                    <a
                      href={`tel:${item.userId?.phone || item.reportedBy?.phone}`}
                      className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-semibold mt-0.5"
                    >
                      <Phone className="w-3 h-3" />
                      {item.userId?.phone || item.reportedBy?.phone}
                    </a>
                  )}
                </div>
                <div>
                  <span className="text-gray-500 dark:text-gray-400">Created</span>
                  <p className="font-semibold text-navy dark:text-white mt-0.5">
                    <RelativeTime date={item.createdAt} />
                  </p>
                  <p className="text-[11px] text-gray-400">
                    {new Date(item.createdAt).toLocaleString()}
                  </p>
                </div>
              </div>
            </div>

            {item.description && (
              <div className="p-4 rounded-xl bg-gray-50 dark:bg-navy border border-gray-200 dark:border-white/10">
                <h4 className="text-xs font-bold uppercase text-gray-500 mb-1">Description</h4>
                <p className="text-sm text-navy dark:text-gray-200 whitespace-pre-wrap">{item.description}</p>
              </div>
            )}

            {Array.isArray(item.media) && item.media.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase text-gray-500">Attached Photos</h4>
                <div className="grid grid-cols-2 gap-2">
                  {item.media.map((m, idx) => (
                    <a
                      key={idx}
                      href={m.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block rounded-xl overflow-hidden border border-gray-200 dark:border-white/10"
                    >
                      <img src={m.url} alt="Incident media" className="w-full h-32 object-cover" />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 2. Live Map */}
        {activeSection === 'map' && (
          <div className="space-y-2">
            {hasCoords ? (
              <LiveMissionMap
                height="340px"
                target={{ lat, lng, label: title, address: item.address }}
                volunteers={missions
                  .filter((m) => m.volunteerLocation?.lat != null && m.volunteerLocation?.lng != null)
                  .map((m) => ({
                    id: String(m.volunteer?._id || m.volunteer || m._id),
                    name: m.volunteer?.name || 'Volunteer',
                    lat: m.volunteerLocation.lat,
                    lng: m.volunteerLocation.lng,
                    heading: m.volunteerLocation.heading,
                    updatedAt: m.volunteerLocation.updatedAt,
                    etaSeconds: m.etaSeconds,
                    distanceMeters: m.distanceMeters,
                    offline: m.volunteer?.presence === 'offline',
                    lastSeenAt: m.volunteer?.lastSeenAt,
                  }))}
                routeGeometry={routeGeometry}
              />
            ) : (
              <p className="text-sm text-gray-500 py-8 text-center">No coordinates available for this case.</p>
            )}
          </div>
        )}

        {/* 3. Timeline */}
        {activeSection === 'timeline' && (
          <div className="space-y-5">
            <div className="p-4 rounded-xl bg-gray-50 dark:bg-navy border border-gray-200 dark:border-white/10">
              <h4 className="text-xs font-bold uppercase text-gray-500 mb-3">Case Progress</h4>
              <MissionTimeline
                variant="vertical"
                audience="admin"
                currentStatus={item.status}
                statusHistory={item.statusHistory || []}
              />
            </div>

            {missions.map((m) => (
              <div
                key={m._id}
                className="p-4 rounded-xl bg-gray-50 dark:bg-navy border border-gray-200 dark:border-white/10"
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-bold text-navy dark:text-white">
                    {m.volunteer?.name || 'Volunteer'}
                  </span>
                  <StatusPill status={m.status} size="sm" />
                </div>
                <MissionTimeline
                  variant="horizontal"
                  audience="admin"
                  currentStatus={m.status}
                  statusHistory={m.statusHistory || []}
                />
              </div>
            ))}
          </div>
        )}

        {/* 4. Volunteers */}
        {activeSection === 'volunteers' && (
          <div className="space-y-3">
            {missions.length === 0 ? (
              <p className="text-sm text-gray-500 text-center py-6">No volunteers assigned yet.</p>
            ) : (
              missions.map((m) => {
                const isOpen = ['assigned', 'accepted', 'en_route', 'on_site'].includes(m.status);
                const etaMin = m.etaSeconds ? `~${Math.max(1, Math.round(m.etaSeconds / 60))} min` : null;
                return (
                  <div
                    key={m._id}
                    className="p-3.5 rounded-xl bg-gray-50 dark:bg-navy border border-gray-200 dark:border-white/10 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-navy dark:text-white truncate">
                          {m.volunteer?.name || 'Volunteer'}
                        </span>
                        <PresenceDot
                          presence={m.volunteer?.presence}
                          lastSeenAt={m.volunteer?.lastSeenAt}
                          showLabel
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                        <StatusPill status={m.status} size="sm" />
                        {etaMin && <span className="text-blue-600 dark:text-blue-400 font-semibold">{etaMin}</span>}
                        {m.volunteer?.phone && (
                          <a href={`tel:${m.volunteer.phone}`} className="text-blue-600 underline">
                            {m.volunteer.phone}
                          </a>
                        )}
                      </div>
                    </div>
                    {isOpen && (
                      <button
                        type="button"
                        onClick={() => handleCancelMission(m._id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20 text-xs font-semibold shrink-0"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Cancel</span>
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* 5. Messages & Safety (SOS only) */}
        {isSos && activeSection === 'messages' && (
          <div className="space-y-4">
            {/* Safety card */}
            <div className="p-4 rounded-xl bg-gray-50 dark:bg-navy border border-gray-200 dark:border-white/10 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-gray-500">Sender Safety Status</span>
                <StatusPill status={item.safetyStatus || 'in_danger'} />
              </div>
              {item.safetyNote && (
                <p className="text-xs text-gray-600 dark:text-gray-300">&ldquo;{item.safetyNote}&rdquo;</p>
              )}
              {item.safetyStatus === SAFETY_STATUS.SAFE_NO_HELP &&
                item.status !== 'resolved' &&
                onStandDown && (
                  <button
                    type="button"
                    onClick={() => onStandDown(item._id)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>Confirm &amp; stand down volunteers</span>
                  </button>
                )}
            </div>

            {/* Quick-reply chips */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase text-gray-500">Send One-Way Message</h4>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_MESSAGES.map((qm) => (
                  <button
                    key={qm}
                    type="button"
                    disabled={sendingMsg}
                    onClick={() => handleSendMessage(qm)}
                    className="px-2.5 py-1.5 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 hover:bg-blue-500/20 text-xs font-semibold"
                  >
                    {qm}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={140}
                  value={customMsg}
                  onChange={(e) => setCustomMsg(e.target.value)}
                  placeholder="Custom message (max 140 chars)..."
                  className="flex-1 px-3 py-2 rounded-xl border border-gray-200 dark:border-white/10 bg-white dark:bg-navy text-xs text-navy dark:text-white"
                />
                <button
                  type="button"
                  disabled={sendingMsg || !customMsg.trim()}
                  onClick={() => handleSendMessage(customMsg)}
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-primary text-white text-xs font-bold disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send</span>
                </button>
              </div>
            </div>

            {/* Message History */}
            {(item.messages || []).length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase text-gray-500">Sent Messages</h4>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {item.messages.map((msg, idx) => (
                    <div key={idx} className="p-2.5 rounded-lg bg-gray-50 dark:bg-navy text-xs flex justify-between gap-2">
                      <span className="text-navy dark:text-gray-200">{msg.text}</span>
                      <span className="text-gray-400 shrink-0">
                        <RelativeTime date={msg.at} />
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 6. Activity Log */}
        {activeSection === 'audit' && (
          <div className="space-y-2">
            {activityEntries.length === 0 ? (
              <p className="text-sm text-gray-500 text-center py-6">No activity recorded yet.</p>
            ) : (
              activityEntries.map((entry, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl bg-gray-50 dark:bg-navy border border-gray-200 dark:border-white/10 flex items-start justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="font-bold text-navy dark:text-white capitalize">
                      {String(entry.status || '').replace('_', ' ')}
                    </div>
                    {entry.note && <p className="text-gray-500 dark:text-gray-400">{entry.note}</p>}
                  </div>
                  <div className="text-gray-400 flex items-center gap-1 shrink-0">
                    <Clock className="w-3 h-3" />
                    <RelativeTime date={entry.at} />
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </Drawer>
  );
}
