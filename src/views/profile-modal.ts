// src/views/profile-modal.ts — Controlador del modal de completar perfil
//
// Extraído de app.ts (líneas ~236–411): modal de perfil, verificación LinkedIn
// en modal, guardado de perfil, y KYC biométrico.

import { Auth } from '../auth.js';
import { DB, User, LEGAL_CONSENT_VERSION } from '../db.js';
import { Verification } from '../verification.js';
import { Router } from '../router.js';
import { RondaConfig } from '../firebase-config.js';

export interface ProfileModalCallbacks {
  onSaved: (user: any) => void;
  onSkipped: () => void;
}

export class ProfileModal {
  private modal = document.getElementById('modal-profile');

  constructor(private cb: ProfileModalCallbacks) {}

  init() {
    this.setupCloseButtons();
    this.setupNeedsProfileListener();
    this.setupLinkedInVerification();
    this.setupSaveProfile();
    this.setupKYC();
  }

  // ── Cerrar / Omitir modal ──────────────────────────────────

  private setupCloseButtons() {
    document.getElementById('btn-close-modal-profile')?.addEventListener('click', () => {
      if (this.modal) this.modal.classList.remove('active');
    });

    document.getElementById('btn-skip-profile')?.addEventListener('click', () => {
      if (this.modal) this.modal.classList.remove('active');
      this.cb.onSkipped();
    });
  }

  // ── Escuchar auth:needsProfile ─────────────────────────────

  private setupNeedsProfileListener() {
    addEventListener('auth:needsProfile', (e: any) => {
      // Si el usuario está accediendo a un panel autónomo directo, no mostrar el modal
      if (Router.matchesAutonomousRoute()) {
        return;
      }
      // No mostrar el modal automáticamente si view-auth está activo
      // (sesión de Firebase previa con perfil incompleto — el usuario debe pasar por login primero).
      if (Router.current === 'view-auth') {
        return;
      }
      if (this.modal) this.modal.classList.add('active');
      const user = e.detail;
      if (user) {
        const nameInput = document.getElementById('profile-name') as HTMLInputElement;
        const ageInput = document.getElementById('profile-age') as HTMLInputElement;
        const genderInput = document.getElementById('profile-gender') as HTMLSelectElement;
        const orientationInput = document.getElementById('profile-orientation') as HTMLSelectElement;
        const linkedinInput = document.getElementById('profile-linkedin') as HTMLInputElement;

        if (nameInput) nameInput.value = user.name || '';
        if (ageInput) ageInput.value = user.age || '';
        if (genderInput) genderInput.value = user.gender || '';
        if (orientationInput) orientationInput.value = user.orientation || '';
        if (linkedinInput) linkedinInput.value = user.linkedinUrl || '';

        const saveBtn = document.getElementById('btn-save-profile') as HTMLButtonElement | null;
        if (saveBtn) saveBtn.disabled = false;
      }
    });
  }

  // ── Verificación LinkedIn en modal ─────────────────────────

  private setupLinkedInVerification() {
    const btnVerifyProfileLinkedin = document.getElementById('btn-verify-profile-linkedin') as HTMLButtonElement | null;
    const linkedinStatus = document.getElementById('linkedin-verify-status');

    btnVerifyProfileLinkedin?.addEventListener('click', async () => {
      const linkedinInput = document.getElementById('profile-linkedin') as HTMLInputElement;
      const url = (linkedinInput?.value || '').trim();
      if (!url) {
        if (linkedinStatus) {
          linkedinStatus.textContent = '⚠️ Ingresa tu URL de LinkedIn para validar tu perfil.';
          linkedinStatus.style.color = 'var(--vino)';
        }
        return;
      }

      if (linkedinStatus) {
        linkedinStatus.textContent = '⏳ Verificando perfil profesional con LinkedIn...';
        linkedinStatus.style.color = 'var(--luz)';
      }
      btnVerifyProfileLinkedin.disabled = true;

      const user = Auth.currentUser;
      const result = await Verification.verifyLinkedInProfile(url, { name: user?.name, email: user?.email });
      btnVerifyProfileLinkedin.disabled = false;

      if (result.success && result.data) {
        linkedinInput.value = result.data.url;
        if (linkedinStatus) {
          linkedinStatus.textContent = `✓ ${result.data.badge} · ${result.data.headline}`;
          linkedinStatus.style.color = 'var(--botella)';
        }
        const saveBtn = document.getElementById('btn-save-profile') as HTMLButtonElement | null;
        if (saveBtn) saveBtn.disabled = false;
        if (user) {
          user.linkedinUrl = result.data.url;
          user.linkedinVerified = true;
          user.linkedinSlug = result.data.slug;
          user.linkedinHeadline = result.data.headline;
        }
      } else {
        if (linkedinStatus) {
          linkedinStatus.textContent = `✕ ${result.error || 'No se pudo verificar el perfil.'}`;
          linkedinStatus.style.color = 'var(--vino)';
        }
      }
    });
  }

