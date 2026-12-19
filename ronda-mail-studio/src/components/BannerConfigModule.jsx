import { useState, useEffect, useRef } from 'react';
import { Image as ImageIcon, Trash2, Upload } from 'lucide-react';
import {
  extractEmailBanners,
  injectEmailBanners,
  isValidBannerUrl,
} from '../services/bannerBuilder';

const MODE_OPTIONS = [
  { id: 'none', label: 'Sin banner' },
  { id: 'top', label: 'Superior' },
  { id: 'bottom', label: 'Inferior' },
  { id: 'both', label: 'Ambos' },
];

export function BannerConfigModule({ html, onChangeHtml }) {
  const [config, setConfig] = useState(() => extractEmailBanners(html));
  const lastInjectedRef = useRef(null);

  useEffect(() => {
    if (lastInjectedRef.current === html) return;
    setConfig(extractEmailBanners(html));
  }, [html]);

  const applyUpdate = (nextConfig) => {
    setConfig(nextConfig);
    const updatedHtml = injectEmailBanners(html, nextConfig);
    lastInjectedRef.current = updatedHtml;
    onChangeHtml(updatedHtml);
  };

  const handleFileUpload = (slot, e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (!dataUrl) return;
      const nextConfig =
        slot === 'top'
          ? { ...config, topUrl: dataUrl }
          : { ...config, bottomUrl: dataUrl };
      applyUpdate(nextConfig);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const showTop = config.mode === 'top' || config.mode === 'both';
  const showBottom = config.mode === 'bottom' || config.mode === 'both';

  return (
    <div className="rounded-xl bg-[#0F0F0F] border border-[#262626] p-3.5 space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <ImageIcon className="w-4 h-4 text-[#D4AF37]" />
          <span className="text-xs font-semibold text-white">
            Banners de imagen (Superior / Inferior)
          </span>
        </div>
        <div className="flex items-center gap-1 bg-[#0A0A0A] border border-[#262626] rounded-lg p-0.5">
          {MODE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => applyUpdate({ ...config, mode: opt.id })}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                config.mode === opt.id
                  ? 'bg-[#D4AF37] text-[#0A0A0A]'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {showTop && (
        <BannerSlotInput
          label="Banner superior"
          url={config.topUrl}
          alt={config.topAlt}
          onChangeUrl={(val) => applyUpdate({ ...config, topUrl: val })}
          onChangeAlt={(val) => applyUpdate({ ...config, topAlt: val })}
          onUpload={(e) => handleFileUpload('top', e)}
          onClear={() => applyUpdate({ ...config, topUrl: '' })}
        />
      )}

      {showBottom && (
        <BannerSlotInput
          label="Banner inferior"
          url={config.bottomUrl}
          alt={config.bottomAlt}
          onChangeUrl={(val) => applyUpdate({ ...config, bottomUrl: val })}
          onChangeAlt={(val) => applyUpdate({ ...config, bottomAlt: val })}
          onUpload={(e) => handleFileUpload('bottom', e)}
          onClear={() => applyUpdate({ ...config, bottomUrl: '' })}
        />
      )}

      {(showTop || showBottom) && (
        <p className="text-[11px] text-neutral-500">
          Recomendado: URL pública <code className="text-neutral-300">https://...</code> (600px de ancho) para máxima compatibilidad en Gmail y Outlook.
        </p>
      )}
    </div>
  );
}

function BannerSlotInput({ label, url, alt, onChangeUrl, onChangeAlt, onUpload, onClear }) {
  const valid = isValidBannerUrl(url);

  return (
    <div className="rounded-lg bg-[#0A0A0A] border border-[#262626] p-2.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-neutral-300">{label}</span>
        <div className="flex items-center gap-1.5">
          <label className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#141414] border border-[#262626] text-[10px] text-neutral-300 hover:text-white cursor-pointer">
            <Upload className="w-3 h-3" />
            Subir local
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={onUpload}
              className="hidden"
            />
          </label>
          {url && (
            <button
              type="button"
              onClick={onClear}
              title="Limpiar imagen"
              className="p-1 rounded-md text-neutral-500 hover:text-red-400 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <input
          type="text"
          value={url}
          onChange={(e) => onChangeUrl(e.target.value)}
          placeholder="https://ronda.uno/assets/banner.jpg"
          className="sm:col-span-2 h-8 px-2.5 rounded-lg bg-[#141414] border border-[#262626] text-xs font-mono text-neutral-200 focus:outline-none focus:border-[#D4AF37]/60"
        />
        <input
          type="text"
          value={alt}
          onChange={(e) => onChangeAlt(e.target.value)}
          placeholder="Texto alternativo (alt)"
          className="h-8 px-2.5 rounded-lg bg-[#141414] border border-[#262626] text-xs text-neutral-200 focus:outline-none focus:border-[#D4AF37]/60"
        />
      </div>

      {valid && (
        <div className="rounded-lg overflow-hidden border border-[#262626] bg-black/50 max-h-24 flex items-center justify-center">
          <img
            src={url}
            alt={alt || label}
            className="w-full max-h-24 object-cover"
          />
        </div>
      )}
    </div>
  );
}
