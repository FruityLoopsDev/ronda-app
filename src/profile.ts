import QRCode from 'qrcode';
import { DB, User } from './db.js';
import { Auth } from './auth.js';
import { ClientApp } from './client.js';
import notifications from './notifications.js';
import { RondaDialog } from './dialog.js';
import { Verification } from './verification.js';
import { PrivacyPolicy } from './privacy-policy.js';
import { escapeHtml, calculateAge, getZodiacSign, formatDateOnly } from './utils.js';
import { Satisfaction } from './satisfaction.js';
import { getCanonicalVerificationState } from './verification-config.js';
import { buildPassportQrPayload, evaluatePassportStatus } from './passport.js';
import { hasAcceptedAllCookies } from './cookie-consent.js';

export class ProfileService {
  private currentUser: User | null = null;
  private passportClockTimer: number | null = null;

  init() {
    this.setupEventListeners();
  }

  setCurrentUser(user: User) {
    this.currentUser = user;
    if (hasAcceptedAllCookies() && user.privacySettings === undefined) {
      void this.applyCookieConsentToPrivacy(user, false);
    }
    this.render();
  }

  private async applyCookieConsentToPrivacy(user: User, forceEnable: boolean): Promise<void> {
    if (!forceEnable && user.privacySettings !== undefined) return;
    if (user.privacySettings?.shareDrinkStats === true && user.privacySettings?.marketingConsent === true) {
      return;
    }

    const updated = {
      shareDrinkStats: true,
      marketingConsent: true
    };
    user.privacySettings = updated;
    if (Auth.currentUser && Auth.currentUser.uid === user.uid) {
      Auth.currentUser.privacySettings = updated;
    }

    const chkDrinkStats = document.getElementById('setting-share-drinks') as HTMLInputElement | null;
    const chkMarketing = document.getElementById('setting-marketing') as HTMLInputElement | null;
    if (chkDrinkStats) chkDrinkStats.checked = true;
    if (chkMarketing) chkMarketing.checked = true;

    try {
      await DB.updateUserProfile(user.uid, { privacySettings: updated });
    } catch (err) {
      console.warn('[Profile] No se pudo guardar consentimiento de privacidad desde cookies:', err);
    }
  }

  /**
   * Persiste únicamente los campos modificados del perfil en Firestore
   * mediante `DB.updateUserProfile` y sincroniza atómicamente `this.currentUser`
   * y `Auth.currentUser` en memoria para evitar que `app.ts` sobreescriba
   * los cambios al reabrir la vista.
   */
  private async persistProfilePatch(fields: Partial<User>): Promise<void> {
    if (!this.currentUser) return;

    await DB.updateUserProfile(this.currentUser.uid, fields);

    Object.assign(this.currentUser, fields);
    if (Auth.currentUser && Auth.currentUser.uid === this.currentUser.uid) {
      Object.assign(Auth.currentUser, fields);
    }

    window.dispatchEvent(new CustomEvent('profile:updated', { detail: this.currentUser }));
  }

