import { useState, useRef, useMemo } from 'react';
import { ModalShell } from './ModalShell';
import {
  Users,
  Plus,
  RefreshCw,
  Upload,
  Download,
  Send,
  Trash2,
  Edit3,
  X,
  Save,
  CheckSquare,
  Square,
  Loader2,
} from 'lucide-react';
import { isValidEmail } from '../services/mailerApi';

const STAGES = [
  { id: 'all', label: 'Todos' },
  { id: 'waitlist', label: 'Waitlist' },
  { id: 'notificado', label: 'Notificado' },
  { id: 'asistente', label: 'Asistente' },
  { id: 'vip', label: 'VIP' },
  { id: 'archivado', label: 'Archivado' },
];

const STAGE_BADGE = {
  waitlist: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  notificado: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  asistente: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  vip: 'bg-[#D4AF37]/20 text-[#F5E6B3] border-[#D4AF37]/40',
  archivado: 'bg-neutral-800 text-neutral-400 border-[#262626]',
};

function normalizeStage(raw) {
  const s = String(raw || '').toLowerCase().trim();
  if (s.includes('vip')) return 'vip';
  if (s.includes('convert') || s.includes('asist')) return 'asistente';
  if (s.includes('notif')) return 'notificado';
  if (s.includes('archiv')) return 'archivado';
  return 'waitlist';
}

function parseSuperAdminCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const splitRow = (row) =>
    row
      .split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
      .map((cell) => cell.replace(/^"|"$/g, '').replace(/""/g, '"').trim());

  const headers = splitRow(lines[0]).map((h) => h.toLowerCase());
  const findIdx = (keys) => headers.findIndex((h) => keys.some((k) => h.includes(k)));

  const emailIdx = findIdx(['email', 'correo', 'mail']);
  const nameIdx = findIdx(['name', 'nombre', 'full']);
  const phoneIdx = findIdx(['phone', 'whatsapp', 'tel', 'cel']);
  const stageIdx = findIdx(['status', 'estado', 'stage', 'etapa']);
  const cityIdx = findIdx(['city', 'ciudad', 'zona']);

  const parsed = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitRow(lines[i]);
    const email = (emailIdx >= 0 ? cols[emailIdx] : '').toLowerCase();
    if (!isValidEmail(email)) continue;
    parsed.push({
      name: (nameIdx >= 0 ? cols[nameIdx] : '') || email.split('@')[0],
      email,
      phone: phoneIdx >= 0 ? cols[phoneIdx] : '',
      stage: normalizeStage(stageIdx >= 0 ? cols[stageIdx] : 'waitlist'),
      city: cityIdx >= 0 ? cols[cityIdx] : 'Bogotá',
      source: 'superadmin-csv',
      notes: '',
    });
  }
  return parsed;
}

