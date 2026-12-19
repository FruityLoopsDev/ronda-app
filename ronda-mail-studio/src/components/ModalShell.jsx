import { useEffect } from 'react';

export function ModalShell({
  isOpen = true,
  onClose,
  maxWidthClass = 'max-w-lg',
  heightClass = 'max-h-[92dvh]',
  borderClass = 'border-[#262626]',
  closeOnBackdrop = true,
  closeOnEsc = true,
  ariaLabel = 'Ventana modal',
  children,
}) {
  useEffect(() => {
    if (!isOpen || !closeOnEsc || !onClose) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, closeOnEsc, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      onMouseDown={(e) => {
        if (closeOnBackdrop && onClose && e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4"
    >
      <div
        className={`w-full ${maxWidthClass} ${heightClass} flex flex-col rounded-2xl bg-[#141414] border ${borderClass} shadow-2xl overflow-hidden`}
      >
        {children}
      </div>
    </div>
  );
}
