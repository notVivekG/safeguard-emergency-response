import { useCallback } from 'react';
import api from '../../../services/api';

/**
 * Shows an 8-second Undo toast after a bulk soft-delete and calls POST /admin/:resource/restore.
 */
export function useUndoDelete({ resource, showToast, onRestored }) {
  const triggerUndoToast = useCallback(
    ({ deletedCount, undoToken }) => {
      if (!deletedCount || !undoToken) return;
      showToast(`${deletedCount} deleted`, 'info', {
        duration: 8000,
        actionLabel: 'Undo',
        onAction: async () => {
          try {
            const { data } = await api.post(`/admin/${resource}/restore`, { undoToken });
            onRestored?.(data);
            showToast(`Restored ${data.restored} item(s)`, 'success');
          } catch (err) {
            showToast(err.response?.data?.message || 'Undo expired or failed', 'error');
          }
        },
      });
    },
    [resource, showToast, onRestored]
  );

  return { triggerUndoToast };
}
