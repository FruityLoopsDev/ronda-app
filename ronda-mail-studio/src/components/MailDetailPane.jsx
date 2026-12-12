import { useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Copy,
  Check,
  RotateCcw,
  Trash2,
  Monitor,
  Smartphone,
  Mail,
  Clock,
  Hash,
} from 'lucide-react';

function formatFullDate(iso) {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('es-CO', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function MailDetailPane({ mail, onDuplicateToDraft, onDelete }) {
  const [copiedId, setCopiedId] = useState(false);
  const [viewport, setViewport] = useState('desktop');

  if (!mail) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-[#0A0A0A] text-center p-8">
        <div className="w-14 h-14 rounded-2xl bg-[#141414] border border-[#262626] flex items-center justify-center mb-4">
          <Mail className="w-6 h-6 text-neutral-500" />
        </div>
        <h3 className="text-sm font-semibold text-neutral-200">
          Selecciona un correo para auditarlo
        </h3>
        <p className="text-xs text-neutral-500 mt-1.5 max-w-xs">
          Aquí verás el destinatario, el ID de Resend, el estado del envío y una vista segura del HTML renderizado.
        </p>
      </div>
    );
  }

  const handleCopyResendId = async () => {
    if (!mail.resendId) return;
    try {
      await navigator.clipboard.writeText(mail.resendId);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // ignore clipboard failure
    }
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-[#0A0A0A]">
      {/* Header metadata */}
      <div className="p-5 bg-[#141414] border-b border-[#262626] space-y-3">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-1.5">
              {mail.status === 'success' ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  <CheckCircle2 className="w-3 h-3" />
                  Enviado
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-red-500/15 text-red-300 border border-red-500/30">
                  <XCircle className="w-3 h-3" />
                  Fallido
                </span>
              )}

              {mail.resendId && (
                <button
                  type="button"
                  onClick={handleCopyResendId}
                  title="Copiar ID de Resend"
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono bg-[#D4AF37]/12 text-[#F5E6B3] border border-[#D4AF37]/30 hover:bg-[#D4AF37]/20 transition-colors cursor-pointer"
                >
                  <Hash className="w-3 h-3 text-[#D4AF37]" />
                  <span>{mail.resendId}</span>
                  {copiedId ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3 opacity-70" />
                  )}
                </button>
              )}

              {mail.templateName && (
                <span className="px-2 py-0.5 rounded-full text-[11px] bg-neutral-800 text-neutral-300 border border-[#262626]">
                  {mail.templateName}
                </span>
              )}
            </div>

            <h2 className="text-lg font-semibold text-white leading-snug break-words">
              {mail.subject || '(Sin asunto)'}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onDuplicateToDraft(mail)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-[#D4AF37]/15 text-[#F5E6B3] border border-[#D4AF37]/35 hover:bg-[#D4AF37]/25 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reenviar / Duplicar</span>
            </button>
            <button
              type="button"
              onClick={() => onDelete(mail.id)}
              title="Eliminar del historial local"
              className="p-2 rounded-xl text-neutral-400 hover:text-red-400 hover:bg-red-500/10 border border-transparent hover:border-red-500/20 transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between flex-wrap gap-2 text-xs text-neutral-400 pt-1">
          <div className="flex items-center gap-4 flex-wrap">
            <span>
              <strong className="text-neutral-300 font-medium">Para:</strong>{' '}
              <span className="font-mono text-neutral-200">{mail.to}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-neutral-500" />
              {formatFullDate(mail.sentAt)}
            </span>
          </div>

          {/* Viewport switcher */}
          <div className="flex items-center bg-[#0A0A0A] border border-[#262626] rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setViewport('desktop')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] cursor-pointer ${
                viewport === 'desktop'
                  ? 'bg-[#262626] text-white'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              <Monitor className="w-3 h-3" />
              Desktop
            </button>
            <button
              type="button"
              onClick={() => setViewport('mobile')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] cursor-pointer ${
                viewport === 'mobile'
                  ? 'bg-[#262626] text-white'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              <Smartphone className="w-3 h-3" />
              Móvil
            </button>
          </div>
        </div>

        {mail.status === 'failed' && mail.error && (
          <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3.5 py-2.5 text-xs text-red-200 font-mono">
            Error: {mail.error}
          </div>
        )}
      </div>

      {/* Sandboxed HTML preview */}
      <div className="flex-1 overflow-auto p-5 flex justify-center bg-[#0A0A0A]">
        <div
          className={`h-full min-h-[420px] rounded-xl border border-[#262626] bg-[#141414] overflow-hidden transition-all duration-200 ${
            viewport === 'mobile' ? 'w-[390px] max-w-full' : 'w-full max-w-3xl'
          }`}
        >
          <iframe
            title={`Vista previa correo ${mail.id}`}
            srcDoc={mail.html}
            sandbox=""
            className="w-full h-full bg-[#0A0A0A] border-0"
          />
        </div>
      </div>
    </div>
  );
}
