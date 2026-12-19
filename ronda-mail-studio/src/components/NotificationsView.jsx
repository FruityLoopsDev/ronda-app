import { useState, useMemo } from 'react';
import { ModalShell } from './ModalShell';
import {
  Bell,
  AlertOctagon,
  AlertTriangle,
  Info,
  CheckCheck,
  Trash2,
  Plus,
  X,
  ArrowRight,
  Check,
} from 'lucide-react';

const PRIORITY_META = {
  P0: {
    rank: 0,
    label: 'P0 · Crítica',
    icon: AlertOctagon,
    badge: 'bg-red-500/15 text-red-300 border-red-500/35',
    border: 'border-l-red-500',
  },
  P1: {
    rank: 1,
    label: 'P1 · Operativa',
    icon: AlertTriangle,
    badge: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
    border: 'border-l-amber-400',
  },
  P2: {
    rank: 2,
    label: 'P2 · Info',
    icon: Info,
    badge: 'bg-[#D4AF37]/15 text-[#F5E6B3] border-[#D4AF37]/30',
    border: 'border-l-[#D4AF37]',
  },
};

const FILTERS = [
  { id: 'all', label: 'Todas' },
  { id: 'unread', label: 'No leídas' },
  { id: 'P0', label: 'P0 Crítica' },
  { id: 'P1', label: 'P1 Operativa' },
  { id: 'P2', label: 'P2 Info' },
];

