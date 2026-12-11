import React, { useEffect, useState, useRef } from 'react';
import { MapContainer, TileLayer, Marker, Popup, useMap, Circle } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.heat';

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

const MapView = ({ incidents = [], showHeatmap = false, userLocation, onLocationSelect, pickedLocation, missionVolunteers = [] }) => {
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
