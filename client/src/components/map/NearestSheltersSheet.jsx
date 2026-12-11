import React from 'react';
import { X, Navigation, ExternalLink, Phone, MapPin, Footprints, Car } from 'lucide-react';
import {
  SHELTER_TYPE_META,
  formatShelterDistance,
  formatShelterEta,
  buildGoogleMapsDirectionsUrl,
} from '../../utils/shelterHelpers';

export default function NearestSheltersSheet({
  open,
  onClose,
  shelters = [],
  loading = false,
  error = '',
  userLocation = null,
  mode = 'driving',
  onModeChange,
  onShowRoute,
  activeRouteShelterId = null,
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-x-0 bottom-0 md:inset-x-auto md:bottom-4 md:left-4 md:w-96 z-[600] bg-white dark:bg-navy border border-gray-200 dark:border-white/10 rounded-t-2xl md:rounded-2xl shadow-2xl max-h-[75vh] flex flex-col">
      {/* Header */}
      <div className="p-4 border-b border-gray-100 dark:border-white/10 flex items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-navy dark:text-white">Nearest Safe Places</h3>
          <p className="text-xs text-gray-500 dark:text-gray-400">Hospitals, police, fire &amp; shelters</p>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Walking / Driving toggle */}
          <div className="inline-flex rounded-lg bg-gray-100 dark:bg-white/10 p-0.5">
            <button
              type="button"
              onClick={() => onModeChange?.('driving')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold transition-colors ${
                mode === 'driving'
                  ? 'bg-white dark:bg-navy text-navy dark:text-white shadow-sm'
                  : 'text-gray-500 dark:text-gray-400'
              }`}
              title="Driving"
            >
              <Car className="w-3.5 h-3.5" />
              <span>Drive</span>
            </button>
            <button
              type="button"
              onClick={() => onModeChange?.('walking')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold transition-colors ${
                mode === 'walking'
                  ? 'bg-white dark:bg-navy text-navy dark:text-white shadow-sm'
                  : 'text-gray-500 dark:text-gray-400'
              }`}
              title="Walking"
            >
              <Footprints className="w-3.5 h-3.5" />
              <span>Walk</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close nearest shelters"
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="p-3 overflow-y-auto space-y-3">
        {loading ? (
          <div className="space-y-2.5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-24 rounded-xl bg-gray-100 dark:bg-white/5 animate-pulse" />
            ))}
          </div>
        ) : error ? (
          <p className="text-sm text-red-600 dark:text-red-400 p-3">{error}</p>
        ) : shelters.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400 p-3 text-center">
            No safe places found within 15 km.
          </p>
        ) : (
          shelters.map((s) => {
            const meta = SHELTER_TYPE_META[s.type] || SHELTER_TYPE_META.shelter;
            const [destLng, destLat] = s.location?.coordinates || [];
            const etaSec = mode === 'walking' ? s.walkingDurationSeconds : s.drivingDurationSeconds;
            const dist = s.routedDistanceMeters ?? s.distanceMeters;
            const isActiveRoute = String(activeRouteShelterId) === String(s._id);
            const gmapsUrl = buildGoogleMapsDirectionsUrl({
              fromLat: userLocation?.lat,
              fromLng: userLocation?.lng,
              toLat: destLat,
              toLng: destLng,
              mode,
            });

            return (
              <div
                key={s._id}
                className={`rounded-xl p-3.5 border transition-colors space-y-2.5 ${
                  isActiveRoute
                    ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/20'
                    : 'border-gray-200 dark:border-white/10 bg-gray-50/60 dark:bg-white/5'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${meta.badgeClass}`}>
                        {meta.emoji} {meta.label}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          s.status === 'open'
                            ? 'bg-green-500/15 text-green-600 dark:text-green-400'
                            : s.status === 'full'
                              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                              : 'bg-gray-500/15 text-gray-500'
                        }`}
                      >
                        {s.status || 'open'}
                      </span>
                    </div>
                    <h4 className="font-bold text-sm text-navy dark:text-white mt-1 truncate">
                      {s.name}
                    </h4>
                    {s.address && (
                      <p className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1 truncate">
                        <MapPin className="w-3 h-3 shrink-0" />
                        <span className="truncate">{s.address}</span>
                      </p>
                    )}
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-xs font-bold text-navy dark:text-white">
                      {formatShelterDistance(dist)}
                    </div>
                    {etaSec != null && (
                      <div className="text-[11px] text-blue-600 dark:text-blue-400 font-semibold">
                        ~{formatShelterEta(etaSec)}
                      </div>
                    )}
                  </div>
                </div>

                {s.capacity > 0 && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-gray-500 dark:text-gray-400">
                      <span>Occupancy</span>
                      <span>{s.currentOccupancy || 0} / {s.capacity}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-gray-200 dark:bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full"
                        style={{ width: `${Math.min(100, Math.round(((s.currentOccupancy || 0) / s.capacity) * 100))}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => onShowRoute?.(s, mode)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>Show route here</span>
                  </button>

                  <a
                    href={gmapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white dark:bg-navy border border-gray-200 dark:border-white/15 hover:bg-gray-100 dark:hover:bg-white/10 text-navy dark:text-white text-xs font-semibold transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Google Maps</span>
                  </a>

                  {s.phone && (
                    <a
                      href={`tel:${s.phone}`}
                      title={`Call ${s.phone}`}
                      className="inline-flex items-center justify-center p-2 rounded-lg bg-green-600 hover:bg-green-700 text-white transition-colors"
                    >
                      <Phone className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
