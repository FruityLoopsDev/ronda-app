import {
  ListChecks,
  CheckCircle2,
  XCircle,
  Loader2,
  Clock,
  StopCircle,
  Trash2,
} from 'lucide-react';

export function QueueView({ queue, onAbortQueue, onClearQueue }) {
  const completedCount = queue.items.filter(
    (i) => i.status === 'success' || i.status === 'failed'
  ).length;
  const successCount = queue.items.filter((i) => i.status === 'success').length;
  const failedCount = queue.items.filter((i) => i.status === 'failed').length;
  const pct =
    queue.total > 0 ? Math.round((completedCount / queue.total) * 100) : 0;

  return (
    <div className="flex-1 overflow-y-auto p-6 bg-[#0A0A0A]">
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-lg font-semibold text-white">Cola de envío secuencial</h1>
            <p className="text-xs text-neutral-400 mt-0.5">
              Pausa automática de <span className="font-mono text-[#D4AF37]">700ms</span> entre envíos para respetar el límite de Resend (2 req/seg).
            </p>
          </div>
          <div className="flex items-center gap-2">
            {queue.isRunning && (
              <button
                type="button"
                onClick={onAbortQueue}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-red-500/15 border border-red-500/35 text-red-300 hover:bg-red-500/25 text-xs font-semibold cursor-pointer"
              >
                <StopCircle className="w-3.5 h-3.5" />
                Detener lote
              </button>
            )}
            {!queue.isRunning && queue.items.length > 0 && (
              <button
                type="button"
                onClick={onClearQueue}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#141414] border border-[#262626] text-neutral-300 hover:text-white text-xs font-medium cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Limpiar vista
              </button>
            )}
          </div>
        </div>

        {queue.items.length === 0 ? (
          <div className="rounded-2xl bg-[#141414] border border-[#262626] p-12 text-center">
            <ListChecks className="w-8 h-8 text-neutral-600 mx-auto mb-3" />
            <h3 className="text-sm font-medium text-neutral-200">
              No hay envíos en la cola actual
            </h3>
            <p className="text-xs text-neutral-500 mt-1">
              Al enviar un correo individual o por lotes desde Redactar, verás aquí el progreso en tiempo real.
            </p>
          </div>
        ) : (
          <>
            {/* Summary bar */}
            <div className="rounded-2xl bg-[#141414] border border-[#262626] p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-neutral-300 font-medium">
                  {queue.isRunning
                    ? `Enviando lote (${completedCount}/${queue.total})...`
                    : `Lote finalizado (${completedCount}/${queue.total})`}
                </span>
                <div className="flex items-center gap-3 font-mono">
                  <span className="text-emerald-400">{successCount} OK</span>
                  <span className="text-red-400">{failedCount} Error</span>
                  <span className="text-[#D4AF37]">{pct}%</span>
                </div>
              </div>
              <div className="h-2 w-full rounded-full bg-[#262626] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#D4AF37] transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>

            {/* Items */}
            <div className="rounded-2xl bg-[#141414] border border-[#262626] divide-y divide-[#262626] overflow-hidden">
              {queue.items.map((item, idx) => (
                <div
                  key={item.id}
                  className="px-4 py-3 flex items-center justify-between gap-4 text-xs"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-6 text-right font-mono text-neutral-500 shrink-0">
                      #{idx + 1}
                    </span>
                    {item.status === 'success' && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    )}
                    {item.status === 'failed' && (
                      <XCircle className="w-4 h-4 text-red-400 shrink-0" />
                    )}
                    {item.status === 'sending' && (
                      <Loader2 className="w-4 h-4 text-[#D4AF37] animate-spin shrink-0" />
                    )}
                    {item.status === 'pending' && (
                      <Clock className="w-4 h-4 text-neutral-500 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="font-mono text-neutral-100 truncate">{item.to}</div>
                      {item.error && (
                        <div className="text-[11px] text-red-400 truncate mt-0.5">
                          {item.error}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0 font-mono text-[11px]">
                    {item.resendId ? (
                      <span className="px-2 py-0.5 rounded-md bg-[#D4AF37]/12 text-[#F5E6B3] border border-[#D4AF37]/30">
                        {item.resendId}
                      </span>
                    ) : (
                      <span className="text-neutral-500 capitalize">{item.status}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
