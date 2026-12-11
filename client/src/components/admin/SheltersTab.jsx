import React, { useState, useEffect, useContext } from 'react';
import { MapContainer, TileLayer, Marker, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { Plus, Upload, Trash2, Edit2, Minus, Plus as PlusIcon } from 'lucide-react';
import api from '../../services/api';
import { SocketContext } from '../../context/SocketContext';
import { SHELTER_TYPE, SOCKET_EVENTS } from '../../constants/statuses';
const SHELTER_TYPE_VALUES = Object.values(SHELTER_TYPE);
import { SHELTER_TYPE_META } from '../../utils/shelterHelpers';
import { Modal, Toast, useToast } from '../ui';
import 'leaflet/dist/leaflet.css';

const pickerIcon = L.divIcon({
  className: '',
  html: `<div style="width:20px;height:20px;border-radius:9999px;background:#EF4444;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.4);"></div>`,
  iconSize: [20, 20],
  iconAnchor: [10, 10],
});

function MapCoordinatePicker({ lat, lng, onChange }) {
  useMapEvents({
    click(e) {
      onChange(Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6)));
    },
  });
  return lat != null && lng != null ? <Marker position={[lat, lng]} icon={pickerIcon} /> : null;
}

const EMPTY_FORM = {
  name: '',
  type: 'shelter',
  lat: 28.367,
  lng: 79.415,
  address: '',
  phone: '',
  capacity: 100,
  currentOccupancy: 0,
  status: 'open',
  notes: '',
};

