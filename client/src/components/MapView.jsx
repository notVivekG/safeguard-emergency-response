import React, { useEffect, useState, useRef } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap, Circle } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.heat';
import {
  SHELTER_TYPE_META,
  formatShelterDistance,
  buildGoogleMapsDirectionsUrl,
} from '../utils/shelterHelpers';

// Marker color mapping
const getMarkerColor = (type) => {
  const colors = {
    fire: '#EF4444',
    flood: '#3B82F6',
    earthquake: '#F59E0B',
    accident: '#22C55E',
    medical: '#8B5CF6',
    other: '#6B7280'
  };
  return colors[type] || '#6B7280';
};

const createCustomIcon = (type) => {
  const color = getMarkerColor(type);
  return L.divIcon({
    className: '',
    html: `<div style="
      width: 16px; height: 16px;
      background: ${color};
      border: 2px solid white;
      border-radius: 50%;
      box-shadow: 0 2px 4px rgba(0,0,0,0.3);
    "></div>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8]
  });
};

const userIcon = L.divIcon({
  className: 'user-icon',
  html: `<div style="background-color: #2563EB; width: 14px; height: 14px; border-radius: 50%; border: 2px solid white; box-shadow: 0 0 8px #2563EB;"></div>`,
  iconSize: [14, 14],
  iconAnchor: [7, 7]
});

const getSeverityIntensity = (severity) => {
  const intensities = {
    critical: 1.0,
    high: 0.7,
    medium: 0.4,
    low: 0.2
  };
  return intensities[severity] || 0.2;
};

// Heatmap Layer Component
const HeatmapLayer = ({ data }) => {
  const map = useMap();
  useEffect(() => {
    if (!data || data.length === 0) return;
    const points = data.map(inc => [
      inc.location.coordinates[1], 
      inc.location.coordinates[0], 
      getSeverityIntensity(inc.severity)
    ]);
    const heat = L.heatLayer(points, { radius: 25, blur: 15 }).addTo(map);
    return () => {
      map.removeLayer(heat);
    };
  }, [map, data]);
  return null;
};

// FitBounds Component
const MapEffects = ({ incidents, center }) => {
  const map = useMap();
  useEffect(() => {
    if (center) {
      map.setView(center, 13);
    } else if (incidents && incidents.length > 0) {
      const bounds = L.latLngBounds(incidents.map(inc => [inc.location.coordinates[1], inc.location.coordinates[0]]));
      map.fitBounds(bounds, { padding: [50, 50] });
    }
  }, [map, incidents, center]);
  return null;
};

// Pick Location Event Tracker
const LocationPicker = ({ onLocationSelect }) => {
  const map = useMap();
  useEffect(() => {
    if(!onLocationSelect) return;
    map.on('click', (e) => {
      onLocationSelect({ lat: e.latlng.lat, lng: e.latlng.lng });
    });
    return () => map.off('click');
  }, [map, onLocationSelect]);
  return null;
};

const createVolunteerMarkerIcon = (name, isOffline) => {
  const initials = (name || 'V')
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const bg = isOffline ? '#6B7280' : '#2563EB';
  return L.divIcon({
    className: '',
    html: `<div style="width:28px;height:28px;border-radius:9999px;background:${bg};color:#fff;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);">${initials}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
};

const createShelterIcon = (type) => {
  const meta = SHELTER_TYPE_META[type] || SHELTER_TYPE_META.shelter;
  return L.divIcon({
    className: '',
    html: `<div style="width:30px;height:30px;border-radius:10px;background:${meta.color};color:#fff;font-size:15px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);">${meta.emoji}</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });
};

const MapView = ({
  incidents = [],
  showHeatmap = false,
  userLocation,
  onLocationSelect,
  pickedLocation,
  missionVolunteers = [],
  shelters = [],
  activeShelterRoute = null,
  onShowShelterRoute,
  routeMode = 'driving',
}) => {
  const defaultCenter = [20.5937, 78.9629]; // India center
  const mapRef = useRef(null);

  return (
    <div className="h-full w-full rounded-lg overflow-hidden relative z-0">
      <MapContainer 
        ref={mapRef}
        center={userLocation || defaultCenter} 
        zoom={5} 
        style={{ height: '100%', width: '100%', minHeight: '400px' }}
        zoomControl={false}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        
        <MapEffects incidents={incidents} center={userLocation || pickedLocation} />
        {onLocationSelect && <LocationPicker onLocationSelect={onLocationSelect} />}

        {showHeatmap && <HeatmapLayer data={incidents} />}
        
        {incidents.map(inc => (
          <Marker 
            key={inc._id} 
            position={[inc.location.coordinates[1], inc.location.coordinates[0]]}
            icon={createCustomIcon(inc.type)}
          >
            <Popup>
              <div className="p-1">
                <h4 className="font-bold">{inc.title}</h4>
                <p className="text-xs text-gray-600 mb-1">{inc.type.toUpperCase()}</p>
                <p className="text-xs mb-2">{inc.address}</p>
                <span className={`text-[10px] px-1 py-0.5 rounded text-white ${
                  inc.severity === 'high' ? 'bg-red-500' : inc.severity === 'medium' ? 'bg-yellow-500' : 'bg-green-500'
                }`}>{inc.severity.toUpperCase()}</span>
              </div>
            </Popup>
          </Marker>
        ))}

        {userLocation && (
          <>
            <Marker position={[userLocation.lat, userLocation.lng]} icon={userIcon}>
              <Popup>You are here</Popup>
            </Marker>
            <Circle center={[userLocation.lat, userLocation.lng]} radius={1000} pathOptions={{ color: '#2563EB', fillOpacity: 0.1, weight: 1 }} />
          </>
        )}

        {pickedLocation && (
           <Marker position={[pickedLocation.lat, pickedLocation.lng]} icon={createCustomIcon('other')} />
        )}

        {activeShelterRoute?.geometry?.coordinates?.length > 1 && (
          <Polyline
            positions={activeShelterRoute.geometry.coordinates.map(([lng, lat]) => [lat, lng])}
            pathOptions={{ color: '#10B981', weight: 5, opacity: 0.85 }}
          />
        )}

        {(shelters || []).map((s) => {
          const [sLng, sLat] = s.location?.coordinates || [];
          if (typeof sLat !== 'number' || typeof sLng !== 'number') return null;
          const meta = SHELTER_TYPE_META[s.type] || SHELTER_TYPE_META.shelter;
          const gmapsUrl = buildGoogleMapsDirectionsUrl({
            fromLat: userLocation?.lat,
            fromLng: userLocation?.lng,
            toLat: sLat,
            toLng: sLng,
            mode: routeMode,
          });
          return (
            <Marker key={s._id} position={[sLat, sLng]} icon={createShelterIcon(s.type)}>
              <Popup>
                <div className="p-1 text-xs space-y-1.5 min-w-[180px]">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold text-gray-900">{s.name}</span>
                    <span className="px-1.5 py-0.5 rounded bg-gray-100 text-[10px] font-bold uppercase">
                      {s.status || 'open'}
                    </span>
                  </div>
                  <div className="text-gray-600">
                    {meta.label}
                    {s.distanceMeters != null ? ` · ${formatShelterDistance(s.distanceMeters)}` : ''}
                  </div>
                  {s.capacity > 0 && (
                    <div className="space-y-0.5">
                      <div className="text-[11px] text-gray-500">
                        Capacity: {s.currentOccupancy || 0}/{s.capacity}
                      </div>
                      <div className="h-1.5 bg-gray-200 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-500"
                          style={{ width: `${Math.min(100, Math.round(((s.currentOccupancy || 0) / s.capacity) * 100))}%` }}
                        />
                      </div>
                    </div>
                  )}
                  {s.phone && (
                    <div>
                      <a href={`tel:${s.phone}`} className="text-blue-600 font-semibold underline">
                        Call {s.phone}
                      </a>
                    </div>
                  )}
                  <div className="flex gap-1.5 pt-1">
                    {onShowShelterRoute && (
                      <button
                        type="button"
                        onClick={() => onShowShelterRoute(s, routeMode)}
                        className="flex-1 px-2 py-1 rounded bg-blue-600 text-white font-semibold text-[11px]"
                      >
                        Show route
                      </button>
                    )}
                    <a
                      href={gmapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 px-2 py-1 rounded bg-gray-800 text-white font-semibold text-[11px] text-center"
                    >
                      Google Maps
                    </a>
                  </div>
                </div>
              </Popup>
            </Marker>
          );
        })}

        {(missionVolunteers || []).map((v) => {
          if (v.lat == null || v.lng == null) return null;
          const isOffline = Boolean(v.offline || v.presence === 'offline');
          const etaMin = v.etaSeconds ? `~${Math.max(1, Math.round(v.etaSeconds / 60))} min` : null;
          const distKm = v.distanceMeters != null ? `${(v.distanceMeters / 1000).toFixed(1)} km` : null;
          return (
            <Marker
              key={v.missionId || v.id}
              position={[v.lat, v.lng]}
              icon={createVolunteerMarkerIcon(v.name, isOffline)}
            >
              <Popup>
                <div className="p-1 text-xs space-y-1">
                  <div className="font-bold">{v.name || 'Volunteer'}</div>
                  <div className={isOffline ? 'text-gray-500' : 'text-blue-600 font-semibold'}>
                    {isOffline ? 'Offline' : 'On Mission'}
                  </div>
                  {(distKm || etaMin) && (
                    <div className="text-gray-600">{[distKm, etaMin].filter(Boolean).join(' · ')}</div>
                  )}
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>
    </div>
  );
};

export default MapView;
