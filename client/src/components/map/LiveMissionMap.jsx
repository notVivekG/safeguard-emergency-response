import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import { Crosshair, Navigation } from 'lucide-react';
import 'leaflet/dist/leaflet.css';

function getInitials(name) {
  if (!name) return 'V';
  const parts = String(name).trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatDistance(meters) {
  if (meters == null) return null;
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function formatEta(seconds) {
  if (seconds == null) return null;
  const mins = Math.max(1, Math.round(seconds / 60));
  return `~${mins} min`;
}

function formatStaleLabel(updatedAt, offline, lastSeenAt) {
  const refDate = offline && lastSeenAt ? lastSeenAt : updatedAt;
  if (!refDate) return offline ? 'Offline' : 'Waiting for GPS...';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(refDate).getTime()) / 1000));
  if (diffSec > 300) return 'Location lost';
  if (offline) {
    const mins = Math.max(1, Math.floor(diffSec / 60));
    return `Offline · last seen ${mins} min ago`;
  }
  if (diffSec > 60) {
    const mins = Math.floor(diffSec / 60);
    return `Last seen ${mins} min ago`;
  }
  return 'Live';
}

function createTargetIcon() {
  return L.divIcon({
    className: '',
    html: `<div style="position:relative;width:24px;height:24px;display:flex;align-items:center;justify-content:center;">
      <span style="position:absolute;inset:0;border-radius:9999px;background:rgba(239,68,68,0.35);animation:ping 1.5s cubic-bezier(0,0,0.2,1) infinite;"></span>
      <span style="width:14px;height:14px;border-radius:9999px;background:#EF4444;border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);"></span>
    </div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

function createVolunteerIcon({ initials, heading, isStale }) {
  const bg = isStale ? '#6B7280' : '#2563EB';
  const ring = isStale ? 'rgba(107,114,128,0.25)' : 'rgba(37,99,235,0.25)';
  const cone =
    !isStale && typeof heading === 'number' && Number.isFinite(heading)
      ? `<div style="position:absolute;top:-10px;left:50%;transform:translateX(-50%) rotate(${heading}deg);transform-origin:50% 24px;width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-bottom:10px solid #2563EB;"></div>`
      : '';

  return L.divIcon({
    className: '',
    html: `<div style="position:relative;width:32px;height:32px;display:flex;align-items:center;justify-content:center;">
      ${cone}
      <div style="width:28px;height:28px;border-radius:9999px;background:${bg};color:#fff;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 0 0 4px ${ring}, 0 2px 6px rgba(0,0,0,0.35);">
        ${initials}
      </div>
    </div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });
}

function AnimatedVolunteerMarker({ volunteer, isStale }) {
  const markerRef = useRef(null);
  const currentPosRef = useRef({ lat: volunteer.lat, lng: volunteer.lng });
  const rafRef = useRef(null);

  const icon = useMemo(
    () =>
      createVolunteerIcon({
        initials: volunteer.initials || getInitials(volunteer.name),
        heading: volunteer.heading,
        isStale,
      }),
    [volunteer.initials, volunteer.name, volunteer.heading, isStale]
  );

  useEffect(() => {
    const marker = markerRef.current;
    if (!marker) {
      currentPosRef.current = { lat: volunteer.lat, lng: volunteer.lng };
      return;
    }

    const start = { ...currentPosRef.current };
    const end = { lat: volunteer.lat, lng: volunteer.lng };
    if (start.lat === end.lat && start.lng === end.lng) return;

    if (rafRef.current) cancelAnimationFrame(rafRef.current);

    const duration = 900;
    const startTime = performance.now();

    const step = (now) => {
      const t = Math.min(1, (now - startTime) / duration);
      // easeOutCubic
      const eased = 1 - Math.pow(1 - t, 3);
      const lat = start.lat + (end.lat - start.lat) * eased;
      const lng = start.lng + (end.lng - start.lng) * eased;
      currentPosRef.current = { lat, lng };
      marker.setLatLng([lat, lng]);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(step);
      }
    };

    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [volunteer.lat, volunteer.lng]);

  const staleText = formatStaleLabel(volunteer.updatedAt, volunteer.offline, volunteer.lastSeenAt);

  return (
    <Marker
      ref={markerRef}
      position={[currentPosRef.current.lat, currentPosRef.current.lng]}
      icon={icon}
    >
      <Popup>
        <div className="text-xs space-y-1 min-w-[140px]">
          <div className="font-bold text-gray-900">{volunteer.name || 'Responder'}</div>
          <div className={isStale ? 'text-gray-500' : 'text-blue-600 font-semibold'}>
            {staleText}
          </div>
          {(volunteer.distanceMeters != null || volunteer.etaSeconds != null) && (
            <div className="text-gray-600">
              {[formatDistance(volunteer.distanceMeters), formatEta(volunteer.etaSeconds)]
                .filter(Boolean)
                .join(' · ')}
            </div>
          )}
        </div>
      </Popup>
    </Marker>
  );
}

