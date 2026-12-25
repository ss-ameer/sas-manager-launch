import React from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, HelpCircle, Loader2, Trash2, X } from 'lucide-react';
import { Z_BLOCKING_DIALOG } from '../../constants/zIndex';
import { useEscapeLayer } from '../../hooks/useEscapeLayer';
import { ESCAPE_PRIORITY_BLOCKING_DIALOG } from '../../utils/escapeStack';

export interface ConfirmActionModalProps {
  isOpen: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'warning' | 'primary';
  theme?: 'light' | 'dark';
  busy?: boolean;
}

export const ConfirmActionModal: React.FC<ConfirmActionModalProps> = ({
  isOpen,
  onCancel,
  onConfirm,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'primary',
  theme = 'light',
  busy = false,
}) => {
  useEscapeLayer(
    isOpen,
    () => {
      if (busy) return false;
      onCancel();
      return true;
    },
    ESCAPE_PRIORITY_BLOCKING_DIALOG
  );

  if (!isOpen || typeof document === 'undefined') {
    return null;
  }

  const isDark = theme === 'dark';

  const iconWrapperClass =
    variant === 'danger'
      ? isDark
        ? 'bg-rose-950/70 border-rose-500/40 text-rose-400'
        : 'bg-rose-50 border-rose-200 text-rose-600'
      : variant === 'warning'
        ? isDark
          ? 'bg-amber-950/70 border-amber-500/40 text-amber-400'
          : 'bg-amber-50 border-amber-200 text-amber-600'
        : isDark
          ? 'bg-blue-950/70 border-blue-500/40 text-blue-400'
          : 'bg-blue-50 border-blue-200 text-blue-600';

  const confirmBtnClass =
    variant === 'danger'
      ? 'bg-rose-600 hover:bg-rose-700 text-white'
      : variant === 'warning'
        ? 'bg-amber-600 hover:bg-amber-700 text-white'
        : 'bg-blue-600 hover:bg-blue-700 text-white';

  const Icon =
    variant === 'danger' ? Trash2 : variant === 'warning' ? AlertTriangle : HelpCircle;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-action-modal-title"
      aria-describedby="confirm-action-modal-desc"
      className={`fixed inset-0 ${Z_BLOCKING_DIALOG} flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs animate-in fade-in duration-150`}
      onClick={(e) => {
        e.stopPropagation();
        if (!busy && e.target === e.currentTarget) {
          onCancel();
        }
      }}
    >
      <div
        className={`w-full max-w-md rounded-2xl shadow-2xl border overflow-hidden animate-in zoom-in-95 duration-150 ${
          isDark
            ? 'bg-slate-900 border-slate-700 text-slate-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={`px-5 py-4 border-b flex items-start justify-between gap-3 ${
            isDark ? 'border-slate-800' : 'border-slate-100'
          }`}
        >
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${iconWrapperClass}`}
            >
              <Icon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3
                id="confirm-action-modal-title"
                className={`text-sm font-bold leading-snug ${
                  isDark ? 'text-slate-100' : 'text-slate-900'
                }`}
              >
                {title}
              </h3>
              <div
                id="confirm-action-modal-desc"
                className={`text-xs mt-1 leading-relaxed whitespace-pre-line ${
                  isDark ? 'text-slate-300' : 'text-slate-600'
                }`}
              >
                {message}
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Close confirmation dialog"
            className={`p-1.5 rounded-lg transition-colors cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
              isDark
                ? 'text-slate-400 hover:text-white hover:bg-slate-800'
                : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          className={`px-5 py-3.5 flex items-center justify-end gap-2.5 ${
            isDark ? 'bg-slate-950/60' : 'bg-slate-50/80'
          }`}
        >
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            autoFocus={variant === 'danger'}
            className={`px-4 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
              isDark
                ? 'text-slate-200 bg-slate-800 hover:bg-slate-700 border-slate-700'
                : 'text-slate-700 bg-white hover:bg-slate-100 border-slate-200'
            }`}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            autoFocus={variant !== 'danger'}
            className={`px-4 py-2 text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed ${confirmBtnClass}`}
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default ConfirmActionModal;
