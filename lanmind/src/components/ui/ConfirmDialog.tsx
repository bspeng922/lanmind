import { UiGlassButton } from './UiGlassButton';
import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId();
  const messageId = useId();
  const cancelButton = useRef<HTMLButtonElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement;
    (danger ? cancelButton : confirmButton).current?.focus();
    return () => {
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [open, danger]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-overlay p-6 backdrop-blur-sm"
      onPointerDown={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) event.preventDefault();
      }}
      onClick={(event) => event.stopPropagation()}
    >
      <div data-glass-surface="dialog"
        className="max-h-full w-full max-w-sm overflow-y-auto overscroll-contain rounded-xl border border-edge bg-surface p-4 shadow-popover"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={messageId}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
          }
          if (event.key !== 'Tab') return;
          const last = event.shiftKey ? cancelButton : confirmButton;
          const first = event.shiftKey ? confirmButton : cancelButton;
          if (event.target === last.current) {
            event.preventDefault();
            first.current?.focus();
          }
        }}
      >
        <h2 id={titleId} className="text-sm font-semibold text-main">{title}</h2>
        <p id={messageId} className="mt-2 text-xs leading-5 text-sub">{message}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            ref={cancelButton}
            type="button"
            onClick={onCancel}
            className="glass-action rounded-md border border-subtle px-3 py-1.5 text-xs text-sub transition-colors hover:bg-hover hover:text-main"
          >
            {cancelLabel}
          </button>
          <UiGlassButton
            ref={confirmButton}
            type="button"
            onClick={onConfirm}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              danger
                ? 'bg-danger-solid text-on-solid hover:opacity-90'
                : 'bg-accent text-on-accent hover:opacity-90'
            }`}
          >
            {confirmLabel}
          </UiGlassButton>
        </div>
      </div>
    </div>,
    document.body
  );
}