function MapBoundsController({ points, recenterTrigger }) {
  const map = useMap();
  const userInteractedRef = useRef(false);
  const didInitialFitRef = useRef(false);

  useEffect(() => {
    const markInteracted = () => {
      userInteractedRef.current = true;
    };
    map.on('dragstart', markInteracted);
    map.on('zoomstart', markInteracted);
    return () => {
      map.off('dragstart', markInteracted);
      map.off('zoomstart', markInteracted);
    };
  }, [map]);

  const fitToPoints = useCallback(() => {
    if (!points || points.length === 0) return;
    if (points.length === 1) {
      map.setView(points[0], 15, { animate: true });
    } else {
      const bounds = L.latLngBounds(points);
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 16, animate: true });
    }
  }, [map, points]);

  useEffect(() => {
    if (!didInitialFitRef.current && points.length > 0) {
      didInitialFitRef.current = true;
      fitToPoints();
    }
  }, [points, fitToPoints]);

  useEffect(() => {
    if (recenterTrigger > 0) {
      userInteractedRef.current = false;
      fitToPoints();
    }
  }, [recenterTrigger, fitToPoints]);

  return null;
}

export default function LiveMissionMap({
  target,
  volunteers = [],
  routeGeometry = null,
  shelter = null,
  shelterRouteGeometry = null,
  height = '320px',
  className = '',
}) {
  const [recenterTrigger, setRecenterTrigger] = useState(0);
  const [, setTick] = useState(0);

  // Re-evaluate stale status every 15s
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 15000);
    return () => clearInterval(id);
  }, []);

  const targetIcon = useMemo(() => createTargetIcon(), []);

  const validVolunteers = useMemo(
    () =>
      (volunteers || []).filter(
        (v) => typeof v.lat === 'number' && typeof v.lng === 'number'
      ),
    [volunteers]
  );

  const allPoints = useMemo(() => {
    const pts = [];
    if (target && typeof target.lat === 'number' && typeof target.lng === 'number') {
      pts.push([target.lat, target.lng]);
    }
    if (shelter && typeof shelter.lat === 'number' && typeof shelter.lng === 'number') {
      pts.push([shelter.lat, shelter.lng]);
    }
    for (const v of validVolunteers) {
      pts.push([v.lat, v.lng]);
    }
    return pts;
  }, [target, shelter, validVolunteers]);

  const polylinePositions = useMemo(() => {
    if (routeGeometry?.coordinates?.length > 1) {
      return routeGeometry.coordinates.map(([lng, lat]) => [lat, lng]);
    }
    if (
      target &&
      typeof target.lat === 'number' &&
      typeof target.lng === 'number' &&
      validVolunteers.length > 0
    ) {
      const primary = validVolunteers[0];
      return [
        [primary.lat, primary.lng],
        [target.lat, target.lng],
      ];
    }
    return null;
  }, [routeGeometry, target, validVolunteers]);

  const shelterIcon = useMemo(
    () =>
      L.divIcon({
        className: '',
        html: `<div style="width:28px;height:28px;border-radius:8px;background:#10B981;color:#fff;font-size:14px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);">🏥</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      }),
    []
  );

  const shelterPolylinePositions = useMemo(() => {
    if (shelterRouteGeometry?.coordinates?.length > 1) {
      return shelterRouteGeometry.coordinates.map(([lng, lat]) => [lat, lng]);
    }
    return null;
  }, [shelterRouteGeometry]);

  const defaultCenter = allPoints[0] || [20.5937, 78.9629];

  // Primary volunteer for floating chip
  const chipVolunteer = validVolunteers[0] || null;
  const chipParts = chipVolunteer
    ? [
        chipVolunteer.name || 'Responder',
        formatDistance(chipVolunteer.distanceMeters),
        formatEta(chipVolunteer.etaSeconds),
      ].filter(Boolean)
    : [];

  return (
    <div
      className={`relative rounded-2xl overflow-hidden border border-gray-200 dark:border-white/10 z-0 ${className}`}
      style={{ height }}
    >
      <MapContainer
        center={defaultCenter}
        zoom={14}
        style={{ height: '100%', width: '100%' }}
        zoomControl={false}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <MapBoundsController points={allPoints} recenterTrigger={recenterTrigger} />

        {target && typeof target.lat === 'number' && typeof target.lng === 'number' && (
          <Marker position={[target.lat, target.lng]} icon={targetIcon}>
            <Popup>
              <div className="text-xs space-y-0.5">
                <div className="font-bold text-red-600">{target.label || 'Emergency Location'}</div>
                {target.address && <div className="text-gray-600">{target.address}</div>}
              </div>
            </Popup>
          </Marker>
        )}

        {polylinePositions && (
          <Polyline
            positions={polylinePositions}
            pathOptions={{ color: '#2563EB', weight: 4, opacity: 0.75, dashArray: '8 6' }}
          />
        )}

        {shelterPolylinePositions && (
          <Polyline
            positions={shelterPolylinePositions}
            pathOptions={{ color: '#10B981', weight: 5, opacity: 0.85 }}
          />
        )}

        {shelter && typeof shelter.lat === 'number' && typeof shelter.lng === 'number' && (
          <Marker position={[shelter.lat, shelter.lng]} icon={shelterIcon}>
            <Popup>
              <div className="text-xs space-y-0.5">
                <div className="font-bold text-emerald-700">{shelter.name || 'Safe Place'}</div>
                {shelter.address && <div className="text-gray-600">{shelter.address}</div>}
              </div>
            </Popup>
          </Marker>
        )}

        {validVolunteers.map((vol) => {
          const updatedMs = vol.updatedAt ? new Date(vol.updatedAt).getTime() : 0;
          const isStale = Boolean(vol.offline) || (updatedMs > 0 && Date.now() - updatedMs > 60000);
          return <AnimatedVolunteerMarker key={vol.id} volunteer={vol} isStale={isStale} />;
        })}
      </MapContainer>

      {/* Floating ETA / Volunteer chip */}
      {chipParts.length > 0 && (
        <div className="absolute top-3 left-3 z-[400] px-3 py-1.5 rounded-xl bg-white/95 dark:bg-navy/95 backdrop-blur border border-gray-200 dark:border-white/10 shadow-md flex items-center gap-2 text-xs font-semibold text-navy dark:text-white">
          <Navigation className="w-3.5 h-3.5 text-blue-600 shrink-0" />
          <span>{chipParts.join(' · ')}</span>
        </div>
      )}

      {/* Re-center button */}
      {allPoints.length > 0 && (
        <button
          type="button"
          onClick={() => setRecenterTrigger((c) => c + 1)}
          title="Re-center map"
          aria-label="Re-center map"
          className="absolute bottom-3 right-3 z-[400] p-2.5 rounded-xl bg-white/95 dark:bg-navy/95 backdrop-blur border border-gray-200 dark:border-white/10 shadow-md text-navy dark:text-white hover:bg-gray-100 dark:hover:bg-white/10 transition-colors"
        >
          <Crosshair className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
