import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { DEFAULT_TEMPLATES } from '../data/defaultTemplates';
import {
  DEFAULT_WORKER_URL,
  RESEND_RATE_DELAY_MS,
  sendBatchEmails,
} from '../services/mailerApi';
import { fetchSuperAdminWaitlist } from '../services/waitlistService';

const STORAGE_KEYS = {
  sent: 'ronda_mail_studio_v1_sent',
  drafts: 'ronda_mail_studio_v1_drafts',
  templates: 'ronda_mail_studio_v1_templates',
  aliases: 'ronda_mail_studio_v1_aliases',
  contacts: 'ronda_mail_studio_v1_contacts',
  notifications: 'ronda_mail_studio_v1_notifications',
  settings: 'ronda_mail_studio_v1_settings',
};

const DEFAULT_ALIASES = [
  {
    id: 'alias-hola',
    displayName: 'RONDA',
    email: 'hola@ronda.uno',
    replyTo: 'hola@ronda.uno',
    tag: 'Principal',
    signature: 'Equipo RONDA · Bogotá',
    active: true,
    isDefault: true,
  },
  {
    id: 'alias-eventos',
    displayName: 'RONDA Eventos',
    email: 'eventos@ronda.uno',
    replyTo: 'hola@ronda.uno',
    tag: 'Eventos',
    signature: 'Curaduría de Eventos · RONDA',
    active: true,
    isDefault: false,
  },
  {
    id: 'alias-soporte',
    displayName: 'Soporte RONDA',
    email: 'soporte@ronda.uno',
    replyTo: 'soporte@ronda.uno',
    tag: 'Soporte',
    signature: 'Concierge & Soporte · RONDA',
    active: true,
    isDefault: false,
  },
];

const DEFAULT_SETTINGS = {
  workerUrl: DEFAULT_WORKER_URL,
  apiKey: '',
  testEmail: '',
  dailyLimit: 100,
  superadminSyncUrl: '',
};

function readStorage(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.error(`Error guardando ${key} en localStorage:`, err);
  }
}

