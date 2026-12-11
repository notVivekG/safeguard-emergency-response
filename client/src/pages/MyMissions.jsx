import React, { useEffect, useState, useContext, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  MapPin,
  Navigation,
  Phone,
  CheckCircle2,
  XCircle,
  Truck,
  Flag,
  AlertTriangle,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import { AuthContext } from '../context/AuthContext';
import { useSocket } from '../hooks/useSocket';
import { useMissionTracking } from '../hooks/useMissionTracking';
import api from '../services/api';
import PageWrapper from '../components/PageWrapper';
import MissionTimeline from '../components/mission/MissionTimeline';
import {
  StatusPill,
  SeverityBadge,
  RelativeTime,
  EmptyState,
  Modal,
  Toast,
  useToast,
  SkeletonCard,
} from '../components/ui';
import { MISSION_STATUS, SAFETY_STATUS, SOCKET_EVENTS } from '../constants/statuses';

function normalizeStatus(status) {
  if (status === 'travelling' || status === 'in-progress') return MISSION_STATUS.EN_ROUTE;
  if (status === 'reached' || status === 'helping') return MISSION_STATUS.ON_SITE;
  return status || MISSION_STATUS.ASSIGNED;
}

const PRIMARY_ACTION_BY_STATUS = {
  [MISSION_STATUS.ASSIGNED]: {
    nextStatus: MISSION_STATUS.ACCEPTED,
    label: 'Accept Mission',
    icon: CheckCircle2,
    className: 'bg-green-600 hover:bg-green-700 text-white',
  },
  [MISSION_STATUS.ACCEPTED]: {
    nextStatus: MISSION_STATUS.EN_ROUTE,
    label: 'Start Travelling',
    icon: Truck,
    className: 'bg-primary hover:bg-primary-dark text-white',
  },
  [MISSION_STATUS.EN_ROUTE]: {
    nextStatus: MISSION_STATUS.ON_SITE,
    label: "I've Arrived",
    icon: MapPin,
    className: 'bg-cyan-600 hover:bg-cyan-700 text-white',
  },
  [MISSION_STATUS.ON_SITE]: {
    nextStatus: MISSION_STATUS.COMPLETED,
    label: 'Mark Completed',
    icon: Flag,
    className: 'bg-emerald-600 hover:bg-emerald-700 text-white',
  },
};

export default function MyMissions() {
  const [missions, setMissions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState(null);
  const [declineModal, setDeclineModal] = useState({ open: false, missionId: null });
  const [declineReason, setDeclineReason] = useState('');

  const { user } = useContext(AuthContext);
  const { socket, onReconnect } = useSocket();
  const { toast, showToast, hideToast } = useToast();
  const {
    activeTrackingMissions,
    isTracking,
    isPaused,
    pauseTracking,
    resumeTracking,
    consentNeeded,
    grantConsent,
    declineConsent,
    error: trackingError,
    wakeLockActive,
  } = useMissionTracking(missions);

  const fetchMissions = useCallback(async () => {
    try {
      const res = await api.get('/missions/mine');
      setMissions(res.data || []);
    } catch (err) {
      console.error('Failed to fetch missions', err);
      showToast('Failed to load missions', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    document.title = 'My Missions — SafeGuard';
    fetchMissions();
  }, [fetchMissions]);

  useEffect(() => {
    return onReconnect(() => {
      fetchMissions();
    });
  }, [onReconnect, fetchMissions]);

  useEffect(() => {
    if (!socket || !user) return undefined;
    const uIdStr = String(user._id);

    const handleMissionCreated = (data) => {
      const m = data?.mission;
      if (!m) {
        fetchMissions();
        return;
      }
      const isMine =
        (m.volunteer && String(m.volunteer._id || m.volunteer) === uIdStr) ||
        (m.assignedVolunteers || []).some((v) => String(v.volunteer?._id || v.volunteer) === uIdStr);

      if (isMine) {
        setMissions((prev) => {
          if (prev.some((item) => String(item._id) === String(m._id))) return prev;
          return [m, ...prev];
        });
      }
    };

    const handleMissionStatus = (data) => {
      const targetId = String(data?.mission?._id || data?.missionId || '');
      if (!targetId) return;
      if (data.mission) {
        setMissions((prev) => {
          const exists = prev.some((m) => String(m._id) === targetId);
          if (exists) {
            return prev.map((m) => (String(m._id) === targetId ? { ...m, ...data.mission } : m));
          }
          return prev;
        });
      } else {
        fetchMissions();
      }
    };

    const handleSosSafety = (data) => {
      setMissions((prev) =>
        prev.map((m) => {
          const sosId = m.sosAlert?._id || m.sosAlert || (m.sourceType === 'sos' ? m.sourceId : null);
          if (!sosId || String(sosId) !== String(data.sosId)) return m;
          return {
            ...m,
            sosAlert: {
              ...(typeof m.sosAlert === 'object' ? m.sosAlert : { _id: sosId }),
              safetyStatus: data.safetyStatus,
              safetyUpdatedAt: data.at,
              safetyNote: data.note,
            },
          };
        })
      );
    };

    socket.on(SOCKET_EVENTS.MISSION_CREATED, handleMissionCreated);
    socket.on(SOCKET_EVENTS.MISSION_STATUS, handleMissionStatus);
    socket.on('mission:updated', handleMissionStatus);
    socket.on('mission:status-changed', handleMissionStatus);
    socket.on('sos:assigned', fetchMissions);
    socket.on(SOCKET_EVENTS.SOS_SAFETY, handleSosSafety);

    return () => {
      socket.off(SOCKET_EVENTS.MISSION_CREATED, handleMissionCreated);
      socket.off(SOCKET_EVENTS.MISSION_STATUS, handleMissionStatus);
      socket.off('mission:updated', handleMissionStatus);
      socket.off('mission:status-changed', handleMissionStatus);
      socket.off('sos:assigned', fetchMissions);
      socket.off(SOCKET_EVENTS.SOS_SAFETY, handleSosSafety);
    };
  }, [socket, user, fetchMissions]);

  const updateStatus = async (missionId, status, note) => {
    setUpdatingId(missionId);
    try {
      const res = await api.patch(`/missions/${missionId}/status`, {
        status,
        ...(note ? { note } : {}),
      });
      setMissions((prev) => prev.map((m) => (String(m._id) === String(missionId) ? res.data : m)));
      showToast(`Mission updated to ${status.replace('_', ' ')}`, 'success');
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to update mission status', 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleConfirmDecline = async () => {
    if (!declineModal.missionId) return;
    await updateStatus(declineModal.missionId, MISSION_STATUS.DECLINED, declineReason.trim() || undefined);
    setDeclineModal({ open: false, missionId: null });
    setDeclineReason('');
  };

  const getCoordinates = (mission) => {
    const loc = mission.location || mission.incident?.location || mission.sosAlert?.location;
    if (!loc) return null;
    const lat = loc.coordinates?.[1] ?? loc.lat;
    const lng = loc.coordinates?.[0] ?? loc.lng;
    if (typeof lat === 'number' && typeof lng === 'number') {
      return { lat, lng };
    }
    return null;
  };

  const openGoogleMaps = (mission) => {
    const coords = getCoordinates(mission);
    if (!coords) {
      showToast('Location coordinates unavailable for this mission', 'error');
      return;
    }
    const url = `https://www.google.com/maps/dir/?api=1&destination=${coords.lat},${coords.lng}&travelmode=driving`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const getVolunteerStatus = (mission) => {
    if (mission.volunteer) {
      return normalizeStatus(mission.status);
    }
    const vol = mission.assignedVolunteers?.find(
      (v) => String(v.volunteer?._id || v.volunteer) === String(user?._id)
    );
    return normalizeStatus(vol?.status || mission.status);
  };

  return (
    <PageWrapper>
      <div className="min-h-screen bg-gray-50 dark:bg-navy-light text-gray-900 dark:text-white px-4 py-6 sm:p-6">
        <div className="max-w-3xl mx-auto space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold text-navy dark:text-white">My Missions</h1>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                Accept, navigate, and update your emergency responses
              </p>
            </div>
            <button
              type="button"
              onClick={fetchMissions}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-navy border border-gray-200 dark:border-white/10 text-sm font-semibold text-navy dark:text-white hover:bg-gray-100 dark:hover:bg-white/5 transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>

          {/* Persistent Live Location Sharing Indicator */}
          {activeTrackingMissions.length > 0 && (
            <div
              className={`rounded-2xl p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                isTracking
                  ? 'bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800/60'
                  : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60'
              }`}
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  {isTracking && (
                    <span className="relative flex h-2.5 w-2.5">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-500 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-blue-600" />
                    </span>
                  )}
                  <span className="text-sm font-bold text-navy dark:text-white">
                    {isTracking
                      ? 'Sharing live location'
                      : isPaused
                        ? 'Location sharing paused'
                        : 'Location sharing inactive'}
                  </span>
                  {wakeLockActive && isTracking && (
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-blue-600/15 text-blue-700 dark:text-blue-300 font-semibold">
                      Screen awake
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-600 dark:text-gray-300">
                  {trackingError || 'Keep this screen open for live tracking while travelling or on site.'}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isPaused ? (
                  <button
                    type="button"
                    onClick={resumeTracking}
                    className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
                  >
                    Resume Sharing
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={pauseTracking}
                    className="px-3.5 py-2 rounded-xl bg-white dark:bg-navy border border-gray-300 dark:border-white/15 text-navy dark:text-white text-xs font-semibold hover:bg-gray-100 dark:hover:bg-white/5"
                  >
                    Pause Sharing
                  </button>
                )}
              </div>
            </div>
          )}

          {loading ? (
            <div className="space-y-4">
              <SkeletonCard />
              <SkeletonCard />
            </div>
          ) : missions.length === 0 ? (
            <EmptyState
              icon={AlertTriangle}
              title="No Missions Yet"
              description="When an admin assigns you to an SOS or incident, your missions will appear here."
            />
          ) : (
            <div className="space-y-4">
              {missions.map((mission) => {
                const currentStatus = getVolunteerStatus(mission);
                const primaryAction = PRIMARY_ACTION_BY_STATUS[currentStatus];
                const canDecline = [MISSION_STATUS.ASSIGNED, MISSION_STATUS.ACCEPTED].includes(currentStatus);
                const isSos = mission.sourceType === 'sos' || Boolean(mission.sosAlert);
                const title =
                  mission.title ||
                  mission.incident?.title ||
                  (isSos ? `SOS: ${mission.userName || 'Emergency'}` : mission.missionId);
                const address =
                  mission.address ||
                  mission.incident?.address ||
                  mission.sosAlert?.address ||
                  'Location captured';
                const priority = mission.priority || mission.incident?.severity || (isSos ? 'critical' : 'medium');
                const safetyStatus = mission.sosAlert?.safetyStatus;
                const safetyUpdatedAt = mission.sosAlert?.safetyUpdatedAt;

                return (
                  <motion.div
                    key={mission._id}
                    layout
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="bg-white dark:bg-navy border border-gray-200 dark:border-white/10 rounded-2xl p-5 shadow-sm space-y-4"
                  >
                    {/* Top row */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wider ${
                              isSos
                                ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                                : 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                            }`}
                          >
                            {isSos ? 'SOS' : 'Incident'}
                          </span>
                          <SeverityBadge severity={priority} />
                          <StatusPill status={currentStatus} />
                        </div>
                        <h2 className="text-lg font-bold text-navy dark:text-white leading-snug">
                          {title}
                        </h2>
                        <p className="text-sm text-gray-600 dark:text-gray-300 flex items-start gap-1.5">
                          <MapPin className="w-4 h-4 shrink-0 mt-0.5 text-gray-400" />
                          <span>{address}</span>
                        </p>
                        <div className="text-xs text-gray-400 dark:text-gray-500">
                          <RelativeTime date={mission.createdAt} prefix="Assigned" />
                        </div>
                      </div>
                    </div>

                    {mission.description && (
                      <p className="text-sm text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-white/5 rounded-xl p-3">
                        {mission.description}
                      </p>
                    )}

                    {/* Compact Timeline */}
                    <MissionTimeline
                      variant="compact"
                      audience="volunteer"
                      currentStatus={currentStatus}
                      statusHistory={mission.statusHistory || []}
                    />

                    {/* Sender-safe banners */}
                    {safetyStatus === SAFETY_STATUS.SAFE_NO_HELP && (
                      <div className="p-3 rounded-xl bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800/50 text-xs text-green-800 dark:text-green-300 font-medium flex items-start gap-2">
                        <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>
                          Sender reports they are safe
                          {safetyUpdatedAt
                            ? ` (${new Date(safetyUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`
                            : ''}
                          . Await admin confirmation. Continue unless stood down.
                        </span>
                      </div>
                    )}
                    {safetyStatus === SAFETY_STATUS.SAFE_NEEDS_HELP && (
                      <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/50 text-xs text-amber-800 dark:text-amber-300 font-medium">
                        Sender reports they are safe but still need assistance.
                      </div>
                    )}

                    {/* Primary & Secondary Actions */}
                    <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                      {primaryAction && (
                        <button
                          type="button"
                          disabled={updatingId === mission._id}
                          onClick={() => updateStatus(mission._id, primaryAction.nextStatus)}
                          className={`flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-bold transition-colors disabled:opacity-60 ${primaryAction.className}`}
                        >
                          <primaryAction.icon className="w-4 h-4" />
                          <span>
                            {updatingId === mission._id ? 'Updating...' : primaryAction.label}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => openGoogleMaps(mission)}
                        className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors"
                      >
                        <Navigation className="w-4 h-4" />
                        <span>Navigate</span>
                      </button>

                      {canDecline && (
                        <button
                          type="button"
                          disabled={updatingId === mission._id}
                          onClick={() => setDeclineModal({ open: true, missionId: mission._id })}
                          className="inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-xl border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 text-sm font-semibold transition-colors"
                        >
                          <XCircle className="w-4 h-4" />
                          <span>Decline</span>
                        </button>
                      )}

                      {mission.sosAlert?.shareVolunteerContact && mission.user?.phone && (
                        <a
                          href={`tel:${mission.user.phone}`}
                          className="inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-xl bg-gray-100 dark:bg-white/10 hover:bg-gray-200 dark:hover:bg-white/15 text-navy dark:text-white text-sm font-semibold transition-colors"
                        >
                          <Phone className="w-4 h-4" />
                          <span>Call</span>
                        </a>
                      )}
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Decline reason modal */}
      <Modal
        open={declineModal.open}
        onClose={() => {
          setDeclineModal({ open: false, missionId: null });
          setDeclineReason('');
        }}
        title="Decline Mission"
      >
        <div className="space-y-4">
          <p className="text-sm text-gray-600 dark:text-gray-300">
            Let the admin team know why you cannot take this mission (optional).
          </p>
          <textarea
            rows={3}
            maxLength={300}
            value={declineReason}
            onChange={(e) => setDeclineReason(e.target.value)}
            placeholder="e.g., Too far away, currently handling another emergency..."
            className="w-full rounded-xl border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-navy px-3 py-2 text-sm text-navy dark:text-white focus:outline-none focus:ring-2 focus:ring-primary"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setDeclineModal({ open: false, missionId: null });
                setDeclineReason('');
              }}
              className="px-4 py-2 rounded-xl text-sm font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/5"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmDecline}
              className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold"
            >
              Confirm Decline
            </button>
          </div>
        </div>
      </Modal>

      {/* First-time Live Location Consent Modal */}
      <Modal
        open={consentNeeded}
        onClose={declineConsent}
        title="Share Live Location?"
      >
        <div className="space-y-4">
          <p className="text-sm text-gray-600 dark:text-gray-300">
            Your live location will be shared with the admin team and the person you are helping until this mission ends.
          </p>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Keep this screen open while travelling so your route and ETA stay accurate.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={declineConsent}
              className="px-4 py-2 rounded-xl text-sm font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/5"
            >
              Not Now
            </button>
            <button
              type="button"
              onClick={grantConsent}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold"
            >
              Allow &amp; Start Sharing
            </button>
          </div>
        </div>
      </Modal>

      <Toast {...toast} onClose={hideToast} />
    </PageWrapper>
  );
}
