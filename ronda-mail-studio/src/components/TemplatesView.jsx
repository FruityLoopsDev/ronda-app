import { useState } from 'react';
import { ModalShell } from './ModalShell';
import {
  LayoutTemplate,
  Plus,
  Send,
  Trash2,
  RotateCcw,
  Eye,
  Edit3,
  X,
  Save,
} from 'lucide-react';
import { applyTemplateVariables } from '../services/mailerApi';
import { BannerConfigModule } from './BannerConfigModule';

export function TemplatesView({
  templates,
  searchQuery,
  onUseTemplate,
  onSaveTemplate,
  onDeleteTemplate,
  onResetDefaults,
}) {
  const [previewTpl, setPreviewTpl] = useState(null);
  const [editingTpl, setEditingTpl] = useState(null);

  const query = searchQuery.trim().toLowerCase();
  const filtered = templates.filter((t) => {
    if (!query) return true;
    return (
      t.name.toLowerCase().includes(query) ||
      t.subject.toLowerCase().includes(query) ||
      (t.category || '').toLowerCase().includes(query) ||
      (t.description || '').toLowerCase().includes(query)
    );
  });

  const handleSaveEdit = (e) => {
    e.preventDefault();
    if (!editingTpl) return;
    onSaveTemplate(editingTpl);
    setEditingTpl(null);
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 bg-[#0A0A0A]">
      <div className="max-w-5xl mx-auto">
        <div className="flex items-center justify-between flex-wrap gap-3 mb-6">
          <div>
            <h1 className="text-lg font-semibold text-white">Plantillas HTML de RONDA</h1>
            <p className="text-xs text-neutral-400 mt-0.5">
              Soporta variables dinámicas{' '}
              <code className="text-[#D4AF37]">{'{{nombre}}'}</code>,{' '}
              <code className="text-[#D4AF37]">{'{{fecha}}'}</code> y{' '}
              <code className="text-[#D4AF37]">{'{{gastrobar}}'}</code>.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onResetDefaults}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#141414] border border-[#262626] text-xs font-medium text-neutral-300 hover:text-white hover:border-neutral-600 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restaurar base
            </button>
            <button
              type="button"
              onClick={() =>
                setEditingTpl({
                  id: '',
                  name: '',
                  category: 'Personalizada',
                  description: '',
                  subject: '',
                  html: '<div style="background:#0A0A0A;color:#F5F5F5;padding:32px;font-family:sans-serif;">\n  <h2 style="color:#D4AF37;">Hola {{nombre}}</h2>\n  <p>Te esperamos el {{fecha}} en {{gastrobar}}.</p>\n</div>',
                  isDefault: false,
                })
              }
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#D4AF37] hover:bg-[#E2C15A] text-[#0A0A0A] text-xs font-semibold transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Nueva plantilla
            </button>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-2xl bg-[#141414] border border-[#262626] p-12 text-center">
            <LayoutTemplate className="w-8 h-8 text-neutral-600 mx-auto mb-3" />
            <p className="text-sm text-neutral-300">No se encontraron plantillas.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((tpl) => (
              <div
                key={tpl.id}
                className="flex flex-col rounded-2xl bg-[#141414] border border-[#262626] hover:border-[#D4AF37]/40 transition-colors overflow-hidden"
              >
                <div className="p-4 border-b border-[#262626] flex-1">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-[#D4AF37]/12 text-[#D4AF37] border border-[#D4AF37]/25">
                      {tpl.category || 'RONDA'}
                    </span>
                    {tpl.isDefault && (
                      <span className="text-[10px] text-neutral-500">Oficial</span>
                    )}
                  </div>
                  <h3 className="text-sm font-semibold text-white">{tpl.name}</h3>
                  <p className="text-xs text-neutral-400 mt-1 line-clamp-2">
                    {tpl.description}
                  </p>
                  <div className="mt-3 pt-2.5 border-t border-[#262626]/70">
                    <div className="text-[10px] uppercase tracking-wider text-neutral-500">
                      Asunto base
                    </div>
                    <div className="text-xs text-neutral-300 truncate mt-0.5 font-mono">
                      {tpl.subject}
                    </div>
                  </div>
                </div>

                <div className="px-3 py-2.5 bg-[#0F0F0F] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setPreviewTpl(tpl)}
                      title="Previsualizar"
                      className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingTpl({ ...tpl })}
                      title="Editar plantilla"
                      className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    {!tpl.isDefault && (
                      <button
                        type="button"
                        onClick={() => onDeleteTemplate(tpl.id)}
                        title="Eliminar plantilla"
                        className="p-1.5 rounded-lg text-neutral-400 hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onUseTemplate(tpl)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D4AF37]/15 text-[#F5E6B3] hover:bg-[#D4AF37] hover:text-[#0A0A0A] text-xs font-semibold transition-colors cursor-pointer"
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

      {/* Preview Modal */}
      {previewTpl && (
        <ModalShell
          isOpen={Boolean(previewTpl)}
          onClose={() => setPreviewTpl(null)}
          maxWidthClass="max-w-2xl"
          heightClass="h-[85dvh] max-h-[92dvh]"
          ariaLabel={previewTpl.name}
        >
          <div className="px-4 sm:px-5 py-3.5 border-b border-[#262626] flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white truncate">
                {previewTpl.name}
              </div>
              <div className="text-xs text-neutral-400 truncate">
                Asunto: {applyTemplateVariables(previewTpl.subject)}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onUseTemplate(previewTpl);
                  setPreviewTpl(null);
                }}
                className="px-3 py-1.5 rounded-lg bg-[#D4AF37] text-[#0A0A0A] text-xs font-semibold cursor-pointer"
              >
                Usar en compositor
              </button>
              <button
                type="button"
                onClick={() => setPreviewTpl(null)}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <iframe
            title={previewTpl.name}
            srcDoc={applyTemplateVariables(previewTpl.html)}
            sandbox=""
            className="flex-1 w-full bg-[#0A0A0A] border-0"
          />
        </ModalShell>
      )}

      {/* Edit / Create Template Modal */}
      {editingTpl && (
        <ModalShell
          isOpen={Boolean(editingTpl)}
          onClose={() => setEditingTpl(null)}
          maxWidthClass="max-w-2xl"
          ariaLabel={editingTpl.id ? 'Editar plantilla' : 'Nueva plantilla'}
        >
          <form
            onSubmit={handleSaveEdit}
            className="flex flex-col flex-1 min-h-0"
          >
            <div className="px-5 py-3.5 border-b border-[#262626] flex items-center justify-between shrink-0">
              <h3 className="text-sm font-semibold text-white">
                {editingTpl.id ? 'Editar plantilla' : 'Nueva plantilla'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingTpl(null)}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 overflow-y-auto flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-neutral-400 mb-1">Nombre</label>
                  <input
                    required
                    value={editingTpl.name}
                    onChange={(e) =>
                      setEditingTpl((prev) => ({ ...prev, name: e.target.value }))
                    }
                    className="w-full h-9 px-3 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm text-white focus:outline-none focus:border-[#D4AF37]/60"
                  />
                </div>
                <div>
                  <label className="block text-xs text-neutral-400 mb-1">Categoría</label>
                  <input
                    value={editingTpl.category}
                    onChange={(e) =>
                      setEditingTpl((prev) => ({ ...prev, category: e.target.value }))
                    }
                    className="w-full h-9 px-3 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm text-white focus:outline-none focus:border-[#D4AF37]/60"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-neutral-400 mb-1">Descripción</label>
                <input
                  value={editingTpl.description}
                  onChange={(e) =>
                    setEditingTpl((prev) => ({ ...prev, description: e.target.value }))
                  }
                  className="w-full h-9 px-3 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm text-white focus:outline-none focus:border-[#D4AF37]/60"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-400 mb-1">Asunto</label>
                <input
                  required
                  value={editingTpl.subject}
                  onChange={(e) =>
                    setEditingTpl((prev) => ({ ...prev, subject: e.target.value }))
                  }
                  className="w-full h-9 px-3 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm text-white focus:outline-none focus:border-[#D4AF37]/60"
                />
              </div>
              <BannerConfigModule
                html={editingTpl.html}
                onChangeHtml={(nextHtml) =>
                  setEditingTpl((prev) => ({ ...prev, html: nextHtml }))
                }
              />
              <div>
                <label className="block text-xs text-neutral-400 mb-1">Código HTML</label>
                <textarea
                  required
                  rows={12}
                  value={editingTpl.html}
                  onChange={(e) =>
                    setEditingTpl((prev) => ({ ...prev, html: e.target.value }))
                  }
                  className="w-full p-3 rounded-xl bg-[#0A0A0A] border border-[#262626] text-xs font-mono text-neutral-200 focus:outline-none focus:border-[#D4AF37]/60"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 bg-[#101010] border-t border-[#262626] flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setEditingTpl(null)}
                className="h-9 px-4 rounded-xl text-xs text-neutral-400 hover:text-white cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[#D4AF37] text-[#0A0A0A] text-xs font-semibold cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Guardar plantilla
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