export function ContactsView({
  contacts,
  searchQuery,
  hasSyncUrl,
  onSaveContact,
  onDeleteContact,
  onMergeContacts,
  onSyncSuperAdmin,
  onComposeToContacts,
  onOpenSettings,
  onNotify,
}) {
  const [stageFilter, setStageFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState([]);
  const [editing, setEditing] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const fileRef = useRef(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return contacts.filter((c) => {
      if (stageFilter !== 'all' && c.stage !== stageFilter) return false;
      if (!q) return true;
      return (
        (c.name || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.city || '').toLowerCase().includes(q)
      );
    });
  }, [contacts, searchQuery, stageFilter]);

  const toggleSelect = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filtered.length && filtered.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filtered.map((c) => c.id));
    }
  };

  const handleFileImport = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || '');
        let incoming = [];
        if (file.name.endsWith('.json')) {
          const raw = JSON.parse(text);
          const list = Array.isArray(raw) ? raw : raw.contacts || raw.waitlist || raw.users || [];
          incoming = list
            .map((item) => ({
              name: item.name || item.nombre || item.displayName || '',
              email: String(item.email || item.correo || '').trim().toLowerCase(),
              phone: item.phone || item.whatsapp || item.telefono || '',
              stage: normalizeStage(item.stage || item.status || item.estado),
              city: item.city || item.ciudad || 'Bogotá',
              source: 'superadmin-json',
              notes: item.notes || '',
            }))
            .filter((c) => isValidEmail(c.email));
        } else {
          incoming = parseSuperAdminCsv(text);
        }

        if (incoming.length === 0) {
          onNotify?.('No se encontraron correos válidos en el archivo.', 'error');
          return;
        }
        const added = onMergeContacts(incoming);
        onNotify?.(
          `Importados ${incoming.length} contactos (${added} nuevos, resto actualizados).`,
          'success'
        );
      } catch (err) {
        onNotify?.(err.message || 'Error leyendo archivo de SuperAdmin.', 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleEndpointSync = async () => {
    if (!hasSyncUrl) {
      onNotify?.(
        'Configura la URL de Sync SuperAdmin en Configuración o usa "Importar CSV/JSON".',
        'info'
      );
      onOpenSettings();
      return;
    }
    setSyncing(true);
    try {
      const res = await onSyncSuperAdmin();
      onNotify?.(
        `Sincronización SuperAdmin OK: ${res.total} contactos procesados (${res.added} nuevos).`,
        'success'
      );
    } catch (err) {
      onNotify?.(err.message || 'Error sincronizando con SuperAdmin.', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleExportCsv = () => {
    const header = 'nombre,email,telefono,etapa,ciudad,origen';
    const rows = filtered.map((c) =>
      [c.name, c.email, c.phone, c.stage, c.city, c.source]
        .map((v) => `"${String(v || '').replace(/"/g, '""')}"`)
        .join(',')
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ronda-contactos-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSave = (e) => {
    e.preventDefault();
    if (!isValidEmail(editing.email)) {
      onNotify?.('Correo inválido.', 'error');
      return;
    }
    onSaveContact(editing);
    setEditing(null);
  };

  const selectedContacts = contacts.filter((c) => selectedIds.includes(c.id));

  return (
    <div className="flex-1 overflow-y-auto p-6 bg-[#0A0A0A]">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-lg font-semibold text-white">Contactos B2C · Sync SuperAdmin</h1>
            <p className="text-xs text-neutral-400 mt-0.5">
              Sincroniza tu waitlist y asistentes desde el panel SuperAdmin (CSV/JSON o endpoint) y envía lotes segmentados.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleEndpointSync}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#141414] border border-[#D4AF37]/35 text-xs font-medium text-[#F5E6B3] hover:bg-[#D4AF37]/15 cursor-pointer"
            >
              {syncing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5 text-[#D4AF37]" />
              )}
              Sync SuperAdmin
            </button>

            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#141414] border border-[#262626] text-xs font-medium text-neutral-200 hover:border-neutral-600 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[#D4AF37]" />
              Importar CSV/JSON
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.json,text/csv,application/json"
              onChange={handleFileImport}
              className="hidden"
            />

            {contacts.length > 0 && (
              <button
                type="button"
                onClick={handleExportCsv}
                title="Exportar CSV"
                className="p-2 rounded-xl bg-[#141414] border border-[#262626] text-neutral-400 hover:text-white cursor-pointer"
              >
                <Download className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                setEditing({
                  id: '',
                  name: '',
                  email: '',
                  phone: '',
                  stage: 'waitlist',
                  city: 'Bogotá',
                  source: 'manual',
                  notes: '',
                })
              }
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#D4AF37] hover:bg-[#E2C15A] text-[#0A0A0A] text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Nuevo contacto
            </button>
          </div>
        </div>

        {/* Filter bar + bulk action */}
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-1 bg-[#141414] border border-[#262626] rounded-xl p-1 flex-wrap">
            {STAGES.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStageFilter(st.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer ${
                  stageFilter === st.id
                    ? 'bg-[#D4AF37] text-[#0A0A0A] font-semibold'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          {selectedContacts.length > 0 && (
            <button
              type="button"
              onClick={() => onComposeToContacts(selectedContacts)}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[#D4AF37] text-[#0A0A0A] text-xs font-semibold cursor-pointer shadow-lg shadow-[#D4AF37]/15"
            >
              <Send className="w-3.5 h-3.5" />
              Enviar correo a {selectedContacts.length} seleccionado(s)
            </button>
          )}
        </div>

        {/* Table */}
        {filtered.length === 0 ? (
          <div className="rounded-2xl bg-[#141414] border border-[#262626] p-12 text-center">
            <Users className="w-8 h-8 text-neutral-600 mx-auto mb-3" />
            <p className="text-sm text-neutral-300">No hay contactos todavía.</p>
            <p className="text-xs text-neutral-500 mt-1">
              Exporta el CSV desde <strong>SuperAdmin → Waitlist</strong> e impórtalo aquí en un clic.
            </p>
          </div>
        ) : (
          <div className="rounded-2xl bg-[#141414] border border-[#262626] overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#262626] text-neutral-500 uppercase text-[10px] tracking-wider">
                  <th className="py-3 px-4 w-10">
                    <button
                      type="button"
                      onClick={toggleSelectAll}
                      className="text-neutral-400 hover:text-[#D4AF37] cursor-pointer"
                    >
                      {selectedIds.length === filtered.length && filtered.length > 0 ? (
                        <CheckSquare className="w-4 h-4 text-[#D4AF37]" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </th>
                  <th className="py-3 px-3">Nombre</th>
                  <th className="py-3 px-3">Correo</th>
                  <th className="py-3 px-3">WhatsApp</th>
                  <th className="py-3 px-3">Etapa</th>
                  <th className="py-3 px-3">Origen</th>
                  <th className="py-3 px-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#262626]/70">
                {filtered.map((c) => {
                  const checked = selectedIds.includes(c.id);
                  return (
                    <tr
                      key={c.id}
                      className={`hover:bg-[#1A1A1A] transition-colors ${
                        checked ? 'bg-[#D4AF37]/5' : ''
                      }`}
                    >
                      <td className="py-2.5 px-4">
                        <button
                          type="button"
                          onClick={() => toggleSelect(c.id)}
                          className="text-neutral-400 hover:text-[#D4AF37] cursor-pointer"
                        >
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-[#D4AF37]" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-white">{c.name || '—'}</td>
                      <td className="py-2.5 px-3 font-mono text-neutral-300">{c.email}</td>
                      <td className="py-2.5 px-3 font-mono text-neutral-400">{c.phone || '—'}</td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-medium border capitalize ${
                            STAGE_BADGE[c.stage] || STAGE_BADGE.waitlist
                          }`}
                        >
                          {c.stage}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-neutral-500 font-mono text-[10px]">
                        {c.source || 'manual'}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onComposeToContacts([c])}
                            title="Enviar correo"
                            className="p-1.5 rounded-lg text-neutral-400 hover:text-[#D4AF37] hover:bg-neutral-800 cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditing({ ...c })}
                            title="Editar"
                            className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteContact(c.id)}
                            title="Eliminar"
                            className="p-1.5 rounded-lg text-neutral-400 hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <ModalShell
          isOpen={Boolean(editing)}
          onClose={() => setEditing(null)}
          maxWidthClass="max-w-md"
          ariaLabel={editing.id ? 'Editar contacto' : 'Nuevo contacto'}
        >
          <form
            onSubmit={handleSave}
            className="flex flex-col flex-1 min-h-0"
          >
            <div className="px-5 py-3.5 border-b border-[#262626] flex items-center justify-between shrink-0">
              <h3 className="text-sm font-semibold text-white">
                {editing.id ? 'Editar contacto' : 'Nuevo contacto'}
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
              <div>
                <label className="block text-xs text-neutral-400 mb-1">Nombre</label>
                <input
                  required
                  value={editing.name}
                  onChange={(e) => setEditing((p) => ({ ...p, name: e.target.value }))}
                  className="w-full h-9 px-3 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm text-white focus:outline-none focus:border-[#D4AF37]/60"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-400 mb-1">Correo</label>
                <input
                  type="email"
                  required
                  value={editing.email}
                  onChange={(e) => setEditing((p) => ({ ...p, email: e.target.value }))}
                  className="w-full h-9 px-3 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm font-mono text-white focus:outline-none focus:border-[#D4AF37]/60"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-neutral-400 mb-1">WhatsApp</label>
                  <input
                    value={editing.phone}
                    onChange={(e) => setEditing((p) => ({ ...p, phone: e.target.value }))}
                    placeholder="+57 300..."
                    className="w-full h-9 px-3 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm font-mono text-white focus:outline-none focus:border-[#D4AF37]/60"
                  />
                </div>
                <div>
                  <label className="block text-xs text-neutral-400 mb-1">Etapa</label>
                  <select
                    value={editing.stage}
                    onChange={(e) => setEditing((p) => ({ ...p, stage: e.target.value }))}
                    className="w-full h-9 px-3 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm text-white focus:outline-none focus:border-[#D4AF37]/60"
                  >
                    {STAGES.filter((s) => s.id !== 'all').map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs text-neutral-400 mb-1">Notas</label>
                <input
                  value={editing.notes}
                  onChange={(e) => setEditing((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Preferencias, edición asistida..."
                  className="w-full h-9 px-3 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm text-white focus:outline-none focus:border-[#D4AF37]/60"
                />
              </div>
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
                Guardar
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
