import { useState, useMemo, useCallback, useEffect } from 'react';
import {
  CheckCircle2,
  XCircle,
  FileEdit,
  Trash2,
  Inbox,
  Send,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import { useMailStore } from './store/useMailStore';
import { subscribeAuthSession, signOutStudio } from './services/firebaseAuth';
import { LoginView } from './components/LoginView';
import { AccessDeniedView } from './components/AccessDeniedView';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { MailDetailPane } from './components/MailDetailPane';
import { TemplatesView } from './components/TemplatesView';
import { AliasesView } from './components/AliasesView';
import { ContactsView } from './components/ContactsView';
import { NotificationsView } from './components/NotificationsView';
import { QueueView } from './components/QueueView';
import { ComposerModal } from './components/ComposerModal';
import { SettingsModal } from './components/SettingsModal';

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

function MailStudioWorkspace({ currentUser, onSignOut }) {
  const store = useMailStore();
  const canManageSettings = Boolean(currentUser?.permissions?.canManageSettings);

  const [activeTab, setActiveTab] = useState('sent');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedSentId, setSelectedSentId] = useState(null);

  const [composerOpen, setComposerOpen] = useState(false);
  const [composerInitial, setComposerInitial] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState(null);

  const notify = useCallback((message, type = 'info') => {
    setToast({ message, type, id: Date.now() });
    setTimeout(() => {
      setToast((prev) => (prev && prev.message === message ? null : prev));
    }, 4200);
  }, []);

  const filteredSent = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return store.sent.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (item.to || '').toLowerCase().includes(q) ||
        (item.subject || '').toLowerCase().includes(q) ||
        (item.resendId || '').toLowerCase().includes(q)
      );
    });
  }, [store.sent, searchQuery, statusFilter]);

  const filteredDrafts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return store.drafts.filter((d) => {
      if (!q) return true;
      return (
        (d.subject || '').toLowerCase().includes(q) ||
        (d.to || []).some((addr) => addr.toLowerCase().includes(q))
      );
    });
  }, [store.drafts, searchQuery]);

  const selectedMail = useMemo(() => {
    if (!filteredSent.length) return null;
    return filteredSent.find((m) => m.id === selectedSentId) || filteredSent[0];
  }, [filteredSent, selectedSentId]);

  const openNewComposer = () => {
    setComposerInitial(null);
    setComposerOpen(true);
  };

  const handleUseTemplate = (tpl) => {
    setComposerInitial({
      to: [],
      subject: tpl.subject,
      html: tpl.html,
      templateId: tpl.id,
    });
    setComposerOpen(true);
  };

  const handleOpenDraft = (draft) => {
    setComposerInitial(draft);
    setComposerOpen(true);
  };

  const handleDuplicateToDraft = (mail) => {
    const draft = store.saveDraft({
      to: mail.to ? [mail.to] : [],
      subject: mail.subject || '',
      html: mail.html || '',
    });
    setComposerInitial(draft);
    setComposerOpen(true);
    notify('Duplicado a borrador y abierto en el compositor.', 'success');
  };

  const openSettingsSafe = useCallback(() => {
    if (!canManageSettings) {
      notify('Solo SuperAdmin puede modificar la configuración del Mailer.', 'error');
      return;
    }
    setSettingsOpen(true);
  }, [canManageSettings, notify]);

  const hasApiKey = Boolean(store.settings.apiKey?.trim());

  return (
    <div className="h-screen w-screen flex bg-[#0A0A0A] text-[#F5F5F5] overflow-hidden">
      {/* Zone 1: Collapsible Sidebar */}
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        onOpenComposer={openNewComposer}
        onOpenSettings={openSettingsSafe}
        canManageSettings={canManageSettings}
        counts={{
          sent: store.sent.length,
          drafts: store.drafts.length,
          templates: store.templates.length,
          notifications: store.unreadNotificationsCount,
          contacts: store.contacts.length,
          aliases: store.aliases.length,
          queue: store.queue.items.length,
        }}
        sentTodayCount={store.sentTodayCount}
        dailyLimit={store.settings.dailyLimit || 100}
        hasApiKey={hasApiKey}
        queueRunning={store.queue.isRunning}
        hasCriticalUnread={store.hasCriticalUnread}
      />

      {/* Right Workspace: TopBar + Main Views */}
      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          activeTab={activeTab}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          hasApiKey={hasApiKey}
          onOpenSettings={openSettingsSafe}
          canManageSettings={canManageSettings}
          currentUser={currentUser}
          onSignOut={onSignOut}
        />

        {/* Main Content Area */}
        <main className="flex-1 flex min-h-0 overflow-hidden">
          {activeTab === 'sent' && (
            <>
              {/* Zone 2: Sent Mail List */}
              <section className="w-full md:w-[340px] lg:w-[380px] shrink-0 bg-[#141414] border-r border-[#262626] flex flex-col min-h-0">
                <div className="px-4 py-2.5 border-b border-[#262626] flex items-center justify-between text-xs text-neutral-400">
                  <span>Enviados ({filteredSent.length})</span>
                  {store.sent.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm('¿Vaciar todo el historial local de enviados?')) {
                          store.clearSentHistory();
                          setSelectedSentId(null);
                          notify('Historial local vaciado.', 'info');
                        }
                      }}
                      className="text-[11px] text-neutral-500 hover:text-red-400 cursor-pointer"
                    >
                      Limpiar historial
                    </button>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto divide-y divide-[#262626]/70">
                  {filteredSent.length === 0 ? (
                    <div className="p-10 text-center">
                      <Inbox className="w-8 h-8 text-neutral-600 mx-auto mb-3" />
                      <p className="text-sm font-medium text-neutral-300">
                        Sin correos en el historial
                      </p>
                      <p className="text-xs text-neutral-500 mt-1">
                        Usa <strong className="text-[#D4AF37]">Redactar</strong> para enviar tu primer correo o prueba.
                      </p>
                    </div>
                  ) : (
                    filteredSent.map((item) => {
                      const active = selectedMail?.id === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedSentId(item.id)}
                          className={`w-full text-left px-4 py-3 transition-colors cursor-pointer border-l-2 ${
                            active
                              ? 'bg-[#1C1C1C] border-l-[#D4AF37]'
                              : 'bg-transparent border-l-transparent hover:bg-[#191919]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {item.status === 'success' ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                              )}
                              <span className="text-xs font-mono text-neutral-200 truncate">
                                {item.to}
                              </span>
                            </div>
                            <span className="text-[11px] text-neutral-500 shrink-0">
                              {formatShortTime(item.sentAt)}
                            </span>
                          </div>
                          <div className="text-xs font-medium text-white truncate">
                            {item.subject || '(Sin asunto)'}
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-2">
                            {item.resendId ? (
                              <span className="text-[10px] font-mono text-[#D4AF37]/80 truncate">
                                {item.resendId}
                              </span>
                            ) : (
                              <span className="text-[10px] text-red-400 truncate">
                                {item.error || 'Fallido'}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </section>

              {/* Zone 3: Reading / Detail Pane */}
              <MailDetailPane
                mail={selectedMail}
                onDuplicateToDraft={handleDuplicateToDraft}
                onDelete={(id) => {
                  store.deleteSentRecord(id);
                  if (selectedSentId === id) setSelectedSentId(null);
                  notify('Registro eliminado del historial local.', 'info');
                }}
              />
            </>
          )}

          {activeTab === 'drafts' && (
            <div className="flex-1 overflow-y-auto p-6 bg-[#0A0A0A]">
              <div className="max-w-4xl mx-auto">
                <div className="flex items-center justify-between mb-5">
                  <div>
                    <h1 className="text-lg font-semibold text-white">Borradores</h1>
                    <p className="text-xs text-neutral-400 mt-0.5">
                      Guardados localmente en tu navegador. Haz clic para continuar editando.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={openNewComposer}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#D4AF37] text-[#0A0A0A] text-xs font-semibold cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Nuevo correo
                  </button>
                </div>

                {filteredDrafts.length === 0 ? (
                  <div className="rounded-2xl bg-[#141414] border border-[#262626] p-12 text-center">
                    <FileEdit className="w-8 h-8 text-neutral-600 mx-auto mb-3" />
                    <p className="text-sm text-neutral-300">No tienes borradores guardados.</p>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-[#141414] border border-[#262626] divide-y divide-[#262626] overflow-hidden">
                    {filteredDrafts.map((draft) => (
                      <div
                        key={draft.id}
                        className="px-4 py-3.5 flex items-center justify-between gap-4 hover:bg-[#191919] transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => handleOpenDraft(draft)}
                          className="flex-1 text-left min-w-0 cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-white truncate">
                              {draft.subject || '(Sin asunto)'}
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-neutral-800 text-neutral-300 shrink-0">
                              {draft.to?.length || 0} dest.
                            </span>
                          </div>
                          <div className="text-xs text-neutral-500 truncate mt-0.5 font-mono">
                            {draft.to?.length > 0
                              ? draft.to.join(', ')
                              : 'Sin destinatarios todavía'}
                          </div>
                        </button>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="text-[11px] text-neutral-500">
                            {formatShortTime(draft.updatedAt)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              store.deleteDraft(draft.id);
                              notify('Borrador eliminado.', 'info');
                            }}
                            title="Eliminar borrador"
                            className="p-1.5 rounded-lg text-neutral-500 hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'templates' && (
            <TemplatesView
              templates={store.templates}
              searchQuery={searchQuery}
              onUseTemplate={handleUseTemplate}
              onSaveTemplate={(tpl) => {
                store.saveTemplate(tpl);
                notify('Plantilla guardada.', 'success');
              }}
              onDeleteTemplate={(id) => {
                store.deleteTemplate(id);
                notify('Plantilla eliminada.', 'info');
              }}
              onResetDefaults={() => {
                store.resetDefaultTemplates();
                notify('Plantillas oficiales de RONDA restauradas.', 'success');
              }}
            />
          )}

          {activeTab === 'notifications' && (
            <NotificationsView
              notifications={store.notifications}
              searchQuery={searchQuery}
              onMarkRead={store.markNotificationRead}
              onMarkAllRead={() => {
                store.markAllNotificationsRead();
                notify('Todas las notificaciones marcadas como leídas.', 'info');
              }}
              onDelete={store.deleteNotification}
              onClearRead={store.clearReadNotifications}
              onAddManual={(n) => {
                store.addNotification(n);
                notify('Alerta creada.', 'success');
              }}
              onAction={(item) => {
                store.markNotificationRead(item.id);
                if (item.actionType === 'open-settings') openSettingsSafe();
                else if (item.actionType === 'view-queue') setActiveTab('queue');
                else if (item.actionType === 'view-sent') setActiveTab('sent');
                else if (item.actionType === 'view-contacts') setActiveTab('contacts');
              }}
            />
          )}

          {activeTab === 'contacts' && (
            <ContactsView
              contacts={store.contacts}
              searchQuery={searchQuery}
              hasSyncUrl={Boolean(store.settings.superadminSyncUrl?.trim())}
              onSaveContact={(c) => {
                store.saveContact(c);
                notify('Contacto guardado.', 'success');
              }}
              onDeleteContact={(id) => {
                store.deleteContact(id);
                notify('Contacto eliminado.', 'info');
              }}
              onMergeContacts={store.mergeContacts}
              onSyncSuperAdmin={store.syncContactsFromSuperAdmin}
              onComposeToContacts={(list) => {
                setComposerInitial({
                  to: list.map((c) => c.email),
                  variables: {
                    nombre: list.length === 1 ? list[0].name || 'Invitado/a' : 'Invitado/a',
                    fecha: 'Próximo jueves · 7:30 PM',
                    gastrobar: 'Gastrobar Aliado RONDA',
                  },
                });
                setComposerOpen(true);
              }}
              onOpenSettings={openSettingsSafe}
              onNotify={notify}
            />
          )}

          {activeTab === 'aliases' && (
            <AliasesView
              aliases={store.aliases}
              searchQuery={searchQuery}
              onSaveAlias={(a) => {
                store.saveAlias(a);
                notify('Alias guardado.', 'success');
              }}
              onDeleteAlias={(id) => {
                store.deleteAlias(id);
                notify('Alias eliminado.', 'info');
              }}
              onSetDefault={(id) => {
                store.setDefaultAlias(id);
                notify('Remitente predeterminado actualizado.', 'success');
              }}
              onToggleActive={store.toggleAliasActive}
              onComposeWithAlias={(alias) => {
                setComposerInitial({ aliasId: alias.id });
                setComposerOpen(true);
              }}
            />
          )}

          {activeTab === 'queue' && (
            <QueueView
              queue={store.queue}
              onAbortQueue={() => {
                store.abortQueue();
                notify('Deteniendo cola después del envío actual...', 'info');
              }}
              onClearQueue={store.clearQueue}
            />
          )}
        </main>
      </div>

      {/* Composer Modal */}
      <ComposerModal
        isOpen={composerOpen}
        onClose={() => setComposerOpen(false)}
        initialData={composerInitial}
        templates={store.templates}
        aliases={store.aliases}
        settings={store.settings}
        queue={store.queue}
        sentTodayCount={store.sentTodayCount}
        onSaveDraft={store.saveDraft}
        onSaveTemplate={store.saveTemplate}
        onEnqueueSend={store.enqueueAndSend}
        onOpenSettings={openSettingsSafe}
        onNotify={notify}
      />

      {/* Settings Modal (solo SuperAdmin) */}
      {canManageSettings && (
        <SettingsModal
          key={settingsOpen ? 'open' : 'closed'}
          isOpen={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          settings={store.settings}
          onSaveSettings={store.updateSettings}
          onExportBackup={store.exportBackup}
          onImportBackup={store.importBackup}
          onNotify={notify}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-[60] max-w-md px-4 py-3 rounded-xl border shadow-2xl flex items-center gap-2.5 text-xs font-medium ${
            toast.type === 'success'
              ? 'bg-[#141414] border-emerald-500/40 text-emerald-200'
              : toast.type === 'error'
                ? 'bg-[#141414] border-red-500/40 text-red-200'
                : 'bg-[#141414] border-[#D4AF37]/40 text-[#F5E6B3]'
          }`}
        >
          {toast.type === 'success' && (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          {toast.type === 'error' && (
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}

export default function App() {
  const [authState, setAuthState] = useState({ status: 'loading', user: null });

  useEffect(() => {
    const unsubscribe = subscribeAuthSession((nextState) => {
      setAuthState(nextState);
    });
    return () => unsubscribe();
  }, []);

  if (authState.status === 'loading') {
    return (
      <div className="min-h-screen bg-[#0A0A0A] text-[#F5F5F5] flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-7 h-7 text-[#D4AF37] animate-spin" />
        <span className="text-xs font-mono text-neutral-400">
          Verificando sesión en RONDA...
        </span>
      </div>
    );
  }

  if (authState.status === 'unauthenticated') {
    return <LoginView />;
  }

  if (authState.status === 'denied') {
    return <AccessDeniedView user={authState.user} />;
  }

  return (
    <MailStudioWorkspace
      currentUser={authState.user}
      onSignOut={() => signOutStudio()}
    />
  );
}

