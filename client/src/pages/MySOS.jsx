import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ChevronRight, MapPin } from 'lucide-react';
import api from '../services/api';
import { StatusPill, RelativeTime, SkeletonCard, EmptyState } from '../components/ui';

export default function MySOS() {
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get('/sos/mine')
      .then((res) => setAlerts(res.data || []))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-navy dark:text-white">My SOS Requests</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Track live response status and update your safety.
        </p>
      </div>

      {loading ? (
        <div className="space-y-3">
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : alerts.length === 0 ? (
        <EmptyState
          icon={AlertTriangle}
          title="No SOS requests yet"
          description="If you ever send an emergency SOS, you can track its live status here."
        />
      ) : (
        <div className="space-y-3">
          {alerts.map((a) => (
            <Link
              key={a._id}
              to={`/sos/${a._id}`}
              className="block rounded-2xl p-4 bg-white dark:bg-navy-light border border-gray-200 dark:border-white/10 hover:border-primary/50 transition-colors"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <StatusPill status={a.status} pulse={a.status === 'active'} />
                    {a.safetyStatus && <StatusPill status={a.safetyStatus} />}
                  </div>
                  <p className="text-sm font-semibold text-navy dark:text-white flex items-center gap-1.5 truncate">
                    <MapPin className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                    <span className="truncate">{a.address || 'Location captured'}</span>
                  </p>
                  <RelativeTime date={a.createdAt} prefix="Sent" className="text-xs text-gray-500 dark:text-gray-400" />
                </div>
                <ChevronRight className="w-5 h-5 text-gray-400 shrink-0" />
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
