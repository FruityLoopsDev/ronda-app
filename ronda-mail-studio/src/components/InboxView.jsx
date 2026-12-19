import { useState, useMemo } from 'react';
import { ConfirmModal } from './ConfirmModal';
import {
  Inbox,
  Reply,
  Trash2,
  MailOpen,
  Mail,
  Sparkles,
  Clock,
  AlertTriangle,
} from 'lucide-react';
import { isEmulatorMode } from '../services/firebaseAuth';

function formatShortTime(iso) {
  if (!iso) return '';
  try {
    const date = new Date(iso);
    const now = new Date();
    const sameDay =
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate();

    if (sameDay) {
      return new Intl.DateTimeFormat('es-CO', {
        hour: '2-digit',
        minute: '2-digit',
      }).format(date);
    }
    return new Intl.DateTimeFormat('es-CO', {
      day: '2-digit',
      month: 'short',
    }).format(date);
  } catch {
    return '';
  }
}

export function InboxView({
  emails,
  loading,
  error,
  searchQuery,
  canDelete = false,
  onMarkRead,
  onDelete,
  onBulkDelete,
  onReply,
  onSimulateIncoming,
}) {
  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'unread'
  const [selectedId, setSelectedId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [checkedIds, setCheckedIds] = useState([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  const filtered = useMemo(() => {
    const q = (searchQuery || '').trim().toLowerCase();
    return emails.filter((item) => {
      if (filterMode === 'unread' && item.read) return false;
      if (!q) return true;
      return (
        (item.from || '').toLowerCase().includes(q) ||
        (item.fromName || '').toLowerCase().includes(q) ||
        (item.to || '').toLowerCase().includes(q) ||
        (item.subject || '').toLowerCase().includes(q) ||
        (item.snippet || '').toLowerCase().includes(q)
      );
    });
  }, [emails, filterMode, searchQuery]);

  const visibleIds = useMemo(() => filtered.map((m) => m.id), [filtered]);
  const activeCheckedIds = useMemo(
    () => checkedIds.filter((id) => visibleIds.includes(id)),
    [checkedIds, visibleIds]
  );
  const allVisibleChecked =
    visibleIds.length > 0 && activeCheckedIds.length === visibleIds.length;

  const toggleCheck = (id) => {
    setCheckedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleCheckAll = () => {
    setCheckedIds(allVisibleChecked ? [] : visibleIds);
  };

  const selected = useMemo(() => {
    if (!filtered.length) return null;
    return filtered.find((m) => m.id === selectedId) || filtered[0];
  }, [filtered, selectedId]);

  const handleSelect = (mail) => {
    setSelectedId(mail.id);
    if (!mail.read) {
      onMarkRead?.(mail.id, true);
    }
  };

  return (
    <>
      {/* Lista de correos recibidos */}
      <section className="w-full md:w-[340px] lg:w-[380px] shrink-0 bg-[#141414] border-r border-[#262626] flex flex-col min-h-0">
        <div className="px-4 py-2.5 border-b border-[#262626] flex items-center justify-between gap-2 text-xs text-neutral-400">
          {canDelete && activeCheckedIds.length > 0 ? (
            <div className="flex items-center justify-between gap-2 w-full">
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={allVisibleChecked}
                  onChange={toggleCheckAll}
                  aria-label="Seleccionar todos los correos recibidos"
                  className="w-3.5 h-3.5 accent-[#D4AF37] cursor-pointer"
                />
                <span className="text-neutral-200 font-medium">
                  {activeCheckedIds.length} seleccionado{activeCheckedIds.length > 1 ? 's' : ''}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmBulkDelete(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-500/15 border border-red-500/40 text-red-300 hover:bg-red-500/25 text-[11px] font-semibold cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Eliminar ({activeCheckedIds.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCheckedIds([])}
                  className="text-[11px] text-neutral-400 hover:text-white cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-1.5">
                {canDelete && filtered.length > 0 && (
                  <input
                    type="checkbox"
                    checked={allVisibleChecked}
                    onChange={toggleCheckAll}
                    title="Seleccionar todos"
                    aria-label="Seleccionar todos los correos recibidos"
                    className="w-3.5 h-3.5 mr-1 accent-[#D4AF37] cursor-pointer"
                  />
                )}
                <span className="font-medium text-neutral-200">Recibidos ({filtered.length})</span>
                <div className="flex items-center bg-[#0A0A0A] border border-[#262626] rounded-lg p-0.5 ml-1">
                  <button
                    type="button"
                    onClick={() => setFilterMode('all')}
                    className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                      filterMode === 'all'
                        ? 'bg-[#D4AF37] text-[#0A0A0A] font-semibold'
                        : 'text-neutral-400 hover:text-neutral-200'
                    }`}
                  >
                    Todos
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterMode('unread')}
                    className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                      filterMode === 'unread'
                        ? 'bg-[#D4AF37] text-[#0A0A0A] font-semibold'
                        : 'text-neutral-400 hover:text-neutral-200'
                    }`}
                  >
                    No leídos
                  </button>
                </div>
              </div>

              {isEmulatorMode && onSimulateIncoming && (
                <button
                  type="button"
                  onClick={onSimulateIncoming}
                  title="Crear un correo recibido de prueba en el emulador"
                  className="text-[11px] font-mono text-[#D4AF37] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Simular</span>
                </button>
              )}
            </>
          )}
        </div>

        {error && (
          <div className="m-3 rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-xs text-red-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>No se pudo sincronizar la bandeja de entrada ({error.message || 'permisos Firestore'}).</span>
          </div>
        )}

        <div className="flex-1 overflow-y-auto divide-y divide-[#262626]/70">
          {loading ? (
            <div className="p-10 text-center text-xs text-neutral-500">
              Sincronizando bandeja de entrada...
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center">
              <Inbox className="w-8 h-8 text-neutral-600 mx-auto mb-3" />
              <p className="text-sm font-medium text-neutral-300">
                Bandeja de entrada vacía
              </p>
              <p className="text-xs text-neutral-500 mt-1 leading-relaxed">
                Los correos enviados a <strong className="text-[#D4AF37]">@ronda.uno</strong> mediante Cloudflare Email Routing aparecerán aquí en tiempo real.
              </p>
              {isEmulatorMode && onSimulateIncoming && (
                <button
                  type="button"
                  onClick={onSimulateIncoming}
                  className="mt-4 px-3.5 py-2 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-xs font-medium text-[#F5E6B3] hover:bg-[#D4AF37]/25 cursor-pointer"
                >
                  + Simular correo entrante
                </button>
              )}
            </div>
          ) : (
            filtered.map((item) => {
              const active = selected?.id === item.id;
              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleSelect(item)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') handleSelect(item);
                  }}
                  className={`w-full text-left px-4 py-3 transition-colors cursor-pointer border-l-2 ${
                    active
                      ? 'bg-[#1C1C1C] border-l-[#D4AF37]'
                      : 'bg-transparent border-l-transparent hover:bg-[#191919]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-2 min-w-0">
                      {canDelete && (
                        <input
                          type="checkbox"
                          checked={activeCheckedIds.includes(item.id)}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleCheck(item.id)}
                          aria-label={`Seleccionar correo ${item.subject}`}
                          className="w-3.5 h-3.5 accent-[#D4AF37] shrink-0 cursor-pointer"
                        />
                      )}
                      {!item.read && (
                        <span className="w-2 h-2 rounded-full bg-[#D4AF37] shrink-0" />
                      )}
                      <span
                        className={`text-xs truncate ${
                          !item.read ? 'font-semibold text-white' : 'text-neutral-300'
                        }`}
                      >
                        {item.fromName || item.from}
                      </span>
                    </div>
                    <span className="text-[11px] text-neutral-500 shrink-0">
                      {formatShortTime(item.receivedAt)}
                    </span>
                  </div>
                  <div
                    className={`text-xs truncate ${
                      !item.read ? 'font-semibold text-neutral-100' : 'text-neutral-300'
                    }`}
                  >
                    {item.subject}
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-neutral-500 truncate">
                      {item.snippet || item.to}
                    </span>
                    {canDelete && (
                      <button
                        type="button"
                        title="Eliminar correo"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteId(item.id);
                        }}
                        className="p-1 rounded-lg text-neutral-500 hover:text-red-400 hover:bg-red-500/10 shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Panel de lectura */}
      <section className="flex-1 flex flex-col min-w-0 bg-[#0A0A0A] overflow-hidden">
        {!selected ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <MailOpen className="w-9 h-9 text-neutral-700 mb-3" />
            <p className="text-sm text-neutral-400">Selecciona un correo recibido para leerlo</p>
          </div>
        ) : (
          <>
            <div className="px-6 py-4 bg-[#141414] border-b border-[#262626] flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-semibold text-white break-words">
                  {selected.subject}
                </h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-400">
                  <span>
                    <strong className="text-neutral-300">De:</strong>{' '}
                    {selected.fromName ? `${selected.fromName} <${selected.from}>` : selected.from}
                  </span>
                  <span>
                    <strong className="text-neutral-300">Para:</strong>{' '}
                    <span className="font-mono text-[#D4AF37]">{selected.to}</span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-neutral-500">
                    <Clock className="w-3 h-3" />
                    {new Date(selected.receivedAt).toLocaleString('es-CO')}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onReply?.(selected)}
                  className="px-3.5 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E2C15A] text-[#0A0A0A] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Reply className="w-3.5 h-3.5" />
                  <span>Responder</span>
                </button>
                <button
                  type="button"
                  onClick={() => onMarkRead?.(selected.id, !selected.read)}
                  title={selected.read ? 'Marcar como no leído' : 'Marcar como leído'}
                  className="p-2 rounded-xl bg-[#0A0A0A] border border-[#262626] text-neutral-400 hover:text-white cursor-pointer"
                >
                  {selected.read ? <Mail className="w-4 h-4" /> : <MailOpen className="w-4 h-4" />}
                </button>
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(selected.id)}
                    title="Eliminar correo"
                    className="px-3 py-2 rounded-xl bg-[#0A0A0A] border border-[#262626] text-neutral-300 hover:text-red-300 hover:border-red-500/40 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Eliminar</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              {selected.htmlBody ? (
                <iframe
                  title="Contenido del correo recibido"
                  sandbox=""
                  srcDoc={selected.htmlBody}
                  className="w-full h-full min-h-[420px] rounded-xl bg-white border border-[#262626]"
                />
              ) : (
                <div className="max-w-3xl rounded-2xl bg-[#141414] border border-[#262626] p-6 text-sm text-neutral-200 whitespace-pre-wrap leading-relaxed">
                  {selected.textBody || '(Correo sin cuerpo de texto)'}
                </div>
              )}
            </div>
          </>
        )}
      </section>

      <ConfirmModal
        isOpen={Boolean(confirmDeleteId)}
        title="Eliminar correo recibido"
        message="Este correo se eliminará permanentemente de la bandeja de entrada en Firestore."
        confirmLabel="Eliminar"
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={() => {
          const targetId = confirmDeleteId;
          setConfirmDeleteId(null);
          if (targetId) onDelete?.(targetId);
        }}
      />

      <ConfirmModal
        isOpen={confirmBulkDelete}
        title={`Eliminar ${activeCheckedIds.length} correo(s) recibido(s)`}
        message={`Se eliminarán permanentemente ${activeCheckedIds.length} correos seleccionados de la bandeja de entrada en Firestore.`}
        confirmLabel={`Eliminar (${activeCheckedIds.length})`}
        onCancel={() => setConfirmBulkDelete(false)}
        onConfirm={() => {
          const targets = [...activeCheckedIds];
          setConfirmBulkDelete(false);
          setCheckedIds([]);
          if (targets.length) {
            if (onBulkDelete) {
              onBulkDelete(targets);
            } else {
              targets.forEach((id) => onDelete?.(id));
            }
          }
        }}
      />
    </>
  );
}