  render() {
    if (!this.currentUser) return;
    const user = this.currentUser;

    // Header & Identity
    const avatarImg = document.getElementById('profile-avatar-img') as HTMLImageElement;
    const avatarPlaceholder = document.getElementById('profile-avatar-placeholder');
    const profileName = document.getElementById('profile-display-name');
    const profileHandle = document.getElementById('profile-display-handle');
    const profileBio = document.getElementById('profile-display-bio');
    const profileMeta = document.getElementById('profile-display-meta');
    const kycBadge = document.getElementById('profile-kyc-badge');
    const linkedinBadge = document.getElementById('profile-linkedin-badge');

    // Stats
    const statRounds = document.getElementById('stat-rounds');
    const statVenues = document.getElementById('stat-venues');
    const statMatches = document.getElementById('stat-matches');

    const history = Array.isArray(user.reservationsHistory) ? user.reservationsHistory : [];
    const venueSet = new Set(
      history.map((h) => h?.venueName).filter((v): v is string => Boolean(v && v.trim()))
    );
    if (venueSet.size === 0 && user.postEventState?.venueName) {
      venueSet.add(user.postEventState.venueName);
    }

    const rounds = Math.max(user.stats?.roundsPlayed || 0, history.length);
    const venues = Math.max(user.stats?.venuesVisited || 0, venueSet.size);
    const matches = Math.max(
      user.stats?.matchesCount || 0,
      Array.isArray(user.matches) ? user.matches.length : 0,
      Array.isArray(user.postEventState?.matches) ? user.postEventState.matches.length : 0
    );

    if (statRounds) statRounds.textContent = rounds.toString();
    if (statVenues) statVenues.textContent = venues.toString();
    if (statMatches) statMatches.textContent = matches.toString();

    // Username / Handle
    const username = user.username || (user.email ? user.email.split('@')[0].toLowerCase() : '');
    if (profileHandle) profileHandle.textContent = username ? `@${username}` : '';

    // Name & Age
    const ageStr = user.age ? ` (${user.age})` : '';
    if (profileName) profileName.textContent = user.name ? `${user.name}${ageStr}` : 'Mi Perfil';

    // Escudo Verde de Verificación Unificado (solo identidad aprobada por el operador)
    const verifState = getCanonicalVerificationState(user);
    const verifiedShield = document.getElementById('profile-verified-shield');
    if (verifiedShield) {
      if (verifState.state === 'approved') {
        verifiedShield.style.display = 'inline-flex';
        const tooltip = verifState.methodLabel
          ? `Identidad Verificada por el operador (${verifState.methodLabel})`
          : 'Identidad Verificada y Aprobada';
        verifiedShield.setAttribute('title', tooltip);
      } else {
        verifiedShield.style.display = 'none';
      }
    }

    if (kycBadge) {
      kycBadge.style.display = 'none';
    }

    // Sincronizar tarjeta de Estado de Verificación en Perfil y en Ajustes
    const profileVerifChip = document.getElementById('profile-verification-chip');
    const profileVerifDesc = document.getElementById('profile-verification-desc');
    const profileVerifTrace = document.getElementById('profile-verification-trace');
    const btnProfileVerif = document.getElementById('btn-profile-open-verification') as HTMLButtonElement | null;

    if (profileVerifChip) {
      profileVerifChip.textContent = verifState.label;
      profileVerifChip.className = `chip ${verifState.chipClass}`;
    }
    if (profileVerifDesc) {
      profileVerifDesc.textContent = verifState.description;
    }
    if (profileVerifTrace) {
      const traceParts: string[] = [];
      if (verifState.methodLabel) traceParts.push(`Método: ${verifState.methodLabel}`);
      if (verifState.reviewedAt) {
        const dt = new Date(verifState.reviewedAt);
        if (!isNaN(dt.getTime())) traceParts.push(`Fecha: ${formatDateOnly(dt)}`);
      }
      if (traceParts.length > 0) {
        profileVerifTrace.style.display = 'block';
        profileVerifTrace.textContent = traceParts.join(' · ');
      } else {
        profileVerifTrace.style.display = 'none';
      }
    }
    if (btnProfileVerif) {
      if (verifState.state === 'approved') {
        btnProfileVerif.textContent = 'Ver detalle de verificación ✓';
        btnProfileVerif.className = 'btn';
      } else if (verifState.state === 'pending') {
        btnProfileVerif.textContent = 'Consultar solicitud en revisión ⏳';
        btnProfileVerif.className = 'btn';
      } else if (verifState.state === 'needs_info') {
        btnProfileVerif.textContent = 'Completar información solicitada ▶';
        btnProfileVerif.className = 'btn ambar';
      } else if (verifState.state === 'rejected') {
        btnProfileVerif.textContent = 'Enviar nueva solicitud ▶';
        btnProfileVerif.className = 'btn ambar';
      } else {
        btnProfileVerif.textContent = 'Iniciar verificación de identidad ▶';
        btnProfileVerif.className = 'btn ambar';
      }
    }

    const kycSettingsContainer = document.getElementById('kyc-settings-container');
    const kycSettingsStatus = document.getElementById('kyc-settings-status');
    if (kycSettingsStatus) {
      kycSettingsStatus.textContent = verifState.state === 'not_started' ? 'Verificar ahora →' : verifState.label;
      kycSettingsStatus.className = `chip ${verifState.state === 'not_started' ? 'ambar' : verifState.chipClass}`;
      kycSettingsStatus.style.fontSize = '9.5px';
      kycSettingsStatus.style.padding = '3px 8px';
      if (kycSettingsContainer) kycSettingsContainer.style.cursor = 'pointer';
    }

    if (linkedinBadge) {
      linkedinBadge.style.display = 'none';
    }

    const rowLinkedin = document.getElementById('profile-row-linkedin');
    const linkLinkedin = document.getElementById('profile-linkedin-link') as HTMLAnchorElement | null;
    if (rowLinkedin && linkLinkedin) {
      rowLinkedin.style.display = 'flex';
      if (user.linkedinUrl) {
        const val = Verification.validateLinkedInUrl(user.linkedinUrl);
        linkLinkedin.href = val.valid ? val.normalizedUrl : user.linkedinUrl;
        linkLinkedin.textContent = val.valid ? `in/${val.slug} ↗` : 'Ver Perfil ↗';
        linkLinkedin.style.pointerEvents = 'auto';
        linkLinkedin.style.color = 'var(--luz)';
      } else {
        linkLinkedin.href = '#';
        linkLinkedin.textContent = 'No vinculado';
        linkLinkedin.style.pointerEvents = 'none';
        linkLinkedin.style.color = 'var(--humo)';
      }
    }

    // Bio
    const bioText = user.bio || '';
    if (profileBio) {
      profileBio.textContent = bioText;
      profileBio.style.display = bioText ? 'block' : 'none';
    }

    // Meta details
    const cocktail = user.favoriteCocktail || '';
    const zone = (user.preferredZones && user.preferredZones.length > 0) ? user.preferredZones.join(', ') : '';
    const zodiac = user.zodiacSign || '';
    if (profileMeta) {
      const parts: string[] = [];
      if (cocktail) parts.push(`🍸 <b>${escapeHtml(cocktail)}</b>`);
      if (zone) parts.push(`📍 <b>${escapeHtml(zone)}</b>`);
      if (zodiac) parts.push(`<b>${escapeHtml(zodiac)}</b>`);
      if (parts.length > 0) {
        profileMeta.innerHTML = parts.join(' · ');
        profileMeta.style.display = 'block';
      } else {
        profileMeta.innerHTML = '';
        profileMeta.style.display = 'none';
      }
    }

    // Avatar image
    if (user.photoURL) {
      if (avatarImg) {
        avatarImg.src = user.photoURL;
        avatarImg.style.display = 'block';
      }
      if (avatarPlaceholder) avatarPlaceholder.style.display = 'none';
    } else {
      if (avatarImg) avatarImg.style.display = 'none';
      if (avatarPlaceholder) {
        avatarPlaceholder.style.display = 'flex';
        const initials = user.name ? user.name.substring(0, 2).toUpperCase() : 'R';
        avatarPlaceholder.textContent = initials;
      }
    }

    // Highlights bubbles
    const hlCocktail = document.getElementById('hl-cocktail-val');
    const hlZone = document.getElementById('hl-zone-val');
    if (hlCocktail) hlCocktail.textContent = cocktail || '-';
    if (hlZone) hlZone.textContent = zone || '-';

    // Populate Tab 1: Secciones estructuradas del Perfil
    const aboutEmail = document.getElementById('about-email');
    const aboutBirthDate = document.getElementById('about-birthdate');
    const aboutGender = document.getElementById('about-gender');
    const aboutOrientation = document.getElementById('about-orientation');
    const aboutZodiac = document.getElementById('about-zodiac');
    const aboutZones = document.getElementById('about-zones');
    const aboutCocktail = document.getElementById('about-cocktail');
    const aboutProfession = document.getElementById('about-profession');
    const resSummary = document.getElementById('profile-reservations-summary');
    const histSummary = document.getElementById('profile-events-history-summary');

    if (aboutEmail) aboutEmail.textContent = Auth.currentUser?.email || user.email || 'No especificado';
    if (aboutBirthDate) {
      if (user.birthDate && user.age) {
        aboutBirthDate.textContent = `${user.birthDate} (${user.age} años)`;
      } else if (user.age) {
        aboutBirthDate.textContent = `${user.age} años`;
      } else {
        aboutBirthDate.textContent = 'No especificado';
      }
    }
    if (aboutGender) aboutGender.textContent = user.gender === 'M' ? 'Hombre' : (user.gender === 'F' ? 'Mujer' : (user.gender || 'No especificado'));
    if (aboutOrientation) aboutOrientation.textContent = user.orientation === 'F' ? 'Mujeres' : (user.orientation === 'M' ? 'Hombres' : (user.orientation || 'No especificado'));
    if (aboutZodiac) aboutZodiac.textContent = zodiac || 'No especificado';
    if (aboutZones) aboutZones.textContent = zone || 'No especificado';
    if (aboutCocktail) aboutCocktail.textContent = cocktail || 'No especificado';
    if (aboutProfession) aboutProfession.textContent = user.profession || user.linkedinHeadline || 'No especificado';

    if (resSummary) {
      if (user.activeReservation) {
        const r = user.activeReservation;
        resSummary.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <div>
              <b style="color:var(--papel); display:block;">${escapeHtml(r.venueName)}</b>
              <span style="font-size:11px; color:var(--luz); font-family:var(--font-mono);">${escapeHtml(r.dayDate)} · Mesa ${escapeHtml(r.tableNumber)}</span>
            </div>
            <button type="button" id="btn-profile-inline-manage-res" class="btn ambar" style="font-size:10.5px; padding:6px 11px; width:auto;">Gestionar</button>
          </div>
        `;
        document.getElementById('btn-profile-inline-manage-res')?.addEventListener('click', () => {
          ClientApp.openManageReservationsModal();
        });
      } else if (user.activeWaitlist) {
        resSummary.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <div>
              <b style="color:var(--papel); display:block;">${escapeHtml(user.activeWaitlist.venueName)}</b>
              <span style="font-size:11px; color:var(--luz); font-family:var(--font-mono);">Lista de espera · Turno #${user.activeWaitlist.position}</span>
            </div>
            <button type="button" id="btn-profile-inline-manage-wl" class="btn" style="font-size:10.5px; padding:6px 11px; width:auto;">Ver</button>
          </div>
        `;
        document.getElementById('btn-profile-inline-manage-wl')?.addEventListener('click', () => {
          ClientApp.openManageReservationsModal();
        });
      } else {
        resSummary.textContent = 'Sin reservas activas en este momento.';
      }
    }

    if (histSummary) {
      const history = user.reservationsHistory || [];
      if (history.length === 0) {
        histSummary.textContent = 'Aún no registras asistencias pasadas. Tu historial se actualizará tras cada noche RONDA.';
      } else {
        histSummary.innerHTML = history
          .slice(0, 5)
          .map(
            (h) => `
            <div style="display:flex; justify-content:space-between; align-items:center; padding:6px 0; border-bottom:1px dashed var(--linea);">
              <div>
                <b style="color:var(--papel); font-size:12px;">${escapeHtml(h.venueName)}</b>
                <span style="display:block; font-size:10.5px; color:var(--humo);">${escapeHtml(h.dayDate)}</span>
              </div>
              <span class="chip verde" style="font-size:9px; padding:2px 7px;">Asistida</span>
            </div>`
          )
          .join('');
      }
    }

    // Populate Tab 3: Ajustes & Seguridad
    const inputSafeword = document.getElementById('setting-safeword') as HTMLInputElement;
    const inputEmergency = document.getElementById('setting-emergency') as HTMLInputElement;
    const chkDrinkStats = document.getElementById('setting-share-drinks') as HTMLInputElement;
    const chkMarketing = document.getElementById('setting-marketing') as HTMLInputElement;

    if (inputSafeword) inputSafeword.value = user.safeword || '';
    if (inputEmergency) inputEmergency.value = user.emergencyContact || '';
    if (chkDrinkStats) chkDrinkStats.checked = user.privacySettings?.shareDrinkStats === true;
    if (chkMarketing) chkMarketing.checked = user.privacySettings?.marketingConsent === true;

    this.renderPassportTab(user);
  }

