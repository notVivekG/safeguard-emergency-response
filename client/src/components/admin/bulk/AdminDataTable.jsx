import React from 'react';
import { ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { SelectAllCheckbox, SelectAllBanner } from './SelectAllCheckbox';
import { Skeleton, EmptyState } from '../../ui';

export function AdminDataTable({
  columns = [],      // [{ key, label, sortable?, render(row), className? }]
  rows = [],
  rowKey = (r) => r._id,
  loading = false,
  emptyIcon,
  emptyTitle = 'No results found',
  emptyDescription = '',
  emptyAction = null,
  selection = null,  // output of useBulkSelection
  isRowSelectable = () => true,
  sort = '',
  onSortChange,
  page = 1,
  limit = 25,
  total = 0,
  pages = 1,
  onPageChange,
  onLimitChange,
  onRowClick,
  renderMobileCard,
}) {
  const startIdx = total === 0 ? 0 : (page - 1) * limit + 1;
  const endIdx = Math.min(total, page * limit);

  return (
    <div className="space-y-3">
      {selection && (
        <SelectAllBanner
          pageCount={rows.length}
          totalCount={total}
          isAllPageSelected={selection.isAllPageSelected}
          allMatching={selection.allMatching}
          onSelectAllMatching={selection.selectAllMatching}
          onClear={selection.clear}
        />
      )}

      {loading ? (
        <div className="space-y-2.5">
          {[1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-14 w-full rounded-xl" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={emptyIcon}
          title={emptyTitle}
          description={emptyDescription}
          action={emptyAction}
        />
      ) : (
        <>
          {/* Mobile stacked cards (< md) */}
          {renderMobileCard && (
            <div className="md:hidden space-y-2.5">
              {rows.map((row) => {
                const id = String(rowKey(row));
                return (
                  <div key={id} onClick={() => onRowClick?.(row)}>
                    {renderMobileCard(row, {
                      selected: selection ? selection.isSelected(id) : false,
                      onToggle: (e) => {
                        e.stopPropagation();
                        selection?.toggle(id, e.shiftKey);
                      },
                    })}
                  </div>
                );
              })}
            </div>
          )}

          {/* Desktop table (>= md) */}
          <div
            className={`${renderMobileCard ? 'hidden md:block' : 'block'} overflow-x-auto rounded-2xl border border-gray-200 dark:border-white/10 bg-white dark:bg-navy`}
          >
            <table className="min-w-full divide-y divide-gray-200 dark:divide-white/10">
              <thead className="bg-gray-50 dark:bg-navy-light">
                <tr>
                  {selection && (
                    <th className="w-10 px-4 py-3 text-left">
                      <SelectAllCheckbox
                        checked={selection.isAllPageSelected}
                        indeterminate={selection.isIndeterminate}
                        onChange={selection.togglePage}
                      />
                    </th>
                  )}
                  {columns.map((col) => (
                    <th
                      key={col.key}
                      className={`px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 ${col.className || ''}`}
                    >
                      {col.sortable && onSortChange ? (
                        <button
                          type="button"
                          onClick={() => onSortChange(col.key)}
                          className="inline-flex items-center gap-1 hover:text-navy dark:hover:text-white"
                        >
                          <span>{col.label}</span>
                          <ArrowUpDown className={`w-3 h-3 ${sort === col.key ? 'text-primary' : ''}`} />
                        </button>
                      ) : (
                        col.label
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-white/5 text-sm">
                {rows.map((row) => {
                  const id = String(rowKey(row));
                  const selectable = isRowSelectable(row);
                  const checked = selection ? selection.isSelected(id) : false;

                  return (
                    <tr
                      key={id}
                      onClick={() => onRowClick?.(row)}
                      className={`transition-colors ${
                        onRowClick ? 'cursor-pointer' : ''
                      } ${
                        checked
                          ? 'bg-blue-50/50 dark:bg-blue-950/20'
                          : 'hover:bg-gray-50 dark:hover:bg-white/5'
                      }`}
                    >
                      {selection && (
                        <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!selectable}
                            title={!selectable ? 'Cannot select this item for bulk action' : undefined}
                            onChange={(e) => selection.toggle(id, e.nativeEvent?.shiftKey)}
                            className="w-4 h-4 rounded text-primary focus:ring-primary disabled:opacity-35 disabled:cursor-not-allowed"
                          />
                        </td>
                      )}
                      {columns.map((col) => (
                        <td key={col.key} className={`px-4 py-3 ${col.cellClassName || ''}`}>
                          {col.render(row)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Pagination Footer */}
      {total > 0 && onPageChange && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-gray-500 dark:text-gray-400">
          <span>
            Showing <strong>{startIdx}–{endIdx}</strong> of <strong>{total}</strong>
          </span>

          <div className="flex items-center gap-3">
            {onLimitChange && (
              <select
                value={limit}
                onChange={(e) => onLimitChange(Number(e.target.value))}
                aria-label="Rows per page"
                className="px-2 py-1 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-navy text-xs font-semibold text-navy dark:text-white"
              >
                <option value={10}>10 / page</option>
                <option value={25}>25 / page</option>
                <option value={50}>50 / page</option>
              </select>
            )}

            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => onPageChange(page - 1)}
                aria-label="Previous page"
                className="p-1.5 rounded-lg border border-gray-200 dark:border-white/10 hover:bg-gray-100 dark:hover:bg-white/5 disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2 font-semibold text-navy dark:text-white">
                {page} / {pages}
              </span>
              <button
                type="button"
                disabled={page >= pages}
                onClick={() => onPageChange(page + 1)}
                aria-label="Next page"
                className="p-1.5 rounded-lg border border-gray-200 dark:border-white/10 hover:bg-gray-100 dark:hover:bg-white/5 disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminDataTable;
