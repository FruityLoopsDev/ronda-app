import { useState, useEffect, useRef, useMemo } from 'react';
import {
  X,
  Maximize2,
  Minimize2,
  Monitor,
  Smartphone,
  Bold,
  Italic,
  Link2,
  MousePointerClick,
  Code2,
  Eye,
  Save,
  Send,
  FlaskConical,
  Loader2,
  AlertCircle,
  BookmarkPlus,
  Sparkles,
} from 'lucide-react';
import {
  applyTemplateVariables,
  isValidEmail,
} from '../services/mailerApi';

const DEFAULT_BLANK_HTML = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="margin:0;padding:24px;background-color:#0A0A0A;color:#F5F5F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:560px;margin:0 auto;background-color:#141414;border:1px solid #262626;border-radius:14px;padding:28px;">
    <div style="font-size:11px;letter-spacing:3px;color:#D4AF37;font-weight:700;margin-bottom:12px;">RONDA</div>
    <p style="margin:0 0 14px;font-size:15px;line-height:1.6;">Hola <strong>{{nombre}}</strong>,</p>
    <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#A3A3A3;">Escribe aquí tu mensaje para el evento del {{fecha}} en {{gastrobar}}.</p>
  </div>
</body>
</html>`;

function extractBodyContent(html) {
  const match = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html || '');
  return match ? match[1] : html || '';
}

function replaceBodyContent(fullHtml, newBodyInner) {
  if (/<body[^>]*>[\s\S]*?<\/body>/i.test(fullHtml || '')) {
    return fullHtml.replace(
      /(<body[^>]*>)[\s\S]*?(<\/body>)/i,
      `$1\n${newBodyInner}\n$2`
    );
  }
  return newBodyInner;
}

export function ComposerModal({
  isOpen,
  onClose,
  initialData,
  templates,
  aliases = [],
  settings,
  queue,
  sentTodayCount,
  onSaveDraft,
  onSaveTemplate,
  onEnqueueSend,
  onOpenSettings,
  onNotify,
}) {
  const [expanded, setExpanded] = useState(false);
  const [editorMode, setEditorMode] = useState('html');
  const [previewViewport, setPreviewViewport] = useState('desktop');

  const [draftId, setDraftId] = useState('');
  const [recipients, setRecipients] = useState([]);
  const [recipientInput, setRecipientInput] = useState('');
  const [subject, setSubject] = useState('');
  const [html, setHtml] = useState(DEFAULT_BLANK_HTML);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [selectedAliasId, setSelectedAliasId] = useState('');
  const [variables, setVariables] = useState({
    nombre: 'Camila',
    fecha: 'Jueves 20 · 7:30 PM',
    gastrobar: 'Céntrico Rooftop · Chapinero',
    bannerUrl: 'https://ronda.uno/assets/banner-waitlist.jpg',
  });
  const [autoSaveStatus, setAutoSaveStatus] = useState('');
  const [sendingTest, setSendingTest] = useState(false);

  const textareaRef = useRef(null);
  const visualRef = useRef(null);
  const lastLoadedRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    const key = initialData ? JSON.stringify(initialData) : 'new';
    if (lastLoadedRef.current === key) return;
    lastLoadedRef.current = key;

    setDraftId(initialData?.id || '');
    setRecipients(Array.isArray(initialData?.to) ? initialData.to : []);
    setRecipientInput('');
    setSubject(initialData?.subject || '');
    setHtml(initialData?.html || DEFAULT_BLANK_HTML);
    setSelectedTemplateId(initialData?.templateId || '');
    const defaultAlias =
      aliases.find((a) => a.id === initialData?.aliasId) ||
      aliases.find((a) => a.isDefault && a.active) ||
      aliases.find((a) => a.active);
    setSelectedAliasId(defaultAlias?.id || '');
    if (initialData?.variables) {
      setVariables({
        nombre: initialData.variables.nombre || 'Camila',
        fecha: initialData.variables.fecha || 'Jueves 20 · 7:30 PM',
        gastrobar: initialData.variables.gastrobar || 'Céntrico Rooftop · Chapinero',
        bannerUrl: initialData.variables.bannerUrl || 'https://ronda.uno/assets/banner-waitlist.jpg',
      });
    }
    setAutoSaveStatus('');
  }, [isOpen, initialData]);

  useEffect(() => {
    if (!isOpen) {
      lastLoadedRef.current = null;
    }
  }, [isOpen]);

  useEffect(() => {
    if (editorMode === 'visual' && visualRef.current) {
      visualRef.current.innerHTML = extractBodyContent(html);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorMode, selectedTemplateId]);

  const validRecipients = useMemo(
    () => recipients.filter((r) => isValidEmail(r)),
    [recipients]
  );
  const invalidRecipients = useMemo(
    () => recipients.filter((r) => !isValidEmail(r)),
    [recipients]
  );

  const previewSubject = useMemo(
    () => applyTemplateVariables(subject, variables),
    [subject, variables]
  );
  const previewHtml = useMemo(
    () => applyTemplateVariables(html, variables),
    [html, variables]
  );

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !queue.isRunning) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, queue.isRunning, onClose]);

  if (!isOpen) return null;

  const commitRecipientTokens = (rawText) => {
    const tokens = rawText
      .split(/[\s,;]+/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    if (tokens.length === 0) return;

    setRecipients((prev) => {
      const next = [...prev];
      for (const token of tokens) {
        if (!next.includes(token)) {
          next.push(token);
        }
      }
      return next;
    });
  };

  const handleRecipientKeyDown = (e) => {
    if (['Enter', ',', ';', 'Tab'].includes(e.key)) {
      if (recipientInput.trim()) {
        e.preventDefault();
        commitRecipientTokens(recipientInput);
        setRecipientInput('');
      }
    } else if (e.key === 'Backspace' && !recipientInput && recipients.length > 0) {
      setRecipients((prev) => prev.slice(0, -1));
    }
  };

  const handleRecipientPaste = (e) => {
    const pasted = e.clipboardData.getData('text');
    if (pasted && /[\s,;\n]/.test(pasted)) {
      e.preventDefault();
      commitRecipientTokens(pasted);
      setRecipientInput('');
    }
  };

  const removeRecipient = (email) => {
    setRecipients((prev) => prev.filter((r) => r !== email));
  };

  const handleTemplateSelect = (tplId) => {
    setSelectedTemplateId(tplId);
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) return;
    setSubject(tpl.subject);
    setHtml(tpl.html);
    if (editorMode === 'visual' && visualRef.current) {
      visualRef.current.innerHTML = extractBodyContent(tpl.html);
    }
  };

  const insertSnippet = (snippet, wrapTag = null) => {
    if (editorMode === 'visual' && visualRef.current) {
      visualRef.current.focus();
      if (wrapTag === 'strong') {
        document.execCommand('bold');
      } else if (wrapTag === 'em') {
        document.execCommand('italic');
      } else {
        document.execCommand('insertHTML', false, snippet);
      }
      const updated = replaceBodyContent(html, visualRef.current.innerHTML);
      setHtml(updated);
      return;
    }

    const el = textareaRef.current;
    if (!el) {
      setHtml((prev) => `${prev}\n${snippet}`);
      return;
    }
    const start = el.selectionStart ?? html.length;
    const end = el.selectionEnd ?? html.length;
    const selected = html.slice(start, end);

    let insertion = snippet;
    if (wrapTag && selected) {
      insertion = `<${wrapTag}>${selected}</${wrapTag}>`;
    }
    const next = html.slice(0, start) + insertion + html.slice(end);
    setHtml(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + insertion.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  const handleInsertLink = () => {
    const url = window.prompt('URL del enlace:', 'https://ronda.uno');
    if (!url) return;
    const label = window.prompt('Texto del enlace:', 'Visitar RONDA') || url;
    insertSnippet(
      `<a href="${url}" target="_blank" style="color:#D4AF37;text-decoration:underline;">${label}</a>`
    );
  };

  const handleInsertCTA = () => {
    const url = window.prompt('URL del botón CTA:', 'https://ronda.uno');
    if (!url) return;
    const label = window.prompt('Texto del botón:', 'Confirmar asistencia') || 'Abrir enlace';
    insertSnippet(
      `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:18px 0;"><tr><td style="border-radius:10px;background-color:#D4AF37;"><a href="${url}" target="_blank" style="display:inline-block;padding:12px 24px;font-size:14px;font-weight:700;color:#0A0A0A;text-decoration:none;">${label}</a></td></tr></table>`
    );
  };

  const handleSaveDraftClick = () => {
    const allRecipients = [...recipients];
    if (recipientInput.trim()) {
      commitRecipientTokens(recipientInput);
      setRecipientInput('');
    }
    const saved = onSaveDraft({
      id: draftId || undefined,
      to: allRecipients,
      subject,
      html,
      variables,
      templateId: selectedTemplateId,
    });
    setDraftId(saved.id);
    setAutoSaveStatus('Borrador guardado');
    onNotify?.('Borrador guardado en almacenamiento local.', 'success');
  };

  const handleSaveAsTemplate = () => {
    const name = window.prompt('Nombre para guardar esta plantilla:');
    if (!name?.trim()) return;
    onSaveTemplate({
      name: name.trim(),
      category: 'Personalizada',
      description: 'Creada desde el compositor',
      subject,
      html,
      isDefault: false,
    });
    onNotify?.(`Plantilla "${name.trim()}" guardada.`, 'success');
  };

  const getActiveTemplateName = () => {
    const tpl = templates.find((t) => t.id === selectedTemplateId);
    return tpl?.name || null;
  };

  const getActiveAliasPayload = () => {
    const alias = aliases.find((a) => a.id === selectedAliasId && a.active);
    if (!alias) return {};
    return {
      from: alias.displayName ? `${alias.displayName} <${alias.email}>` : alias.email,
      replyTo: alias.replyTo || undefined,
    };
  };

  const handleSendTest = async () => {
    if (!settings.apiKey?.trim()) {
      onNotify?.('Primero configura tu X-Ronda-Key en Configuración.', 'error');
      onOpenSettings();
      return;
    }

    const target =
      (settings.testEmail && isValidEmail(settings.testEmail)
        ? settings.testEmail.trim()
        : null) ||
      validRecipients[0] ||
      (isValidEmail(recipientInput) ? recipientInput.trim() : null);

    if (!target) {
      onNotify?.(
        'Agrega un destinatario válido o configura un Correo de Prueba en Configuración.',
        'error'
      );
      return;
    }
    if (!subject.trim()) {
      onNotify?.('Escribe un asunto antes de enviar la prueba.', 'error');
      return;
    }

    setSendingTest(true);
    try {
      const results = await onEnqueueSend({
        recipients: [target],
        subject: `[PRUEBA] ${subject}`,
        html,
        variables,
        templateName: getActiveTemplateName(),
        ...getActiveAliasPayload(),
      });
      const r = results[0];
      if (r?.status === 'success') {
        onNotify?.(`Prueba enviada a ${target} (ID: ${r.resendId})`, 'success');
      } else {
        onNotify?.(r?.error || 'Error enviando correo de prueba.', 'error');
      }
    } catch (err) {
      onNotify?.(err.message || 'Error enviando correo de prueba.', 'error');
    } finally {
      setSendingTest(false);
    }
  };

  const handleSendNow = async () => {
    let finalList = [...validRecipients];
    if (recipientInput.trim() && isValidEmail(recipientInput.trim())) {
      const extra = recipientInput.trim().toLowerCase();
      if (!finalList.includes(extra)) finalList.push(extra);
      commitRecipientTokens(recipientInput);
      setRecipientInput('');
    }

    if (!settings.apiKey?.trim()) {
      onNotify?.('Configura tu X-Ronda-Key en Configuración antes de enviar.', 'error');
      onOpenSettings();
      return;
    }
    if (finalList.length === 0) {
      onNotify?.('Agrega al menos un destinatario con formato válido.', 'error');
      return;
    }
    if (!subject.trim()) {
      onNotify?.('El asunto es obligatorio.', 'error');
      return;
    }

    const remainingQuota = Math.max(0, (settings.dailyLimit || 100) - sentTodayCount);
    if (finalList.length > remainingQuota) {
      const proceed = window.confirm(
        `Este lote tiene ${finalList.length} destinatarios y tu cuota diaria restante estimada es ${remainingQuota}. ¿Deseas continuar de todos modos?`
      );
      if (!proceed) return;
    }

    try {
      const results = await onEnqueueSend({
        recipients: finalList,
        subject,
        html,
        variables,
        templateName: getActiveTemplateName(),
        draftId: draftId || undefined,
        ...getActiveAliasPayload(),
      });
      const ok = results.filter((r) => r.status === 'success').length;
      const fail = results.filter((r) => r.status === 'failed').length;
      if (fail === 0) {
        onNotify?.(`Envío completado: ${ok} correo(s) enviados con éxito.`, 'success');
      } else {
        onNotify?.(
          `Lote finalizado: ${ok} exitosos, ${fail} fallidos. Revisa el historial o la cola.`,
          'error'
        );
      }
    } catch (err) {
      onNotify?.(err.message || 'No se pudo iniciar el envío.', 'error');
    }
  };

  const queueDone = queue.items.filter(
    (i) => i.status === 'success' || i.status === 'failed'
  ).length;
  const queuePct =
    queue.total > 0 ? Math.round((queueDone / queue.total) * 100) : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Compositor RONDA"
      onMouseDown={(e) => {
        if (!queue.isRunning && e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-1.5 sm:p-4"
    >
      <div
        className={`flex flex-col bg-[#141414] border border-[#262626] shadow-2xl overflow-hidden transition-all duration-200 ${
          expanded
            ? 'w-full h-full rounded-xl'
            : 'w-full max-w-6xl h-[94dvh] sm:h-[90dvh] rounded-2xl'
        }`}
      >
        <div className="h-12 px-4 bg-[#101010] border-b border-[#262626] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Sparkles className="w-4 h-4 text-[#D4AF37] shrink-0" />
            <span className="text-sm font-semibold text-white truncate">
              Compositor RONDA
            </span>
            {autoSaveStatus && (
              <span className="text-[11px] text-emerald-400 font-medium">
                · {autoSaveStatus}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <select
              value={selectedTemplateId}
              onChange={(e) => handleTemplateSelect(e.target.value)}
              className="h-8 px-2.5 rounded-lg bg-[#1A1A1A] border border-[#262626] text-xs text-neutral-200 focus:outline-none focus:border-[#D4AF37]/60 cursor-pointer"
            >
              <option value="">Cargar plantilla...</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleSaveAsTemplate}
              title="Guardar diseño actual como plantilla"
              className="p-1.5 rounded-lg text-neutral-400 hover:text-[#D4AF37] hover:bg-neutral-800 cursor-pointer"
            >
              <BookmarkPlus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              title={expanded ? 'Restaurar tamaño' : 'Pantalla completa'}
              className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 cursor-pointer"
            >
              {expanded ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Cerrar compositor"
              className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#262626]">
          <div className="flex flex-col min-h-0 overflow-hidden bg-[#141414]">
            <div className="px-4 py-2.5 border-b border-[#262626]">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-medium text-neutral-400">
                  Para ({validRecipients.length} válidos
                  {invalidRecipients.length > 0 && (
                    <span className="text-red-400">
                      {' '}
                      · {invalidRecipients.length} inválidos
                    </span>
                  )}
                  )
                </span>
                {invalidRecipients.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setRecipients(validRecipients)}
                    className="text-[11px] text-red-400 hover:underline cursor-pointer"
                  >
                    Limpiar inválidos
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 max-h-24 overflow-y-auto p-1.5 rounded-xl bg-[#0A0A0A] border border-[#262626] focus-within:border-[#D4AF37]/60">
                {recipients.map((email) => {
                  const valid = isValidEmail(email);
                  return (
                    <span
                      key={email}
                      className={`inline-flex items-center gap-1 pl-2.5 pr-1.5 py-0.5 rounded-full text-xs font-mono border ${
                        valid
                          ? 'bg-[#D4AF37]/12 text-[#F5E6B3] border-[#D4AF37]/30'
                          : 'bg-red-500/15 text-red-300 border-red-500/40'
                      }`}
                    >
                      <span>{email}</span>
                      <button
                        type="button"
                        onClick={() => removeRecipient(email)}
                        className="hover:text-white cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  );
                })}
                <input
                  type="text"
                  value={recipientInput}
                  onChange={(e) => setRecipientInput(e.target.value)}
                  onKeyDown={handleRecipientKeyDown}
                  onPaste={handleRecipientPaste}
                  onBlur={() => {
                    if (recipientInput.trim()) {
                      commitRecipientTokens(recipientInput);
                      setRecipientInput('');
                    }
                  }}
                  placeholder={
                    recipients.length === 0
                      ? 'correo@ejemplo.com (separa varios con coma o salto de línea)'
                      : 'Agregar otro...'
                  }
                  className="flex-1 min-w-[160px] bg-transparent text-xs text-neutral-100 placeholder:text-neutral-500 focus:outline-none py-1 px-1"
                />
              </div>
            </div>

            {aliases.filter((a) => a.active).length > 0 && (
              <div className="px-4 py-2 border-b border-[#262626] flex items-center gap-2 bg-[#101010]">
                <span className="text-xs text-neutral-500 shrink-0">De (Alias):</span>
                <select
                  value={selectedAliasId}
                  onChange={(e) => setSelectedAliasId(e.target.value)}
                  className="flex-1 bg-transparent text-xs font-mono text-[#F5E6B3] focus:outline-none cursor-pointer"
                >
                  {aliases
                    .filter((a) => a.active)
                    .map((a) => (
                      <option key={a.id} value={a.id} className="bg-[#141414] text-white">
                        {a.displayName} &lt;{a.email}&gt;
                      </option>
                    ))}
                </select>
              </div>
            )}

            <div className="px-4 py-2 border-b border-[#262626] flex items-center gap-2">
              <span className="text-xs text-neutral-500 shrink-0">Asunto:</span>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Ej. Tu cupo en RONDA está confirmado · {{fecha}}"
                className="flex-1 bg-transparent text-sm text-white placeholder:text-neutral-600 focus:outline-none"
              />
            </div>

            <div className="px-4 py-2 border-b border-[#262626] bg-[#101010] grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] font-mono text-[#D4AF37] mb-0.5">
                  {'{{nombre}}'}
                </label>
                <input
                  type="text"
                  value={variables.nombre}
                  onChange={(e) =>
                    setVariables((v) => ({ ...v, nombre: e.target.value }))
                  }
                  className="w-full h-7 px-2 rounded-lg bg-[#0A0A0A] border border-[#262626] text-xs text-neutral-200 focus:outline-none focus:border-[#D4AF37]/50"
                />
              </div>
              <div>
                <label className="block text-[10px] font-mono text-[#D4AF37] mb-0.5">
                  {'{{fecha}}'}
                </label>
                <input
                  type="text"
                  value={variables.fecha}
                  onChange={(e) =>
                    setVariables((v) => ({ ...v, fecha: e.target.value }))
                  }
                  className="w-full h-7 px-2 rounded-lg bg-[#0A0A0A] border border-[#262626] text-xs text-neutral-200 focus:outline-none focus:border-[#D4AF37]/50"
                />
              </div>
              <div>
                <label className="block text-[10px] font-mono text-[#D4AF37] mb-0.5">
                  {'{{gastrobar}}'}
                </label>
                <input
                  type="text"
                  value={variables.gastrobar}
                  onChange={(e) =>
                    setVariables((v) => ({ ...v, gastrobar: e.target.value }))
                  }
                  className="w-full h-7 px-2 rounded-lg bg-[#0A0A0A] border border-[#262626] text-xs text-neutral-200 focus:outline-none focus:border-[#D4AF37]/50"
                />
              </div>
            </div>

            <div className="px-3 py-2 border-b border-[#262626] flex items-center justify-between flex-wrap gap-2 bg-[#141414]">
              <div className="flex items-center gap-1 flex-wrap">
                <button
                  type="button"
                  onClick={() => insertSnippet('<strong>texto</strong>', 'strong')}
                  title="Negrita"
                  className="p-1.5 rounded-lg text-neutral-300 hover:bg-neutral-800 hover:text-white cursor-pointer"
                >
                  <Bold className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => insertSnippet('<em>texto</em>', 'em')}
                  title="Cursiva"
                  className="p-1.5 rounded-lg text-neutral-300 hover:bg-neutral-800 hover:text-white cursor-pointer"
                >
                  <Italic className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleInsertLink}
                  title="Insertar enlace"
                  className="p-1.5 rounded-lg text-neutral-300 hover:bg-neutral-800 hover:text-white cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleInsertCTA}
                  title="Insertar botón CTA dorado"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-[#D4AF37] hover:bg-[#D4AF37]/15 cursor-pointer"
                >
                  <MousePointerClick className="w-3.5 h-3.5" />
                  CTA
                </button>

                <span className="w-px h-4 bg-[#262626] mx-1" />

                {['{{nombre}}', '{{fecha}}', '{{gastrobar}}'].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => insertSnippet(v)}
                    className="px-1.5 py-0.5 rounded-md bg-[#0A0A0A] border border-[#262626] text-[10px] font-mono text-neutral-300 hover:border-[#D4AF37]/50 hover:text-[#D4AF37] cursor-pointer"
                  >
                    {v}
                  </button>
                ))}
              </div>

              <div className="flex items-center bg-[#0A0A0A] border border-[#262626] rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={() => setEditorMode('visual')}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] cursor-pointer ${
                    editorMode === 'visual'
                      ? 'bg-[#262626] text-white font-medium'
                      : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  <Eye className="w-3 h-3" />
                  Visual
                </button>
                <button
                  type="button"
                  onClick={() => setEditorMode('html')}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] cursor-pointer ${
                    editorMode === 'html'
                      ? 'bg-[#262626] text-white font-medium'
                      : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  <Code2 className="w-3 h-3" />
                  HTML
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-hidden">
              {editorMode === 'html' ? (
                <textarea
                  ref={textareaRef}
                  value={html}
                  onChange={(e) => setHtml(e.target.value)}
                  spellCheck={false}
                  className="w-full h-full p-4 bg-[#0A0A0A] text-xs font-mono text-neutral-200 leading-relaxed resize-none focus:outline-none"
                />
              ) : (
                <div
                  ref={visualRef}
                  contentEditable
                  suppressContentEditableWarning
                  onInput={(e) => {
                    const updated = replaceBodyContent(
                      html,
                      e.currentTarget.innerHTML
                    );
                    setHtml(updated);
                  }}
                  className="w-full h-full p-4 bg-[#0A0A0A] overflow-y-auto focus:outline-none text-sm text-neutral-100"
                />
              )}
            </div>
          </div>

          <div className="flex flex-col min-h-0 bg-[#0A0A0A]">
            <div className="px-4 py-2.5 bg-[#101010] border-b border-[#262626] flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wider text-neutral-500">
                  Vista previa en vivo
                </div>
                <div className="text-xs font-medium text-neutral-200 truncate">
                  {previewSubject || '(Sin asunto)'}
                </div>
              </div>
              <div className="flex items-center bg-[#0A0A0A] border border-[#262626] rounded-lg p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setPreviewViewport('desktop')}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] cursor-pointer ${
                    previewViewport === 'desktop'
                      ? 'bg-[#262626] text-white'
                      : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  <Monitor className="w-3 h-3" />
                  Desktop
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewViewport('mobile')}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] cursor-pointer ${
                    previewViewport === 'mobile'
                      ? 'bg-[#262626] text-white'
                      : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  <Smartphone className="w-3 h-3" />
                  Móvil
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-4 flex justify-center">
              <div
                className={`h-full min-h-[300px] rounded-xl border border-[#262626] bg-[#141414] overflow-hidden transition-all duration-200 ${
                  previewViewport === 'mobile' ? 'w-[375px] max-w-full' : 'w-full'
                }`}
              >
                <iframe
                  title="Vista previa en vivo"
                  srcDoc={previewHtml}
                  sandbox=""
                  className="w-full h-full bg-[#0A0A0A] border-0"
                />
              </div>
            </div>
          </div>
        </div>

        {queue.isRunning && (
          <div className="px-4 py-2 bg-[#1A160B] border-t border-[#D4AF37]/30 flex items-center gap-3">
            <Loader2 className="w-4 h-4 text-[#D4AF37] animate-spin shrink-0" />
            <div className="flex-1">
              <div className="flex items-center justify-between text-[11px] text-[#F5E6B3] mb-1">
                <span>
                  Enviando lote secuencial ({queueDone}/{queue.total}) · pausa 700ms
                </span>
                <span className="font-mono">{queuePct}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#262626] overflow-hidden">
                <div
                  className="h-full bg-[#D4AF37] transition-all duration-300"
                  style={{ width: `${queuePct}%` }}
                />
              </div>
            </div>
          </div>
        )}

        <div className="px-3 sm:px-4 py-2.5 sm:py-3 bg-[#101010] border-t border-[#262626] flex items-center justify-between flex-wrap gap-2 shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleSaveDraftClick}
              disabled={queue.isRunning}
              className="inline-flex items-center gap-1.5 h-8 sm:h-9 px-3 sm:px-3.5 rounded-xl bg-[#1A1A1A] border border-[#262626] text-xs font-medium text-neutral-200 hover:border-neutral-600 disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span className="hidden xs:inline">Guardar borrador</span>
              <span className="xs:hidden">Borrador</span>
            </button>
            {!settings.apiKey?.trim() && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex items-center gap-1 text-[11px] text-amber-400 hover:underline cursor-pointer"
              >
                <AlertCircle className="w-3.5 h-3.5" />
                Falta X-Ronda-Key
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={handleSendTest}
              disabled={queue.isRunning || sendingTest}
              className="inline-flex items-center gap-1.5 h-8 sm:h-9 px-3 sm:px-3.5 rounded-xl bg-[#1A1A1A] border border-[#D4AF37]/35 text-xs font-medium text-[#F5E6B3] hover:bg-[#D4AF37]/15 disabled:opacity-50 cursor-pointer"
            >
              {sendingTest ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FlaskConical className="w-3.5 h-3.5 text-[#D4AF37]" />
              )}
              <span>Prueba</span>
            </button>

            <button
              type="button"
              onClick={handleSendNow}
              disabled={queue.isRunning || validRecipients.length === 0}
              className="inline-flex items-center gap-1.5 h-8 sm:h-9 px-3.5 sm:px-4 rounded-xl bg-[#D4AF37] hover:bg-[#E2C15A] text-[#0A0A0A] text-xs font-semibold disabled:opacity-40 transition-colors cursor-pointer"
            >
              {queue.isRunning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>
                Enviar ahora
                {validRecipients.length > 1 ? ` (${validRecipients.length})` : ''}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