  setupEventListeners() {
    window.addEventListener('ronda:analytics-enabled', () => {
      const user = this.currentUser || Auth.currentUser;
      if (user) {
        void this.applyCookieConsentToPrivacy(user, true);
      }
    });

    // Tab Switching (Sobre Mí / Pases NFTs / Ajustes)
    document.querySelectorAll('.profile-tab-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const target = (e.currentTarget as HTMLElement).dataset.tab;
        if (!target) return;

        document.querySelectorAll('.profile-tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.profile-tab-content').forEach(c => c.classList.remove('active'));

        (e.currentTarget as HTMLElement).classList.add('active');
        const contentEl = document.getElementById(`tab-content-${target}`);
        if (contentEl) contentEl.classList.add('active');
      });
    });

    // Abrir Centro de Verificación desde Perfil o Ajustes
    const openVerificationModal = () => {
      this.closeSettingsModal();
      window.dispatchEvent(new CustomEvent('verification:open'));
    };
    document.getElementById('btn-profile-open-verification')?.addEventListener('click', openVerificationModal);
    document.getElementById('kyc-settings-container')?.addEventListener('click', openVerificationModal);

    // Recalcular edad automáticamente al cambiar fecha de nacimiento en Editar Perfil
    const editBirthInput = document.getElementById('edit-birthdate') as HTMLInputElement | null;
    const editAgeInput = document.getElementById('edit-age') as HTMLInputElement | null;
    editBirthInput?.addEventListener('change', () => {
      if (editBirthInput.value && editAgeInput) {
        const computed = calculateAge(editBirthInput.value);
        if (computed > 0) editAgeInput.value = String(computed);
      }
    });

    // Subir Foto de Perfil Directa
    const photoInput = document.getElementById('input-profile-photo') as HTMLInputElement;
    const avatarTrigger = document.getElementById('btn-change-avatar');

    avatarTrigger?.addEventListener('click', () => {
      photoInput?.click();
    });

    photoInput?.addEventListener('change', async (e) => {
      const files = (e.target as HTMLInputElement).files;
      if (!files || files.length === 0) return;
      const file = files[0];
      try {
        const compressedBase64 = await this.compressImage(file, 400, 400, 0.85);
        if (this.currentUser) {
          await this.persistProfilePatch({ photoURL: compressedBase64 });
          this.render();
          this.showToast('¡Foto de perfil actualizada!');
        }
      } catch (err: any) {
        console.error('Error al procesar foto:', err);
        await RondaDialog.alert({
          title: 'Error de Imagen',
          message: 'No se pudo procesar la imagen: ' + err.message,
          icon: '📸',
          type: 'danger'
        });
      }
    });

    // Abrir Gestor de Reservas desde el Perfil
    document.getElementById('btn-profile-qr')?.addEventListener('click', () => {
      ClientApp.openManageReservationsModal();
    });

    // Abrir Modal de Edición de Perfil
    document.getElementById('btn-edit-profile-open')?.addEventListener('click', () => {
      this.openEditModal();
    });

    document.getElementById('btn-edit-profile-close')?.addEventListener('click', () => {
      this.closeEditModal();
    });

    // Guardar cambios en Modal Editar Perfil
    document.getElementById('btn-save-edit-profile')?.addEventListener('click', async () => {
      await this.saveEditedProfile();
    });

    // Abrir Modal de Ajustes (Desde botón superior ⚙️ o pestaña)
    document.getElementById('btn-open-settings-top')?.addEventListener('click', () => {
      this.openSettingsModal();
    });

    document.getElementById('btn-open-settings-tab')?.addEventListener('click', () => {
      this.openSettingsModal();
    });

    document.getElementById('btn-settings-close')?.addEventListener('click', () => {
      this.closeSettingsModal();
    });

    // Guardar Opciones Avanzadas (Botón inferior o botón cabecera)
    document.getElementById('btn-save-advanced-settings')?.addEventListener('click', async () => {
      await this.saveAdvancedSettings();
    });

    document.getElementById('btn-save-settings-top')?.addEventListener('click', async () => {
      await this.saveAdvancedSettings();
    });

    // Abrir Modal de Satisfacción / Veredicto de la Noche
    document.getElementById('btn-settings-open-satisfaction')?.addEventListener('click', () => {
      this.closeSettingsModal();
      Satisfaction.open();
    });

    // ==================== T-11.2 & T-11.3: Darse de baja y suprimir datos ====================
    let selectedChurnReason = '';
    const modalDelete = document.getElementById('modal-delete-account');
    const churnSurveyForm = document.getElementById('churn-survey-form');
    const churnSelectedReason = document.getElementById('churn-selected-reason');
    const churnFeedback = document.getElementById('churn-feedback') as HTMLTextAreaElement | null;
    const btnDeleteConfirm = document.getElementById('btn-delete-confirm') as HTMLButtonElement | null;

    document.getElementById('btn-open-delete-account')?.addEventListener('click', () => {
      this.closeSettingsModal();
      if (modalDelete) {
        modalDelete.style.display = 'flex';
        modalDelete.classList.add('active');
        if (churnSurveyForm) churnSurveyForm.style.display = 'block';
      }
    });

    document.getElementById('btn-delete-cancel')?.addEventListener('click', () => {
      if (modalDelete) {
        modalDelete.style.display = 'none';
        modalDelete.classList.remove('active');
      }
    });

    modalDelete?.querySelectorAll('.churn-reason-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        modalDelete.querySelectorAll('.churn-reason-btn').forEach((b) => {
          (b as HTMLElement).style.borderColor = 'var(--linea)';
          (b as HTMLElement).style.background = 'rgba(243,237,226,0.06)';
        });
        const target = e.currentTarget as HTMLElement;
        target.style.borderColor = 'var(--luz)';
        target.style.background = 'rgba(240,168,48,0.12)';
        selectedChurnReason = target.getAttribute('data-reason') || '';
        if (churnSelectedReason) {
          churnSelectedReason.textContent = `Motivo seleccionado: ${target.textContent?.trim()}`;
        }
      });
    });

    btnDeleteConfirm?.addEventListener('click', async () => {
      if (!this.currentUser) return;
      btnDeleteConfirm.disabled = true;
      btnDeleteConfirm.textContent = 'Suprimiendo...';
      try {
        const deletionResult = await DB.deleteUserAccount(this.currentUser.uid, {
          reason: selectedChurnReason || 'not_specified',
          feedback: churnFeedback?.value?.trim() || ''
        });
        if (modalDelete) {
          modalDelete.style.display = 'none';
          modalDelete.classList.remove('active');
        }
        await RondaDialog.alert({
          title: 'Datos Personales Suprimidos',
          message: deletionResult.requiresRecentLogin
            ? 'Tu perfil y subcolecciones en Firestore y cachés locales fueron eliminados de inmediato. Por seguridad de Firebase Auth (sesión antigua), cerramos tu sesión; si deseas purgar también la credencial de correo de inmediato, inicia sesión nuevamente y repite la baja o escríbenos a legal@ronda.uno.'
            : 'Tu perfil, subcolecciones propias, credencial de autenticación y cachés locales han sido eliminados conforme a la Ley 1581 de 2012.',
          icon: '👋',
          type: 'alert'
        });
        await Auth.logout();
        window.location.reload();
      } catch (err: any) {
        console.error('Error al suprimir cuenta:', err);
        await RondaDialog.alert({
          title: 'Error al eliminar cuenta',
          message: err?.message || 'No se pudo completar la baja. Inténtalo de nuevo.',
          icon: '⚠️',
          type: 'danger'
        });
      } finally {
        btnDeleteConfirm.disabled = false;
        btnDeleteConfirm.textContent = 'Sí, suprimir mi cuenta';
      }
    });

    // Botón de Cerrar Sesión dentro de Mi Perfil / Ajustes
    document.getElementById('btn-profile-logout')?.addEventListener('click', async () => {
      const confirmed = await RondaDialog.confirm({
        title: 'Cerrar Sesión',
        message: '¿Estás seguro de que deseas cerrar sesión de tu cuenta en este dispositivo?',
        icon: '🔒',
        type: 'danger',
        confirmText: '✓ Cerrar Sesión',
        cancelText: '✕ Mantener Abierta'
      });
      if (confirmed) {
        try {
          this.closeSettingsModal();
          await Auth.logout();
          window.location.reload();
        } catch (err) {
          await RondaDialog.alert({
            title: 'No se pudo cerrar sesión',
            message: 'Hubo un problema al cerrar sesión. Verifica tu conexión a internet e intenta nuevamente.',
            icon: '⚠️',
            type: 'danger'
          });
        }
      }
    });

    // Badge Bubble Click Listeners (opening modals)
    document.getElementById('badge-cocktail')?.addEventListener('click', () => {
      this.openCocktailModal();
    });
    document.getElementById('badge-zone')?.addEventListener('click', () => {
      this.openZoneModal();
    });
    document.getElementById('badge-services')?.addEventListener('click', () => {
      this.openServicesModal();
    });
    document.getElementById('badge-qr')?.addEventListener('click', () => {
      this.openQRModal();
    });
    // Badge Modal Listeners
    document.getElementById('btn-close-cocktail')?.addEventListener('click', () => {
      document.getElementById('modal-select-cocktail')?.classList.remove('active');
    });
    document.getElementById('btn-close-zone')?.addEventListener('click', () => {
      document.getElementById('modal-select-zone')?.classList.remove('active');
    });
    document.getElementById('btn-close-qr')?.addEventListener('click', () => {
      this.closeQRModal();
    });

    document.getElementById('btn-save-badge-cocktail')?.addEventListener('click', async () => {
      const selected = document.querySelector('input[name="badge-cocktail-choice"]:checked') as HTMLInputElement;
      if (selected && this.currentUser) {
        try {
          await this.persistProfilePatch({ favoriteCocktail: selected.value });
          this.render();
          document.getElementById('modal-select-cocktail')?.classList.remove('active');
          this.showToast('Cóctel actualizado');
        } catch (err: any) {
          console.error('Error al actualizar cóctel:', err);
          await RondaDialog.alert({
            title: 'Error al Guardar',
            message: 'No se pudo actualizar tu cóctel favorito: ' + err.message,
            icon: '🍸',
            type: 'danger'
          });
        }
      }
    });

    document.getElementById('btn-save-badge-zone')?.addEventListener('click', async () => {
      if (this.currentUser) {
        const selectedZones: string[] = [];
        document.querySelectorAll('.badge-zone-checkbox:checked').forEach((chk: any) => {
          selectedZones.push(chk.value);
        });
        if (selectedZones.length > 0) {
          try {
            await this.persistProfilePatch({ preferredZones: selectedZones });
            this.render();
            document.getElementById('modal-select-zone')?.classList.remove('active');
            this.showToast('Zonas actualizadas');
          } catch (err: any) {
            console.error('Error al actualizar zonas:', err);
            await RondaDialog.alert({
              title: 'Error al Guardar',
              message: 'No se pudieron actualizar tus zonas preferidas: ' + err.message,
              icon: '📍',
              type: 'danger'
            });
          }
        }
      }
    });

    // Verificación de LinkedIn en modal de edición
    const btnVerifyEditLinkedin = document.getElementById('btn-verify-edit-linkedin');
    btnVerifyEditLinkedin?.addEventListener('click', async () => {
      const input = document.getElementById('edit-linkedin') as HTMLInputElement | null;
      const status = document.getElementById('edit-linkedin-status');
      if (!input || !status) return;

      const url = input.value.trim();
      if (!url) {
        status.textContent = '⚠️ Ingresa tu URL de LinkedIn antes de validar.';
        status.style.color = 'var(--vino)';
        return;
      }

      status.textContent = '⏳ Verificando credenciales de LinkedIn...';
      status.style.color = 'var(--luz)';
      btnVerifyEditLinkedin.textContent = '...';

      const result = await Verification.verifyLinkedInProfile(url, { name: this.currentUser?.name });
      btnVerifyEditLinkedin.textContent = 'Validar';

      if (result.success && result.data) {
        input.value = result.data.url;
        status.textContent = `✓ ${result.data.badge} (${result.data.headline})`;
        status.style.color = 'var(--botella)';
        if (this.currentUser) {
          this.currentUser.linkedinUrl = result.data.url;
          this.currentUser.linkedinVerified = true;
          this.currentUser.linkedinSlug = result.data.slug;
          this.currentUser.linkedinHeadline = result.data.headline;
        }
      } else {
        status.textContent = `✕ ${result.error || 'No se pudo verificar el perfil.'}`;
        status.style.color = 'var(--vino)';
      }
    });
  }

  openEditModal() {
    if (!this.currentUser) return;
    const user = this.currentUser;

    const modal = document.getElementById('modal-edit-profile');
    if (!modal) return;

    const editEmail = document.getElementById('edit-email') as HTMLInputElement | null;
    if (editEmail) editEmail.value = Auth.currentUser?.email || user.email || '';
    (document.getElementById('edit-name') as HTMLInputElement).value = user.name || '';
    (document.getElementById('edit-username') as HTMLInputElement).value = user.username || (user.email ? user.email.split('@')[0] : '');
    const editBirth = document.getElementById('edit-birthdate') as HTMLInputElement | null;
    if (editBirth) editBirth.value = user.birthDate || '';
    (document.getElementById('edit-age') as HTMLInputElement).value = user.age ? user.age.toString() : '';
    (document.getElementById('edit-bio') as HTMLTextAreaElement).value = user.bio || '';
    (document.getElementById('edit-cocktail') as HTMLInputElement).value = user.favoriteCocktail || '';
    const editProfession = document.getElementById('edit-profession') as HTMLInputElement | null;
    if (editProfession) editProfession.value = user.profession || '';
    (document.getElementById('edit-gender') as HTMLSelectElement).value =
      user.gender === 'M' ? 'Hombre' : user.gender === 'F' ? 'Mujer' : (user.gender || 'Hombre');
    (document.getElementById('edit-orientation') as HTMLSelectElement).value =
      user.orientation === 'F' ? 'Mujeres' : user.orientation === 'M' ? 'Hombres' : (user.orientation || 'Mujeres');
    const editLinkedin = document.getElementById('edit-linkedin') as HTMLInputElement | null;
    const editLinkedinStatus = document.getElementById('edit-linkedin-status');
    if (editLinkedin) editLinkedin.value = user.linkedinUrl || '';
    if (editLinkedinStatus) {
      if (user.linkedinVerified || user.linkedinUrl) {
        editLinkedinStatus.textContent = `✓ Perfil Profesional Verificado ${user.linkedinHeadline ? '(' + user.linkedinHeadline + ')' : ''}`;
        editLinkedinStatus.style.color = 'var(--botella)';
      } else {
        editLinkedinStatus.textContent = '';
      }
    }

    // Sync Avatar Preview in Modal
    const editImg = document.getElementById('edit-avatar-img') as HTMLImageElement;
    const editPh = document.getElementById('edit-avatar-placeholder');
    if (user.photoURL) {
      if (editImg) {
        editImg.src = user.photoURL;
        editImg.style.display = 'block';
      }
      if (editPh) editPh.style.display = 'none';
    } else {
      if (editImg) editImg.style.display = 'none';
      if (editPh) {
        editPh.style.display = 'flex';
        editPh.textContent = user.name ? user.name.substring(0, 2).toUpperCase() : 'R';
      }
    }

    // Char counter
    const bioEl = document.getElementById('edit-bio') as HTMLTextAreaElement;
    const counter = document.getElementById('bio-char-count');
    if (counter && bioEl) {
      counter.textContent = `${bioEl.value.length}/150`;
      bioEl.oninput = () => {
        counter.textContent = `${bioEl.value.length}/150`;
      };
    }

    modal.classList.add('active');
  }

  closeEditModal() {
    const modal = document.getElementById('modal-edit-profile');
    if (modal) modal.classList.remove('active');
  }

  async saveEditedProfile() {
    if (!this.currentUser) return;

    const btn = document.getElementById('btn-save-edit-profile') as HTMLButtonElement;
    if (btn) {
      btn.style.opacity = '0.5';
      btn.disabled = true;
    }

    try {
      const name = (document.getElementById('edit-name') as HTMLInputElement).value.trim();
      const username = (document.getElementById('edit-username') as HTMLInputElement).value.trim().toLowerCase().replace(/[^a-z0-9_.]/g, '');
      const age = parseInt((document.getElementById('edit-age') as HTMLInputElement).value, 10);
      const bio = (document.getElementById('edit-bio') as HTMLTextAreaElement).value.trim();
      const favoriteCocktail = (document.getElementById('edit-cocktail') as HTMLInputElement).value.trim();

      // Validación estricta anti-contacto en el perfil
      const bioCheck = PrivacyPolicy.detectProhibitedContact(bio);
      const nameCheck = PrivacyPolicy.detectProhibitedContact(name);
      const cocktailCheck = PrivacyPolicy.detectProhibitedContact(favoriteCocktail);

      if (bioCheck.prohibited || nameCheck.prohibited || cocktailCheck.prohibited) {
        if (btn) {
          btn.style.opacity = '1';
          btn.disabled = false;
        }
        await RondaDialog.alert({
          title: 'Violación de Privacidad',
          message: '⚠️ Está estrictamente prohibido incluir números de teléfono, WhatsApp, redes sociales o datos de contacto directo en tu perfil de RONDA.',
          icon: '🛡️',
          type: 'danger'
        });
        return;
      }
      const gender = (document.getElementById('edit-gender') as HTMLSelectElement).value;
      const orientation = (document.getElementById('edit-orientation') as HTMLSelectElement).value;
      const birthDate = ((document.getElementById('edit-birthdate') as HTMLInputElement | null)?.value || '').trim();
      const profession = ((document.getElementById('edit-profession') as HTMLInputElement | null)?.value || '').trim();
      const linkedinInput = document.getElementById('edit-linkedin') as HTMLInputElement | null;
      const linkedinUrl = linkedinInput ? linkedinInput.value.trim() : '';

      const effectiveAge = birthDate ? calculateAge(birthDate) : (!isNaN(age) ? age : (this.currentUser.age || 0));
      if (effectiveAge > 0 && effectiveAge < 18) {
        if (btn) {
          btn.style.opacity = '1';
          btn.disabled = false;
        }
        await RondaDialog.alert({
          title: 'Edad Mínima',
          message: 'Debes ser mayor de 18 años para participar en RONDA.',
          icon: '🔞',
          type: 'danger'
        });
        return;
      }

      // Calcular diff estricto: guardar únicamente los campos que cambiaron
      const diffPatch: Partial<User> = {};
      if (name && name !== (this.currentUser.name || '')) diffPatch.name = name;
      if (username && username !== (this.currentUser.username || '')) diffPatch.username = username;
      if (birthDate && birthDate !== (this.currentUser.birthDate || '')) {
        diffPatch.birthDate = birthDate;
        diffPatch.zodiacSign = getZodiacSign(birthDate).emoji;
      }
      if (effectiveAge > 0 && effectiveAge !== (this.currentUser.age || 0)) diffPatch.age = effectiveAge;
      if (bio !== (this.currentUser.bio || '')) diffPatch.bio = bio;
      if (favoriteCocktail !== (this.currentUser.favoriteCocktail || '')) diffPatch.favoriteCocktail = favoriteCocktail;
      if (profession !== (this.currentUser.profession || '')) diffPatch.profession = profession;
      if (gender && gender !== (this.currentUser.gender || '')) diffPatch.gender = gender;
      if (orientation && orientation !== (this.currentUser.orientation || '')) diffPatch.orientation = orientation;

      if (linkedinUrl !== (this.currentUser.linkedinUrl || '')) {
        if (linkedinUrl) {
          const val = Verification.validateLinkedInUrl(linkedinUrl);
          if (!val.valid) {
            if (btn) {
              btn.style.opacity = '1';
              btn.disabled = false;
            }
            await RondaDialog.alert({
              title: 'URL de LinkedIn no válida',
              message: val.error || 'Ingresa un enlace válido de LinkedIn (https://linkedin.com/in/tu-perfil).',
              icon: '💼',
              type: 'alert'
            });
            return;
          }
          diffPatch.linkedinUrl = val.normalizedUrl;
          diffPatch.linkedinVerified = true;
          diffPatch.linkedinSlug = val.slug;
        } else {
          diffPatch.linkedinUrl = '';
          diffPatch.linkedinVerified = false;
        }
      }

      if (Object.keys(diffPatch).length > 0) {
        await this.persistProfilePatch(diffPatch);
      }
      this.render();
      this.closeEditModal();
      this.showToast(Object.keys(diffPatch).length > 0 ? 'Cambios guardados correctamente' : 'Sin cambios pendientes');
    } catch (err: any) {
      console.error('Error al guardar perfil:', err);
      await RondaDialog.alert({
        title: 'Error al Guardar Perfil',
        message: 'No se pudieron guardar tus cambios: ' + err.message,
        icon: '⚠️',
        type: 'danger'
      });
    } finally {
      if (btn) {
        btn.textContent = '✓';
        btn.style.opacity = '1';
        btn.disabled = false;
      }
    }
  }

  openSettingsModal() {
    if (!this.currentUser) return;
    const user = this.currentUser;

    const modal = document.getElementById('modal-settings');
    if (!modal) return;

    const inputSafeword = document.getElementById('setting-safeword') as HTMLInputElement;
    const chkDrinkStats = document.getElementById('setting-share-drinks') as HTMLInputElement;
    const chkMarketing = document.getElementById('setting-marketing') as HTMLInputElement;

    if (inputSafeword) inputSafeword.value = user.safeword || '';
    if (chkDrinkStats) chkDrinkStats.checked = user.privacySettings?.shareDrinkStats === true;
    if (chkMarketing) chkMarketing.checked = user.privacySettings?.marketingConsent === true;

    // Sincronizar zonas
    const zones = user.preferredZones || [];
    document.querySelectorAll('.zone-checkbox').forEach((chk: any) => {
      chk.checked = zones.includes(chk.value);
    });

    modal.classList.add('active');
  }

  closeSettingsModal() {
    const modal = document.getElementById('modal-settings');
    if (modal) modal.classList.remove('active');
  }

  async saveAdvancedSettings() {
    if (!this.currentUser) return;

    const btn = document.getElementById('btn-save-advanced-settings') as HTMLButtonElement;
    const btnTop = document.getElementById('btn-save-settings-top') as HTMLButtonElement;
    if (btn) { btn.textContent = 'Guardando...'; btn.disabled = true; }
    if (btnTop) { btnTop.style.opacity = '0.5'; btnTop.disabled = true; }

    try {
      const safeword = (document.getElementById('setting-safeword') as HTMLInputElement)?.value.trim();
      const shareDrinkStats = (document.getElementById('setting-share-drinks') as HTMLInputElement)?.checked;
      const marketingConsent = (document.getElementById('setting-marketing') as HTMLInputElement)?.checked;

      // Zonas seleccionadas
      const selectedZones: string[] = [];
      document.querySelectorAll('.zone-checkbox:checked').forEach((chk: any) => {
        selectedZones.push(chk.value);
      });

      const patch: Partial<User> = {
        safeword: safeword || '',
        privacySettings: {
          shareDrinkStats,
          marketingConsent
        }
      };

      if (selectedZones.length > 0) {
        patch.preferredZones = selectedZones;
      }

      await this.persistProfilePatch(patch);
      this.render();
      this.closeSettingsModal();
      this.showToast('Ajustes y privacidad guardados');
    } catch (err: any) {
      console.error('Error guardando ajustes:', err);
      await RondaDialog.alert({
        title: 'Error al Guardar',
        message: 'No se pudieron guardar los ajustes: ' + err.message,
        icon: '⚠️',
        type: 'danger'
      });
    } finally {
      if (btn) { btn.textContent = '✓ Guardar Opciones Avanzadas'; btn.disabled = false; }
      if (btnTop) { btnTop.textContent = '✓'; btnTop.style.opacity = '1'; btnTop.disabled = false; }
    }
  }

  openServicesModal() {
    const modal = document.getElementById('modal-ronda-services');
    if (!modal) return;
    modal.classList.add('active');

    document.getElementById('btn-services-close')?.addEventListener('click', () => {
      this.closeServicesModal();
    });

    modal.querySelectorAll('.btn-book-service').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        const serviceName = (e.currentTarget as HTMLElement).getAttribute('data-service') || 'Servicio RONDA';
        this.closeServicesModal();
        if (this.currentUser) {
          const updatedRequests = [
            ...(this.currentUser.serviceRequests || []),
            {
              serviceName,
              requestedAt: new Date().toISOString(),
              status: 'pending' as const
            }
          ];
          await this.persistProfilePatch({ serviceRequests: updatedRequests });
        }
        await RondaDialog.alert({
          title: 'Solicitud Recibida',
          message: `Hemos notificado a nuestro equipo de Concierge para agendar tu ${serviceName}. Te contactaremos por el canal seguro de la app con la fecha y hora disponible.`,
          icon: '✨'
        });
      });
    });
  }

  closeServicesModal() {
    const modal = document.getElementById('modal-ronda-services');
    if (modal) modal.classList.remove('active');
  }

  // BADGE SPECIFIC MODALS
  openCocktailModal() {
    if (!this.currentUser) return;
    const modal = document.getElementById('modal-select-cocktail');
    if (!modal) return;
    
    const current = this.currentUser.favoriteCocktail || '';
    const radio = current ? modal.querySelector(`input[value="${current}"]`) as HTMLInputElement : null;
    if (radio) {
      radio.checked = true;
    }
    modal.classList.add('active');
  }

  openZoneModal() {
    if (!this.currentUser) return;
    const modal = document.getElementById('modal-select-zone');
    if (!modal) return;
    
    const zones = this.currentUser.preferredZones || [];
    document.querySelectorAll('.badge-zone-checkbox').forEach((chk: any) => {
      chk.checked = zones.includes(chk.value);
    });
    modal.classList.add('active');
  }

  private stopPassportClock() {
    if (this.passportClockTimer !== null) {
      window.clearInterval(this.passportClockTimer);
      this.passportClockTimer = null;
    }
  }

  closeQRModal() {
    this.stopPassportClock();
    document.getElementById('modal-full-qr')?.classList.remove('active');
  }

  private renderPassportTab(user: User) {
    const tab = document.getElementById('tab-content-passport');
    if (!tab) return;

    const evalRes = evaluatePassportStatus(user);
    const isActive = evalRes.status === 'active';
    const statusChip = isActive
      ? `<span class="chip verde" style="font-size: 9.5px; padding: 3px 8px;">✓ ${escapeHtml(evalRes.badgeText)}</span>`
      : `<span class="chip ambar" style="font-size: 9.5px; padding: 3px 8px;">${escapeHtml(evalRes.badgeText)}</span>`;

    const secondDate = user.postEventState?.secondDateBooking;
    const activeRes = user.activeReservation;
    const history = Array.isArray(user.reservationsHistory) ? user.reservationsHistory : [];

    tab.innerHTML = `
      <div style="display: flex; flex-direction: column; gap: 12px;">
        <div style="background: linear-gradient(150deg, rgba(34,21,44,0.95), rgba(18,11,24,0.98)); border: 1px solid ${isActive ? 'rgba(240,168,48,0.45)' : 'var(--linea)'}; border-radius: 16px; padding: 16px;">
          <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; margin-bottom: 10px;">
            <div>
              <div style="font-family: var(--font-mono); font-size: 10px; letter-spacing: 0.12em; color: var(--luz); text-transform: uppercase;">RONDA PASSPORT</div>
              <b style="font-family: var(--font-display); font-size: 18px; color: var(--papel); display: block; margin-top: 2px;">${escapeHtml(evalRes.benefitTitle)}</b>
            </div>
            ${statusChip}
          </div>
          <p style="font-size: 12px; color: var(--humo); line-height: 1.45; margin: 0 0 12px;">
            ${escapeHtml(evalRes.benefitDetail)}
          </p>
          <div style="display: flex; justify-content: space-between; align-items: center; padding: 10px 12px; background: rgba(243,237,226,0.04); border: 1px solid var(--linea); border-radius: 10px; margin-bottom: 12px;">
            <div>
              <span style="font-size: 10px; color: var(--humo); font-family: var(--font-mono); display: block;">CÓDIGO DE MIEMBRO</span>
              <b style="font-size: 13.5px; color: var(--luz); font-family: var(--font-mono); letter-spacing: 0.08em;">${escapeHtml(evalRes.code)}</b>
            </div>
            <div style="text-align: right;">
              <span style="font-size: 10px; color: var(--humo); font-family: var(--font-mono); display: block;">PROGRESO</span>
              <b style="font-size: 13px; color: var(--papel); font-family: var(--font-mono);">${evalRes.unlockProgress.percentage}%</b>
            </div>
          </div>
          ${!isActive ? `
            <div style="display: flex; flex-direction: column; gap: 6px; font-size: 11.5px; margin-bottom: 12px;">
              <div style="color: ${evalRes.unlockProgress.verified ? '#79D3AC' : 'var(--humo)'};">
                ${evalRes.unlockProgress.verified ? '✓' : '○'} 1. Verificación de identidad biométrica
              </div>
              <div style="color: ${evalRes.unlockProgress.firstEventOrTicket ? '#79D3AC' : 'var(--humo)'};">
                ${evalRes.unlockProgress.firstEventOrTicket ? '✓' : '○'} 2. Reserva o asistencia a tu 1ª Ronda
              </div>
            </div>
          ` : ''}
          <button type="button" id="btn-tab-open-passport-qr" class="btn ambar" style="width: 100%; font-size: 12.5px; font-weight: 700; padding: 11px; border-radius: 12px;">
            ${isActive ? '🎫 Mostrar QR al Mesero (-25%)' : '🔒 Ver Requisitos de Activación'}
          </button>
        </div>

        ${secondDate ? `
          <div style="background: rgba(46,107,84,0.14); border: 1px solid rgba(121,211,172,0.4); border-radius: 14px; padding: 13px 15px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
              <b style="font-size: 12.5px; color: #79D3AC;">🥂 Bono 2ª Cita (-25%)</b>
              <span style="font-family: var(--font-mono); font-size: 10.5px; color: var(--luz);">${escapeHtml(secondDate.discountCode)}</span>
            </div>
            <span style="font-size: 11.5px; color: var(--papel); display: block;">${escapeHtml(secondDate.venueName)} · ${escapeHtml(secondDate.date)} ${escapeHtml(secondDate.time)}</span>
          </div>
        ` : ''}

        ${activeRes ? `
          <div style="background: rgba(28, 19, 36, 0.72); border: 1px solid var(--linea); border-radius: 14px; padding: 13px 15px;">
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
              <div>
                <span style="font-size: 10px; font-family: var(--font-mono); color: var(--luz); text-transform: uppercase;">Pase Activo</span>
                <b style="font-size: 13px; color: var(--papel); display: block;">${escapeHtml(activeRes.venueName)}</b>
                <span style="font-size: 11px; color: var(--humo);">${escapeHtml(activeRes.dayDate)} · ${escapeHtml(activeRes.cocktailName)}</span>
              </div>
              <button type="button" id="btn-tab-open-ticket" class="btn" style="font-size: 11px; padding: 7px 11px; border-radius: 999px; width: auto; border-color: var(--linea);">Ver Ticket</button>
            </div>
          </div>
        ` : history.length === 0 ? `
          <div class="aviso" style="font-size: 11.5px; padding: 12px 14px; border-radius: 14px;">
            🎟️ Tu historial de pases y beneficios en bares aliados se irá acumulando aquí con cada RONDA.
          </div>
        ` : ''}
      </div>
    `;

    document.getElementById('btn-tab-open-passport-qr')?.addEventListener('click', () => {
      this.openQRModal();
    });
    document.getElementById('btn-tab-open-ticket')?.addEventListener('click', () => {
      ClientApp.openManageReservationsModal();
    });
  }

  async openQRModal() {
    const modal = document.getElementById('modal-full-qr');
    if (!modal) return;

    const evalRes = evaluatePassportStatus(this.currentUser);
    const pillEl = document.getElementById('passport-modal-status-pill');
    const benefitEl = document.getElementById('passport-modal-benefit');
    const qrGrid = document.getElementById('big-qr-grid');
    const lockedBox = document.getElementById('passport-modal-locked-box');
    const lockedTitle = document.getElementById('passport-locked-title');
    const lockedDesc = document.getElementById('passport-locked-desc');
    const ctaBtn = document.getElementById('btn-passport-modal-cta');
    const holderEl = document.getElementById('passport-modal-holder');
    const codeEl = document.getElementById('passport-modal-code');
    const clockEl = document.getElementById('passport-modal-clock');
    const instrEl = document.getElementById('passport-modal-instructions');

    if (pillEl) {
      pillEl.textContent = evalRes.badgeText;
      if (evalRes.status === 'active') {
        pillEl.style.background = 'rgba(46,107,84,0.22)';
        pillEl.style.borderColor = 'rgba(121,211,172,0.45)';
        pillEl.style.color = '#79D3AC';
      } else {
        pillEl.style.background = 'rgba(240,168,48,0.16)';
        pillEl.style.borderColor = 'rgba(240,168,48,0.45)';
        pillEl.style.color = '#f0a830';
      }
    }
    if (benefitEl) benefitEl.textContent = evalRes.benefitTitle;
    if (holderEl) holderEl.textContent = this.currentUser?.name || 'Miembro RONDA';
    if (codeEl) codeEl.textContent = evalRes.code;
    if (instrEl) instrEl.textContent = evalRes.benefitDetail;

    const updateClock = () => {
      if (!clockEl) return;
      clockEl.textContent = new Date().toLocaleTimeString('es-CO', {
        timeZone: 'America/Bogota',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      });
    };
    this.stopPassportClock();
    updateClock();
    this.passportClockTimer = window.setInterval(updateClock, 1000);

    if (evalRes.status === 'active' && this.currentUser) {
      if (lockedBox) lockedBox.style.display = 'none';
      if (qrGrid) {
        qrGrid.style.display = 'flex';
        qrGrid.innerHTML = '';
        try {
          const canvas = document.createElement('canvas');
          const payload = buildPassportQrPayload(this.currentUser);
          await QRCode.toCanvas(canvas, payload, {
            width: 212,
            margin: 1,
            errorCorrectionLevel: 'M',
            color: {
              dark: '#140c1c',
              light: '#ffffff'
            }
          });
          canvas.style.borderRadius = '8px';
          canvas.style.display = 'block';
          qrGrid.appendChild(canvas);
        } catch (err) {
          console.error('Error generando QR de RONDA Passport:', err);
          qrGrid.textContent = evalRes.code;
        }
      }
    } else {
      if (qrGrid) {
        qrGrid.innerHTML = '';
        qrGrid.style.display = 'none';
      }
      if (lockedBox) lockedBox.style.display = 'flex';
      if (evalRes.status === 'locked') {
        if (lockedTitle) lockedTitle.textContent = 'Verificación Requerida';
        if (lockedDesc) lockedDesc.textContent = 'Completa tu Face-ID para emitir tu Pasaporte Digital RONDA.';
        if (ctaBtn) {
          ctaBtn.textContent = '🛡️ Verificar Identidad';
          ctaBtn.onclick = () => {
            this.closeQRModal();
            window.dispatchEvent(new CustomEvent('open-verification'));
          };
        }
      } else {
        if (lockedTitle) lockedTitle.textContent = 'Aún sin 1ª Ronda';
        if (lockedDesc) lockedDesc.textContent = 'Reserva tu primera mesa RONDA para activar el -25% en bares aliados.';
        if (ctaBtn) {
          ctaBtn.textContent = '🍸 Explorar Eventos';
          ctaBtn.onclick = () => {
            this.closeQRModal();
            document.querySelector<HTMLElement>('.nav-btn[data-view="lobby"]')?.click();
          };
        }
      }
    }

    modal.classList.add('active');
  }

  private compressImage(file: File, maxWidth: number, maxHeight: number, quality: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (readerEvent) => {
        const image = new Image();
        image.onload = () => {
          const canvas = document.createElement('canvas');
          let width = image.width;
          let height = image.height;

          if (width > height) {
            if (width > maxWidth) {
              height = Math.round((height * maxWidth) / width);
              width = maxWidth;
            }
          } else {
            if (height > maxHeight) {
              width = Math.round((width * maxHeight) / height);
              height = maxHeight;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('No se pudo obtener contexto 2D del canvas'));
            return;
          }
          ctx.drawImage(image, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          resolve(dataUrl);
        };
        image.onerror = reject;
        image.src = readerEvent.target?.result as string;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  showToast(message: string) {
    notifications.showLegacyToast(message);
  }
}

export const Profile = new ProfileService();