function getLocalDateKey(isoString) {
  const date = isoString ? new Date(isoString) : new Date();
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function generateId(prefix = 'id') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function useMailStore() {
  const [sent, setSent] = useState(() => readStorage(STORAGE_KEYS.sent, []));
  const [drafts, setDrafts] = useState(() => readStorage(STORAGE_KEYS.drafts, []));
  const [templates, setTemplates] = useState(() => {
    const stored = readStorage(STORAGE_KEYS.templates, null);
    if (Array.isArray(stored) && stored.length > 0) return stored;
    return DEFAULT_TEMPLATES;
  });
  const [aliases, setAliases] = useState(() => {
    const stored = readStorage(STORAGE_KEYS.aliases, null);
    if (Array.isArray(stored) && stored.length > 0) return stored;
    return DEFAULT_ALIASES;
  });
  const [contacts, setContacts] = useState(() => readStorage(STORAGE_KEYS.contacts, []));
  const [notifications, setNotifications] = useState(() =>
    readStorage(STORAGE_KEYS.notifications, [])
  );
  const [settings, setSettings] = useState(() => ({
    ...DEFAULT_SETTINGS,
    ...readStorage(STORAGE_KEYS.settings, {}),
  }));

  const [queue, setQueue] = useState({
    isRunning: false,
    items: [],
    currentIndex: 0,
    total: 0,
    startedAt: null,
  });

  const abortRef = useRef(false);

  useEffect(() => {
    writeStorage(STORAGE_KEYS.sent, sent);
  }, [sent]);

  useEffect(() => {
    writeStorage(STORAGE_KEYS.drafts, drafts);
  }, [drafts]);

  useEffect(() => {
    writeStorage(STORAGE_KEYS.templates, templates);
  }, [templates]);

  useEffect(() => {
    writeStorage(STORAGE_KEYS.aliases, aliases);
  }, [aliases]);

  useEffect(() => {
    writeStorage(STORAGE_KEYS.contacts, contacts);
  }, [contacts]);

  useEffect(() => {
    writeStorage(STORAGE_KEYS.notifications, notifications);
  }, [notifications]);

  useEffect(() => {
    writeStorage(STORAGE_KEYS.settings, settings);
  }, [settings]);

  const sentTodayCount = useMemo(() => {
    const todayKey = getLocalDateKey();
    return sent.filter(
      (item) => item.status === 'success' && getLocalDateKey(item.sentAt) === todayKey
    ).length;
  }, [sent]);

  const addNotification = useCallback((notif) => {
    setNotifications((prev) => {
      if (notif.code && prev.some((n) => n.code === notif.code && !n.read)) {
        return prev;
      }
      const entry = {
        id: generateId('ntf'),
        priority: notif.priority || 'P2',
        title: notif.title || 'Notificación',
        message: notif.message || '',
        code: notif.code || null,
        actionLabel: notif.actionLabel || null,
        actionType: notif.actionType || null,
        read: false,
        createdAt: new Date().toISOString(),
      };
      return [entry, ...prev].slice(0, 100);
    });
  }, []);

  const markNotificationRead = useCallback((id) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const deleteNotification = useCallback((id) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const clearReadNotifications = useCallback(() => {
    setNotifications((prev) => prev.filter((n) => !n.read));
  }, []);

  // Automatic P0 health alerts (missing key / quota >= 90%)
  useEffect(() => {
    if (!settings.apiKey?.trim()) {
      addNotification({
        code: 'missing_api_key',
        priority: 'P0',
        title: 'Falta configurar tu X-Ronda-Key',
        message: 'Sin el token del Worker no podrás enviar correos ni pruebas.',
        actionLabel: 'Abrir Configuración',
        actionType: 'open-settings',
      });
    } else {
      setNotifications((prev) =>
        prev.map((n) => (n.code === 'missing_api_key' ? { ...n, read: true } : n))
      );
    }
  }, [settings.apiKey, addNotification]);

  useEffect(() => {
    const limit = Math.max(1, settings.dailyLimit || 100);
    if (sentTodayCount / limit >= 0.9) {
      addNotification({
        code: `quota_${getLocalDateKey()}`,
        priority: 'P0',
        title: `Cuota diaria Resend al ${Math.round((sentTodayCount / limit) * 100)}%`,
        message: `Has enviado ${sentTodayCount} de ${limit} correos hoy. Programa lotes restantes para mañana.`,
        actionLabel: 'Ver Enviados',
        actionType: 'view-sent',
      });
    }
  }, [sentTodayCount, settings.dailyLimit, addNotification]);

  const unreadNotificationsCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const hasCriticalUnread = useMemo(
    () => notifications.some((n) => !n.read && n.priority === 'P0'),
    [notifications]
  );

  const updateSettings = useCallback((partial) => {
    setSettings((prev) => ({
      ...prev,
      ...partial,
      workerUrl: (partial.workerUrl ?? prev.workerUrl ?? DEFAULT_WORKER_URL).trim(),
    }));
  }, []);

  const addSentRecord = useCallback((record) => {
    const fullRecord = {
      id: generateId('mail'),
      resendId: record.resendId || null,
      to: record.to,
      subject: record.subject,
      html: record.html,
      status: record.status,
      error: record.error || null,
      sentAt: record.sentAt || new Date().toISOString(),
      batchId: record.batchId || null,
      templateName: record.templateName || null,
    };
    setSent((prev) => [fullRecord, ...prev]);
    return fullRecord;
  }, []);

  const deleteSentRecord = useCallback((id) => {
    setSent((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const deleteSentRecords = useCallback((ids) => {
    const idSet = new Set(ids);
    setSent((prev) => prev.filter((item) => !idSet.has(item.id)));
  }, []);

  const clearSentHistory = useCallback(() => {
    setSent([]);
  }, []);

  const saveDraft = useCallback((draftData) => {
    const now = new Date().toISOString();
    const id = draftData.id || generateId('draft');
    const normalized = {
      id,
      to: Array.isArray(draftData.to) ? draftData.to : [],
      subject: draftData.subject || '',
      html: draftData.html || '',
      variables: draftData.variables || { nombre: '', fecha: '', gastrobar: '' },
      templateId: draftData.templateId || '',
      updatedAt: now,
    };

    setDrafts((prev) => {
      const exists = prev.some((d) => d.id === id);
      if (exists) {
        return [normalized, ...prev.filter((d) => d.id !== id)];
      }
      return [normalized, ...prev];
    });
    return normalized;
  }, []);

  const deleteDraft = useCallback((id) => {
    setDrafts((prev) => prev.filter((d) => d.id !== id));
  }, []);

  const saveTemplate = useCallback((tplData) => {
    const now = new Date().toISOString();
    const id = tplData.id || generateId('tpl');
    const normalized = {
      id,
      name: tplData.name?.trim() || 'Plantilla sin título',
      category: tplData.category?.trim() || 'Personalizada',
      description: tplData.description?.trim() || 'Plantilla personalizada de RONDA',
      subject: tplData.subject || '',
      html: tplData.html || '',
      isDefault: Boolean(tplData.isDefault),
      updatedAt: now,
    };

    setTemplates((prev) => {
      const exists = prev.some((t) => t.id === id);
      if (exists) {
        return prev.map((t) => (t.id === id ? normalized : t));
      }
      return [normalized, ...prev];
    });
    return normalized;
  }, []);

  const deleteTemplate = useCallback((id) => {
    setTemplates((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const resetDefaultTemplates = useCallback(() => {
    setTemplates((prev) => {
      const custom = prev.filter((t) => !t.isDefault);
      return [...DEFAULT_TEMPLATES, ...custom];
    });
  }, []);

  const saveAlias = useCallback((aliasData) => {
    const id = aliasData.id || generateId('alias');
    const normalized = {
      id,
      displayName: aliasData.displayName?.trim() || 'RONDA',
      email: aliasData.email.trim().toLowerCase(),
      replyTo: aliasData.replyTo?.trim().toLowerCase() || '',
      tag: aliasData.tag?.trim() || 'Alias',
      signature: aliasData.signature?.trim() || '',
      active: aliasData.active !== false,
      isDefault: Boolean(aliasData.isDefault),
    };
    setAliases((prev) => {
      const base = normalized.isDefault
        ? prev.map((a) => ({ ...a, isDefault: false }))
        : prev;
      const exists = base.some((a) => a.id === id);
      return exists ? base.map((a) => (a.id === id ? normalized : a)) : [normalized, ...base];
    });
  }, []);

  const deleteAlias = useCallback((id) => {
    setAliases((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const setDefaultAlias = useCallback((id) => {
    setAliases((prev) => prev.map((a) => ({ ...a, isDefault: a.id === id })));
  }, []);

  const toggleAliasActive = useCallback((id) => {
    setAliases((prev) =>
      prev.map((a) => (a.id === id ? { ...a, active: !a.active } : a))
    );
  }, []);

  const saveContact = useCallback((data) => {
    const id = data.id || generateId('cnt');
    const normalized = {
      id,
      name: data.name?.trim() || '',
      email: data.email.trim().toLowerCase(),
      phone: data.phone?.trim() || '',
      stage: data.stage || 'waitlist',
      city: data.city?.trim() || 'Bogotá',
      source: data.source || 'manual',
      notes: data.notes?.trim() || '',
      updatedAt: new Date().toISOString(),
    };
    setContacts((prev) => {
      const exists = prev.some((c) => c.id === id || c.email === normalized.email);
      if (exists) {
        return prev.map((c) =>
          c.id === id || c.email === normalized.email ? { ...c, ...normalized, id: c.id } : c
        );
      }
      return [normalized, ...prev];
    });
  }, []);

  const deleteContact = useCallback((id) => {
    setContacts((prev) => prev.filter((c) => c.id !== id));
  }, []);

  const mergeContacts = useCallback((incomingList) => {
    let added = 0;
    setContacts((prev) => {
      const byEmail = new Map(prev.map((c) => [c.email.toLowerCase(), c]));
      for (const item of incomingList) {
        const email = String(item.email || '').trim().toLowerCase();
        if (!email) continue;
        const existing = byEmail.get(email);
        if (existing) {
          byEmail.set(email, {
            ...existing,
            name: item.name || existing.name,
            phone: item.phone || existing.phone,
            stage: item.stage || existing.stage,
            city: item.city || existing.city,
            source: item.source || existing.source,
            updatedAt: new Date().toISOString(),
          });
        } else {
          added += 1;
          byEmail.set(email, {
            id: generateId('cnt'),
            name: item.name || email.split('@')[0],
            email,
            phone: item.phone || '',
            stage: item.stage || 'waitlist',
            city: item.city || 'Bogotá',
            source: item.source || 'superadmin',
            notes: item.notes || '',
            updatedAt: new Date().toISOString(),
          });
        }
      }
      return Array.from(byEmail.values());
    });
    return added;
  }, []);

  const syncContactsFromSuperAdmin = useCallback(async () => {
    const url = settings.superadminSyncUrl?.trim();
    if (!url) {
      const normalized = await fetchSuperAdminWaitlist();
      const added = mergeContacts(normalized);
      return { total: normalized.length, added, source: 'firestore' };
    }
    const res = await fetch(url, {
      headers: settings.apiKey ? { 'X-Ronda-Key': settings.apiKey.trim() } : {},
    });
    if (!res.ok) throw new Error(`Error HTTP ${res.status} al sincronizar SuperAdmin.`);
    const data = await res.json();
    const list = Array.isArray(data) ? data : data.contacts || data.waitlist || data.users || [];
    const normalized = list
      .map((item) => ({
        name: item.name || item.nombre || '',
        email: String(item.email || item.correo || '').trim().toLowerCase(),
        phone: item.phone || item.whatsapp || item.telefono || '',
        stage: item.stage || item.status || 'waitlist',
        city: item.city || item.ciudad || 'Bogotá',
        source: 'superadmin-sync',
      }))
      .filter((c) => c.email.includes('@'));
    const added = mergeContacts(normalized);
    return { total: normalized.length, added };
  }, [settings.superadminSyncUrl, settings.apiKey, mergeContacts]);

  const enqueueAndSend = useCallback(
    async ({ recipients, subject, html, variables, templateName, draftId, from, replyTo }) => {
      if (!recipients || recipients.length === 0) {
        throw new Error('Agrega al menos un destinatario válido.');
      }
      if (!settings.apiKey?.trim()) {
        throw new Error('Configura tu X-Ronda-Key en Configuración antes de enviar.');
      }

      abortRef.current = false;
      const batchId = generateId('batch');
      const initialItems = recipients.map((to, idx) => ({
        id: `${batchId}_${idx}`,
        to,
        subject,
        status: 'pending',
        resendId: null,
        error: null,
        sentAt: null,
      }));

      setQueue({
        isRunning: true,
        items: initialItems,
        currentIndex: 0,
        total: recipients.length,
        startedAt: new Date().toISOString(),
      });

      const results = await sendBatchEmails({
        recipients,
        subject,
        html,
        variables,
        workerUrl: settings.workerUrl || DEFAULT_WORKER_URL,
        apiKey: settings.apiKey,
        from,
        replyTo,
        delayMs: RESEND_RATE_DELAY_MS,
        shouldAbort: () => abortRef.current,
        onItemStart: ({ index }) => {
          setQueue((prev) => ({
            ...prev,
            currentIndex: index + 1,
            items: prev.items.map((item, idx) =>
              idx === index ? { ...item, status: 'sending' } : item
            ),
          }));
        },
        onItemComplete: ({ index, record }) => {
          addSentRecord({
            ...record,
            batchId,
            templateName: templateName || null,
          });
          setQueue((prev) => ({
            ...prev,
            items: prev.items.map((item, idx) =>
              idx === index
                ? {
                    ...item,
                    subject: record.subject,
                    status: record.status,
                    resendId: record.resendId,
                    error: record.error,
                    sentAt: record.sentAt,
                  }
                : item
            ),
          }));
        },
      });

      setQueue((prev) => ({
        ...prev,
        isRunning: false,
      }));

      if (draftId && results.some((r) => r.status === 'success')) {
        deleteDraft(draftId);
      }

      const okCount = results.filter((r) => r.status === 'success').length;
      const failCount = results.filter((r) => r.status === 'failed').length;
      if (failCount > 0 && okCount === 0) {
        addNotification({
          priority: 'P0',
          title: `Falló el envío de ${failCount} correo(s)`,
          message: results[0]?.error || 'Revisa tu X-Ronda-Key o el estado del Worker.',
          actionLabel: 'Revisar Cola',
          actionType: 'view-queue',
        });
      } else if (failCount > 0) {
        addNotification({
          priority: 'P1',
          title: `Lote parcial: ${okCount} OK · ${failCount} fallidos`,
          message: 'Algunos destinatarios no pudieron entregarse. Revisa el detalle en la cola.',
          actionLabel: 'Revisar Cola',
          actionType: 'view-queue',
        });
      } else if (okCount > 0) {
        addNotification({
          priority: 'P2',
          title: `Lote enviado (${okCount} correo${okCount > 1 ? 's' : ''})`,
          message: `Asunto: "${subject}"`,
          actionLabel: 'Ver Enviados',
          actionType: 'view-sent',
        });
      }

      return results;
    },
    [settings.apiKey, settings.workerUrl, addSentRecord, deleteDraft, addNotification]
  );

  const abortQueue = useCallback(() => {
    abortRef.current = true;
  }, []);

  const clearQueue = useCallback(() => {
    if (queue.isRunning) return;
    setQueue({
      isRunning: false,
      items: [],
      currentIndex: 0,
      total: 0,
      startedAt: null,
    });
  }, [queue.isRunning]);

  const exportBackup = useCallback(
    (includeApiKey = false) => {
      const payload = {
        app: 'RONDA Mail Studio',
        version: 1,
        exportedAt: new Date().toISOString(),
        data: {
          sent,
          drafts,
          templates,
          aliases,
          contacts,
          settings: {
            ...settings,
            apiKey: includeApiKey ? settings.apiKey : '',
          },
        },
      };
      return JSON.stringify(payload, null, 2);
    },
    [sent, drafts, templates, aliases, contacts, settings]
  );

  const importBackup = useCallback((jsonText) => {
    const parsed = JSON.parse(jsonText);
    const data = parsed?.data || parsed;
    if (!data || typeof data !== 'object') {
      throw new Error('El archivo JSON no tiene un formato de respaldo válido.');
    }

    if (Array.isArray(data.sent)) setSent(data.sent);
    if (Array.isArray(data.drafts)) setDrafts(data.drafts);
    if (Array.isArray(data.templates) && data.templates.length > 0) {
      setTemplates(data.templates);
    }
    if (Array.isArray(data.aliases) && data.aliases.length > 0) {
      setAliases(data.aliases);
    }
    if (Array.isArray(data.contacts)) setContacts(data.contacts);
    if (data.settings && typeof data.settings === 'object') {
      setSettings((prev) => ({
        ...DEFAULT_SETTINGS,
        ...prev,
        ...data.settings,
        // Preserve existing apiKey if backup omitted it
        apiKey: data.settings.apiKey ? data.settings.apiKey : prev.apiKey,
      }));
    }
  }, []);

  return {
    sent,
    drafts,
    templates,
    aliases,
    contacts,
    notifications,
    unreadNotificationsCount,
    hasCriticalUnread,
    settings,
    queue,
    sentTodayCount,
    updateSettings,
    addSentRecord,
    deleteSentRecord,
    deleteSentRecords,
    clearSentHistory,
    saveDraft,
    deleteDraft,
    saveTemplate,
    deleteTemplate,
    resetDefaultTemplates,
    saveAlias,
    deleteAlias,
    setDefaultAlias,
    toggleAliasActive,
    saveContact,
    deleteContact,
    mergeContacts,
    syncContactsFromSuperAdmin,
    addNotification,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    clearReadNotifications,
    enqueueAndSend,
    abortQueue,
    clearQueue,
    exportBackup,
    importBackup,
  };
}
