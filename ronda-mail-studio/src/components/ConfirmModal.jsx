import { AlertTriangle, Trash2, X } from 'lucide-react';
import { ModalShell } from './ModalShell';

export function ConfirmModal({
  isOpen,
  title = 'Confirmar acción',
  message = '¿Deseas continuar con esta acción?',
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  danger = true,
  onConfirm,
  onCancel,
}) {
  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onCancel}
      maxWidthClass="max-w-sm"
      borderClass={danger ? 'border-red-500/35' : 'border-[#262626]'}
      ariaLabel={title}
    >
      <div className="px-5 py-4 border-b border-[#262626] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
              danger
                ? 'bg-red-500/15 border border-red-500/30 text-red-400'
                : 'bg-[#D4AF37]/15 border border-[#D4AF37]/30 text-[#D4AF37]'
            }`}
          >
            <AlertTriangle className="w-4 h-4" />
          </div>
          <h3 className="text-sm font-semibold text-white truncate">{title}</h3>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-5 py-4 text-xs text-neutral-300 leading-relaxed">
        {message}
      </div>

      <div className="px-5 py-3.5 bg-[#101010] border-t border-[#262626] flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="h-9 px-3.5 rounded-xl text-xs font-medium text-neutral-300 hover:text-white hover:bg-neutral-800 cursor-pointer"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={`inline-flex items-center gap-1.5 h-9 px-4 rounded-xl text-xs font-semibold cursor-pointer ${
            danger
              ? 'bg-red-500 hover:bg-red-400 text-white'
              : 'bg-[#D4AF37] hover:bg-[#E2C15A] text-[#0A0A0A]'
          }`}
        >
          {danger && <Trash2 className="w-3.5 h-3.5" />}
          <span>{confirmLabel}</span>
        </button>
      </div>
    </ModalShell>
  );
}
