import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export interface ModalProps {
  open: boolean;
  title: string;
  children?: ReactNode;
  onClose?: () => void;
  /** Set false for dialogs holding one-time content that a stray click or Escape must not discard. */
  closeOnBackdrop?: boolean;
}

export function Modal({ open, title, children, onClose, closeOnBackdrop = true }: ModalProps) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (open) ref.current?.focus();
  }, [open]);

  // Keep the page behind the dialog from scrolling while it is open.
  useEffect(() => {
    if (!open) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  // Escape follows the same rule as a backdrop click, so one-time content is never dropped by it.
  useEffect(() => {
    if (!open || !closeOnBackdrop || !onClose) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, closeOnBackdrop, onClose]);

  if (!open) return null;

  // Rendered into document.body so no ancestor (sticky table headers, transformed or clipped
  // containers) can paint over it or trap it.
  return createPortal(
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) onClose?.();
      }}
    >
      <section
        ref={ref}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
      >
        <header className="modal__header">
          <h2>{title}</h2>
          <button type="button" aria-label="Close dialog" onClick={onClose}>
            ×
          </button>
        </header>
        {children}
      </section>
    </div>,
    document.body
  );
}
