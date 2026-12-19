import { useState } from 'react';
import { ModalShell } from './ModalShell';
import {
  AtSign,
  Plus,
  Star,
  Edit3,
  Trash2,
  Send,
  X,
  Save,
  CheckCircle2,
  PauseCircle,
} from 'lucide-react';
import { isValidEmail } from '../services/mailerApi';

const EMPTY_ALIAS = {
  id: '',
  displayName: 'RONDA',
  email: '',
  replyTo: '',
  tag: 'Operación',
  signature: '',
  active: true,
  isDefault: false,
};

export function AliasesView({
  aliases,
  searchQuery,
  onSaveAlias,
  onDeleteAlias,
  onSetDefault,
  onToggleActive,
  onComposeWithAlias,
}) {
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');

  const q = searchQuery.trim().toLowerCase();
  const filtered = aliases.filter((a) => {
    if (!q) return true;
    return (
      a.email.toLowerCase().includes(q) ||
      (a.displayName || '').toLowerCase().includes(q) ||
      (a.tag || '').toLowerCase().includes(q)
    );
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!isValidEmail(editing.email)) {
      setError('Ingresa una dirección de correo válida (ej. eventos@ronda.uno).');
      return;
    }
    if (editing.replyTo && !isValidEmail(editing.replyTo)) {
      setError('El correo de Reply-To no tiene un formato válido.');
      return;
    }
    setError('');
    onSaveAlias(editing);
    setEditing(null);
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 bg-[#0A0A0A]">
      <div className="max-w-5xl mx-auto">
        <div className="flex items-center justify-between flex-wrap gap-3 mb-6">
          <div>
            <h1 className="text-lg font-semibold text-white">Direcciones y Alias</h1>
            <p className="text-xs text-neutral-400 mt-0.5">
              Gestiona identidades remitentes (<code className="text-[#D4AF37]">@ronda.uno</code>) y Reply-To para tus envíos.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setError('');
              setEditing({ ...EMPTY_ALIAS });
            }}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#D4AF37] hover:bg-[#E2C15A] text-[#0A0A0A] text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Nuevo alias
          </button>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-2xl bg-[#141414] border border-[#262626] p-12 text-center">
            <AtSign className="w-8 h-8 text-neutral-600 mx-auto mb-3" />
            <p className="text-sm text-neutral-300">No hay direcciones o alias que coincidan.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((alias) => (
              <div
                key={alias.id}
                className={`flex flex-col rounded-2xl bg-[#141414] border transition-colors overflow-hidden ${
                  alias.isDefault
                    ? 'border-[#D4AF37]/50'
                    : 'border-[#262626] hover:border-neutral-700'
                }`}
              >
                <div className="p-4 flex-1 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-[#D4AF37]/12 text-[#D4AF37] border border-[#D4AF37]/25">
                      {alias.tag || 'Alias'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {alias.isDefault && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#F5E6B3]">
                          <Star className="w-3 h-3 fill-[#D4AF37] text-[#D4AF37]" />
                          Predeterminado
                        </span>
                      )}
                      {alias.active ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" title="Activo" />
                      ) : (
                        <PauseCircle className="w-3.5 h-3.5 text-neutral-500" title="Pausado" />
                      )}
                    </div>
                  </div>

                  <div>
                    <div className="text-sm font-semibold text-white truncate">
                      {alias.displayName || 'RONDA'}
                    </div>
                    <div className="text-xs font-mono text-[#F5E6B3] truncate mt-0.5">
                      {alias.email}
                    </div>
                  </div>

                  {alias.replyTo && (
                    <div className="text-[11px] text-neutral-400 truncate">
                      Reply-To: <span className="font-mono text-neutral-300">{alias.replyTo}</span>
                    </div>
                  )}
                </div>

                <div className="px-3 py-2.5 bg-[#0F0F0F] border-t border-[#262626] flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1">
                    {!alias.isDefault && (
                      <button
                        type="button"
                        onClick={() => onSetDefault(alias.id)}
                        title="Marcar como predeterminado"
                        className="p-1.5 rounded-lg text-neutral-400 hover:text-[#D4AF37] hover:bg-neutral-800 cursor-pointer"
                      >
                        <Star className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onToggleActive(alias.id)}
                      title={alias.active ? 'Pausar alias' : 'Activar alias'}
                      className="px-2 py-1 rounded-lg text-[11px] text-neutral-400 hover:text-white hover:bg-neutral-800 cursor-pointer"
                    >
                      {alias.active ? 'Pausar' : 'Activar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setEditing({ ...alias });
                      }}
                      title="Editar"
                      className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    {!alias.isDefault && (
                      <button
                        type="button"
                        onClick={() => onDeleteAlias(alias.id)}
                        title="Eliminar"
                        className="p-1.5 rounded-lg text-neutral-400 hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={!alias.active}
                    onClick={() => onComposeWithAlias(alias)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#D4AF37]/15 text-[#F5E6B3] hover:bg-[#D4AF37] hover:text-[#0A0A0A] disabled:opacity-40 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Send className="w-3 h-3" />
                    Usar
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {editing && (
        <ModalShell
          isOpen={Boolean(editing)}
          onClose={() => setEditing(null)}
          maxWidthClass="max-w-md"
          ariaLabel={editing.id ? 'Editar dirección / alias' : 'Nueva dirección / alias'}
        >
          <form
            onSubmit={handleSubmit}
            className="flex flex-col flex-1 min-h-0"
          >
            <div className="px-5 py-3.5 border-b border-[#262626] flex items-center justify-between shrink-0">
              <h3 className="text-sm font-semibold text-white">
                {editing.id ? 'Editar dirección / alias' : 'Nueva dirección / alias'}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1 rounded-lg text-neutral-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 overflow-y-auto flex-1">
              {error && (
                <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
                  {error}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-neutral-400 mb-1">Nombre visible</label>
                  <input
                    required
                    value={editing.displayName}
                    onChange={(e) => setEditing((p) => ({ ...p, displayName: e.target.value }))}
                    placeholder="RONDA Eventos"
                    className="w-full h-9 px-3 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm text-white focus:outline-none focus:border-[#D4AF37]/60"
                  />
                </div>
                <div>
                  <label className="block text-xs text-neutral-400 mb-1">Etiqueta</label>
                  <input
                    value={editing.tag}
                    onChange={(e) => setEditing((p) => ({ ...p, tag: e.target.value }))}
                    placeholder="Eventos / VIP / Soporte"
                    className="w-full h-9 px-3 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm text-white focus:outline-none focus:border-[#D4AF37]/60"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-neutral-400 mb-1">Dirección / Alias</label>
                <input
                  type="email"
                  required
                  value={editing.email}
                  onChange={(e) => setEditing((p) => ({ ...p, email: e.target.value }))}
                  placeholder="eventos@ronda.uno"
                  className="w-full h-9 px-3 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm font-mono text-white focus:outline-none focus:border-[#D4AF37]/60"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-400 mb-1">
                  Reply-To (opcional)
                </label>
                <input
                  type="email"
                  value={editing.replyTo}
                  onChange={(e) => setEditing((p) => ({ ...p, replyTo: e.target.value }))}
                  placeholder="hola@ronda.uno"
                  className="w-full h-9 px-3 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm font-mono text-white focus:outline-none focus:border-[#D4AF37]/60"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-400 mb-1">
                  Firma breve (opcional)
                </label>
                <input
                  value={editing.signature}
                  onChange={(e) => setEditing((p) => ({ ...p, signature: e.target.value }))}
                  placeholder="Equipo RONDA · Bogotá"
                  className="w-full h-9 px-3 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm text-white focus:outline-none focus:border-[#D4AF37]/60"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-neutral-300 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(editing.isDefault)}
                  onChange={(e) => setEditing((p) => ({ ...p, isDefault: e.target.checked }))}
                  className="accent-[#D4AF37]"
                />
                Usar como remitente predeterminado
              </label>
            </div>
            <div className="px-5 py-3.5 bg-[#101010] border-t border-[#262626] flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="h-9 px-4 rounded-xl text-xs text-neutral-400 hover:text-white cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[#D4AF37] text-[#0A0A0A] text-xs font-semibold cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Guardar alias
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
