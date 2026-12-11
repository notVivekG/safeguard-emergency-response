import { useState, useEffect, useCallback, useRef, useMemo } from 'react';

/**
 * Reusable bulk-selection hook with Set storage, shift-click range selection,
 * page select, all-matching selection with exclusions, and auto-clear on filter change.
 */
export function useBulkSelection({ pageIds = [], total = 0, filtersKey = '' } = {}) {
  const [selectedSet, setSelectedSet] = useState(() => new Set());
  const [allMatching, setAllMatching] = useState(false);
  const [excludeSet, setExcludeSet] = useState(() => new Set());
  const lastClickedIdRef = useRef(null);

  const normalizedPageIds = useMemo(() => pageIds.map(String), [pageIds]);

  const clear = useCallback(() => {
    setSelectedSet(new Set());
    setAllMatching(false);
    setExcludeSet(new Set());
    lastClickedIdRef.current = null;
  }, []);

  // Auto-clear when filters or search change
  useEffect(() => {
    clear();
  }, [filtersKey, clear]);

  const isSelected = useCallback(
    (id) => {
      const key = String(id);
      if (allMatching) return !excludeSet.has(key);
      return selectedSet.has(key);
    },
    [allMatching, excludeSet, selectedSet]
  );

  const toggle = useCallback(
    (id, shiftKey = false) => {
      const key = String(id);

      if (shiftKey && lastClickedIdRef.current && normalizedPageIds.includes(key)) {
        const startIdx = normalizedPageIds.indexOf(lastClickedIdRef.current);
        const endIdx = normalizedPageIds.indexOf(key);
        if (startIdx !== -1 && endIdx !== -1) {
          const [from, to] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
          const rangeIds = normalizedPageIds.slice(from, to + 1);
          if (allMatching) {
            setExcludeSet((prev) => {
              const next = new Set(prev);
              rangeIds.forEach((rid) => next.delete(rid));
              return next;
            });
          } else {
            setSelectedSet((prev) => {
              const next = new Set(prev);
              rangeIds.forEach((rid) => next.add(rid));
              return next;
            });
          }
          lastClickedIdRef.current = key;
          return;
        }
      }

      if (allMatching) {
        setExcludeSet((prev) => {
          const next = new Set(prev);
          if (next.has(key)) next.delete(key);
          else next.add(key);
          return next;
        });
      } else {
        setSelectedSet((prev) => {
          const next = new Set(prev);
          if (next.has(key)) next.delete(key);
          else next.add(key);
          return next;
        });
      }

      lastClickedIdRef.current = key;
    },
    [allMatching, normalizedPageIds]
  );

  const selectPage = useCallback(() => {
    setAllMatching(false);
    setExcludeSet(new Set());
    setSelectedSet(new Set(normalizedPageIds));
  }, [normalizedPageIds]);

  const togglePage = useCallback(() => {
    if (allMatching) {
      clear();
      return;
    }
    const allOnPageSelected =
      normalizedPageIds.length > 0 && normalizedPageIds.every((id) => selectedSet.has(id));
    if (allOnPageSelected) {
      setSelectedSet((prev) => {
        const next = new Set(prev);
        normalizedPageIds.forEach((id) => next.delete(id));
        return next;
      });
    } else {
      setSelectedSet((prev) => {
        const next = new Set(prev);
        normalizedPageIds.forEach((id) => next.add(id));
        return next;
      });
    }
  }, [allMatching, normalizedPageIds, selectedSet, clear]);

  // Remove specific ids from the explicit selection (e.g. after they were deleted
  // via socket). Does not touch excludeSet — in allMatching mode the server-side
  // total shrinks on refetch, keeping the count correct.
  const deselect = useCallback((idsOrId) => {
    const keys = (Array.isArray(idsOrId) ? idsOrId : [idsOrId]).map(String);
    if (!keys.length) return;
    setSelectedSet((prev) => {
      const next = new Set(prev);
      keys.forEach((k) => next.delete(k));
      return next;
    });
  }, []);

  const selectAllMatching = useCallback(() => {
    setAllMatching(true);
    setExcludeSet(new Set());
    setSelectedSet(new Set());
  }, []);

  const selectedOnPageCount = useMemo(
    () => normalizedPageIds.filter((id) => isSelected(id)).length,
    [normalizedPageIds, isSelected]
  );

  const isAllPageSelected =
    normalizedPageIds.length > 0 && selectedOnPageCount === normalizedPageIds.length;
  const isIndeterminate =
    selectedOnPageCount > 0 && selectedOnPageCount < normalizedPageIds.length;

  const count = allMatching
    ? Math.max(0, (total || 0) - excludeSet.size)
    : selectedSet.size;

  const selectedIds = useMemo(() => Array.from(selectedSet), [selectedSet]);
  const excludeIds = useMemo(() => Array.from(excludeSet), [excludeSet]);

  return {
    selectedIds,
    excludeIds,
    allMatching,
    count,
    isSelected,
    toggle,
    selectPage,
    togglePage,
    deselect,
    selectAllMatching,
    clear,
    isAllPageSelected,
    isIndeterminate,
  };
}
