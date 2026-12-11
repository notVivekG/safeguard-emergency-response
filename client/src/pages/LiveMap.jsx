import React, { useState, useEffect, useContext, useCallback } from 'react';
import MapView from '../components/MapView';
import useIncidents from '../hooks/useIncidents';
import IncidentCard from '../components/IncidentCard';
import Toast from '../components/Toast';
import NearestSheltersSheet from '../components/map/NearestSheltersSheet';
import { SocketContext } from '../context/SocketContext';
import { AuthContext } from '../context/AuthContext';
import api from '../services/api';
import { SOCKET_EVENTS, SHELTER_TYPE } from '../constants/statuses';
import { SHELTER_TYPE_META, formatShelterDistance, formatShelterEta } from '../utils/shelterHelpers';
import useGeolocation from '../hooks/useGeolocation';
import PageWrapper from '../components/PageWrapper';

const LiveMap = () => {
  const [filters, setFilters] = useState({});
  const { incidents: fetchedIncidents, loading } = useIncidents(filters);
  const [incidents, setIncidents] = useState([]);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [showVolunteers, setShowVolunteers] = useState(false);
  const [missionVolunteers, setMissionVolunteers] = useState([]);
  const [showShelters, setShowShelters] = useState(true);
  const [shelterTypeFilter, setShelterTypeFilter] = useState('');
  const [shelters, setShelters] = useState([]);
  const [nearestOpen, setNearestOpen] = useState(false);
  const [nearestShelters, setNearestShelters] = useState([]);
  const [nearestLoading, setNearestLoading] = useState(false);
  const [nearestError, setNearestError] = useState('');
  const [routeMode, setRouteMode] = useState('driving');
  const [activeShelterRoute, setActiveShelterRoute] = useState(null);
  const [showSidebar, setShowSidebar] = useState(false);
  const { socket } = useContext(SocketContext);
  const { user } = useContext(AuthContext);
  const [toastMsg, setToastMsg] = useState(null);
  const { location: userLocation } = useGeolocation();
  const isAdmin = user?.role === 'admin';

  useEffect(() => { document.title = 'Live Map — SafeGuard'; }, []);

  const clearFilters = () => setFilters({});

  // Sync fetched incidents into local state so we can update via socket
  useEffect(() => {
    setIncidents(fetchedIncidents);
  }, [fetchedIncidents]);

  // Real-time socket updates
  useEffect(() => {
    if (!socket) return;
    socket.on('incident:new', (newIncident) => {
      setToastMsg(`New ${newIncident.type} alert: ${newIncident.title}`);
      setIncidents(prev => [newIncident, ...prev]);
    });
    socket.on('incident:updated', (updated) => {
      setIncidents(prev => prev.map(i => i._id === updated._id ? updated : i));
    });
    socket.on('incident:deleted', ({ _id }) => {
      setIncidents(prev => prev.filter(i => i._id !== _id));
    });

    const handleMissionLocation = (data) => {
      if (!isAdmin) return;
      setMissionVolunteers((prev) => {
        const idx = prev.findIndex((v) => String(v.missionId) === String(data.missionId));
        const nextItem = {
          missionId: data.missionId,
          id: data.volunteerId,
          name: data.volunteerName || 'Volunteer',
          lat: data.lat,
          lng: data.lng,
          etaSeconds: data.etaSeconds,
          distanceMeters: data.distanceMeters,
          offline: false,
        };
        if (idx === -1) return [...prev, nextItem];
        const copy = [...prev];
        copy[idx] = { ...copy[idx], ...nextItem };
        return copy;
      });
    };

    const handleVolOffline = (data) => {
      if (!isAdmin) return;
      setMissionVolunteers((prev) =>
        prev.map((v) => (String(v.id) === String(data.userId) ? { ...v, offline: true } : v))
      );
    };

    const handleVolOnline = (data) => {
      if (!isAdmin) return;
      setMissionVolunteers((prev) =>
        prev.map((v) => (String(v.id) === String(data.userId) ? { ...v, offline: false } : v))
      );
    };

    socket.on(SOCKET_EVENTS.MISSION_LOCATION, handleMissionLocation);
    socket.on(SOCKET_EVENTS.MISSION_VOLUNTEER_OFFLINE, handleVolOffline);
    socket.on(SOCKET_EVENTS.MISSION_VOLUNTEER_ONLINE, handleVolOnline);

    const handleShelterUpdated = () => {
      if (showShelters) {
        api.get('/shelters', { params: shelterTypeFilter ? { type: shelterTypeFilter } : {} })
          .then((res) => setShelters(res.data || []))
          .catch(() => {});
      }
    };
    socket.on(SOCKET_EVENTS.SHELTER_UPDATED, handleShelterUpdated);

    return () => {
      socket.off('incident:new');
      socket.off('incident:updated');
      socket.off('incident:deleted');
      socket.off(SOCKET_EVENTS.MISSION_LOCATION, handleMissionLocation);
      socket.off(SOCKET_EVENTS.MISSION_VOLUNTEER_OFFLINE, handleVolOffline);
      socket.off(SOCKET_EVENTS.MISSION_VOLUNTEER_ONLINE, handleVolOnline);
      socket.off(SOCKET_EVENTS.SHELTER_UPDATED, handleShelterUpdated);
    };
  }, [socket, isAdmin, showShelters, shelterTypeFilter]);

  useEffect(() => {
    if (!showShelters) return;
    api.get('/shelters', { params: shelterTypeFilter ? { type: shelterTypeFilter } : {} })
      .then((res) => setShelters(res.data || []))
      .catch(() => {});
  }, [showShelters, shelterTypeFilter]);

  const fetchNearestForCoords = useCallback(async (lat, lng, type = shelterTypeFilter) => {
    setNearestLoading(true);
    setNearestError('');
    try {
      const res = await api.get('/shelters/nearest', {
        params: { lat, lng, limit: 5, ...(type ? { type } : {}) },
      });
      setNearestShelters(res.data || []);
      if (!showShelters) setShowShelters(true);
    } catch (err) {
      setNearestError(err.response?.data?.message || 'Failed to find nearest safe places.');
    } finally {
      setNearestLoading(false);
    }
  }, [shelterTypeFilter, showShelters]);

  const handleFindNearest = () => {
    setNearestOpen(true);
    if (userLocation?.lat != null && userLocation?.lng != null) {
      fetchNearestForCoords(userLocation.lat, userLocation.lng);
      return;
    }
    if (!('geolocation' in navigator)) {
      setNearestError('Geolocation is not supported by your browser.');
      return;
    }
    setNearestLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        fetchNearestForCoords(pos.coords.latitude, pos.coords.longitude);
      },
      () => {
        setNearestLoading(false);
        setNearestError('Please allow location access to find the nearest safe place.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleShowShelterRoute = useCallback(async (shelter, mode = routeMode) => {
    const fromLat = userLocation?.lat;
    const fromLng = userLocation?.lng;
    const [toLng, toLat] = shelter.location?.coordinates || [];
    if (fromLat == null || fromLng == null) {
      setToastMsg('Allow location access to display an in-app route.');
      return;
    }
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
        shelter,
        mode,
        ...res.data,
      });
    } catch {
      setToastMsg('Could not compute route right now.');
    }
  }, [userLocation, routeMode]);

  const handleRouteModeChange = (nextMode) => {
    setRouteMode(nextMode);
    if (activeShelterRoute?.shelter) {
      handleShowShelterRoute(activeShelterRoute.shelter, nextMode);
    }
  };

  useEffect(() => {
    if (!isAdmin || !showVolunteers) return;
    api.get('/missions/active-locations')
      .then((res) => {
        const list = (res.data || [])
          .filter((m) => m.volunteerLocation?.lat != null && m.volunteerLocation?.lng != null)
          .map((m) => ({
            missionId: m._id,
            id: m.volunteer?._id || m.volunteer,
            name: m.volunteer?.name || 'Volunteer',
            presence: m.volunteer?.presence,
            offline: m.volunteer?.presence === 'offline',
            lat: m.volunteerLocation.lat,
            lng: m.volunteerLocation.lng,
            etaSeconds: m.etaSeconds,
            distanceMeters: m.distanceMeters,
          }));
        setMissionVolunteers(list);
      })
      .catch(() => {});
  }, [isAdmin, showVolunteers]);

  return (
    <PageWrapper className="relative flex h-[calc(100vh-64px)] flex-col overflow-hidden md:flex-row">
      {/* Backdrop overlay on mobile */}
      {showSidebar && (
        <div 
          onClick={() => setShowSidebar(false)} 
          className="fixed inset-0 bg-black/50 z-40 md:hidden mt-16"
        />
      )}

      {/* Sidebar */}
      <div className={`fixed md:relative top-16 md:top-0 bottom-0 left-0 z-50 md:z-10 w-80 max-w-[80vw] md:max-w-none bg-white dark:bg-navy-light shadow-xl flex flex-col h-[calc(100vh-80px)] md:h-full border-r border-gray-200 dark:border-gray-800 transition-transform duration-300 ${
        showSidebar ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
      }`}>
        <div className="p-4 border-b border-gray-200 dark:border-gray-800">
          <h2 className="text-xl font-bold text-navy dark:text-white mb-4">Filters</h2>
          
          <select 
            className="w-full p-2 mb-3 bg-gray-50 dark:bg-navy border border-gray-300 dark:border-gray-700 rounded-lg text-sm text-navy dark:text-white outline-none focus:ring-2 focus:ring-primary h-11"
            onChange={(e) => setFilters(prev => ({...prev, type: e.target.value}))}
          >
            <option value="">All Incident Types</option>
            <option value="fire">Fire</option>
            <option value="flood">Flood</option>
            <option value="earthquake">Earthquake</option>
            <option value="accident">Accident</option>
            <option value="medical">Medical</option>
          </select>

          <select 
            className="w-full p-2 bg-gray-50 dark:bg-navy border border-gray-300 dark:border-gray-700 rounded-lg text-sm text-navy dark:text-white outline-none focus:ring-2 focus:ring-primary h-11"
            onChange={(e) => setFilters(prev => ({...prev, severity: e.target.value}))}
          >
            <option value="">All Severities</option>
            <option value="high">High Severity</option>
            <option value="medium">Medium Severity</option>
            <option value="low">Low Severity</option>
          </select>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-gray-50 dark:bg-[#010409]">
          {loading ? (
            <div className="space-y-3 p-2">
              {[1, 2, 3, 4].map(i => (
                <div key={i} className="h-20 bg-gray-200 dark:bg-gray-700 rounded-lg animate-pulse"></div>
              ))}
            </div>
          ) : incidents.length === 0 ? (
             <div className="text-center py-8 px-4">
               <div className="text-4xl mb-3">🗺️</div>
               <p className="text-gray-500 text-sm">No incidents match your current filters.</p>
               <button onClick={clearFilters} className="mt-3 text-red-600 text-sm hover:underline">
                 Clear filters
               </button>
             </div>
          ) : (
            incidents.map(inc => (
              <IncidentCard key={inc._id} incident={inc} />
            ))
          )}
        </div>
      </div>

      {/* Main Map Area */}
      <div className="flex-1 relative h-full md:h-full z-0">
        {/* Top-right layer controls */}
        <div className="absolute top-4 right-4 z-[400] flex flex-wrap justify-end gap-2">
          <button
            onClick={() => setShowShelters((v) => !v)}
            className={`px-3.5 py-2 rounded-lg shadow-md font-bold text-sm transition-colors ${showShelters ? 'bg-emerald-600 text-white' : 'bg-white text-navy hover:bg-gray-100'} h-11`}
          >
            Shelters &amp; services
          </button>
          {isAdmin && (
            <button
              onClick={() => setShowVolunteers((v) => !v)}
              className={`px-3.5 py-2 rounded-lg shadow-md font-bold text-sm transition-colors ${showVolunteers ? 'bg-blue-600 text-white' : 'bg-white text-navy hover:bg-gray-100'} h-11`}
            >
              Volunteers on mission
            </button>
          )}
          <button 
            onClick={() => setShowHeatmap(!showHeatmap)}
            className={`px-3.5 py-2 rounded-lg shadow-md font-bold text-sm transition-colors ${showHeatmap ? 'bg-primary text-white' : 'bg-white text-navy hover:bg-gray-100'} h-11`}
          >
            Heatmap View
          </button>
        </div>

        {/* Shelter type filter chips */}
        {showShelters && (
          <div className="absolute top-16 right-4 z-[400] flex flex-wrap justify-end gap-1.5 max-w-md">
            <button
              type="button"
              onClick={() => setShelterTypeFilter('')}
              className={`px-2.5 py-1 rounded-full text-xs font-semibold shadow-sm transition-colors ${
                shelterTypeFilter === ''
                  ? 'bg-navy text-white'
                  : 'bg-white/95 text-gray-700 hover:bg-gray-100'
              }`}
            >
              All
            </button>
            {[SHELTER_TYPE.HOSPITAL, SHELTER_TYPE.POLICE, SHELTER_TYPE.FIRE_STATION, SHELTER_TYPE.RELIEF_CAMP, SHELTER_TYPE.SHELTER].map((t) => {
              const meta = SHELTER_TYPE_META[t];
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => setShelterTypeFilter(t === shelterTypeFilter ? '' : t)}
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold shadow-sm transition-colors ${
                    shelterTypeFilter === t
                      ? 'bg-navy text-white'
                      : 'bg-white/95 text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  {meta.emoji} {meta.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Active shelter route chip */}
        {activeShelterRoute && (
          <div className="absolute top-4 left-4 z-[400] px-3.5 py-2 rounded-xl bg-white/95 dark:bg-navy/95 backdrop-blur border border-emerald-500/40 shadow-lg flex items-center gap-3 text-xs">
            <div>
              <div className="font-bold text-navy dark:text-white">{activeShelterRoute.shelter.name}</div>
              <div className="text-emerald-600 dark:text-emerald-400 font-semibold">
                {formatShelterDistance(activeShelterRoute.distanceMeters)} · ~{formatShelterEta(activeShelterRoute.durationSeconds)} ({activeShelterRoute.mode})
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveShelterRoute(null)}
              className="text-gray-400 hover:text-gray-600 font-bold text-sm px-1"
            >
              ×
            </button>
          </div>
        )}

        {/* Prominent Find nearest safe place button */}
        <button
          type="button"
          onClick={handleFindNearest}
          className="fixed bottom-6 left-4 md:left-auto md:right-6 z-[500] bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-4 py-3 rounded-full shadow-2xl flex items-center gap-2 text-sm"
        >
          <span>🏥</span>
          <span>Find nearest safe place</span>
        </button>

        <MapView
          incidents={incidents}
          showHeatmap={showHeatmap}
          userLocation={userLocation}
          missionVolunteers={isAdmin && showVolunteers ? missionVolunteers : []}
          shelters={showShelters ? (nearestShelters.length > 0 && nearestOpen ? nearestShelters : shelters) : []}
          activeShelterRoute={activeShelterRoute}
          onShowShelterRoute={handleShowShelterRoute}
          routeMode={routeMode}
        />

        <NearestSheltersSheet
          open={nearestOpen}
          onClose={() => setNearestOpen(false)}
          shelters={nearestShelters}
          loading={nearestLoading}
          error={nearestError}
          userLocation={userLocation}
          mode={routeMode}
          onModeChange={handleRouteModeChange}
          onShowRoute={handleShowShelterRoute}
          activeRouteShelterId={activeShelterRoute?.shelter?._id}
        />
      </div>

      {/* Floating Toggle Sidebar Button on Mobile */}
      <button
        onClick={() => setShowSidebar(!showSidebar)}
        className="md:hidden fixed bottom-6 right-6 z-[500] bg-primary hover:bg-primary-dark text-white font-bold px-5 py-3 rounded-full shadow-2xl flex items-center gap-2 border border-primary-light h-12"
      >
        <span>📋</span>
        <span>{showSidebar ? 'Hide List' : 'Show List'}</span>
      </button>

      {toastMsg && (
        <Toast message={toastMsg} type="warning" onClose={() => setToastMsg(null)} />
      )}
    </PageWrapper>
  );
};

export default LiveMap;
