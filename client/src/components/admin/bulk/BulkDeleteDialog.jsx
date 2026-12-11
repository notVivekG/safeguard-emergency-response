import React, { useState, useEffect } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Modal } from '../../ui';

export function BulkDeleteDialog({
  open,
  onClose,
  onConfirm,
  count = 0,
  allMatching = false,
  previewLabels = [],
  warnings = [],
  extraCheckbox = null, // { label, checked, onChange, forceTypedDelete }
  requireTypedDelete = false,
  loading = false,
  result = null, // { deleted, skipped: [{ id, label, reason }], capMessage }
}) {
  const [typed, setTyped] = useState('');

  useEffect(() => {
    if (!open) setTyped('');
  }, [open]);

  const needsTypedDelete =
    requireTypedDelete || count > 5 || allMatching || Boolean(extraCheckbox?.checked && extraCheckbox?.forceTypedDelete);

  const canConfirm = !needsTypedDelete || typed.trim() === 'DELETE';

  const shownLabels = previewLabels.slice(0, 5);
  const remainingCount = Math.max(0, count - shownLabels.length);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title={result ? 'Deletion Summary' : `Delete ${count} item${count === 1 ? '' : 's'}?`}
    >
      {result ? (
        <div className="space-y-4">
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 flex items-center gap-2 text-sm text-emerald-800 dark:text-emerald-300 font-semibold">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Deleted {result.deleted} item(s).</span>
          </div>

          {result.capMessage && (
            <p className="text-xs text-amber-600 dark:text-amber-400 font-medium">{result.capMessage}</p>
          )}

          {Array.isArray(result.skipped) && result.skipped.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase text-gray-500">
                Skipped ({result.skipped.length})
              </h4>
              <div className="max-h-44 overflow-y-auto space-y-1.5">
                {result.skipped.map((s) => (
                  <div
                    key={s.id}
                    className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/40 text-xs"
                  >
                    <div className="font-bold text-navy dark:text-white">{s.label}</div>
                    <div className="text-amber-700 dark:text-amber-300">{s.reason}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-primary text-white text-sm font-bold"
            >
              Done
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="text-sm text-gray-600 dark:text-gray-300 space-y-1">
              <p>
                You are about to soft-delete <strong>{count}</strong> item{count === 1 ? '' : 's'}. You can undo this for a short time.
              </p>
            </div>
          </div>

          {shownLabels.length > 0 && (
            <ul className="p-3 rounded-xl bg-gray-50 dark:bg-navy border border-gray-200 dark:border-white/10 text-xs space-y-1 text-navy dark:text-gray-200">
              {shownLabels.map((lbl, i) => (
                <li key={i} className="truncate">• {lbl}</li>
              ))}
              {remainingCount > 0 && (
                <li className="text-gray-500 font-semibold">…and {remainingCount} more</li>
              )}
            </ul>
          )}

          {warnings.length > 0 && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/50 text-xs text-amber-800 dark:text-amber-300 space-y-1">
              {warnings.map((w, i) => (
                <div key={i}>{w}</div>
              ))}
            </div>
          )}

          {extraCheckbox && (
            <label className="flex items-start gap-2 text-xs text-navy dark:text-gray-200 cursor-pointer p-2.5 rounded-xl bg-gray-50 dark:bg-navy border border-gray-200 dark:border-white/10">
              <input
                type="checkbox"
                checked={Boolean(extraCheckbox.checked)}
                onChange={(e) => extraCheckbox.onChange(e.target.checked)}
                className="mt-0.5 rounded text-red-600 focus:ring-red-500"
              />
              <span>{extraCheckbox.label}</span>
            </label>
          )}

          {needsTypedDelete && (
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                Type <span className="font-bold text-red-600">DELETE</span> to confirm:
              </label>
              <input
                type="text"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder="DELETE"
                className="w-full px-3 py-2 text-sm rounded-xl border border-gray-300 dark:border-white/10 bg-white dark:bg-navy text-navy dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2 rounded-xl border border-gray-200 dark:border-white/10 text-sm font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-white/5"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canConfirm || loading}
              onClick={onConfirm}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading && (
                <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
              )}
              <span>{loading ? 'Deleting...' : `Delete (${count})`}</span>
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export default BulkDeleteDialog;