export default function SheltersTab() {
  const { socket } = useContext(SocketContext);
  const { toast, showToast, hideToast } = useToast();

  const [shelters, setShelters] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  // CSV Import state
  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [csvPreview, setCsvPreview] = useState([]);
  const [csvErrors, setCsvErrors] = useState([]);
  const [importing, setImporting] = useState(false);

  const fetchShelters = async () => {
    try {
      const res = await api.get('/shelters');
      setShelters(res.data || []);
    } catch {
      showToast('Failed to load shelters', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchShelters();
  }, []);

  useEffect(() => {
    if (!socket) return undefined;
    const handleUpdate = () => fetchShelters();
    socket.on(SOCKET_EVENTS.SHELTER_UPDATED, handleUpdate);
    return () => socket.off(SOCKET_EVENTS.SHELTER_UPDATED, handleUpdate);
  }, [socket]);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (s) => {
    setEditingId(s._id);
    setForm({
      name: s.name || '',
      type: s.type || 'shelter',
      lat: s.location?.coordinates?.[1] ?? 28.367,
      lng: s.location?.coordinates?.[0] ?? 79.415,
      address: s.address || '',
      phone: s.phone || '',
      capacity: s.capacity ?? 100,
      currentOccupancy: s.currentOccupancy ?? 0,
      status: s.status || 'open',
      notes: s.notes || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        lat: Number(form.lat),
        lng: Number(form.lng),
        capacity: Number(form.capacity) || 0,
        currentOccupancy: Number(form.currentOccupancy) || 0,
      };
      if (editingId) {
        await api.patch(`/shelters/${editingId}`, payload);
        showToast('Shelter updated', 'success');
      } else {
        await api.post('/shelters', payload);
        showToast('Shelter created', 'success');
      }
      setModalOpen(false);
      fetchShelters();
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to save shelter', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (id, status) => {
    try {
      await api.patch(`/shelters/${id}`, { status });
      setShelters((prev) => prev.map((s) => (s._id === id ? { ...s, status } : s)));
      showToast(`Shelter marked ${status}`, 'success');
    } catch {
      showToast('Failed to update status', 'error');
    }
  };

  const handleOccupancyStep = async (id, delta) => {
    try {
      const res = await api.patch(`/shelters/${id}/occupancy`, { delta });
      setShelters((prev) => prev.map((s) => (s._id === id ? res.data : s)));
    } catch {
      showToast('Failed to update occupancy', 'error');
    }
  };

  const handleDelete = async (id, name) => {
    if (!window.confirm(`Delete "${name}"?`)) return;
    try {
      await api.delete(`/shelters/${id}`);
      setShelters((prev) => prev.filter((s) => s._id !== id));
      showToast('Shelter deleted', 'success');
    } catch {
      showToast('Failed to delete shelter', 'error');
    }
  };

  const parseCsv = (raw) => {
    setCsvText(raw);
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const parsed = [];
    const errors = [];

    lines.forEach((line, idx) => {
      if (idx === 0 && line.toLowerCase().startsWith('name,')) return; // skip header
      const cols = line.split(',').map((c) => c.trim());
      if (cols.length < 4) {
        errors.push(`Line ${idx + 1}: expected at least name, type, lat, lng`);
        return;
      }
      const [name, type, latStr, lngStr, phone = '', capStr = '100'] = cols;
      const lat = parseFloat(latStr);
      const lng = parseFloat(lngStr);
      const capacity = parseInt(capStr, 10) || 100;
      const validType = SHELTER_TYPE_VALUES.includes(type) ? type : 'shelter';
      if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) {
        errors.push(`Line ${idx + 1}: invalid name or coordinates`);
        return;
      }
      parsed.push({ name, type: validType, lat, lng, phone, capacity, status: 'open' });
    });

    setCsvPreview(parsed);
    setCsvErrors(errors);
  };

  const handleImport = async () => {
    if (csvPreview.length === 0) return;
    setImporting(true);
    try {
      const res = await api.post('/shelters/import', { shelters: csvPreview });
      showToast(`Imported ${res.data.count} shelter(s)`, 'success');
      setImportOpen(false);
      setCsvText('');
      setCsvPreview([]);
      setCsvErrors([]);
      fetchShelters();
    } catch (err) {
      showToast(err.response?.data?.message || 'Import failed', 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-navy dark:text-white">Shelters &amp; Safe Places</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Manage hospitals, police stations, fire stations, and relief camps
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-gray-200 dark:border-white/10 bg-white dark:bg-navy text-sm font-semibold text-navy dark:text-white hover:bg-gray-50 dark:hover:bg-white/5"
          >
            <Upload className="w-4 h-4" />
            <span>Import CSV</span>
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary-dark text-white text-sm font-bold"
          >
            <Plus className="w-4 h-4" />
            <span>Add Shelter</span>
          </button>
        </div>
      </div>

      <div className="bg-white dark:bg-navy rounded-xl shadow-sm border border-gray-200 dark:border-white/10 overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead className="bg-gray-50 dark:bg-navy-light border-b border-gray-200 dark:border-white/10">
            <tr>
              <th className="px-4 py-3 text-xs font-bold text-gray-500 uppercase">Name</th>
              <th className="px-4 py-3 text-xs font-bold text-gray-500 uppercase">Type</th>
              <th className="px-4 py-3 text-xs font-bold text-gray-500 uppercase">Status</th>
              <th className="px-4 py-3 text-xs font-bold text-gray-500 uppercase">Occupancy</th>
              <th className="px-4 py-3 text-xs font-bold text-gray-500 uppercase">Phone</th>
              <th className="px-4 py-3 text-xs font-bold text-gray-500 uppercase text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200 dark:divide-white/10 text-sm">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-gray-400">Loading shelters...</td>
              </tr>
            ) : shelters.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-gray-400">
                  No shelters yet. Click &ldquo;Add Shelter&rdquo; or &ldquo;Import CSV&rdquo; to get started.
                </td>
              </tr>
            ) : (
              shelters.map((s) => {
                const meta = SHELTER_TYPE_META[s.type] || SHELTER_TYPE_META.shelter;
                return (
                  <tr key={s._id} className="hover:bg-gray-50 dark:hover:bg-white/5">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-navy dark:text-white">{s.name}</div>
                      {s.address && <div className="text-xs text-gray-500 truncate max-w-xs">{s.address}</div>}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-md text-xs font-semibold ${meta.badgeClass}`}>
                        {meta.emoji} {meta.label}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={s.status}
                        onChange={(e) => handleStatusChange(s._id, e.target.value)}
                        className="px-2 py-1 rounded-lg border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-navy-light text-xs font-bold uppercase text-navy dark:text-white"
                      >
                        <option value="open">Open</option>
                        <option value="full">Full</option>
                        <option value="closed">Closed</option>
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOccupancyStep(s._id, -5)}
                          className="p-1 rounded bg-gray-100 dark:bg-white/10 hover:bg-gray-200"
                          title="-5"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="text-xs font-semibold min-w-[56px] text-center">
                          {s.currentOccupancy || 0} / {s.capacity || '∞'}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleOccupancyStep(s._id, 5)}
                          className="p-1 rounded bg-gray-100 dark:bg-white/10 hover:bg-gray-200"
                          title="+5"
                        >
                          <PlusIcon className="w-3 h-3" />
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-500">{s.phone || '—'}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(s)}
                          className="p-1.5 rounded-lg bg-blue-500/10 text-blue-600 hover:bg-blue-500/20"
                          title="Edit"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(s._id, s.name)}
                          className="p-1.5 rounded-lg bg-red-500/10 text-red-600 hover:bg-red-500/20"
                          title="Delete"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Modal with Map Picker */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Edit Shelter' : 'Add Shelter'}
      >
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Name *</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-navy text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Type</label>
              <select
                value={form.type}
                onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-navy text-sm"
              >
                {SHELTER_TYPE_VALUES.map((t) => (
                  <option key={t} value={t}>{SHELTER_TYPE_META[t]?.label || t}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="h-44 rounded-xl overflow-hidden border border-gray-200 dark:border-white/10">
            <MapContainer
              center={[Number(form.lat) || 28.367, Number(form.lng) || 79.415]}
              zoom={13}
              style={{ height: '100%', width: '100%' }}
            >
              <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
              <MapCoordinatePicker
                lat={Number(form.lat)}
                lng={Number(form.lng)}
                onChange={(lat, lng) => setForm((f) => ({ ...f, lat, lng }))}
              />
            </MapContainer>
          </div>
          <p className="text-[11px] text-gray-500">Click anywhere on the map to set coordinates.</p>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Latitude</label>
              <input
                type="number"
                step="any"
                required
                value={form.lat}
                onChange={(e) => setForm((f) => ({ ...f, lat: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-navy text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Longitude</label>
              <input
                type="number"
                step="any"
                required
                value={form.lng}
                onChange={(e) => setForm((f) => ({ ...f, lng: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-navy text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Address</label>
            <input
              value={form.address}
              onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-navy text-sm"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Phone</label>
              <input
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-navy text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Capacity</label>
              <input
                type="number"
                min="0"
                value={form.capacity}
                onChange={(e) => setForm((f) => ({ ...f, capacity: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-navy text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Status</label>
              <select
                value={form.status}
                onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-navy text-sm"
              >
                <option value="open">Open</option>
                <option value="full">Full</option>
                <option value="closed">Closed</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-xl text-sm font-semibold text-gray-600 dark:text-gray-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-primary text-white text-sm font-bold disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Shelter'}
            </button>
          </div>
        </form>
      </Modal>

      {/* CSV Import Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import Shelters from CSV"
      >
        <div className="space-y-3">
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Paste CSV lines: <code>name, type, lat, lng, phone, capacity</code>
          </p>
          <textarea
            rows={5}
            value={csvText}
            onChange={(e) => parseCsv(e.target.value)}
            placeholder="name, type, lat, lng, phone, capacity&#10;City Hospital, hospital, 28.367, 79.415, 108, 200"
            className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-navy text-xs font-mono"
          />
          {csvErrors.length > 0 && (
            <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-900/20 text-xs text-red-600 dark:text-red-400 space-y-0.5">
              {csvErrors.map((err, i) => <div key={i}>{err}</div>)}
            </div>
          )}
          {csvPreview.length > 0 && (
            <div className="max-h-36 overflow-y-auto border border-gray-200 dark:border-white/10 rounded-xl p-2 text-xs">
              <div className="font-bold mb-1">Preview ({csvPreview.length} valid rows)</div>
              {csvPreview.map((r, i) => (
                <div key={i} className="flex justify-between py-0.5 border-b border-gray-100 dark:border-white/5 last:border-0">
                  <span className="font-semibold">{r.name}</span>
                  <span className="text-gray-500">{r.type} · {r.lat}, {r.lng}</span>
                </div>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="px-4 py-2 rounded-xl text-sm font-semibold text-gray-600 dark:text-gray-300"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={importing || csvPreview.length === 0}
              onClick={handleImport}
              className="px-4 py-2 rounded-xl bg-primary text-white text-sm font-bold disabled:opacity-60"
            >
              {importing ? 'Importing...' : `Import ${csvPreview.length}`}
            </button>
          </div>
        </div>
      </Modal>

      <Toast {...toast} onClose={hideToast} />
    </div>
  );
}
