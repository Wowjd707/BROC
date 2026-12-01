'use client';

import { Lock, Pencil, Trash2 } from 'lucide-react';

/**
 * The actions at the end of an entry's row, the same on every entry screen:
 * correct and delete for an editor; a lock instead when the entry's reporting
 * year is closed (the database refuses the change anyway, migration 051); and
 * a marker when the entry has been corrected, with the reason on hover.
 */
export function EntryRowActions({
  canEdit, closedYearLabel, correctionReason, onCorrect, onDelete, children,
}: {
  canEdit: boolean;
  /** Set when the entry's reporting year is closed, e.g. "2025". */
  closedYearLabel: string | null;
  correctionReason?: string | null;
  onCorrect?: () => void;
  onDelete?: () => void;
  /** Rendered first, e.g. the evidence cell. */
  children?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-end gap-0.5">
      {correctionReason && (
        <span className="mr-1 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700" title={`Corrected: ${correctionReason}`}>
          Corrected
        </span>
      )}
      {children}
      {closedYearLabel ? (
        <span className="p-1.5 text-gray-300" title={`The ${closedYearLabel} reporting year is closed. An admin can reopen it from Reports.`}>
          <Lock size={14} aria-label={`${closedYearLabel} is closed`} />
        </span>
      ) : canEdit && (
        <>
          {onCorrect && (
            <button onClick={onCorrect} className="p-1.5 rounded text-gray-300 hover:text-emerald-600 hover:bg-emerald-50 transition-colors" title="Correct entry" aria-label="Correct entry">
              <Pencil size={14} />
            </button>
          )}
          {onDelete && (
            <button onClick={onDelete} className="p-1.5 rounded text-gray-300 hover:text-red-500 hover:bg-red-50 transition-colors" title="Delete entry" aria-label="Delete entry">
              <Trash2 size={14} />
            </button>
          )}
        </>
      )}
    </div>
  );
}
