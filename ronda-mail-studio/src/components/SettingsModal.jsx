import { useState, useRef } from 'react';
import {
  X,
  Eye,
  EyeOff,
  Download,
  Upload,
  ShieldCheck,
  Save,
  RotateCcw,
} from 'lucide-react';
import { DEFAULT_WORKER_URL } from '../services/mailerApi';
import { ModalShell } from './ModalShell';

export function SettingsModal({
  isOpen,
  onClose,
  settings,
  onSaveSettings,
  onExportBackup,
  onImportBackup,
  onNotify,
}) {
  const [workerUrl, setWorkerUrl] = useState(settings.workerUrl || DEFAULT_WORKER_URL);
  const [apiKey, setApiKey] = useState(settings.apiKey || '');
  const [testEmail, setTestEmail] = useState(settings.testEmail || '');
  const [dailyLimit, setDailyLimit] = useState(settings.dailyLimit || 100);
  const [superadminSyncUrl, setSuperadminSyncUrl] = useState(
    settings.superadminSyncUrl || ''
  );
  const [showKey, setShowKey] = useState(false);
  const fileInputRef = useRef(null);

  if (!isOpen) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    onSaveSettings({
      workerUrl: workerUrl.trim() || DEFAULT_WORKER_URL,
      apiKey: apiKey.trim(),
      testEmail: testEmail.trim(),
      dailyLimit: Math.max(1, Number(dailyLimit) || 100),
      superadminSyncUrl: superadminSyncUrl.trim(),
    });
    onNotify?.('Configuración guardada localmente.', 'success');
    onClose();
  };

  const handleDownloadBackup = () => {
    const json = onExportBackup(false);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateTag = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `ronda-mail-studio-backup-${dateTag}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify?.('Respaldo JSON exportado (sin tu X-Ronda-Key por seguridad).', 'success');
  };

  const handleImportFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        onImportBackup(String(reader.result || ''));
        onNotify?.('Respaldo importado correctamente.', 'success');
        onClose();
      } catch (err) {
        onNotify?.(err.message || 'No se pudo importar el JSON.', 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      maxWidthClass="max-w-lg"
      ariaLabel="Configuración del Mailer"
    >
      <div className="px-5 sm:px-6 py-4 border-b border-[#262626] flex items-center justify-between shrink-0">
        <div>
          <h2 className="text-base font-semibold text-white">Configuración del Mailer</h2>
          <p className="text-xs text-neutral-400 mt-0.5">
            Credenciales y respaldo 100% locales en tu navegador.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-neutral-300">
                URL del Cloudflare Worker
              </label>
              <button
                type="button"
                onClick={() => setWorkerUrl(DEFAULT_WORKER_URL)}
                className="inline-flex items-center gap-1 text-[11px] text-[#D4AF37] hover:underline cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Restaurar por defecto
              </button>
            </div>
            <input
              type="url"
              required
              value={workerUrl}
              onChange={(e) => setWorkerUrl(e.target.value)}
              placeholder={DEFAULT_WORKER_URL}
              className="w-full h-10 px-3.5 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm font-mono text-neutral-100 focus:outline-none focus:border-[#D4AF37]/60"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1.5">
              Token <code className="text-[#D4AF37]">X-Ronda-Key</code>
            </label>
            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="Pega tu RONDA_MAIL_TOKEN..."
                autoComplete="off"
                className="w-full h-10 pl-3.5 pr-10 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm font-mono text-neutral-100 focus:outline-none focus:border-[#D4AF37]/60"
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                title={showKey ? 'Ocultar token' : 'Mostrar token'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-neutral-400 hover:text-white cursor-pointer"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-neutral-500">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              Nunca se envía a terceros ni se guarda en código; vive solo en{' '}
              <code className="text-neutral-400">localStorage</code>.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-neutral-300 mb-1.5">
                Correo de prueba (opcional)
              </label>
              <input
                type="email"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder="tu-correo@ejemplo.com"
                className="w-full h-10 px-3.5 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm text-neutral-100 focus:outline-none focus:border-[#D4AF37]/60"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1.5">
                Límite diario
              </label>
              <input
                type="number"
                min={1}
                max={10000}
                value={dailyLimit}
                onChange={(e) => setDailyLimit(e.target.value)}
                className="w-full h-10 px-3.5 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm font-mono text-neutral-100 focus:outline-none focus:border-[#D4AF37]/60"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1.5">
              URL Sync SuperAdmin · Contactos (opcional)
            </label>
            <input
              type="url"
              value={superadminSyncUrl}
              onChange={(e) => setSuperadminSyncUrl(e.target.value)}
              placeholder="https://.../api/superadmin/contacts"
              className="w-full h-10 px-3.5 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm font-mono text-neutral-100 focus:outline-none focus:border-[#D4AF37]/60"
            />
          </div>

          <div className="pt-3 border-t border-[#262626]">
            <div className="text-xs font-medium text-neutral-300 mb-2">
              Respaldo local (JSON)
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={handleDownloadBackup}
                className="flex-1 inline-flex items-center justify-center gap-2 h-9 px-3 rounded-xl bg-[#0A0A0A] border border-[#262626] text-xs font-medium text-neutral-200 hover:border-[#D4AF37]/50 hover:text-white transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#D4AF37]" />
                Exportar JSON
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 inline-flex items-center justify-center gap-2 h-9 px-3 rounded-xl bg-[#0A0A0A] border border-[#262626] text-xs font-medium text-neutral-200 hover:border-[#D4AF37]/50 hover:text-white transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-[#D4AF37]" />
                Importar JSON
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportFile}
                className="hidden"
              />
            </div>
          </div>
        </div>

        <div className="px-5 sm:px-6 py-3.5 bg-[#101010] border-t border-[#262626] flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-xl text-xs font-medium text-neutral-400 hover:text-white hover:bg-neutral-800 cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[#D4AF37] hover:bg-[#E2C15A] text-[#0A0A0A] text-xs font-semibold transition-colors cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Guardar cambios
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