  // ── Guardar perfil ─────────────────────────────────────────

  private setupSaveProfile() {
    const btnSaveProfile = document.getElementById('btn-save-profile') as HTMLButtonElement;
    if (!btnSaveProfile) return;

    btnSaveProfile.addEventListener('click', async () => {
      const nameInput = document.getElementById('profile-name') as HTMLInputElement;
      const ageInput = document.getElementById('profile-age') as HTMLInputElement;
      const genderInput = document.getElementById('profile-gender') as HTMLSelectElement;
      const orientationInput = document.getElementById('profile-orientation') as HTMLSelectElement;
      const linkedinInput = document.getElementById('profile-linkedin') as HTMLInputElement;

      const name = nameInput ? nameInput.value.trim() : 'Usuario RONDA';
      const age = ageInput ? (parseInt(ageInput.value, 10) || 25) : 25;
      const gender = genderInput ? genderInput.value || 'X' : 'X';
      const orientation = orientationInput ? orientationInput.value || 'A' : 'A';
      const linkedinUrl = linkedinInput ? linkedinInput.value.trim() : '';

      btnSaveProfile.textContent = "Guardando...";

      try {
        const user = Auth.currentUser || { uid: 'guest', role: 'client' };
        const patch: Partial<User> = {
          name: name || 'Usuario RONDA',
          age,
          gender,
          orientation
        };

        if (linkedinUrl) {
          const val = Verification.validateLinkedInUrl(linkedinUrl);
          patch.linkedinUrl = val.valid ? val.normalizedUrl : linkedinUrl;
          if (val.valid) {
            patch.linkedinVerified = true;
            patch.linkedinSlug = val.slug;
            if (user.linkedinHeadline) patch.linkedinHeadline = user.linkedinHeadline;
          }
        }

        // Las reglas de seguridad prohíben al cliente auto-asignarse isVerified o kycStatus='approved'.
        if (Verification.isPendingManualReview && (user as User).kycReviewId) {
          patch.isPendingManualReview = true;
          patch.kycStatus = 'pending_manual';
        }

        if (Verification.biometricConsentAcceptedAt) {
          patch.legalConsents = {
            ...(user as User).legalConsents,
            biometricAcceptedAt: Verification.biometricConsentAcceptedAt,
            biometricVersion: LEGAL_CONSENT_VERSION
          };
        }

        Object.assign(user, patch);

        if (Auth.currentUser) {
          await DB.updateUserProfile(user.uid, patch);
          Object.assign(Auth.currentUser, patch);
        }
        if (this.modal) this.modal.classList.remove('active');

        this.cb.onSaved(user);
      } catch (err: any) {
        console.error("Error al guardar perfil:", err);
        if (this.modal) this.modal.classList.remove('active');
      } finally {
        btnSaveProfile.textContent = "Guardar Perfil";
      }
    });
  }

  // ── KYC Biométrico ─────────────────────────────────────────

