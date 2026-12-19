import { DB, User, LEGAL_CONSENT_VERSION } from './db.js';
import { Auth } from './auth.js';
import { ClientApp } from './client.js';
import { Verification } from './verification.js';
import { RondaConfig, RondaServices, isEnvSwitchAllowed, setRondaEnvMode } from './firebase-config.js';
import { Profile } from './profile.js';
import { calculateAge, getZodiacSign, escapeHtml, formatDateTime } from './utils.js';
import { RondaDialog } from './dialog.js';
import { Icebreakers } from './icebreakers.js';
import { Satisfaction } from './satisfaction.js';
import notifications from './notifications.js';
import { renderRondaFooter } from './footer.js';
import { initRondaCookieBanner } from './cookie-consent.js';
import {
  VERIFICATION_METHOD_CATALOG,
  loadOperatorVerificationPolicy,
  normalizeAllowedMethods,
  getCanonicalVerificationState,
  type VerificationMethodId
} from './verification-config.js';

interface PendingClientAction {
  type: 'book_event' | 'view_event' | 'open_profile' | 'join_code' | 'explore';
  eventId?: string;
  drinkId?: string;
  eventTitle?: string;
  code?: string;
  mode?: 'login' | 'register';
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}

function initApp() {
  console.log('Inicializando App RONDA...');
  notifications.init();
  renderRondaFooter();
  initRondaCookieBanner();
  mountEnvSwitch();

  function mountEnvSwitch() {
    if (!isEnvSwitchAllowed()) return;
    const headerLeft = document.querySelector('.top-header .header-left');
    if (!headerLeft || document.getElementById('ronda-env-switch')) return;

    const isTest = RondaServices.useEmulator;
    const wrap = document.createElement('div');
    wrap.id = 'ronda-env-switch';
    wrap.style.cssText = 'display:inline-flex;align-items:center;gap:2px;margin-left:8px;padding:2px;border-radius:999px;background:rgba(255,255,255,0.06);border:1px solid ' + (isTest ? 'rgba(240,168,48,0.45)' : 'rgba(239,68,68,0.55)') + ';font-family:var(--font-mono);font-size:9px;letter-spacing:0.06em;vertical-align:middle;';
    wrap.innerHTML = `
      <button type="button" data-env="test" title="Conectar a Firebase Local Emulator (127.0.0.1:8081/9099)" style="border:none;cursor:pointer;padding:3px 7px;border-radius:999px;font-weight:700;font-size:9px;font-family:var(--font-mono);transition:all .15s;${isTest ? 'background:rgba(240,168,48,0.92);color:#1a120b;' : 'background:transparent;color:var(--humo);'}">TEST</button>
      <button type="button" data-env="prod" title="Conectar a Firebase Producción (ronda-uno)" style="border:none;cursor:pointer;padding:3px 7px;border-radius:999px;font-weight:700;font-size:9px;font-family:var(--font-mono);transition:all .15s;${!isTest ? 'background:#dc2626;color:#fff;' : 'background:transparent;color:var(--humo);'}">PRODU</button>
    `;

    wrap.querySelectorAll('button[data-env]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const target = (btn as HTMLButtonElement).dataset.env as 'test' | 'prod';
        if ((target === 'test' && isTest) || (target === 'prod' && !isTest)) return;
        if (target === 'prod') {
          const ok = await RondaDialog.confirm({
            title: 'Cambiar a PRODUCCIÓN',
            message: 'Vas a conectar /app a Firebase Producción (ronda-uno). Cualquier cambio, reserva o voto afectará datos reales.',
            icon: '🔴',
            confirmText: 'Sí, ir a PRODU',
            cancelText: 'Quedarme en TEST',
            type: 'danger'
          });
          if (!ok) return;
        }
        setRondaEnvMode(target);
      });
    });

    headerLeft.appendChild(wrap);
  }

  // Indicador de conexión
  const offlineInd = document.getElementById('offline-indicator');
  const updateOnlineStatus = () => {
    if (!offlineInd) return;
    if (navigator.onLine) {
      offlineInd.style.display = 'none';
    } else {
      offlineInd.style.display = 'inline';
      offlineInd.textContent = '🔴 Local';
      offlineInd.style.color = '#ff5252';
    }
  };
  window.addEventListener('online', () => {
    if (offlineInd) {
      offlineInd.style.display = 'inline';
      offlineInd.textContent = '🟡 Sync...';
      offlineInd.style.color = '#ffb300';
      setTimeout(() => updateOnlineStatus(), 2000);
    }
  });
  window.addEventListener('offline', updateOnlineStatus);
  updateOnlineStatus();

  const userMenu = document.getElementById('user-menu');
  const modalProfile = document.getElementById('modal-profile');
  const loginForm = document.getElementById('login-form');
  const registerForm = document.getElementById('register-form');
  const btnTabLogin = document.getElementById('btn-tab-login');
  const btnTabRegister = document.getElementById('btn-tab-register');
  const authContextBanner = document.getElementById('auth-context-banner');

  let pendingAction: PendingClientAction | null = null;
  let activeVerificationReturnEvent: { eventId: string; drinkId?: string } | null = null;
  let selectedVerificationMethod: VerificationMethodId = 'in_person_id';

  function getPathViewMapping(path: string): string | null {
    const cleanPath = path.toLowerCase().replace(/\/$/, '');
    switch (cleanPath) {
      case '/client':
      case '/ronda':
        return 'view-client';
      case '/lobby':
        return 'view-lobby';
      default:
        return null;
    }
  }

  function switchView(viewId: string) {
    document.querySelectorAll('.panel').forEach((el) => el.classList.remove('on'));
    const activeView = document.getElementById(viewId);
    if (activeView) {
      activeView.classList.add('on');
    }

    if (viewId === 'view-client') {
      void ClientApp.init();
    } else if (viewId === 'view-lobby') {
      ClientApp.renderDiscoveryFeed();
    } else if (viewId === 'view-profile' && Auth.currentUser) {
      Profile.setCurrentUser(Auth.currentUser);
    }
  }

  function setAuthMode(mode: 'login' | 'register') {
    if (!loginForm || !registerForm) return;
    if (mode === 'register') {
      loginForm.style.display = 'none';
      registerForm.style.display = 'flex';
      if (btnTabRegister) {
        btnTabRegister.className = 'btn ambar';
        btnTabRegister.style.color = '';
        btnTabRegister.style.background = '';
        btnTabRegister.style.border = '';
        btnTabRegister.style.fontWeight = '700';
      }
      if (btnTabLogin) {
        btnTabLogin.className = 'btn';
        btnTabLogin.style.background = 'transparent';
        btnTabLogin.style.border = 'none';
        btnTabLogin.style.color = 'var(--humo)';
        btnTabLogin.style.fontWeight = '500';
      }
    } else {
      registerForm.style.display = 'none';
      loginForm.style.display = 'flex';
      if (btnTabLogin) {
        btnTabLogin.className = 'btn ambar';
        btnTabLogin.style.color = '';
        btnTabLogin.style.background = '';
        btnTabLogin.style.border = '';
        btnTabLogin.style.fontWeight = '700';
      }
      if (btnTabRegister) {
        btnTabRegister.className = 'btn';
        btnTabRegister.style.background = 'transparent';
        btnTabRegister.style.border = 'none';
        btnTabRegister.style.color = 'var(--humo)';
        btnTabRegister.style.fontWeight = '500';
      }
    }
  }

  function openAuthWithContext(action?: PendingClientAction) {
    if (action) {
      pendingAction = action;
    }
    if (authContextBanner) {
      if (pendingAction && (pendingAction.type === 'book_event' || pendingAction.type === 'view_event') && pendingAction.eventTitle) {
        authContextBanner.style.display = 'block';
        authContextBanner.innerHTML = `🎟️ Inicia sesión o crea tu cuenta para continuar en <b>${escapeHtml(pendingAction.eventTitle)}</b>.`;
      } else if (pendingAction && pendingAction.type === 'join_code') {
        authContextBanner.style.display = 'block';
        authContextBanner.innerHTML = `🏷️ Inicia sesión para ingresar a la sala <b>${escapeHtml(pendingAction.code || '')}</b>.`;
      } else {
        authContextBanner.style.display = 'none';
        authContextBanner.innerHTML = '';
      }
    }
    setAuthMode(action?.mode === 'register' ? 'register' : 'login');
    switchView('view-auth');
  }

  function resumePendingAction(): boolean {
    const user = Auth.currentUser;
    if (!user || !pendingAction) return false;
    const action = pendingAction;
    pendingAction = null;
    if (authContextBanner) {
      authContextBanner.style.display = 'none';
      authContextBanner.innerHTML = '';
    }

    if ((action.type === 'book_event' || action.type === 'view_event') && action.eventId) {
      switchView('view-lobby');
      void ClientApp.ensureEventsLoaded().then(() => {
        ClientApp.renderDiscoveryFeed();
        ClientApp.openEventModal(action.eventId!, action.drinkId);
      });
      return true;
    }

    if (action.type === 'open_profile') {
      Profile.setCurrentUser(user);
      switchView('view-profile');
      return true;
    }

    if (action.type === 'join_code' && action.code) {
      switchView('view-lobby');
      const codeInput = document.getElementById('event-code') as HTMLInputElement | null;
      if (codeInput) codeInput.value = action.code;
      document.getElementById('btn-join-event')?.click();
      return true;
    }

    return false;
  }

  function triggerLoginAnimation() {
    const flash = document.getElementById('login-flash');
    const wrap = document.querySelector('.wrap');
    if (flash) {
      flash.style.opacity = '1';
      setTimeout(() => {
        flash.style.opacity = '0';
      }, 500);
    }
    if (wrap) {
      wrap.classList.remove('login-anim');
      void (wrap as HTMLElement).offsetWidth;
      wrap.classList.add('login-anim');
    }
  }

  function renderNavbarBadgeOnly() {
    const user = Auth.currentUser;
    if (!userMenu) return;

    if (user) {
      const displayName = user.name ? user.name.split(' ')[0] : (user.email ? user.email.split('@')[0] : 'Usuario');
      const initials = (user.name ? user.name.substring(0, 2) : (displayName ? displayName.substring(0, 2) : 'R')).toUpperCase();
      const avatarContent = user.photoURL
        ? `<img src="${escapeHtml(user.photoURL)}" alt="${escapeHtml(displayName)}">`
        : `<span>${escapeHtml(initials)}</span>`;

      userMenu.innerHTML = `
        <div class="notification-bell" id="btn-notifications" title="Notificaciones">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>
          <span class="notification-badge" id="notification-badge" style="display:none;">0</span>
        </div>
        <div class="user-badge" id="btn-open-profile" title="Mi perfil" aria-label="Abrir perfil">
          <div class="user-badge-avatar">
            ${avatarContent}
          </div>
        </div>
      `;
      document.getElementById('btn-notifications')?.addEventListener('click', () => {
        if ((window as any).Notifications) (window as any).Notifications.togglePanel();
      });
      document.getElementById('btn-open-profile')?.addEventListener('click', () => {
        if (Auth.currentUser) {
          Profile.setCurrentUser(Auth.currentUser);
          switchView('view-profile');
        }
      });
    } else {
      // Visitante anónimo: acceso directo a Iniciar Sesión sin bloquear el catálogo
      userMenu.innerHTML = `
        <button type="button" id="btn-nav-login" class="btn" style="font-size: 11px; padding: 6px 14px; border-radius: 999px; width: auto; flex: 0 0 auto; white-space: nowrap; background: rgba(243,237,226,0.06); border-color: var(--linea); color: var(--papel);">
          Ingresar
        </button>
      `;
      document.getElementById('btn-nav-login')?.addEventListener('click', () => {
        openAuthWithContext({ type: 'explore', mode: 'login' });
      });
    }
  }

  function updateNavbar() {
    const user = Auth.currentUser;
    renderNavbarBadgeOnly();

    if (user) {
      Profile.setCurrentUser(user);

      // Si había una acción en curso antes de autenticarse, reanudarla sin mandarlo al inicio
      if (resumePendingAction()) {
        return;
      }

      const explicitView = getPathViewMapping(window.location.pathname);
      if (explicitView) {
        switchView(explicitView);
        return;
      }

      // Si ya estaba en su perfil, mantenerlo en su perfil
      if (document.getElementById('view-profile')?.classList.contains('on')) {
        return;
      }

      if (user.role === 'client') {
        if (user.activeEventId && document.getElementById('view-client')?.classList.contains('on')) {
          switchView('view-client');
        } else {
          switchView('view-lobby');
        }
      } else {
        switchView('view-lobby');
      }
    } else {
      // Visitante o post-logout: mostrar directamente el catálogo de eventos (nunca bloquear con login)
      const explicitView = getPathViewMapping(window.location.pathname);
      if (explicitView) {
        switchView(explicitView);
      } else if (
        window.location.hash === '#register' ||
        window.location.hash === '#registro' ||
        window.location.search.includes('register')
      ) {
        openAuthWithContext({ type: 'explore', mode: 'register' });
      } else if (window.location.hash === '#login') {
        openAuthWithContext({ type: 'explore', mode: 'login' });
      } else {
        switchView('view-lobby');
      }
    }
  }

  // Inicializar módulos de dominio independientes
  Profile.init();
  Icebreakers.init();
  Satisfaction.init();

  // Un solo listener por evento global (sin duplicaciones)
  window.addEventListener('view:switch', (e: any) => {
    switchView(e.detail);
  });

  window.addEventListener('auth:login', () => {
    updateNavbar();
  });

  window.addEventListener('auth:logout', () => {
    updateNavbar();
  });

  window.addEventListener('auth:require', (e: any) => {
    openAuthWithContext(e.detail);
  });

  window.addEventListener('profile:updated', () => {
    renderNavbarBadgeOnly();
    ClientApp.renderDiscoveryFeed();
  });

  window.addEventListener('popstate', () => {
    const viewId = getPathViewMapping(window.location.pathname);
    if (viewId) {
      switchView(viewId);
    } else {
      switchView('view-lobby');
    }
  });

  document.getElementById('btn-back-to-events')?.addEventListener('click', () => {
    switchView('view-lobby');
  });

  document.getElementById('btn-auth-back-catalog')?.addEventListener('click', () => {
    const prev = pendingAction;
    pendingAction = null;
    if (authContextBanner) {
      authContextBanner.style.display = 'none';
      authContextBanner.innerHTML = '';
    }
    switchView('view-lobby');
    if (prev?.eventId) {
      ClientApp.openEventModal(prev.eventId, prev.drinkId);
    }
  });

  // Inicialización inicial: cargar catálogo de eventos para visitantes y usuarios autenticados
  updateNavbar();
  void ClientApp.ensureEventsLoaded().then(() => {
    if (document.getElementById('view-lobby')?.classList.contains('on')) {
      ClientApp.renderDiscoveryFeed();
    }
  });

  // =========================================================================
  // Centro de Verificación de Identidad Configurable por el Operador
  // =========================================================================
  const btnStartKyc = document.getElementById('btn-start-kyc') as HTMLButtonElement | null;
  const kycStatus = document.getElementById('kyc-status');
  const kycContainer = document.getElementById('kyc-container');
  const kycMethodForm = document.getElementById('kyc-method-form');
  const kycMethodsList = document.getElementById('kyc-methods-list');
  const kycMethodInput = document.getElementById('kyc-method-input') as HTMLInputElement | null;
  const kycMethodInputLabel = document.getElementById('kyc-method-input-label');
  const btnSubmitMethod = document.getElementById('btn-submit-verification-method') as HTMLButtonElement | null;

  function renderSelectedVerificationMethodUi(allowedMethods: VerificationMethodId[]) {
    if (!allowedMethods.includes(selectedVerificationMethod)) {
      selectedVerificationMethod = allowedMethods[0] || 'in_person_id';
    }
    const meta = VERIFICATION_METHOD_CATALOG[selectedVerificationMethod];
    const user = Auth.currentUser;
    const verifState = getCanonicalVerificationState(user);

    if (kycMethodsList) {
      kycMethodsList.innerHTML = allowedMethods
        .map((mId) => {
          const m = VERIFICATION_METHOD_CATALOG[mId];
          if (!m) return '';
          const active = mId === selectedVerificationMethod;
          return `
            <button type="button" class="kyc-method-option" data-method="${m.id}" style="text-align: left; padding: 10px 12px; border-radius: 10px; border: 1px solid ${active ? 'var(--luz)' : 'var(--linea)'}; background: ${active ? 'rgba(240,168,48,0.12)' : 'rgba(243,237,226,0.03)'}; color: var(--papel); cursor: pointer; display: flex; align-items: flex-start; gap: 10px;">
              <span style="font-size: 18px; line-height: 1.1;">${m.icon}</span>
              <span style="flex: 1;">
                <b style="font-size: 12px; display: block; color: ${active ? 'var(--luz)' : 'var(--papel)'};">${escapeHtml(m.label)}</b>
                <span style="font-size: 10.5px; color: var(--humo); display: block; margin-top: 2px; line-height: 1.35;">${escapeHtml(m.description)}</span>
              </span>
            </button>
          `;
        })
        .join('');

      kycMethodsList.querySelectorAll('.kyc-method-option').forEach((el) => {
        el.addEventListener('click', () => {
          const m = el.getAttribute('data-method') as VerificationMethodId;
          if (m) {
            selectedVerificationMethod = m;
            if (kycStatus) kycStatus.textContent = '';
            renderSelectedVerificationMethodUi(allowedMethods);
          }
        });
      });
    }

    const lockedByApprovalOrPending = verifState.state === 'approved' || verifState.state === 'pending';

    if (selectedVerificationMethod === 'biometric_selfie') {
      if (kycMethodForm) kycMethodForm.style.display = 'none';
      if (kycContainer) kycContainer.style.display = lockedByApprovalOrPending ? 'none' : 'block';
      if (btnStartKyc && !RondaConfig.kycEnabledForRealUsers) {
        btnStartKyc.disabled = true;
        btnStartKyc.textContent = 'Cámara no habilitada por el operador';
      } else if (btnStartKyc && !lockedByApprovalOrPending) {
        btnStartKyc.disabled = false;
        btnStartKyc.textContent = Verification.failedAttempts > 0
          ? `Reintentar Verificación con Cámara (Intento ${Math.min(2, Verification.failedAttempts + 1)} de 2)`
          : '📸 Iniciar Verificación con Cámara';
      }
    } else {
      if (kycContainer) kycContainer.style.display = 'none';
      if (kycMethodForm) kycMethodForm.style.display = lockedByApprovalOrPending ? 'none' : 'block';
      if (kycMethodInputLabel && meta) {
        kycMethodInputLabel.textContent = meta.inputLabel || 'Detalle para el operador';
      }
      if (kycMethodInput && meta) {
        kycMethodInput.placeholder = meta.inputPlaceholder || '';
        // Reutilizar datos ya registrados en el perfil para no pedirlos dos veces
        if (selectedVerificationMethod === 'linkedin_review') {
          kycMethodInput.value = user?.linkedinUrl || '';
        } else if (selectedVerificationMethod === 'professional_manual') {
          kycMethodInput.value = user?.profession || '';
        } else {
          kycMethodInput.value = '';
        }
      }
    }
  }

  async function openVerificationCenter(opts?: {
    eventId?: string;
    drinkId?: string;
    allowedMethods?: VerificationMethodId[];
    notice?: string;
  }) {
    const user = Auth.currentUser;
    if (!user) {
      openAuthWithContext({ type: 'open_profile', mode: 'login' });
      return;
    }

    activeVerificationReturnEvent = opts?.eventId ? { eventId: opts.eventId, drinkId: opts.drinkId } : null;
    const globalPolicy = await loadOperatorVerificationPolicy();
    const allowedMethods = normalizeAllowedMethods(opts?.allowedMethods || globalPolicy.allowedMethods);
    const verifState = getCanonicalVerificationState(user);

    const badgeEl = document.getElementById('verification-modal-badge');
    const descEl = document.getElementById('verification-modal-desc');
    const traceEl = document.getElementById('verification-trace-box');
    const methodsSec = document.getElementById('kyc-methods-section');

    if (badgeEl) {
      badgeEl.textContent = verifState.label;
      badgeEl.className = `chip ${verifState.chipClass}`;
    }
    if (descEl) {
      descEl.textContent = opts?.notice || verifState.description;
    }
    if (traceEl) {
      const lines: string[] = [];
      if (verifState.methodLabel) lines.push(`<b>Método:</b> ${escapeHtml(verifState.methodLabel)}`);
      if (verifState.reviewedAt) {
        const d = new Date(verifState.reviewedAt);
        if (!isNaN(d.getTime())) lines.push(`<b>Fecha de revisión:</b> ${escapeHtml(formatDateTime(d))}`);
      }
      if (verifState.reviewedBy) lines.push(`<b>Responsable:</b> Operador autorizado (${escapeHtml(verifState.reviewedBy.slice(0, 8))})`);
      if (verifState.operatorNotes) lines.push(`<b>Observación:</b> ${escapeHtml(verifState.operatorNotes)}`);
      if (lines.length > 0) {
        traceEl.style.display = 'block';
        traceEl.innerHTML = lines.join('<br>');
      } else {
        traceEl.style.display = 'none';
      }
    }

    if (methodsSec) {
      methodsSec.style.display = verifState.state === 'approved' || verifState.state === 'pending' ? 'none' : 'block';
    }
    if (kycStatus) kycStatus.textContent = '';

    renderSelectedVerificationMethodUi(allowedMethods);
    modalProfile?.classList.add('active');
  }

  window.addEventListener('verification:open', (e: any) => {
    void openVerificationCenter(e.detail);
  });

  const closeVerificationModal = (returnToCatalog = false) => {
    modalProfile?.classList.remove('active');
    const ret = activeVerificationReturnEvent;
    activeVerificationReturnEvent = null;
    if (returnToCatalog) {
      switchView('view-lobby');
      return;
    }
    if (ret?.eventId) {
      ClientApp.openEventModal(ret.eventId, ret.drinkId);
    }
  };

  document.getElementById('btn-close-modal-profile')?.addEventListener('click', () => closeVerificationModal(false));
  document.getElementById('btn-save-profile')?.addEventListener('click', () => closeVerificationModal(false));
  document.getElementById('btn-skip-profile')?.addEventListener('click', () => closeVerificationModal(true));

  btnSubmitMethod?.addEventListener('click', async () => {
    if (!selectedVerificationMethod || selectedVerificationMethod === 'biometric_selfie') return;
    const val = kycMethodInput?.value || '';
    btnSubmitMethod.disabled = true;
    btnSubmitMethod.textContent = 'Enviando solicitud...';
    try {
      const result = await Verification.submitOperatorVerificationMethod(selectedVerificationMethod, val);
      if (!result.queued) {
        if (kycStatus) {
          kycStatus.textContent = `⚠️ ${result.error || 'No se pudo enviar la solicitud.'}`;
          kycStatus.style.color = 'var(--vino)';
        }
        return;
      }
      if (Auth.currentUser) {
        Profile.setCurrentUser(Auth.currentUser);
      }
      ClientApp.renderDiscoveryFeed();
      await openVerificationCenter(
        activeVerificationReturnEvent
          ? { eventId: activeVerificationReturnEvent.eventId, drinkId: activeVerificationReturnEvent.drinkId }
          : undefined
      );
      if (kycStatus) {
        kycStatus.textContent = '✓ Solicitud registrada como Pendiente de revisión por el operador.';
        kycStatus.style.color = 'var(--botella)';
      }
    } finally {
      btnSubmitMethod.disabled = false;
      btnSubmitMethod.textContent = 'Enviar solicitud de verificación';
    }
  });

  if (btnStartKyc) {
    btnStartKyc.addEventListener('click', async () => {
      if (!RondaConfig.kycEnabledForRealUsers) {
        btnStartKyc.disabled = true;
        return;
      }
      if (!Verification.hasExplicitBiometricConsent()) {
        if (kycStatus) {
          kycStatus.textContent =
            'Marca la autorización facultativa de datos biométricos (Ley 1581) para usar la cámara, o elige otro método habilitado arriba.';
          kycStatus.style.color = 'var(--luz)';
        }
        return;
      }
      const kycWrapper = document.getElementById('kyc-camera-wrapper');
      const kycVideo = document.getElementById('kyc-video');
      const kycCanvas = document.getElementById('kyc-canvas');
      if (kycWrapper) kycWrapper.style.display = 'flex';
      if (kycVideo) kycVideo.style.display = 'block';
      if (kycCanvas) kycCanvas.style.display = 'block';
      btnStartKyc.disabled = true;
      btnStartKyc.textContent = 'Verificando...';
      try {
        await Verification.startVerification('kyc-video', 'kyc-canvas');
        if (Auth.currentUser && Verification.isPendingManualReview) {
          Auth.currentUser.isPendingManualReview = true;
          Auth.currentUser.kycStatus = 'pending_manual';
          Profile.setCurrentUser(Auth.currentUser);
          ClientApp.renderDiscoveryFeed();
          await openVerificationCenter(
            activeVerificationReturnEvent
              ? { eventId: activeVerificationReturnEvent.eventId, drinkId: activeVerificationReturnEvent.drinkId }
              : undefined
          );
        }
      } catch (err) {
        console.error('KYC Error inesperado:', err);
        if (kycStatus) {
          kycStatus.textContent = 'Ocurrió un error inesperado. Inténtalo de nuevo o elige otro método.';
          kycStatus.style.color = 'var(--vino)';
        }
      } finally {
        if (!Verification.isVerified && !Verification.isPendingManualReview) {
          btnStartKyc.disabled = false;
          btnStartKyc.textContent = Verification.failedAttempts > 0
            ? `Reintentar Verificación con Cámara (Intento ${Math.min(2, Verification.failedAttempts + 1)} de 2)`
            : '📸 Iniciar Verificación con Cámara';
        }
      }
    });
  }

  // =========================================================================
  // Check-in por código de sala
  // =========================================================================
  const btnJoinEvent = document.getElementById('btn-join-event') as HTMLButtonElement | null;
  btnJoinEvent?.addEventListener('click', async () => {
    const codeInput = document.getElementById('event-code') as HTMLInputElement | null;
    const code = codeInput ? codeInput.value.trim().toLowerCase() : '';
    if (!code) {
      await RondaDialog.alert({ title: 'Código requerido', message: 'Por favor ingresa un código de evento.', icon: '🏷️' });
      return;
    }

    const user = Auth.currentUser;
    if (!user) {
      openAuthWithContext({ type: 'join_code', code, mode: 'login' });
      return;
    }

    btnJoinEvent.textContent = 'Uniendo...';
    btnJoinEvent.disabled = true;
    try {
      const eventDoc = await DB.getEvent(code);
      if (!eventDoc) {
        await RondaDialog.alert({ title: 'Evento no encontrado', message: `El evento con código "${code}" no existe. Pídelo al anfitrión.`, icon: '🔍' });
        return;
      }

      if (!user.hasTicket && !user.paymentPending) {
        await RondaDialog.alert({
          title: 'Pase requerido',
          message: 'Debes reservar tu cupo desde la cartelera de eventos antes de ingresar a la sala.',
          icon: '🎟️'
        });
        return;
      }

      user.activeEventId = code;
      await DB.updateUserProfile(user.uid, { activeEventId: code });
      switchView('view-client');
      ClientApp.initClientDashboard(user);
    } catch (err) {
      console.error('Error uniéndose al evento:', err);
      await RondaDialog.alert({ title: 'Error al unirse', message: (err as Error).message || String(err), icon: '⚠️', type: 'danger' });
    } finally {
      btnJoinEvent.textContent = 'Unirse a la Ronda';
      btnJoinEvent.disabled = false;
    }
  });

  // =========================================================================
  // Autenticación y Registro Único (sin pedir datos dos veces)
  // =========================================================================
  btnTabLogin?.addEventListener('click', () => setAuthMode('login'));
  btnTabRegister?.addEventListener('click', () => setAuthMode('register'));
  document.getElementById('btn-show-register')?.addEventListener('click', () => setAuthMode('register'));
  document.getElementById('btn-show-login')?.addEventListener('click', () => setAuthMode('login'));

  window.addEventListener('hashchange', () => {
    if (window.location.hash === '#register' || window.location.hash === '#registro') {
      openAuthWithContext({ type: 'explore', mode: 'register' });
    } else if (window.location.hash === '#login') {
      openAuthWithContext({ type: 'explore', mode: 'login' });
    }
  });

  const btnRealLogin = document.getElementById('btn-real-login') as HTMLButtonElement | null;
  btnRealLogin?.addEventListener('click', () => {
    const email = ((document.getElementById('login-email') as HTMLInputElement | null)?.value || '').trim();
    const password = (document.getElementById('login-password') as HTMLInputElement | null)?.value || '';
    if (!email || !password) {
      void RondaDialog.alert({
        title: 'Campos Requeridos',
        message: 'Por favor, ingresa correo y contraseña.',
        icon: '📝'
      });
      return;
    }
    btnRealLogin.textContent = 'Ingresando...';
    btnRealLogin.disabled = true;
    Auth.loginWithEmail(email, password)
      .then(() => {
        triggerLoginAnimation();
      })
      .catch(async (err) => {
        await RondaDialog.alert({
          title: 'Error de Acceso',
          message: err.message || 'No se pudo iniciar sesión. Verifica tus credenciales.',
          icon: '🔒',
          type: 'danger'
        });
      })
      .finally(() => {
        btnRealLogin.textContent = 'Ingresar';
        btnRealLogin.disabled = false;
      });
  });

  const btnLoginForgot = document.getElementById('btn-login-forgot');
  btnLoginForgot?.addEventListener('click', async () => {
    const emailInput = document.getElementById('login-email') as HTMLInputElement | null;
    const currentEmail = emailInput?.value?.trim() || '';
    const targetEmail = await RondaDialog.prompt({
      title: 'Recuperar Contraseña',
      message: 'Ingresa tu correo registrado para enviarte el enlace seguro de restablecimiento:',
      icon: '🔑',
      placeholder: currentEmail || 'tu@correo.com',
      confirmText: 'Enviar Enlace',
      cancelText: 'Cancelar'
    });
    const emailToSend = (targetEmail || currentEmail).trim();
    if (!emailToSend) return;
    try {
      await Auth.sendPasswordReset(emailToSend);
      await RondaDialog.alert({
        title: 'Enlace Enviado',
        message: `Hemos enviado un correo a <b>${escapeHtml(emailToSend)}</b> con las instrucciones para restablecer tu contraseña.`,
        icon: '✉️',
        html: true
      });
    } catch (err: any) {
      await RondaDialog.alert({
        title: 'Error al Enviar',
        message: err.message || 'No se pudo enviar el correo de recuperación.',
        icon: '⚠️'
      });
    }
  });

  // Contraseña segura y visibilidad en Registro
  const regPasswordInput = document.getElementById('reg-password') as HTMLInputElement | null;
  const btnToggleRegPwd = document.getElementById('btn-toggle-reg-password');
  const btnGenSecurePwd = document.getElementById('btn-generate-secure-password');
  const pwdCopiedBadge = document.getElementById('reg-pwd-copied');

  btnToggleRegPwd?.addEventListener('click', () => {
    if (!regPasswordInput) return;
    const isPassword = regPasswordInput.type === 'password';
    regPasswordInput.type = isPassword ? 'text' : 'password';
    btnToggleRegPwd.textContent = isPassword ? '🙈' : '👁️';
  });

  btnGenSecurePwd?.addEventListener('click', async () => {
    if (!regPasswordInput) return;
    const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lower = 'abcdefghijkmnopqrstuvwxyz';
    const numbers = '23456789';
    const symbols = '!@#$%&*';
    const all = upper + lower + numbers + symbols;
    const pick = (cs: string) => cs[Math.floor(Math.random() * cs.length)];
    const chars = [pick(upper), pick(lower), pick(numbers), pick(symbols)];
    for (let i = 4; i < 14; i++) chars.push(pick(all));
    const securePassword = chars.sort(() => 0.5 - Math.random()).join('');
    regPasswordInput.value = securePassword;
    regPasswordInput.type = 'text';
    if (btnToggleRegPwd) btnToggleRegPwd.textContent = '🙈';
    try {
      await navigator.clipboard?.writeText(securePassword);
      if (pwdCopiedBadge) {
        pwdCopiedBadge.style.display = 'inline';
        setTimeout(() => {
          pwdCopiedBadge.style.display = 'none';
        }, 3500);
      }
    } catch {}
  });

  // Preview en vivo de edad y signo zodiacal
  const regBirthInput = document.getElementById('reg-birthdate') as HTMLInputElement | null;
  const regZodiacPreview = document.getElementById('reg-zodiac-preview');
  if (regBirthInput && regZodiacPreview) {
    const updateZodiacBadge = () => {
      const birthDate = regBirthInput.value;
      if (!birthDate) {
        regZodiacPreview.style.display = 'none';
        return;
      }
      const age = calculateAge(birthDate);
      const zodiac = getZodiacSign(birthDate);
      regZodiacPreview.style.display = 'flex';
      if (age < 18) {
        regZodiacPreview.style.color = 'var(--vino)';
        regZodiacPreview.style.background = 'rgba(155,39,72,.15)';
        regZodiacPreview.style.borderColor = 'rgba(155,39,72,.4)';
        regZodiacPreview.innerHTML = `⚠️ Edad: ${age} años (Debes tener al menos 18 años)`;
      } else {
        regZodiacPreview.style.color = 'var(--luz)';
        regZodiacPreview.style.background = 'rgba(240,168,48,0.12)';
        regZodiacPreview.style.borderColor = 'rgba(240,168,48,0.3)';
        regZodiacPreview.innerHTML = `🎂 <b>${age} años</b> &nbsp;·&nbsp; ${zodiac.emoji}`;
      }
    };
    regBirthInput.addEventListener('input', updateZodiacBadge);
    regBirthInput.addEventListener('change', updateZodiacBadge);
  }

  document.getElementById('btn-real-register')?.addEventListener('click', async () => {
    const name = ((document.getElementById('reg-name') as HTMLInputElement | null)?.value || '').trim();
    const email = ((document.getElementById('reg-email') as HTMLInputElement | null)?.value || '').trim();
    const password = (document.getElementById('reg-password') as HTMLInputElement | null)?.value || '';
    const birthDate = (document.getElementById('reg-birthdate') as HTMLInputElement | null)?.value || '';
    const gender = (document.getElementById('reg-gender') as HTMLSelectElement | null)?.value || '';
    const orientation = (document.getElementById('reg-interest') as HTMLSelectElement | null)?.value || '';
    const profession = ((document.getElementById('reg-profession') as HTMLInputElement | null)?.value || '').trim();
    const linkedinUrl = ((document.getElementById('reg-linkedin') as HTMLInputElement | null)?.value || '').trim();

    if (!name || !email || !password || !birthDate || !gender || !orientation) {
      await RondaDialog.alert({
        title: 'Datos Incompletos',
        message: 'Completa tu nombre, correo, contraseña, fecha de nacimiento, género y preferencia para crear tu cuenta.',
        icon: '📝'
      });
      return;
    }

    const termsConsent = (document.getElementById('reg-terms-consent') as HTMLInputElement | null)?.checked;
    if (!termsConsent) {
      await RondaDialog.alert({
        title: 'Autorización Requerida',
        message: 'Debes aceptar los Términos y autorizar el tratamiento de datos personales conforme a la Ley 1581 de 2012.',
        icon: '📋',
        type: 'alert'
      });
      return;
    }

    const age = calculateAge(birthDate);
    if (age < 18) {
      await RondaDialog.alert({
        title: 'Edad Mínima',
        message: 'Debes tener al menos 18 años para crear una cuenta en RONDA.',
        icon: '🔞',
        type: 'danger'
      });
      return;
    }

    const zodiac = getZodiacSign(birthDate);
    const btn = document.getElementById('btn-real-register') as HTMLButtonElement;
    btn.textContent = 'Creando cuenta...';
    btn.disabled = true;

    const consentAcceptedAt = new Date().toISOString();
    let profilePayload: Partial<User> = {
      name,
      birthDate,
      zodiacSign: zodiac.emoji,
      age,
      gender,
      orientation,
      ...(profession ? { profession } : {}),
      legalConsents: {
        termsAcceptedAt: consentAcceptedAt,
        termsVersion: LEGAL_CONSENT_VERSION
      }
    };

    if (linkedinUrl) {
      const linkedinValidation = Verification.validateLinkedInUrl(linkedinUrl);
      if (!linkedinValidation.valid) {
        btn.textContent = 'Crear Cuenta y Continuar';
        btn.disabled = false;
        await RondaDialog.alert({
          title: 'Perfil de LinkedIn No Válido',
          message: linkedinValidation.error || 'Ingresa una URL válida de LinkedIn o deja el campo vacío.',
          icon: '💼',
          type: 'alert'
        });
        return;
      }
      profilePayload = {
        ...profilePayload,
        linkedinUrl: linkedinValidation.normalizedUrl,
        linkedinVerified: true,
        linkedinSlug: linkedinValidation.slug
      };
    }

    try {
      await Auth.registerWithEmail(email, password, profilePayload);
      triggerLoginAnimation();
      // updateNavbar() es disparado por auth:login y reanuda automáticamente pendingAction
    } catch (err: any) {
      await RondaDialog.alert({
        title: 'Error de Registro',
        message: 'No se pudo crear la cuenta: ' + err.message,
        icon: '⚠️',
        type: 'danger'
      });
    } finally {
      btn.textContent = 'Crear Cuenta y Continuar';
      btn.disabled = false;
    }
  });

  // =========================================================================
  // Lista de espera opcional por WhatsApp (secundaria, no bloquea el flujo)
  // =========================================================================
  const waitlistContainer = document.getElementById('waitlist-container');
  document.getElementById('btn-toggle-waitlist-box')?.addEventListener('click', () => {
    if (!waitlistContainer) return;
    waitlistContainer.style.display = waitlistContainer.style.display === 'none' ? 'block' : 'none';
  });

  const btnSubmitAuthWl = document.getElementById('btn-submit-auth-waitlist') as HTMLButtonElement | null;
  btnSubmitAuthWl?.addEventListener('click', async () => {
    const name = (document.getElementById('auth-wl-name') as HTMLInputElement | null)?.value.trim() || '';
    const linkedinRaw = (document.getElementById('auth-wl-linkedin') as HTMLInputElement | null)?.value.trim() || '';
    const phone = (document.getElementById('auth-wl-phone') as HTMLInputElement | null)?.value.trim() || '';
    const email = (document.getElementById('auth-wl-email') as HTMLInputElement | null)?.value.trim() || '';

    if (!name || !phone || !email) {
      await RondaDialog.alert({
        title: 'Campos Obligatorios',
        message: 'Ingresa tu nombre, WhatsApp y correo electrónico para recibir invitaciones.',
        icon: '📝'
      });
      return;
    }

    const wlConsent = (document.getElementById('auth-wl-consent') as HTMLInputElement | null)?.checked;
    if (!wlConsent) {
      await RondaDialog.alert({
        title: 'Autorización Requerida',
        message: 'Debes autorizar el tratamiento de tus datos personales conforme a la Ley 1581 de 2012.',
        icon: '📋',
        type: 'alert'
      });
      return;
    }

    let normalizedLinkedin: string | undefined;
    if (linkedinRaw) {
      if (/^https?:\/\//i.test(linkedinRaw)) {
        normalizedLinkedin = linkedinRaw;
      } else {
        const cleanSlug = linkedinRaw.replace(/^@/, '').replace(/^in\//, '').replace(/^linkedin\.com\/in\//, '').trim();
        normalizedLinkedin = `https://www.linkedin.com/in/${cleanSlug}`;
      }
    }

    btnSubmitAuthWl.textContent = 'Registrando...';
    btnSubmitAuthWl.disabled = true;
    try {
      await DB.saveWaitlistEntry({
        name,
        linkedin: normalizedLinkedin,
        whatsapp: phone,
        email,
        source: 'app_view_auth'
      });
      const formEl = document.getElementById('auth-waitlist-form');
      const successEl = document.getElementById('auth-waitlist-success');
      if (formEl) formEl.style.display = 'none';
      if (successEl) successEl.style.display = 'block';
    } catch (err: any) {
      await RondaDialog.alert({
        title: 'Error al Guardar',
        message: 'No pudimos registrar tus datos: ' + err.message,
        icon: '⚠️',
        type: 'danger'
      });
      btnSubmitAuthWl.textContent = '✨ Recibir Invitaciones';
      btnSubmitAuthWl.disabled = false;
    }
  });
}
