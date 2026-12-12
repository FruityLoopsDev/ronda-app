import { Search, X, CheckCircle2, AlertTriangle, KeyRound } from 'lucide-react';

const STATUS_FILTERS = [
  { id: 'all', label: 'Todos' },
  { id: 'success', label: 'Exitosos' },
  { id: 'failed', label: 'Fallidos' },
];

export function TopBar({
  activeTab,
  searchQuery,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  hasApiKey,
  onOpenSettings,
}) {
  return (
    <header className="h-14 shrink-0 bg-[#141414] border-b border-[#262626] px-4 flex items-center justify-between gap-3">
      {/* Search bar */}
      <div className="relative flex-1 max-w-xl">
        <Search className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Buscar por destinatario, asunto o ID de Resend..."
          className="w-full h-9 pl-10 pr-8 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-[#D4AF37]/60 transition-colors"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => onSearchChange('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-neutral-200 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Status filters (only on Sent tab) */}
      <div className="flex items-center gap-2.5 shrink-0">
        {activeTab === 'sent' && (
          <div className="flex items-center bg-[#0A0A0A] border border-[#262626] rounded-xl p-0.5">
            {STATUS_FILTERS.map((f) => {
              const active = statusFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onStatusFilterChange(f.id)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#D4AF37] text-[#0A0A0A] font-semibold'
                      : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        )}

        {/* API Key status pill */}
        <button
          type="button"
          onClick={onOpenSettings}
          className={`hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs border transition-colors cursor-pointer ${
            hasApiKey
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300 hover:bg-emerald-500/15'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-300 hover:bg-amber-500/15'
          }`}
        >
          {hasApiKey ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Worker listo</span>
            </>
          ) : (
            <>
              <KeyRound className="w-3.5 h-3.5" />
              <span>Sin X-Ronda-Key</span>
              <AlertTriangle className="w-3 h-3" />
            </>
          )}
        </button>
      </div>
    </header>
  );
}
