import {
  Inbox,
  Send,
  FileEdit,
  LayoutTemplate,
  ListChecks,
  AtSign,
  Users,
  Bell,
  Settings,
  PenSquare,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';

export function Sidebar({
  activeTab,
  onSelectTab,
  collapsed,
  onToggleCollapse,
  onOpenComposer,
  onOpenSettings,
  canManageSettings = true,
  counts,
  sentTodayCount,
  dailyLimit,
  hasApiKey,
  queueRunning,
  hasCriticalUnread,
}) {
  const quotaPct = Math.min(100, Math.round((sentTodayCount / Math.max(1, dailyLimit)) * 100));
  const quotaBarColor =
    quotaPct >= 100
      ? 'bg-red-500'
      : quotaPct >= 80
        ? 'bg-amber-400'
        : 'bg-[#D4AF37]';

  const navItems = [
    { id: 'inbox', label: 'Recibidos', icon: Inbox, count: counts.inbox || 0 },
    { id: 'sent', label: 'Enviados', icon: Send, count: counts.sent },
    { id: 'drafts', label: 'Borradores', icon: FileEdit, count: counts.drafts },
    { id: 'templates', label: 'Plantillas', icon: LayoutTemplate, count: counts.templates },
    {
      id: 'notifications',
      label: 'Notificaciones',
      icon: Bell,
      count: counts.notifications,
      critical: hasCriticalUnread,
    },
    { id: 'contacts', label: 'Contactos', icon: Users, count: counts.contacts },
    { id: 'aliases', label: 'Alias', icon: AtSign, count: counts.aliases },
    {
      id: 'queue',
      label: 'Cola de envío',
      icon: ListChecks,
      count: counts.queue,
      pulse: queueRunning,
    },
  ];

  return (
    <aside
      className={`flex flex-col shrink-0 bg-[#141414] border-r border-[#262626] transition-all duration-200 ${
        collapsed ? 'w-[72px]' : 'w-[248px]'
      }`}
    >
      {/* Brand header */}
      <div className="h-14 px-3.5 flex items-center justify-between border-b border-[#262626]">
        {!collapsed && (
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center shrink-0">
              <Sparkles className="w-3.5 h-3.5 text-[#D4AF37]" />
            </div>
            <div className="truncate">
              <div className="text-xs font-bold tracking-[0.2em] text-[#D4AF37] uppercase leading-none">
                RONDA
              </div>
              <div className="text-[11px] text-neutral-400 font-medium mt-0.5 truncate">
                Mail Studio
              </div>
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={onToggleCollapse}
          title={collapsed ? 'Expandir barra lateral' : 'Colapsar barra lateral'}
          className={`p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800/80 transition-colors ${
            collapsed ? 'mx-auto' : ''
          }`}
        >
          {collapsed ? (
            <PanelLeftOpen className="w-4 h-4" />
          ) : (
            <PanelLeftClose className="w-4 h-4" />
          )}
        </button>
      </div>

      {/* Compose CTA */}
      <div className="p-3">
        <button
          type="button"
          onClick={onOpenComposer}
          title="Redactar nuevo correo"
          className={`w-full flex items-center justify-center gap-2 rounded-xl bg-[#D4AF37] hover:bg-[#E2C15A] active:scale-[0.99] text-[#0A0A0A] font-semibold text-sm transition-all shadow-lg shadow-[#D4AF37]/10 cursor-pointer ${
            collapsed ? 'h-11 px-0' : 'h-11 px-4'
          }`}
        >
          <PenSquare className="w-4 h-4 shrink-0" />
          {!collapsed && <span>Redactar</span>}
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-2.5 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              title={collapsed ? `${item.label} (${item.count})` : undefined}
              className={`w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#D4AF37]/12 text-[#F5E6B3] border border-[#D4AF37]/30 font-medium'
                  : 'text-neutral-400 hover:text-neutral-100 hover:bg-[#1C1C1C] border border-transparent'
              } ${collapsed ? 'justify-center px-0' : ''}`}
            >
              <div className="relative shrink-0">
                <Icon className={`w-4 h-4 ${isActive ? 'text-[#D4AF37]' : ''}`} />
                {item.pulse && (
                  <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                )}
              </div>
              {!collapsed && (
                <>
                  <span className="flex-1 text-left truncate">{item.label}</span>
                  <span
                    className={`text-[11px] font-mono px-1.5 py-0.5 rounded-md ${
                      item.critical && item.count > 0
                        ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                        : isActive
                          ? 'bg-[#D4AF37]/20 text-[#D4AF37]'
                          : 'bg-neutral-800/80 text-neutral-400'
                    }`}
                  >
                    {item.count}
                  </span>
                </>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom quota + settings */}
      <div className="p-3 border-t border-[#262626] space-y-2.5">
        {!collapsed ? (
          <div className="rounded-xl bg-[#0E0E0E] border border-[#262626] p-3">
            <div className="flex items-center justify-between text-[11px] mb-1.5">
              <span className="text-neutral-400 font-medium">Enviados hoy</span>
              <span className="font-mono text-neutral-200 font-semibold">
                {sentTodayCount} / {dailyLimit}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[#262626] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${quotaBarColor}`}
                style={{ width: `${quotaPct}%` }}
              />
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[10px] text-neutral-500">
              <span>Resend Free Tier</span>
              <span>700ms / env</span>
            </div>
          </div>
        ) : (
          <div
            title={`Enviados hoy: ${sentTodayCount} / ${dailyLimit}`}
            className="flex flex-col items-center justify-center py-1.5 rounded-lg bg-[#0E0E0E] border border-[#262626]"
          >
            <span className="text-[10px] font-mono text-[#D4AF37] font-semibold">
              {sentTodayCount}
            </span>
            <span className="text-[9px] text-neutral-500">/{dailyLimit}</span>
          </div>
        )}

        {canManageSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            title="Configuración"
            className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm transition-colors cursor-pointer border ${
              !hasApiKey
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-200 hover:bg-amber-500/15'
                : 'bg-transparent border-transparent text-neutral-400 hover:text-white hover:bg-[#1C1C1C]'
            } ${collapsed ? 'justify-center px-0' : ''}`}
          >
            {!hasApiKey ? (
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
            ) : (
              <Settings className="w-4 h-4 shrink-0" />
            )}
            {!collapsed && (
              <span className="flex-1 text-left truncate">
                {!hasApiKey ? 'Configurar Key' : 'Configuración'}
              </span>
            )}
          </button>
        )}
      </div>
    </aside>
  );
}