  private setupKYC() {
    const btnStartKyc = document.getElementById('btn-start-kyc') as HTMLButtonElement | null;
    const btnSaveProfile = document.getElementById('btn-save-profile') as HTMLButtonElement | null;
    const kycStatus = document.getElementById('kyc-status');
    if (!btnStartKyc) return;

    if (!RondaConfig.kycEnabledForRealUsers) {
      if (kycStatus) {
        kycStatus.textContent = 'La verificación de identidad aún no está habilitada. Te avisaremos cuando esté aprobada.';
        kycStatus.style.color = 'var(--humo)';
      }
      btnStartKyc.disabled = true;
      btnStartKyc.textContent = 'Verificación próximamente';
    }

    // Sincronizar estado previo si ya está verificado o en revisión manual
    const user = Auth.currentUser;
    if (user?.isVerified) {
      Verification.isVerified = true;
      Verification.isPendingManualReview = false;
      Verification.failedAttempts = 0;
      try {
        sessionStorage.removeItem('ronda_kyc_pending_manual');
        sessionStorage.removeItem('ronda_kyc_failed_attempts');
      } catch {}
    } else if (user?.kycStatus === 'rejected') {
      Verification.isVerified = false;
      Verification.isPendingManualReview = false;
      Verification.failedAttempts = 0;
      try {
        sessionStorage.removeItem('ronda_kyc_pending_manual');
        sessionStorage.removeItem('ronda_kyc_failed_attempts');
      } catch {}
    }
    if (user?.isVerified || Verification.isVerified) {
      if (kycStatus) {
        kycStatus.textContent = "✓ Identidad verificada.";
        kycStatus.style.color = "var(--botella)";
      }
      btnStartKyc.disabled = true;
      btnStartKyc.textContent = "Identidad Verificada ✓";
      if (btnSaveProfile) btnSaveProfile.disabled = false;
    } else if (user?.isPendingManualReview || user?.kycStatus === 'pending_manual' || Verification.isPendingManualReview) {
      Verification.isPendingManualReview = true;
      if (kycStatus) {
        kycStatus.textContent = "⏳ Tu identidad está en aprobación manual por el equipo de Ronda (máx. 24h). Puedes guardar tu perfil y continuar.";
        kycStatus.style.color = "var(--luz)";
      }
      btnStartKyc.disabled = true;
      btnStartKyc.textContent = "En revisión manual por el equipo Ronda ⏳";
      if (btnSaveProfile) btnSaveProfile.disabled = false;
    } else if (Verification.failedAttempts === 1) {
      btnStartKyc.textContent = "Reintentar Verificación KYC (Intento 2 de 2)";
    }

    btnStartKyc.addEventListener('click', async () => {
      if (!RondaConfig.kycEnabledForRealUsers) {
        btnStartKyc.disabled = true;
        return;
      }
      if (!Verification.hasExplicitBiometricConsent()) {
        if (kycStatus) {
          kycStatus.textContent = 'Marca primero la autorización facultativa de datos sensibles biométricos (Ley 1581) para activar la cámara, o solicita validación presencial en puerta vía legal@ronda.uno.';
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
      btnStartKyc.textContent = "Verificando...";
      try {
        const isVerified = await Verification.startVerification('kyc-video', 'kyc-canvas');
        if (isVerified) {
          if (kycStatus) {
            kycStatus.textContent = "✓ Identidad verificada. Ya puedes guardar tu perfil.";
            kycStatus.style.color = "var(--botella)";
          }
          if (btnSaveProfile) btnSaveProfile.disabled = false;
          btnStartKyc.disabled = true;
          btnStartKyc.textContent = "Identidad Verificada ✓";
        } else if (Verification.isPendingManualReview) {
          if (kycStatus) {
            kycStatus.textContent = "⏳ Tras 2 intentos, tu verificación ha pasado a aprobación manual por el equipo de Ronda (máx. 24h). Ya puedes guardar tu perfil y continuar en la app.";
            kycStatus.style.color = "var(--luz)";
          }
          if (btnSaveProfile) btnSaveProfile.disabled = false;
          btnStartKyc.disabled = true;
          btnStartKyc.textContent = "En revisión manual por el equipo Ronda ⏳";
        }
      } catch (err) {
        console.error("KYC Error inesperado:", err);
        if (kycStatus) {
          kycStatus.textContent = "Ocurrió un error inesperado. Inténtalo de nuevo.";
          kycStatus.style.color = "var(--vino)";
        }
      } finally {
        if (!Verification.isVerified && !Verification.isPendingManualReview) {
          btnStartKyc.disabled = false;
          btnStartKyc.textContent = Verification.failedAttempts > 0
            ? `Reintentar Verificación KYC (Intento ${Math.min(2, Verification.failedAttempts + 1)} de 2)`
            : "Iniciar Verificación KYC";
        }
      }
    });
  }
}
