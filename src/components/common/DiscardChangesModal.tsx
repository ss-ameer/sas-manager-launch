import React from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X } from 'lucide-react';
import { Z_BLOCKING_DIALOG } from '../../constants/zIndex';
import { useEscapeLayer } from '../../hooks/useEscapeLayer';
import { ESCAPE_PRIORITY_BLOCKING_DIALOG } from '../../utils/escapeStack';

export interface DiscardChangesModalProps {
  isOpen: boolean;
  onKeepEditing: () => void;
  onDiscard: () => void;
  title?: string;
  message?: string;
  keepLabel?: string;
  discardLabel?: string;
}

export const DiscardChangesModal: React.FC<DiscardChangesModalProps> = ({
  isOpen,
  onKeepEditing,
  onDiscard,
  title = 'Discard unsaved changes?',
  message = 'You have unsaved edits that will be lost if you close now.',
  keepLabel = 'Keep Editing',
  discardLabel = 'Discard',
}) => {
  useEscapeLayer(
    isOpen,
    () => {
      onKeepEditing();
    },
    ESCAPE_PRIORITY_BLOCKING_DIALOG
  );

  if (!isOpen || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="discard-changes-modal-title"
      aria-describedby="discard-changes-modal-desc"
      className={`fixed inset-0 ${Z_BLOCKING_DIALOG} flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150`}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) {
          onKeepEditing();
        }
      }}
    >
      <div
        className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0 mt-0.5">
              <AlertTriangle className="w-5 h-5 text-amber-600" />
            </div>
            <div>
              <h3
                id="discard-changes-modal-title"
                className="text-sm font-bold text-slate-900 leading-snug"
              >
                {title}
              </h3>
              <p
                id="discard-changes-modal-desc"
                className="text-xs text-slate-600 mt-1 leading-relaxed"
              >
                {message}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onKeepEditing}
            aria-label="Close confirmation dialog"
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-3.5 bg-slate-50/80 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onKeepEditing}
            autoFocus
            className="px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs transition-colors cursor-pointer"
          >
            {keepLabel}
          </button>
          <button
            type="button"
            onClick={onDiscard}
            className="px-4 py-2 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors cursor-pointer"
          >
            {discardLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default DiscardChangesModal;