function formatDate(iso) {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('es-CO', {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

export function NotificationsView({
  notifications,
  searchQuery,
  onMarkRead,
  onMarkAllRead,
  onDelete,
  onClearRead,
  onAddManual,
  onAction,
}) {
  const [filter, setFilter] = useState('all');
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ priority: 'P1', title: '', message: '' });

  const sorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...notifications]
      .filter((n) => {
        if (filter === 'unread' && n.read) return false;
        if (['P0', 'P1', 'P2'].includes(filter) && n.priority !== filter) return false;
        if (!q) return true;
        return (
          (n.title || '').toLowerCase().includes(q) ||
          (n.message || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        // 1. Unread first
        if (a.read !== b.read) return a.read ? 1 : -1;
        // 2. Priority P0 -> P1 -> P2
        const rankA = PRIORITY_META[a.priority]?.rank ?? 2;
        const rankB = PRIORITY_META[b.priority]?.rank ?? 2;
        if (rankA !== rankB) return rankA - rankB;
        // 3. Newest first
        return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
      });
  }, [notifications, filter, searchQuery]);

  const counts = useMemo(
    () => ({
      P0: notifications.filter((n) => !n.read && n.priority === 'P0').length,
      P1: notifications.filter((n) => !n.read && n.priority === 'P1').length,
      P2: notifications.filter((n) => !n.read && n.priority === 'P2').length,
    }),
    [notifications]
  );

  const handleCreate = (e) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    onAddManual({
      priority: form.priority,
      title: form.title.trim(),
      message: form.message.trim(),
    });
    setForm({ priority: 'P1', title: '', message: '' });
    setCreating(false);
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 bg-[#0A0A0A]">
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-lg font-semibold text-white">
              Centro de Notificaciones por Prioridad
            </h1>
            <p className="text-xs text-neutral-400 mt-0.5">
              Ordenadas automáticamente: <span className="text-red-300">P0 Crítica</span> →{' '}
              <span className="text-amber-300">P1 Operativa</span> →{' '}
              <span className="text-[#F5E6B3]">P2 Info</span>.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={onMarkAllRead}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#141414] border border-[#262626] text-xs text-neutral-300 hover:text-white cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5 text-[#D4AF37]" />
              Marcar todo leído
            </button>
            <button
              type="button"
              onClick={onClearRead}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#141414] border border-[#262626] text-xs text-neutral-400 hover:text-red-300 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Limpiar leídas
            </button>
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#D4AF37] hover:bg-[#E2C15A] text-[#0A0A0A] text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Nueva alerta
            </button>
          </div>
        </div>

        {/* Summary KPI strip */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-xl bg-[#141414] border border-red-500/25 p-3 flex items-center justify-between">
            <span className="text-xs text-red-300 font-medium">P0 Críticas activas</span>
            <span className="text-lg font-mono font-bold text-red-300">{counts.P0}</span>
          </div>
          <div className="rounded-xl bg-[#141414] border border-amber-500/25 p-3 flex items-center justify-between">
            <span className="text-xs text-amber-300 font-medium">P1 Operativas</span>
            <span className="text-lg font-mono font-bold text-amber-300">{counts.P1}</span>
          </div>
          <div className="rounded-xl bg-[#141414] border border-[#D4AF37]/25 p-3 flex items-center justify-between">
            <span className="text-xs text-[#F5E6B3] font-medium">P2 Informativas</span>
            <span className="text-lg font-mono font-bold text-[#F5E6B3]">{counts.P2}</span>
          </div>
        </div>

        {/* Filter pills */}
        <div className="flex items-center gap-1 bg-[#141414] border border-[#262626] rounded-xl p-1 w-fit flex-wrap">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-3 py-1 rounded-lg text-xs font-medium cursor-pointer ${
                filter === f.id
                  ? 'bg-[#D4AF37] text-[#0A0A0A] font-semibold'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* List */}
        {sorted.length === 0 ? (
          <div className="rounded-2xl bg-[#141414] border border-[#262626] p-12 text-center">
            <Bell className="w-8 h-8 text-neutral-600 mx-auto mb-3" />
            <p className="text-sm text-neutral-300">Todo en orden. Sin notificaciones en esta vista.</p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {sorted.map((item) => {
              const meta = PRIORITY_META[item.priority] || PRIORITY_META.P2;
              const Icon = meta.icon;
              return (
                <div
                  key={item.id}
                  className={`rounded-xl bg-[#141414] border border-[#262626] border-l-4 ${meta.border} p-4 flex items-start justify-between gap-4 transition-opacity ${
                    item.read ? 'opacity-55' : 'opacity-100'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className={`p-2 rounded-lg border shrink-0 ${meta.badge}`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${meta.badge}`}
                        >
                          {meta.label}
                        </span>
                        {!item.read && (
                          <span className="w-2 h-2 rounded-full bg-[#D4AF37]" title="No leída" />
                        )}
                        <span className="text-[11px] text-neutral-500 font-mono">
                          {formatDate(item.createdAt)}
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-white mt-1">{item.title}</h3>
                      {item.message && (
                        <p className="text-xs text-neutral-400 mt-0.5 break-words">
                          {item.message}
                        </p>
                      )}
                      {item.actionLabel && item.actionType && (
                        <button
                          type="button"
                          onClick={() => onAction(item)}
                          className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#D4AF37] hover:underline cursor-pointer"
                        >
                          <span>{item.actionLabel}</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {!item.read && (
                      <button
                        type="button"
                        onClick={() => onMarkRead(item.id)}
                        title="Marcar como leída"
                        className="p-1.5 rounded-lg text-neutral-400 hover:text-emerald-400 hover:bg-emerald-500/10 cursor-pointer"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDelete(item.id)}
                      title="Descartar"
                      className="p-1.5 rounded-lg text-neutral-500 hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {creating && (
        <ModalShell
          isOpen={creating}
          onClose={() => setCreating(false)}
          maxWidthClass="max-w-md"
          ariaLabel="Crear alerta o recordatorio"
        >
          <form
            onSubmit={handleCreate}
            className="flex flex-col flex-1 min-h-0"
          >
            <div className="px-5 py-3.5 border-b border-[#262626] flex items-center justify-between shrink-0">
              <h3 className="text-sm font-semibold text-white">Crear alerta / recordatorio</h3>
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="p-1 rounded-lg text-neutral-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 overflow-y-auto flex-1">
              <div>
                <label className="block text-xs text-neutral-400 mb-1">Prioridad</label>
                <select
                  value={form.priority}
                  onChange={(e) => setForm((p) => ({ ...p, priority: e.target.value }))}
                  className="w-full h-9 px-3 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm text-white focus:outline-none focus:border-[#D4AF37]/60"
                >
                  <option value="P0">P0 · Crítica</option>
                  <option value="P1">P1 · Operativa</option>
                  <option value="P2">P2 · Informativa</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-neutral-400 mb-1">Título</label>
                <input
                  required
                  value={form.title}
                  onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="Ej. Enviar recordatorio 24h antes del evento"
                  className="w-full h-9 px-3 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm text-white focus:outline-none focus:border-[#D4AF37]/60"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-400 mb-1">Detalle</label>
                <textarea
                  rows={3}
                  value={form.message}
                  onChange={(e) => setForm((p) => ({ ...p, message: e.target.value }))}
                  placeholder="Contexto o acción requerida..."
                  className="w-full p-3 rounded-xl bg-[#0A0A0A] border border-[#262626] text-xs text-white focus:outline-none focus:border-[#D4AF37]/60"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 bg-[#101010] border-t border-[#262626] flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="h-9 px-4 rounded-xl text-xs text-neutral-400 hover:text-white cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-xl bg-[#D4AF37] text-[#0A0A0A] text-xs font-semibold cursor-pointer"
              >
                Guardar alerta
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
