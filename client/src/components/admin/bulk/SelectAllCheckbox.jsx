import React, { useEffect, useRef } from 'react';

export function SelectAllCheckbox({
  checked,
  indeterminate,
  onChange,
  disabled = false,
  ariaLabel = 'Select all on this page',
}) {
  const ref = useRef(null);

  useEffect(() => {
    if (ref.current) {
      ref.current.indeterminate = Boolean(indeterminate && !checked);
    }
  }, [indeterminate, checked]);

  return (
    <input
      ref={ref}
      type="checkbox"
      checked={Boolean(checked)}
      disabled={disabled}
      onChange={onChange}
      aria-label={ariaLabel}
      className="w-4 h-4 rounded text-primary focus:ring-primary cursor-pointer disabled:opacity-40"
    />
  );
}

export function SelectAllBanner({
  pageCount,
  totalCount,
  isAllPageSelected,
  allMatching,
  onSelectAllMatching,
  onClear,
}) {
  if (!isAllPageSelected || totalCount <= pageCount) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="px-4 py-2 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 text-xs text-blue-900 dark:text-blue-200 flex flex-wrap items-center justify-center gap-2"
    >
      {allMatching ? (
        <>
          <span>
            All <strong>{totalCount}</strong> matching items are selected.
          </span>
          <button
            type="button"
            onClick={onClear}
            className="font-bold underline underline-offset-2 hover:opacity-80"
          >
            Clear selection
          </button>
        </>
      ) : (
        <>
          <span>
            All <strong>{pageCount}</strong> on this page are selected.
          </span>
          <button
            type="button"
            onClick={onSelectAllMatching}
            className="font-bold underline underline-offset-2 hover:opacity-80"
          >
            Select all {totalCount} matching
          </button>
        </>
      )}
    </div>
  );
}
