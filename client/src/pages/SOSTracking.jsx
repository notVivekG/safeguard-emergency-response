import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import {
  Phone,
  ShieldCheck,
  ShieldAlert,
  AlertOctagon,
  MapPin,
  MessageSquare,
  CheckCircle2,
  Clock,
  Navigation,
  XCircle,
} from 'lucide-react';
import api from '../services/api';
import { useSocket } from '../hooks/useSocket';
import { SOCKET_EVENTS, SAFETY_STATUS, SOS_STATUS } from '../constants/statuses';
import MissionTimeline from '../components/mission/MissionTimeline';
import LiveMissionMap from '../components/map/LiveMissionMap';
import NearestSheltersSheet from '../components/map/NearestSheltersSheet';
import { formatShelterDistance, buildGoogleMapsDirectionsUrl } from '../utils/shelterHelpers';
import {
  StatusPill,
  Modal,
  RelativeTime,
  SkeletonCard,
  Toast,
  useToast,
} from '../components/ui';

const PLAIN_STATUS_MESSAGES = {
  active: {
    title: 'Your SOS has been sent',
    subtitle: 'Alerting the emergency response team. Stay calm and stay visible if safe.',
  },
  acknowledged: {
    title: 'Your SOS has been received',
    subtitle: 'The emergency team is reviewing your location and assigning responders.',
  },
  assigned: {
    title: 'Help has been assigned',
    subtitle: 'A responder has been assigned to your SOS and is preparing to move.',
  },
  en_route: {
    title: 'A volunteer is on the way',
    subtitle: 'Your responder is travelling toward your location.',
  },
  on_site: {
    title: 'Help has arrived',
    subtitle: 'Responders are at your location.',
  },
  resolved: {
    title: 'This SOS has been resolved',
    subtitle: 'Thank you for letting us know. Stay safe.',
  },
  cancelled: {
    title: 'SOS Cancelled',
    subtitle: 'This SOS request was cancelled.',
  },
};

const TIMELINE_STEPS = [
  { key: 'received', label: 'Received', statuses: ['active', 'acknowledged', 'assigned', 'en_route', 'on_site', 'resolved'] },
  { key: 'assigned', label: 'Help assigned', statuses: ['assigned', 'en_route', 'on_site', 'resolved'] },
  { key: 'en_route', label: 'On the way', statuses: ['en_route', 'on_site', 'resolved'] },
  { key: 'on_site', label: 'Arrived', statuses: ['on_site', 'resolved'] },
  { key: 'resolved', label: 'Resolved', statuses: ['resolved'] },
];

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export default function SOSTracking() {
  const { id, token: routeToken } = useParams();
  const [searchParams] = useSearchParams();
  const queryToken = searchParams.get('token') || routeToken || '';

  const { socket, connected, onReconnect } = useSocket();
  const { toast, showToast, hideToast } = useToast();

  const [sos, setSos] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Safety modal
  const [safetyModal, setSafetyModal] = useState({ open: false, level: null });
  const [safetyNote, setSafetyNote] = useState('');
  const [submittingSafety, setSubmittingSafety] = useState(false);

  // Cancel modal
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  // Location sharing
  const [sharingLocation, setSharingLocation] = useState(true);
  const lastSentLocRef = useRef({ lat: null, lng: null, ts: 0 });

  // 10-minute check-in prompt
  const [showCheckIn, setShowCheckIn] = useState(false);

  // Phase 3: Live route geometry & offline notice
  const [routeGeometry, setRouteGeometry] = useState(null);
  const [volunteerOfflineNotice, setVolunteerOfflineNotice] = useState(false);

  // Phase 4: Nearest shelter & in-app shelter routing
  const [nearestShelters, setNearestShelters] = useState([]);
  const [nearestOpen, setNearestOpen] = useState(false);
  const [shelterMode, setShelterMode] = useState('walking');
  const [activeShelterRoute, setActiveShelterRoute] = useState(null);

  const fetchSOS = useCallback(async () => {
    try {
      let res;
      if (routeToken) {
        res = await api.get(`/sos/track-by-token/${routeToken}`);
      } else {
        const suffix = queryToken ? `?token=${encodeURIComponent(queryToken)}` : '';
        res = await api.get(`/sos/${id}/track${suffix}`);
      }
      setSos(res.data);
      setError('');
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to load SOS tracking details.');
    } finally {
      setLoading(false);
    }
  }, [id, routeToken, queryToken]);

  useEffect(() => {
    fetchSOS();
  }, [fetchSOS]);

  useEffect(() => {
    const lat = sos?.lastKnownLocation?.lat ?? sos?.location?.coordinates?.[1];
    const lng = sos?.lastKnownLocation?.lng ?? sos?.location?.coordinates?.[0];
    if (typeof lat !== 'number' || typeof lng !== 'number') return;
    api.get('/shelters/nearest', { params: { lat, lng, limit: 5 } })
      .then((res) => setNearestShelters(res.data || []))
      .catch(() => {});
  }, [sos?._id, sos?.lastKnownLocation?.lat, sos?.lastKnownLocation?.lng]);

  const handleShowShelterRoute = useCallback(async (shelter, mode = shelterMode) => {
    const fromLat = sos?.lastKnownLocation?.lat ?? sos?.location?.coordinates?.[1];
    const fromLng = sos?.lastKnownLocation?.lng ?? sos?.location?.coordinates?.[0];
    const [toLng, toLat] = shelter.location?.coordinates || [];
    if (typeof fromLat !== 'number' || typeof fromLng !== 'number') return;
    try {
      const isDbId = shelter._id && !String(shelter._id).startsWith('osm-');
      const res = await api.get('/shelters/route', {
        params: {
          fromLat,
          fromLng,
          ...(isDbId ? { toId: shelter._id } : { toLat, toLng }),
          mode,
        },
      });
      setActiveShelterRoute({
        shelter: {
          ...shelter,
          lat: toLat,
          lng: toLng,
        },
        mode,
        ...res.data,
      });
      setNearestOpen(false);
    } catch {
      showToast('Could not compute shelter route right now.', 'error');
    }
  }, [sos, shelterMode, showToast]);

  // Join SOS socket room & subscribe to live updates
  useEffect(() => {
    if (!socket || !connected || !sos?._id) return undefined;

    socket.emit(SOCKET_EVENTS.SOS_JOIN, {
      sosId: sos._id,
      token: queryToken || undefined,
    });

    const handleStatus = (data) => {
      if (String(data.sosId) !== String(sos._id)) return;
      setSos((prev) =>
        prev
          ? {
              ...prev,
              status: data.status,
              resolvedReason: data.resolvedReason || prev.resolvedReason,
              statusHistory: [
                ...(prev.statusHistory || []),
                { status: data.status, at: data.at || new Date().toISOString() },
              ],
            }
          : prev
      );
    };

    const handleMessage = (data) => {
      if (String(data.sosId) !== String(sos._id)) return;
      setSos((prev) =>
        prev
          ? {
              ...prev,
              messages: [{ text: data.text, at: data.at || new Date().toISOString() }, ...(prev.messages || [])],
            }
          : prev
      );
      showToast(`Team message: ${data.text}`, 'info');
    };

    const handleSafety = (data) => {
      if (String(data.sosId) !== String(sos._id)) return;
      setSos((prev) =>
        prev
          ? {
              ...prev,
              safetyStatus: data.safetyStatus,
              safetyNote: data.note || '',
              safetyUpdatedAt: data.at || new Date().toISOString(),
            }
          : prev
      );
    };

    const handleResolved = (data) => {
      if (String(data._id) !== String(sos._id)) return;
      fetchSOS();
    };

    const handleVolunteerUpdate = (data) => {
      if (String(data.sosId) !== String(sos._id)) return;
      setSos((prev) =>
        prev
          ? {
              ...prev,
              volunteers: (prev.volunteers || []).map((v) =>
                String(v.id) === String(data.volunteerId)
                  ? { ...v, status: data.status || v.status, eta: data.eta ?? v.eta }
                  : v
              ),
            }
          : prev
      );
    };

    const handleMissionLocation = (data) => {
      if (String(data.sourceId) !== String(sos._id) && !sos.volunteers?.some((v) => String(v.missionId) === String(data.missionId))) {
        return;
      }
      if (data.routeGeometry) {
        setRouteGeometry(data.routeGeometry);
      }
      setVolunteerOfflineNotice(false);
      setSos((prev) => {
        if (!prev) return prev;
        const etaStr = data.etaSeconds ? `~${Math.max(1, Math.round(data.etaSeconds / 60))} min` : null;
        return {
          ...prev,
          volunteers: (prev.volunteers || []).map((v) =>
            String(v.id) === String(data.volunteerId)
              ? {
                  ...v,
                  offline: false,
                  eta: etaStr || v.eta,
                  etaSeconds: data.etaSeconds ?? v.etaSeconds,
                  distanceMeters: data.distanceMeters ?? v.distanceMeters,
                  location: {
                    lat: data.lat,
                    lng: data.lng,
                    heading: data.heading,
                    updatedAt: data.updatedAt,
                  },
                }
              : v
          ),
        };
      });
    };

    const handleVolunteerOffline = (data) => {
      if (String(data.sourceId) !== String(sos._id)) return;
      setVolunteerOfflineNotice(true);
      setSos((prev) =>
        prev
          ? {
              ...prev,
              volunteers: (prev.volunteers || []).map((v) =>
                String(v.id) === String(data.userId)
                  ? { ...v, offline: true, lastSeenAt: data.lastSeenAt }
                  : v
              ),
            }
          : prev
      );
    };

    const handleVolunteerOnline = (data) => {
      if (String(data.sourceId) !== String(sos._id)) return;
      setVolunteerOfflineNotice(false);
      setSos((prev) =>
        prev
          ? {
              ...prev,
              volunteers: (prev.volunteers || []).map((v) =>
                String(v.id) === String(data.userId) ? { ...v, offline: false } : v
              ),
            }
          : prev
      );
    };

    const handleMissionStatus = (data) => {
      if (String(data.sourceId) !== String(sos._id)) return;
      fetchSOS();
    };

    socket.on(SOCKET_EVENTS.SOS_STATUS, handleStatus);
    socket.on(SOCKET_EVENTS.SOS_MESSAGE, handleMessage);
    socket.on(SOCKET_EVENTS.SOS_SAFETY, handleSafety);
    socket.on(SOCKET_EVENTS.SOS_RESOLVED, handleResolved);
    socket.on(SOCKET_EVENTS.SOS_VOLUNTEER_UPDATE, handleVolunteerUpdate);
    socket.on(SOCKET_EVENTS.MISSION_LOCATION, handleMissionLocation);
    socket.on(SOCKET_EVENTS.MISSION_VOLUNTEER_OFFLINE, handleVolunteerOffline);
    socket.on(SOCKET_EVENTS.MISSION_VOLUNTEER_ONLINE, handleVolunteerOnline);
    socket.on(SOCKET_EVENTS.MISSION_STATUS, handleMissionStatus);

    return () => {
      socket.off(SOCKET_EVENTS.SOS_STATUS, handleStatus);
      socket.off(SOCKET_EVENTS.SOS_MESSAGE, handleMessage);
      socket.off(SOCKET_EVENTS.SOS_SAFETY, handleSafety);
      socket.off(SOCKET_EVENTS.SOS_RESOLVED, handleResolved);
      socket.off(SOCKET_EVENTS.SOS_VOLUNTEER_UPDATE, handleVolunteerUpdate);
      socket.off(SOCKET_EVENTS.MISSION_LOCATION, handleMissionLocation);
      socket.off(SOCKET_EVENTS.MISSION_VOLUNTEER_OFFLINE, handleVolunteerOffline);
      socket.off(SOCKET_EVENTS.MISSION_VOLUNTEER_ONLINE, handleVolunteerOnline);
      socket.off(SOCKET_EVENTS.MISSION_STATUS, handleMissionStatus);
    };
  }, [socket, connected, sos?._id, queryToken, fetchSOS, showToast]);

  // Re-sync on socket reconnect
  useEffect(() => {
    if (!onReconnect) return undefined;
    return onReconnect(() => {
      fetchSOS();
    });
  }, [onReconnect, fetchSOS]);

  // 10-minute gentle check-in prompt
  useEffect(() => {
    if (!sos || [SOS_STATUS.RESOLVED, SOS_STATUS.CANCELLED].includes(sos.status)) {
      setShowCheckIn(false);
      return undefined;
    }
    const check = () => {
      const ageMs = Date.now() - new Date(sos.createdAt).getTime();
      if (ageMs >= 10 * 60 * 1000 && !sos.safetyUpdatedAt) {
        setShowCheckIn(true);
      } else {
        setShowCheckIn(false);
      }
    };
    check();
    const timer = setInterval(check, 30_000);
    return () => clearInterval(timer);
  }, [sos]);

  // Continuous sender location sharing (throttled: 10s & 15m)
  useEffect(() => {
    if (
      !sharingLocation ||
      !sos?._id ||
      [SOS_STATUS.RESOLVED, SOS_STATUS.CANCELLED].includes(sos.status) ||
      !navigator.geolocation
    ) {
      return undefined;
    }

    const watchId = navigator.geolocation.watchPosition(
      async (pos) => {
        const { latitude: lat, longitude: lng, accuracy } = pos.coords;
        const now = Date.now();
        const prev = lastSentLocRef.current;

        if (prev.ts && now - prev.ts < 10_000) return;
        if (prev.lat != null && haversineMeters(prev.lat, prev.lng, lat, lng) < 15 && now - prev.ts < 30_000) {
          return;
        }

        lastSentLocRef.current = { lat, lng, ts: now };
        try {
          await api.post(`/sos/${sos._id}/location`, {
            lat,
            lng,
            accuracy,
            token: queryToken || undefined,
          });
        } catch {
          // Silent best-effort
        }
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 15_000 }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [sharingLocation, sos?._id, sos?.status, queryToken]);

  const handleSubmitSafety = async () => {
    if (!safetyModal.level || !sos?._id) return;
    setSubmittingSafety(true);
    try {
      const { data } = await api.post(`/sos/${sos._id}/safe`, {
        level: safetyModal.level,
        note: safetyNote.trim() || undefined,
        token: queryToken || undefined,
      });
      setSos(data);
      setSafetyModal({ open: false, level: null });
      setSafetyNote('');
      setShowCheckIn(false);
      showToast('Safety status updated. Emergency team notified.', 'success');
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to update safety status', 'error');
    } finally {
      setSubmittingSafety(false);
    }
  };

  const handleCancelSOS = async () => {
    if (!cancelReason.trim() || !sos?._id) return;
    setCancelling(true);
    try {
      const { data } = await api.post(`/sos/${sos._id}/cancel`, {
        reason: cancelReason.trim(),
        token: queryToken || undefined,
      });
      setSos(data);
      setCancelModalOpen(false);
      setCancelReason('');
      showToast('SOS cancelled.', 'info');
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to cancel SOS', 'error');
    } finally {
      setCancelling(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-8 space-y-4">
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  if (error || !sos) {
    return (
      <div className="max-w-lg mx-auto px-4 py-12 text-center space-y-4">
        <AlertOctagon className="w-12 h-12 text-red-500 mx-auto" />
        <h1 className="text-xl font-bold text-navy dark:text-white">SOS Tracking Unavailable</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">{error || 'SOS not found.'}</p>
        <Link
          to="/"
          className="inline-block px-5 py-2.5 rounded-xl bg-primary text-white text-sm font-semibold"
        >
          Go Home
        </Link>
      </div>
    );
  }

  const isClosed = [SOS_STATUS.RESOLVED, SOS_STATUS.CANCELLED].includes(sos.status);
  const statusCopy = PLAIN_STATUS_MESSAGES[sos.status] || PLAIN_STATUS_MESSAGES.active;
  const currentStepIdx = TIMELINE_STEPS.reduce(
    (acc, step, idx) => (step.statuses.includes(sos.status) ? idx : acc),
    0
  );

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-5 pb-16">
      {/* 1. Header status card */}
      <section
        aria-live="polite"
        className={`rounded-2xl p-6 border shadow-sm ${
          isClosed
            ? 'bg-white dark:bg-navy-light border-gray-200 dark:border-white/10'
            : 'bg-gradient-to-br from-red-600 to-red-700 text-white border-red-500'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              {!isClosed && (
                <span className="relative flex h-3 w-3">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75" />
                  <span className="relative inline-flex rounded-full h-3 w-3 bg-white" />
                </span>
              )}
              <span className={`text-xs font-bold uppercase tracking-wider ${isClosed ? 'text-gray-500' : 'text-red-100'}`}>
                Live SOS Tracker
              </span>
            </div>
            <h1 className={`text-2xl font-extrabold ${isClosed ? 'text-navy dark:text-white' : 'text-white'}`}>
              {statusCopy.title}
            </h1>
            <p className={`text-sm ${isClosed ? 'text-gray-600 dark:text-gray-300' : 'text-red-100'}`}>
              {statusCopy.subtitle}
            </p>
          </div>
          <StatusPill status={sos.status} pulse={!isClosed} size="md" />
        </div>

        <div className={`mt-4 pt-3 border-t flex flex-wrap items-center justify-between gap-2 text-xs ${
          isClosed ? 'border-gray-100 dark:border-white/10 text-gray-500' : 'border-white/20 text-red-100'
        }`}>
          <span className="flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5" />
            {sos.address || 'Location captured'}
          </span>
          <RelativeTime date={sos.createdAt} prefix="Sent" />
        </div>
      </section>

      {/* 10-minute gentle check-in prompt */}
      {showCheckIn && (
        <section className="rounded-2xl p-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/60 space-y-3">
          <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-bold text-sm">
            <Clock className="w-4 h-4" />
            <span>Are you okay? It has been over 10 minutes since your SOS.</span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setSafetyModal({ open: true, level: SAFETY_STATUS.SAFE_NO_HELP })}
              className="py-2 px-2 rounded-xl bg-green-600 text-white text-xs font-bold"
            >
              I&apos;m safe
            </button>
            <button
              type="button"
              onClick={() => setSafetyModal({ open: true, level: SAFETY_STATUS.SAFE_NEEDS_HELP })}
              className="py-2 px-2 rounded-xl bg-amber-500 text-white text-xs font-bold"
            >
              Need help
            </button>
            <button
              type="button"
              onClick={() => setSafetyModal({ open: true, level: SAFETY_STATUS.IN_DANGER })}
              className="py-2 px-2 rounded-xl bg-red-600 text-white text-xs font-bold"
            >
              Still in danger
            </button>
          </div>
        </section>
      )}

      {/* 2. Mission timeline */}
      <section className="rounded-2xl p-5 bg-white dark:bg-navy-light border border-gray-200 dark:border-white/10">
        <h2 className="text-sm font-bold text-navy dark:text-white mb-4">Response Progress</h2>
        <MissionTimeline
          variant="vertical"
          audience="sender"
          currentStatus={sos.status}
          statusHistory={sos.statusHistory || []}
        />
      </section>

      {/* 2b. Live Responder Map */}
      {!isClosed && (sos.lastKnownLocation?.lat != null || sos.location?.coordinates?.length === 2) && (
        <section className="rounded-2xl p-4 bg-white dark:bg-navy-light border border-gray-200 dark:border-white/10 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-navy dark:text-white">Live Responder Map</h2>
            <span className="text-xs text-gray-500 dark:text-gray-400">
              {(sos.volunteers || []).some((v) => v.location?.lat != null)
                ? 'Live tracking active'
                : 'Map updates when responder is en route'}
            </span>
          </div>

          {volunteerOfflineNotice && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300 font-medium">
              Your volunteer&apos;s location is temporarily unavailable. Help has not been cancelled.
            </div>
          )}

          <LiveMissionMap
            height="280px"
            target={{
              lat: sos.lastKnownLocation?.lat ?? sos.location?.coordinates?.[1],
              lng: sos.lastKnownLocation?.lng ?? sos.location?.coordinates?.[0],
              label: 'Your SOS Location',
              address: sos.address,
            }}
            volunteers={(sos.volunteers || [])
              .filter((v) => v.location?.lat != null && v.location?.lng != null)
              .map((v) => ({
                id: v.id,
                name: v.firstName,
                lat: v.location.lat,
                lng: v.location.lng,
                heading: v.location.heading,
                updatedAt: v.location.updatedAt,
                etaSeconds: v.etaSeconds,
                distanceMeters: v.distanceMeters,
                offline: v.offline || v.presence === 'offline',
                lastSeenAt: v.lastSeenAt,
              }))}
            routeGeometry={routeGeometry}
            shelter={activeShelterRoute?.shelter || null}
            shelterRouteGeometry={activeShelterRoute?.geometry || null}
          />
        </section>
      )}

      {/* 2c. Nearest Safe Place Card */}
      {!isClosed && nearestShelters.length > 0 && (() => {
        const top = nearestShelters[0];
        const [toLng, toLat] = top.location?.coordinates || [];
        const fromLat = sos.lastKnownLocation?.lat ?? sos.location?.coordinates?.[1];
        const fromLng = sos.lastKnownLocation?.lng ?? sos.location?.coordinates?.[0];
        const gmapsUrl = buildGoogleMapsDirectionsUrl({
          fromLat,
          fromLng,
          toLat,
          toLng,
          mode: shelterMode,
        });
        return (
          <section className="rounded-2xl p-5 bg-white dark:bg-navy-light border border-emerald-200 dark:border-emerald-800/50 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  Nearest Safe Place
                </span>
                <h2 className="text-base font-bold text-navy dark:text-white mt-0.5">
                  {top.name}, {formatShelterDistance(top.routedDistanceMeters ?? top.distanceMeters)}
                </h2>
                {top.address && (
                  <p className="text-xs text-gray-500 dark:text-gray-400">{top.address}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setNearestOpen(true)}
                className="px-3 py-1.5 rounded-xl bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 text-xs font-bold shrink-0"
              >
                See all ({nearestShelters.length})
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleShowShelterRoute(top, shelterMode)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
              >
                <Navigation className="w-3.5 h-3.5" />
                <span>Show route here</span>
              </button>
              <a
                href={gmapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-gray-200 dark:border-white/15 text-navy dark:text-white text-xs font-semibold"
              >
                <span>Open in Google Maps</span>
              </a>
            </div>
          </section>
        );
      })()}

      {/* 3. Assigned Volunteers */}
      <section className="rounded-2xl p-5 bg-white dark:bg-navy-light border border-gray-200 dark:border-white/10 space-y-3">
        <h2 className="text-sm font-bold text-navy dark:text-white">Assigned Responders</h2>
        {!sos.volunteers || sos.volunteers.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">
            No responder has accepted yet. Our team is assigning the nearest volunteer.
          </p>
        ) : (
          <div className="space-y-3">
            {sos.volunteers.map((vol) => (
              <div
                key={vol.id}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-gray-50 dark:bg-navy border border-gray-100 dark:border-white/5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-navy dark:text-white text-sm">{vol.firstName}</span>
                    <StatusPill status={vol.status} />
                  </div>
                  {vol.skills?.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {vol.skills.slice(0, 4).map((skill) => (
                        <span
                          key={skill}
                          className="px-2 py-0.5 rounded-md bg-gray-200/70 dark:bg-white/10 text-[11px] font-medium text-gray-700 dark:text-gray-300"
                        >
                          {skill}
                        </span>
                      ))}
                    </div>
                  )}
                  {vol.eta && (
                    <p className="text-xs text-blue-600 dark:text-blue-400 mt-1 flex items-center gap-1">
                      <Navigation className="w-3 h-3" /> ETA: {vol.eta}
                    </p>
                  )}
                </div>
                {sos.shareVolunteerContact && vol.phone && (
                  <a
                    href={`tel:${vol.phone}`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-green-600 text-white text-xs font-bold shrink-0"
                  >
                    <Phone className="w-3.5 h-3.5" /> Call
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 4. Admin messages feed */}
      {sos.messages && sos.messages.length > 0 && (
        <section className="rounded-2xl p-5 bg-white dark:bg-navy-light border border-gray-200 dark:border-white/10 space-y-3">
          <h2 className="text-sm font-bold text-navy dark:text-white flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-primary" />
            Messages from Emergency Team
          </h2>
          <div className="space-y-2">
            {sos.messages.map((m, idx) => (
              <div
                key={idx}
                className="p-3 rounded-xl bg-blue-50 dark:bg-blue-900/20 border border-blue-100 dark:border-blue-800/40"
              >
                <p className="text-sm font-medium text-navy dark:text-white">{m.text}</p>
                <RelativeTime date={m.at} className="text-[11px] text-gray-500 dark:text-gray-400 mt-1 block" />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 5. Safety Panel ("I'm Safe") */}
      {!isClosed && (
        <section className="rounded-2xl p-5 bg-white dark:bg-navy-light border border-gray-200 dark:border-white/10 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-navy dark:text-white">Update Your Safety Status</h2>
            <StatusPill status={sos.safetyStatus || SAFETY_STATUS.IN_DANGER} />
          </div>
          {sos.safetyUpdatedAt && (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Last updated <RelativeTime date={sos.safetyUpdatedAt} />
              {sos.safetyNote ? ` — "${sos.safetyNote}"` : ''}
            </p>
          )}
          <div className="grid grid-cols-1 gap-2.5">
            <button
              type="button"
              onClick={() => setSafetyModal({ open: true, level: SAFETY_STATUS.SAFE_NO_HELP })}
              className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-green-600 hover:bg-green-700 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <ShieldCheck className="w-5 h-5" />
              I&apos;m safe, no help needed
            </button>
            <button
              type="button"
              onClick={() => setSafetyModal({ open: true, level: SAFETY_STATUS.SAFE_NEEDS_HELP })}
              className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <ShieldAlert className="w-5 h-5" />
              I&apos;m safe, but still need help
            </button>
            <button
              type="button"
              onClick={() => setSafetyModal({ open: true, level: SAFETY_STATUS.IN_DANGER })}
              className="w-full min-h-[48px] px-4 py-3 rounded-xl border-2 border-red-500 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 font-bold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <AlertOctagon className="w-5 h-5" />
              I&apos;m still in danger
            </button>
          </div>
        </section>
      )}

      {/* 6. Location sharing toggle & Cancel SOS */}
      {!isClosed && (
        <section className="rounded-2xl p-4 bg-white dark:bg-navy-light border border-gray-200 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <label className="flex items-center gap-2.5 cursor-pointer text-sm text-navy dark:text-gray-200">
            <input
              type="checkbox"
              checked={sharingLocation}
              onChange={(e) => setSharingLocation(e.target.checked)}
              className="w-4 h-4 rounded accent-primary"
            />
            <span>Keep sharing my location with responders</span>
          </label>
          <button
            type="button"
            onClick={() => setCancelModalOpen(true)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-500 hover:text-red-600 dark:text-gray-400 dark:hover:text-red-400 self-start sm:self-auto"
          >
            <XCircle className="w-4 h-4" />
            Cancel SOS
          </button>
        </section>
      )}

      {/* 7. Emergency footer */}
      <footer className="rounded-2xl p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/50 flex items-center justify-between gap-3">
        <span className="text-xs font-semibold text-red-800 dark:text-red-300">
          If you can, also call emergency services directly
        </span>
        <a
          href="tel:112"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-bold shrink-0"
        >
          <Phone className="w-3.5 h-3.5" /> Call 112
        </a>
      </footer>

      {/* Safety Confirm Modal */}
      <Modal
        open={safetyModal.open}
        onClose={() => setSafetyModal({ open: false, level: null })}
        title="Confirm Safety Update"
        subtitle="Your status will be sent to the emergency team immediately."
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
              Optional note (max 200 characters)
            </label>
            <textarea
              rows={3}
              maxLength={200}
              value={safetyNote}
              onChange={(e) => setSafetyNote(e.target.value)}
              placeholder="e.g., Reached neighbor's house, everyone is okay"
              className="w-full rounded-xl border border-gray-200 dark:border-white/10 bg-white dark:bg-navy p-3 text-sm text-navy dark:text-white focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setSafetyModal({ open: false, level: null })}
              className="px-4 py-2 rounded-xl border border-gray-200 dark:border-white/10 text-sm font-semibold"
            >
              Back
            </button>
            <button
              type="button"
              onClick={handleSubmitSafety}
              disabled={submittingSafety}
              className="px-4 py-2 rounded-xl bg-primary text-white text-sm font-bold disabled:opacity-60"
            >
              {submittingSafety ? 'Sending...' : 'Confirm'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Cancel SOS Modal */}
      <Modal
        open={cancelModalOpen}
        onClose={() => setCancelModalOpen(false)}
        title="Cancel SOS Request"
        subtitle="Please tell us why you are cancelling so responders can stand down."
      >
        <div className="space-y-4">
          <input
            type="text"
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="e.g., Pressed by mistake / situation resolved"
            className="w-full rounded-xl border border-gray-200 dark:border-white/10 bg-white dark:bg-navy p-3 text-sm text-navy dark:text-white focus:outline-none focus:ring-2 focus:ring-primary"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCancelModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-gray-200 dark:border-white/10 text-sm font-semibold"
            >
              Keep Active
            </button>
            <button
              type="button"
              onClick={handleCancelSOS}
              disabled={cancelling || cancelReason.trim().length < 2}
              className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-bold disabled:opacity-60"
            >
              {cancelling ? 'Cancelling...' : 'Cancel SOS'}
            </button>
          </div>
        </div>
      </Modal>

      <NearestSheltersSheet
        open={nearestOpen}
        onClose={() => setNearestOpen(false)}
        shelters={nearestShelters}
        userLocation={{
          lat: sos.lastKnownLocation?.lat ?? sos.location?.coordinates?.[1],
          lng: sos.lastKnownLocation?.lng ?? sos.location?.coordinates?.[0],
        }}
        mode={shelterMode}
        onModeChange={(nextMode) => {
          setShelterMode(nextMode);
          if (activeShelterRoute?.shelter) {
            handleShowShelterRoute(activeShelterRoute.shelter, nextMode);
          }
        }}
        onShowRoute={handleShowShelterRoute}
        activeRouteShelterId={activeShelterRoute?.shelter?._id}
      />

      <Toast message={toast.message} type={toast.type} onClose={hideToast} />
    </div>
  );
}
