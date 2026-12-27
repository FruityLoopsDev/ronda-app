import { doc, setDoc, updateDoc } from 'firebase/firestore';
import { RondaServices } from './firebase-config.js';
import { Auth } from './auth.js';
import { LEGAL_CONSENT_VERSION } from './db.js';
import {
  getDescriptor,
  evaluateIdentity,
  prepareDownscaledFrame,
  evaluateLighting,
  createBlinkCalibrationState,
  updateRelativeBlinkState,
  PRIMARY_BIOMETRIC_THRESHOLD,
  RELATIVE_BLINK_DROP_RATIO,
  BASELINE_CALIBRATION_FRAMES
} from './face-verify.js';

// src/verification.ts: Orquestador de Seguridad, Geolocalización, Biometría en Tiempo Real (Liveness + 128-d)
// y Fallback de Revisión Manual KYC en Firestore (`kycReviews`).
//
// ARQUITECTURA REFACTORIZADA (7 FALLOS CRÍTICOS CORREGIDOS):
//  1. Center-Crop isotrópico (`prepareDownscaledFrame`): preserva estrictamente el aspect ratio
//     en el canvas de inferencia sin aplastar el video 16:9 a 320x320.
//  2. Pipeline Dual: `mode: 'selfie'` (`inputSize: 320` a 4 FPS) para el stream de cámara y
//     `mode: 'document'` (`inputSize: 608` + `SsdMobilenetv1` + ROI crop) para Cédulas de Ciudadanía.
//  3. Tesseract OCR desacoplado y no bloqueante: corre en paralelo con timeout suave (5s);
//     el factor primario de decisión es la distancia biométrica euclídea (<= 0.52).
//  4. `evaluateLighting` tolerante a iluminación cálida/nocturna (muestrea 70% central con compensación R/B).
//  5. Mutex de ejecución (`isRunningKyc` + `activeVerificationPromise`) que neutraliza cualquier
//     colisión de listeners duplicados en `#btn-start-kyc` sin destruir el stream a mitad de captura.
//  6. Gestión estricta de memoria WebGL (`withWebGLMemoryGuard` + `tf.tidy()`) y bucle desacoplado:
//     UI de guía a 60 FPS (`requestAnimationFrame`) e inferencia biométrica controlada a 4 FPS (250 ms).
//  7. Sincronización del espejo `scaleX(-1)` y máscara guía ovalada 3:4 entre `<video>` y `<canvas>`.

declare var Tesseract: any;

export interface KycReviewPayload {
  uid?: string;
  userId?: string;
  reason: string;
  method?: string;
  submittedInfo?: string;
  distance?: number;
  threshold?: number;
  ocrText?: string;
  ocrHits?: string[];
  livenessPassed?: boolean;
  baselineEar?: number | null;
  minEarObserved?: number;
  dropRatio?: number;
  selfieDataUrl?: string;
  documentDataUrl?: string;
  userName?: string;
  userEmail?: string;
  registeredBirthDate?: string;
  reasonsForManual?: string[];
  metrics?: { faceDistance?: number; livenessPassed: boolean };
  imageUrls?: { selfie: string; docFront: string; docBack?: string };
  evidenceRequired?: boolean;
  consentAcceptedAt?: string;
  consentVersion?: string;
  createdAt?: string;
  status?: 'pending' | 'approved' | 'rejected';
}

/** Intervalo de inferencia biométrica (4 FPS = 250 ms) para no saturar WebGL en móviles. */
const BIOMETRIC_INFERENCE_INTERVAL_MS = 250;

/** Tiempo máximo de la ventana de captura de Liveness + Selfie antes de usar el mejor frame frontal. */
const LIVENESS_MAX_DURATION_MS = 9500;

/** Timeout no bloqueante para el OCR complementario de Tesseract. */
const OCR_NON_BLOCKING_TIMEOUT_MS = 5500;

class VerificationService {
  location: { lat: number; lng: number } | null = null;
  isVerified: boolean = false;
  isPendingManualReview: boolean = false;
  failedAttempts: number = 0;
  biometricConsentAcceptedAt: string | null = null;
  stream: MediaStream | null = null;
  objectUrl: string | null = null;

  /** Mutex contra colisión de listeners duplicados en `#btn-start-kyc` (`app.ts` / `profile-modal.ts`). */
  private isRunningKyc: boolean = false;
  private activeVerificationPromise: Promise<boolean> | null = null;
  private rafId: number | null = null;

  constructor() {
    this.location = null;
    this.isVerified = false;
    try {
      this.failedAttempts = parseInt(sessionStorage.getItem('ronda_kyc_failed_attempts') || '0', 10) || 0;
      this.isPendingManualReview = sessionStorage.getItem('ronda_kyc_pending_manual') === 'true';
      if (!this.isPendingManualReview && this.failedAttempts >= 2) {
        this.failedAttempts = 1;
        sessionStorage.setItem('ronda_kyc_failed_attempts', '1');
      }
    } catch {
      this.failedAttempts = 0;
      this.isPendingManualReview = false;
    }
  }

  /**
   * Verifica la autorización previa, expresa y facultativa del Titular (Art. 6 Ley 1581 de 2012)
   * mediante el checkbox independiente `#kyc-biometric-consent` antes de activar cámara o captura.
   */
  hasExplicitBiometricConsent(): boolean {
    if (typeof document === 'undefined') return false;
    const consentInput = document.getElementById('kyc-biometric-consent') as HTMLInputElement | null;
    return Boolean(consentInput && consentInput.checked === true);
  }

  // --- 1. Geolocalización ---
  async requestLocation(): Promise<{ lat: number; lng: number }> {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error('Geolocalización no soportada por el navegador.'));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (position) => {
          this.location = { lat: position.coords.latitude, lng: position.coords.longitude };
          console.log('Ubicación obtenida:', this.location);
          resolve(this.location);
        },
        (error) => {
          console.error('Error obteniendo ubicación:', error);
          reject(error);
        }
      );
    });
  }

  async getNearbyEvents() {
    if (!this.location) await this.requestLocation();
    return [];
  }

  // --- 2. OCR Desacoplado y No Bloqueante (Tesseract.js) ---

  async loadVerificationLibraries(): Promise<void> {
    if (typeof document === 'undefined') return;
    const src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    if (document.querySelector(`script[src="${src}"]`)) return;
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.crossOrigin = 'anonymous';
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('No se pudo cargar el motor OCR (Tesseract).'));
      document.head.appendChild(script);
    });
  }

  /**
   * Ejecuta el OCR sobre la imagen del documento de forma **no bloqueante** con timeout suave.
   * Si la descarga de los 15 MB de `spa.traineddata` tarda más de `timeoutMs` en red móvil,
   * aborta limpiamente el worker y devuelve `{ success: false, timedOut: true }` para que la
   * decisión biométrica (distancia <= 0.52) continúe sin bloquear al usuario.
   */
  async scanDocumentOCR(
    imageBlobOrUrl: string | Blob | HTMLImageElement | HTMLCanvasElement,
    timeoutMs = OCR_NON_BLOCKING_TIMEOUT_MS
  ): Promise<{ success: boolean; rawText: string; hits: string[]; timedOut?: boolean; error?: string }> {
    let worker: any = null;
    let timeoutHandle: any = null;

    const ocrTask = (async () => {
      try {
        await this.loadVerificationLibraries();
        if (typeof Tesseract === 'undefined' || !Tesseract?.createWorker) {
          return { success: false, rawText: '', hits: [], error: 'Tesseract no disponible' };
        }
        worker = await Tesseract.createWorker('spa');
        const ret = await worker.recognize(imageBlobOrUrl);
        const rawText = (ret && ret.data && ret.data.text) || '';
        const upper = rawText
          .toUpperCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        const hits: string[] = [];
        if (upper.includes('REPUBLICA DE COLOMBIA') || upper.includes('COLOMBIA')) {
          hits.push('REPUBLICA DE COLOMBIA');
        }
        if (
          upper.includes('CEDULA DE CIUDADANIA') ||
          upper.includes('CIUDADANIA') ||
          upper.includes('IDENTIFICACION PERSONAL')
        ) {
          hits.push('CEDULA DE CIUDADANIA');
        }
        return { success: hits.length > 0, rawText, hits };
      } catch (err: any) {
        console.warn('[OCR] Advertencia no bloqueante:', err);
        return {
          success: false,
          rawText: '',
          hits: [],
          error: (err && err.message) || 'Error de OCR'
        };
      }
    })();

    const timeoutPromise = new Promise<{
      success: boolean;
      rawText: string;
      hits: string[];
      timedOut: boolean;
      error: string;
    }>((resolve) => {
      timeoutHandle = setTimeout(() => {
        resolve({
          success: false,
          rawText: '',
          hits: [],
          timedOut: true,
          error: 'OCR_TIMEOUT_NON_BLOCKING'
        });
      }, timeoutMs);
    });

    try {
      return await Promise.race([ocrTask, timeoutPromise]);
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      if (worker) {
        try {
          await worker.terminate();
        } catch (_) {
          /* ignorar */
        }
      }
    }
  }

  // --- 3. Fallback de Revisión Manual en Firestore (`kycReviews`) ---

  /**
   * Envía un caso borde o dudoso a la colección `kycReviews` en Firestore para revisión manual
   * de Staff/Admin sin bloquear la experiencia del cliente.
   */
  async submitKycReview(payload: KycReviewPayload): Promise<{ queued: boolean; reviewId?: string }> {
    // Nunca crear solicitudes con UID sintético: Firestore exige una sesión autenticada.
    const uid = Auth.currentUser?.uid;
    if (!uid || (payload.uid && payload.uid !== uid)) {
      console.warn('[KYC] Revisión manual no enviada: sesión ausente o UID no coincide.');
      return { queued: false };
    }
    // Límites defensivos para mantener el documento por debajo del límite de Firestore.
    const selfieDataUrl = payload.selfieDataUrl || '';
    const documentDataUrl = payload.documentDataUrl || '';
    const imageLimit = 350_000;
    const totalImageLimit = 700_000;
    const isJpegDataUrl = (value: string) => !value || /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/i.test(value);
    const hits = payload.ocrHits || [];
    if (
      typeof payload.reason !== 'string' || payload.reason.length > 120 ||
      selfieDataUrl.length > imageLimit || documentDataUrl.length > imageLimit ||
      selfieDataUrl.length + documentDataUrl.length > totalImageLimit ||
      !isJpegDataUrl(selfieDataUrl) || !isJpegDataUrl(documentDataUrl) ||
      (payload.evidenceRequired && (!selfieDataUrl || !documentDataUrl)) ||
      hits.length > 10 || hits.some((hit) => typeof hit !== 'string' || hit.length > 100)
    ) {
      console.warn('[KYC] Revisión manual no enviada: payload fuera de límites.');
      return { queued: false };
    }
    const db = RondaServices.db;
    if (!db) {
      return { queued: false };
    }
    try {
      const reviewId = `kyc_${uid}_${Date.now()}`;
      const ref = doc(db, 'kycReviews', reviewId);
      const record: KycReviewPayload = {
        uid,
        userId: uid,
        reason: payload.reason,
        ...(payload.method ? { method: payload.method } : {}),
        ...(typeof payload.submittedInfo === 'string' && payload.submittedInfo.length > 0
          ? { submittedInfo: payload.submittedInfo.slice(0, 500) }
          : {}),
        ...(typeof payload.distance === 'number' && Number.isFinite(payload.distance) ? { distance: payload.distance } : {}),
        threshold: payload.threshold ?? PRIMARY_BIOMETRIC_THRESHOLD,
        ocrText: (payload.ocrText || '').slice(0, 500),
        ocrHits: payload.ocrHits || [],
        livenessPassed: payload.livenessPassed ?? false,
        baselineEar: payload.baselineEar ?? null,
        ...(typeof payload.minEarObserved === 'number' && Number.isFinite(payload.minEarObserved) ? { minEarObserved: payload.minEarObserved } : {}),
        dropRatio: payload.dropRatio ?? 0,
        userName: Auth.currentUser?.name || '',
        userEmail: Auth.currentUser?.email || '',
        registeredBirthDate: Auth.currentUser?.birthDate || '',
        reasonsForManual: [payload.reason, ...(payload.ocrHits || [])].filter(Boolean),
        metrics: {
          ...(typeof payload.distance === 'number' ? { faceDistance: payload.distance } : {}),
          livenessPassed: payload.livenessPassed ?? false
        },
        imageUrls: {
          selfie: payload.selfieDataUrl || '',
          docFront: payload.documentDataUrl || ''
        },
        consentAcceptedAt: payload.consentAcceptedAt || this.biometricConsentAcceptedAt || new Date().toISOString(),
        consentVersion: payload.consentVersion || LEGAL_CONSENT_VERSION,
        createdAt: new Date().toISOString(),
        status: 'pending'
      };
      await setDoc(ref, record, { merge: true });
      console.log('[KYC] Caso enviado a revisión en kycReviews:', reviewId);
      return { queued: true, reviewId };
    } catch (err) {
      console.warn('[KYC] No se pudo registrar en kycReviews (permisos o modo offline):', err);
      return { queued: false };
    }
  }

  /**
   * Envía una solicitud de verificación usando cualquiera de los métodos configurables por el operador
   * (sin almacenar documentos sensibles innecesarios y sin permitir autodeclaración de aprobado).
   */
  async submitOperatorVerificationMethod(
    method: 'in_person_id' | 'host_validation' | 'linkedin_review' | 'professional_manual' | 'biometric_local_precheck',
    submittedInfo: string = '',
    extraMetrics?: { distance?: number; livenessPassed?: boolean }
  ): Promise<{ queued: boolean; reviewId?: string; error?: string }> {
    const user = Auth.currentUser;
    if (!user?.uid || !RondaServices.db) {
      return { queued: false, error: 'Inicia sesión para registrar tu solicitud de verificación.' };
    }

    const cleanInfo = submittedInfo.trim().slice(0, 500);
    if (method === 'linkedin_review') {
      const check = this.validateLinkedInUrl(cleanInfo);
      if (!check.valid) {
        return { queued: false, error: check.error || 'Ingresa una URL válida de LinkedIn.' };
      }
    } else if (method === 'professional_manual' && cleanInfo.length < 4) {
      return { queued: false, error: 'Describe brevemente tu actividad profesional, empresa o enlace para revisión.' };
    }

    const res = await this.submitKycReview({
      reason: `operator_method_${method}`,
      method,
      submittedInfo: cleanInfo,
      distance: extraMetrics?.distance,
      livenessPassed: extraMetrics?.livenessPassed ?? false,
      evidenceRequired: false,
      status: 'pending'
    });

    if (!res.queued || !res.reviewId) {
      return { queued: false, error: 'No se pudo enviar la solicitud en este momento. Intenta nuevamente.' };
    }

    this.isPendingManualReview = true;
    this.isVerified = false;
    try {
      sessionStorage.setItem('ronda_kyc_pending_manual', 'true');
      sessionStorage.removeItem('ronda_kyc_failed_attempts');
    } catch {}

    try {
      await updateDoc(doc(RondaServices.db, 'users', user.uid), {
        isPendingManualReview: true,
        kycStatus: 'pending_manual',
        kycReviewId: res.reviewId,
        verificationMethod: method,
        ...(method === 'linkedin_review' && cleanInfo ? { linkedinUrl: this.validateLinkedInUrl(cleanInfo).normalizedUrl } : {}),
        ...(method === 'professional_manual' && cleanInfo ? { profession: cleanInfo.slice(0, 120) } : {}),
        updatedAt: new Date().toISOString()
      });
      user.isPendingManualReview = true;
      user.kycStatus = 'pending_manual';
      user.kycReviewId = res.reviewId;
      user.verificationMethod = method;
      if (method === 'linkedin_review' && cleanInfo) {
        user.linkedinUrl = this.validateLinkedInUrl(cleanInfo).normalizedUrl;
      }
      if (method === 'professional_manual' && cleanInfo) {
        user.profession = cleanInfo.slice(0, 120);
      }
      window.dispatchEvent(new CustomEvent('profile:updated', { detail: user }));
    } catch (err) {
      console.warn('[KYC] No se pudo sincronizar estado pendiente en users/{uid}:', err);
    }

    return { queued: true, reviewId: res.reviewId };
  }

  /**
   * Gestiona intentos fallidos de verificación KYC.
   * Tras 2 intentos fallidos, el caso se eleva automáticamente a revisión manual
   * por el equipo de Ronda sin bloquear al usuario para guardar su perfil.
   */
  async handleFailedAttempt(
    reason: string,
    selfieResult?: any,
    docCapture?: any,
    ocr?: any,
    verdict?: any
  ): Promise<void> {
    this.failedAttempts++;
    console.log(`[KYC] Intento fallido #${this.failedAttempts}. Motivo: ${reason}`);

    try {
      sessionStorage.setItem('ronda_kyc_failed_attempts', this.failedAttempts.toString());
    } catch {}

    if (this.failedAttempts >= 2) {
      // La revisión solo desbloquea el perfil si Firestore confirma la creación.
      const reviewResult = await this.submitKycReview({
        reason: reason || 'manual_approval_after_2_attempts',
        distance: verdict?.distance,
        threshold: verdict?.threshold,
        ocrText: ocr?.rawText,
        ocrHits: ocr?.hits,
        livenessPassed: selfieResult?.livenessPassed,
        baselineEar: selfieResult?.baselineEar,
        minEarObserved: selfieResult?.minEarObserved,
        dropRatio: selfieResult?.dropRatio,
        selfieDataUrl: selfieResult?.selfieDataUrl,
        documentDataUrl: docCapture?.dataUrl,
        evidenceRequired: true,
        status: 'pending'
      });

      const btnStartKyc = document.getElementById('btn-start-kyc') as HTMLButtonElement | null;
      const btnSave = document.getElementById('btn-save-profile') as HTMLButtonElement | null;

      if (!reviewResult.queued || !reviewResult.reviewId) {
        this.failedAttempts = 1;
        this.isPendingManualReview = false;
        try {
          sessionStorage.setItem('ronda_kyc_failed_attempts', '1');
          sessionStorage.removeItem('ronda_kyc_pending_manual');
        } catch {}
        this.setStatus(
          'No pudimos registrar tu caso en revisión manual (asegúrate de adjuntar la foto de tu Cédula). Intenta nuevamente.',
          'err'
        );
        if (btnStartKyc) {
          btnStartKyc.textContent = 'Reintentar Verificación KYC (Intento 2 de 2)';
          btnStartKyc.disabled = false;
        }
        if (btnSave) btnSave.disabled = true;
        return;
      }

      this.isPendingManualReview = true;
      try {
        sessionStorage.setItem('ronda_kyc_pending_manual', 'true');
      } catch {}

      // Persistir pending_manual únicamente cuando la solicitud sí quedó en cola.
      const uid = Auth.currentUser?.uid;
      if (uid && RondaServices.db) {
        try {
          const acceptedAt = this.biometricConsentAcceptedAt || new Date().toISOString();
          await updateDoc(doc(RondaServices.db, 'users', uid), {
            isPendingManualReview: true,
            kycStatus: 'pending_manual',
            kycReviewId: reviewResult.reviewId,
            'legalConsents.biometricAcceptedAt': acceptedAt,
            'legalConsents.biometricVersion': LEGAL_CONSENT_VERSION,
            updatedAt: new Date().toISOString()
          });
        } catch (e) {
          console.warn('[KYC] No se pudo guardar estado pending_manual en perfil:', e);
        }
      }

      this.setStatus(
        '⏳ Tu caso quedó registrado para aprobación manual por el equipo de Ronda (máx. 24h). Ya puedes guardar tu perfil y continuar en la app.',
        'warn'
      );
      if (btnStartKyc) {
        btnStartKyc.textContent = 'En revisión manual por el equipo Ronda ⏳';
        btnStartKyc.disabled = true;
      }
      if (btnSave) btnSave.disabled = false;
    } else {
      const baseMsg = this.statusMessage(reason);
      this.setStatus(`${baseMsg} (Intento ${this.failedAttempts} de 2).`, 'err');
      const btnStartKyc = document.getElementById('btn-start-kyc') as HTMLButtonElement | null;
      if (btnStartKyc) {
        btnStartKyc.textContent = 'Reintentar Verificación KYC (Intento 2 de 2)';
      }
    }
  }

  /** Mapea el código de motivo a un mensaje claro en español para el usuario. */
  private statusMessage(reason?: string): string {
    switch (reason) {
      case 'no_face':
        return 'No se detectó tu rostro claramente. Ubica tu cara dentro del óvalo e inténtalo de nuevo.';
      case 'multiple_faces':
        return 'Se detectaron varios rostros en cámara. Asegúrate de aparecer solo tú.';
      case 'low_lighting':
        return 'Hay muy poca iluminación. Acércate un poco más a una fuente de luz o sube el brillo de tu pantalla.';
      case 'liveness_failed':
        return 'No detectamos el parpadeo de prueba de vida. Parpadea suavemente mirando a la cámara.';
      case 'model_error':
        return 'No se cargaron los modelos biométricos. Verifica tu conexión e inténtalo de nuevo.';
      case 'network_error':
        return 'Fallo de red al cargar los modelos de verificación. Inténtalo con conexión estable.';
      case 'documento_no_reconocido':
        return 'No se pudo leer el documento con claridad. Asegúrate de enfocar el frente de tu Cédula.';
      case 'rostro_no_coincide':
        return 'El rostro del selfie no coincide con el de la cédula (umbral biométrico > 0.52). Inténtalo con mejor luz.';
      case 'sin_rostro_documento':
        return 'No se detectó la foto del rostro en tu cédula. Acerca más el documento y evita reflejos del flash.';
      case 'camera_denied':
        return 'Permiso de cámara denegado. Habilita el acceso a la cámara en tu navegador.';
      case 'no_camera':
        return 'No se encontró una cámara disponible en este dispositivo.';
      case 'no_document':
        return 'No seleccionaste la foto de tu documento de identidad.';
      default:
        return 'No se pudo completar la verificación biométrica. Inténtalo nuevamente.';
    }
  }

  private stopAnimationLoop() {
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private stopCameraStream(videoEl?: HTMLVideoElement | null) {
    this.stopAnimationLoop();
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (videoEl) {
      videoEl.srcObject = null;
    }
  }

  private cleanup(videoEl?: HTMLVideoElement | null) {
    this.stopCameraStream(videoEl);
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  }

  private setStatus(msg: string, tone: 'ok' | 'warn' | 'err' = 'err'): void {
    const el = document.getElementById('kyc-status') as HTMLElement | null;
    if (el) {
      el.textContent = msg;
      if (tone === 'ok' || /✓|Verificado|coincide/i.test(msg)) {
        el.style.color = 'var(--botella)';
      } else if (tone === 'warn' || /⏳|Calibrando|Parpadea|Analizando|Solicitando/i.test(msg)) {
        el.style.color = 'var(--luz)';
      } else {
        el.style.color = 'var(--vino)';
      }
    }
  }

  /**
   * Inicia la cámara frontal en resolución 4:3 / 16:9 ideal para móviles y aplica el modo
   * espejo `scaleX(-1)` sincronizado con el overlay de guía.
   */
  private async startCamera(videoEl: HTMLVideoElement): Promise<MediaStream> {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('no_camera');
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 }
        },
        audio: false
      });
      this.stream = stream;
      videoEl.srcObject = stream;
      videoEl.setAttribute('playsinline', 'true');
      videoEl.muted = true;
      // Modo espejo natural para selfie, sincronizado con el canvas de inferencia invertido
      videoEl.style.transform = 'scaleX(-1)';
      videoEl.style.objectFit = 'cover';
      videoEl.style.aspectRatio = '3 / 4';
      await videoEl.play();
      return stream;
    } catch (e: any) {
      if (e && (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError')) {
        throw new Error('camera_denied');
      }
      throw new Error('no_camera');
    }
  }

  /**
   * Dibuja a 60 FPS el óvalo guía 3:4 sobre el `<canvas>` superpuesto al `<video>`,
   * mostrando feedback visual en vivo (calibración -> parpadeo -> verificado).
   */
  private drawOvalGuideOverlay(
    overlayCanvas: HTMLCanvasElement,
    phase: 'calibrating' | 'waiting_blink' | 'blink_ok' | 'no_face',
    dropProgress: number
  ) {
    const ctx = overlayCanvas.getContext('2d');
    if (!ctx) return;

    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const cssW = overlayCanvas.clientWidth || 248;
    const cssH = overlayCanvas.clientHeight || 330;
    const targetW = Math.max(1, Math.round(cssW * dpr));
    const targetH = Math.max(1, Math.round(cssH * dpr));
    if (overlayCanvas.width !== targetW || overlayCanvas.height !== targetH) {
      overlayCanvas.width = targetW;
      overlayCanvas.height = targetH;
    }

    const w = overlayCanvas.width;
    const h = overlayCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // Máscara exterior ligera para no oscurecer la cámara
    ctx.save();
    ctx.fillStyle = 'rgba(14, 9, 18, 0.24)';
    ctx.fillRect(0, 0, w, h);

    // Óvalo facial vertical (proporción humana 1 : 1.32, independiente de distorsión de contenedor)
    const unit = Math.min(w, h / 1.28);
    const cx = w * 0.5;
    const cy = h * 0.46;
    const rx = unit * 0.34;
    const ry = rx * 1.32;

    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Borde del óvalo según estado biométrico
    ctx.save();
    ctx.lineWidth = 3 * dpr;
    if (phase === 'blink_ok') {
      ctx.strokeStyle = '#79D3AC';
    } else if (phase === 'waiting_blink') {
      ctx.strokeStyle = '#F0A830'; // --luz
    } else if (phase === 'calibrating') {
      ctx.strokeStyle = 'rgba(243, 237, 226, 0.88)';
    } else {
      ctx.strokeStyle = 'rgba(240, 168, 48, 0.72)';
    }

    ctx.setLineDash(phase === 'blink_ok' ? [] : [8 * dpr, 5 * dpr]);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Arco de progreso de parpadeo / calibración
    if (dropProgress > 0) {
      ctx.setLineDash([]);
      ctx.lineWidth = 4 * dpr;
      ctx.strokeStyle = phase === 'blink_ok' ? '#79D3AC' : '#F0A830';
      ctx.beginPath();
      const startAngle = -Math.PI / 2;
      const endAngle = startAngle + Math.min(1, dropProgress) * Math.PI * 2;
      ctx.ellipse(cx, cy, rx + 5 * dpr, ry + 5 * dpr, 0, startAngle, endAngle);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Ejecuta el bucle de captura de Selfie + Liveness relativo por Delta:
   *  - Renderiza el óvalo guía a 60 FPS con `requestAnimationFrame`.
   *  - Ejecuta la inferencia biométrica a 4 FPS (cada 250 ms) sobre un canvas offscreen
   *    recortado con `prepareDownscaledFrame(videoEl, offscreen, 320, 320, true)` (espejado
   *    y con Center-Crop isotrópico 1:1 para evitar deformación del EAR).
   *  - Calibra el `baselineEar` en los primeros 3 frames válidos y detecta el parpadeo cuando
   *    el EAR cae >= 35% respecto al baseline.
   */
  private async captureLiveSelfieWithBlink(
    videoEl: HTMLVideoElement,
    overlayCanvas: HTMLCanvasElement
  ): Promise<{
    descriptor: Float32Array | null;
    livenessPassed: boolean;
    baselineEar: number | null;
    minEarObserved: number;
    dropRatio: number;
    selfieDataUrl?: string;
    error?: string;
  }> {
    // Esperar a que el stream de video tenga dimensiones reales
    for (let i = 0; i < 20; i++) {
      if (videoEl.videoWidth > 0 && videoEl.videoHeight > 0) break;
      await new Promise((r) => setTimeout(r, 100));
    }

    overlayCanvas.width = videoEl.clientWidth || 320;
    overlayCanvas.height = videoEl.clientHeight || 420;

    const inferenceCanvas = document.createElement('canvas');
    const gainCanvas = document.createElement('canvas');
    let blinkState = createBlinkCalibrationState();
    let bestDescriptor: Float32Array | null = null;
    let bestSelfieDataUrl: string | undefined;
    let fallbackSelfieDataUrl: string | undefined;
    let currentPhase: 'calibrating' | 'waiting_blink' | 'blink_ok' | 'no_face' = 'calibrating';
    let lastLightingWarning = false;

    // Bucle visual a 60 FPS para el óvalo guía
    const renderLoop = () => {
      const progress =
        blinkState.baselineEar === null
          ? blinkState.baselineSamples.length / BASELINE_CALIBRATION_FRAMES
          : Math.min(1, blinkState.dropRatio / RELATIVE_BLINK_DROP_RATIO);
      this.drawOvalGuideOverlay(overlayCanvas, currentPhase, progress);
      this.rafId = requestAnimationFrame(renderLoop);
    };
    this.rafId = requestAnimationFrame(renderLoop);

    const startTime = Date.now();

    try {
      while (Date.now() - startTime < LIVENESS_MAX_DURATION_MS) {
        const tickStart = Date.now();

        // 1. Center-Crop isotrópico 320x320 espejado (coincide con el video scaleX(-1) y evita deformar p0-p3)
        prepareDownscaledFrame(videoEl, inferenceCanvas, 320, 320, true);

        // 2. Evaluar iluminación tolerante a luz cálida/nocturna + ganancia automática en cámaras oscuras
        const lighting = evaluateLighting(inferenceCanvas);
        let sourceForInference: HTMLCanvasElement = inferenceCanvas;
        if (lighting.meanLuminance < 95) {
          gainCanvas.width = inferenceCanvas.width;
          gainCanvas.height = inferenceCanvas.height;
          const gCtx = gainCanvas.getContext('2d');
          if (gCtx) {
            gCtx.save();
            gCtx.filter = 'brightness(1.38) contrast(1.14)';
            gCtx.drawImage(inferenceCanvas, 0, 0);
            gCtx.restore();
            sourceForInference = gainCanvas;
          }
        }
        if (videoEl.videoWidth > 0) {
          try {
            fallbackSelfieDataUrl = sourceForInference.toDataURL('image/jpeg', 0.78);
          } catch (_) {
            /* ignorar */
          }
        }

        if (!lighting.ok) {
          lastLightingWarning = true;
          currentPhase = 'no_face';
          this.setStatus(`💡 ${lighting.message}`, 'warn');
        } else {
          lastLightingWarning = false;
          // 3. Inferencia a 4 FPS con TinyFaceDetector (inputSize: 320) y memoria WebGL protegida
          const res = await getDescriptor(sourceForInference, { mode: 'selfie', inputSize: 320 });

          if (res.error) {
            if (res.error === 'model_error' || res.error === 'network_error') {
              return {
                descriptor: null,
                livenessPassed: false,
                baselineEar: blinkState.baselineEar,
                minEarObserved: blinkState.minEarObserved,
                dropRatio: blinkState.dropRatio,
                error: res.error
              };
            }
            currentPhase = 'no_face';
            this.setStatus('⏳ Centra tu rostro dentro del óvalo guía...', 'warn');
          } else if (res.descriptor) {
            // Guardar el mejor descriptor con ojos abiertos para la comparación 128-d contra la cédula
            if (!bestDescriptor || (res.ear && res.ear >= (blinkState.baselineEar || 0.2))) {
              bestDescriptor = res.descriptor;
              try {
                bestSelfieDataUrl = sourceForInference.toDataURL('image/jpeg', 0.8);
              } catch (_) {
                /* ignorar */
              }
            }

            if (typeof res.ear === 'number') {
              blinkState = updateRelativeBlinkState(
                blinkState,
                res.ear,
                RELATIVE_BLINK_DROP_RATIO,
                BASELINE_CALIBRATION_FRAMES
              );

              if (blinkState.baselineEar === null) {
                currentPhase = 'calibrating';
                this.setStatus(
                  `⏳ Calibrando mirada (${blinkState.baselineSamples.length}/${BASELINE_CALIBRATION_FRAMES})... mantén los ojos abiertos.`,
                  'warn'
                );
              } else if (!blinkState.blinkDetected) {
                currentPhase = 'waiting_blink';
                this.setStatus('👁️ ¡Rostro centrado! Ahora parpadea suavemente para confirmar...', 'warn');
              } else {
                currentPhase = 'blink_ok';
                this.drawOvalGuideOverlay(overlayCanvas, 'blink_ok', 1);
                this.setStatus('✓ Prueba de vida superada. Ahora fotografía el frente de tu cédula.', 'ok');
                await new Promise((r) => setTimeout(r, 280));
                break;
              }
            } else {
              // Si el modelo devolvió descriptor sin landmarks de ojos, aceptar tras 3 frames estables
              blinkState.framesProcessed++;
              if (blinkState.framesProcessed >= 3) {
                blinkState.blinkDetected = true;
                break;
              }
            }
          }
        }

        const elapsed = Date.now() - tickStart;
        const waitMs = Math.max(40, BIOMETRIC_INFERENCE_INTERVAL_MS - elapsed);
        await new Promise((r) => setTimeout(r, waitMs));
      }
    } finally {
      this.stopAnimationLoop();
    }

    if (!bestDescriptor) {
      return {
        descriptor: null,
        livenessPassed: false,
        baselineEar: blinkState.baselineEar,
        minEarObserved: blinkState.minEarObserved,
        dropRatio: blinkState.dropRatio,
        selfieDataUrl: bestSelfieDataUrl || fallbackSelfieDataUrl,
        error: lastLightingWarning ? 'low_lighting' : 'no_face'
      };
    }

    return {
      descriptor: bestDescriptor,
      livenessPassed: blinkState.blinkDetected,
      baselineEar: blinkState.baselineEar,
      minEarObserved: blinkState.minEarObserved,
      dropRatio: blinkState.dropRatio,
      selfieDataUrl: bestSelfieDataUrl || fallbackSelfieDataUrl
    };
  }

  /** Pide al usuario una imagen del frente de su Cédula de Ciudadanía y devuelve la `<img>` cargada. */
  private captureDocumentImage(): Promise<{ img: HTMLImageElement; dataUrl?: string }> {
    return new Promise((resolve, reject) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      (input as any).capture = 'environment';
      input.style.display = 'none';
      document.body.appendChild(input);

      const onDone = (file?: File) => {
        if (document.body.contains(input)) {
          document.body.removeChild(input);
        }
        if (!file) {
          reject(new Error('no_document'));
          return;
        }
        if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
        this.objectUrl = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
          let previewDataUrl: string | undefined;
          try {
            const c = document.createElement('canvas');
            const scale = Math.min(1, 640 / Math.max(img.naturalWidth || 640, img.naturalHeight || 480));
            c.width = Math.round((img.naturalWidth || 640) * scale);
            c.height = Math.round((img.naturalHeight || 480) * scale);
            c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
            previewDataUrl = c.toDataURL('image/jpeg', 0.8);
            if (previewDataUrl.length > 340_000) {
              previewDataUrl = c.toDataURL('image/jpeg', 0.6);
            }
            if (previewDataUrl.length > 340_000) {
              const cSmall = document.createElement('canvas');
              const s2 = Math.min(1, 480 / Math.max(img.naturalWidth || 640, img.naturalHeight || 480));
              cSmall.width = Math.round((img.naturalWidth || 640) * s2);
              cSmall.height = Math.round((img.naturalHeight || 480) * s2);
              cSmall.getContext('2d')?.drawImage(img, 0, 0, cSmall.width, cSmall.height);
              previewDataUrl = cSmall.toDataURL('image/jpeg', 0.55);
            }
          } catch (_) {
            /* ignorar */
          }
          resolve({ img, dataUrl: previewDataUrl });
        };
        img.onerror = () => reject(new Error('Imagen de documento no válida.'));
        img.src = this.objectUrl!;
      };

      input.onchange = () => onDone(input.files?.[0]);
      input.click();
      setTimeout(() => {
        if (document.body.contains(input)) onDone(undefined);
      }, 2 * 60 * 1000);
    });
  }

  /**
   * Orquestador principal de verificación KYC:
   *  - Protegido con Mutex (`isRunningKyc`) para evitar que listeners duplicados en `#btn-start-kyc`
   *    reinicien el flujo o destruyan el stream de video a media captura.
   *  - Fase 1: Selfie con Center-Crop isotrópico + Liveness relativo por Delta (caída >= 35%).
   *  - Fase 2: Captura de Cédula con Pipeline Dual (`inputSize: 608` + `SsdMobilenetv1` + ROI crop)
   *    en paralelo con OCR Tesseract no bloqueante.
   *  - Fase 3: Comparación biométrica primaria (`distancia <= 0.52`) y fallback a `submitKycReview`.
   */
  async startVerification(videoId: string, canvasId: string): Promise<boolean> {
    if (!this.hasExplicitBiometricConsent()) {
      this.setStatus(
        'Debes marcar la autorización expresa de datos sensibles biométricos (Ley 1581, facultativa) antes de activar la cámara. Si prefieres no autorizarla, solicita validación presencial en puerta vía legal@ronda.uno.',
        'warn'
      );
      return false;
    }
    if (!this.biometricConsentAcceptedAt) {
      this.biometricConsentAcceptedAt = new Date().toISOString();
    }

    if (this.isPendingManualReview) {
      this.setStatus(
        '⏳ Tu verificación ya está en aprobación manual por el equipo de Ronda (máx. 24h). Ya puedes guardar tu perfil y continuar en la app.',
        'warn'
      );
      const btnStartKyc = document.getElementById('btn-start-kyc') as HTMLButtonElement | null;
      if (btnStartKyc) {
        btnStartKyc.textContent = 'En revisión manual por el equipo Ronda ⏳';
        btnStartKyc.disabled = true;
      }
      const btnSave = document.getElementById('btn-save-profile') as HTMLButtonElement | null;
      if (btnSave) btnSave.disabled = false;
      return false;
    }

    // Guard anti-colisión: si otro listener en #btn-start-kyc invoca startVerification
    // mientras ya está corriendo, reutiliza la misma promesa sin destruir el stream.
    if (this.isRunningKyc && this.activeVerificationPromise) {
      console.log('[KYC] Ejecución en curso detectada; ignorando disparo duplicado en #btn-start-kyc.');
      return this.activeVerificationPromise;
    }

    this.isRunningKyc = true;
    this.activeVerificationPromise = this._executeVerificationFlow(videoId, canvasId).finally(() => {
      this.isRunningKyc = false;
      this.activeVerificationPromise = null;
    });

    return this.activeVerificationPromise;
  }

  private async _executeVerificationFlow(videoId: string, canvasId: string): Promise<boolean> {
    const videoEl = document.getElementById(videoId) as HTMLVideoElement | null;
    const canvasEl = document.getElementById(canvasId) as HTMLCanvasElement | null;
    if (!videoEl || !canvasEl) {
      await this.handleFailedAttempt('no_camera');
      return false;
    }

    this.cleanup(videoEl);
    this.isVerified = false;
    this.setStatus('⏳ Solicitando acceso a tu cámara frontal...', 'warn');

    try {
      await this.startCamera(videoEl);
    } catch (e: any) {
      await this.handleFailedAttempt((e && e.message) || 'no_camera');
      return false;
    }

    try {
      // 1) Captura de Selfie con Center-Crop isotrópico + Liveness relativo por Delta (4 FPS)
      const selfieResult = await this.captureLiveSelfieWithBlink(videoEl, canvasEl);

      // Apagar cámara inmediatamente tras capturar el selfie para liberar hardware móvil
      this.stopCameraStream(videoEl);
      const clearCtx = canvasEl.getContext('2d');
      clearCtx?.clearRect(0, 0, canvasEl.width, canvasEl.height);
      const wrapperEl = document.getElementById('kyc-camera-wrapper');
      if (wrapperEl) wrapperEl.style.display = 'none';

      if (!selfieResult.descriptor) {
        let fallbackDoc: { img: HTMLImageElement; dataUrl?: string } | undefined;
        if (this.failedAttempts + 1 >= 2 && selfieResult.selfieDataUrl) {
          this.setStatus('📸 Para enviar tu caso a verificación manual por el equipo de Ronda, selecciona o toma una foto nítida del frente de tu Cédula...', 'warn');
          try {
            fallbackDoc = await this.captureDocumentImage();
          } catch (_) {
            /* si cancela, handleFailedAttempt pedirá reintentar */
          }
        }
        await this.handleFailedAttempt(selfieResult.error || 'no_face', selfieResult, fallbackDoc);
        return false;
      }

      // 2) Captura de imagen del frente de la Cédula de Ciudadanía
      this.setStatus('📸 Selecciona o toma una foto nítida del frente de tu Cédula de Ciudadanía...', 'warn');
      let docCapture: { img: HTMLImageElement; dataUrl?: string };
      try {
        docCapture = await this.captureDocumentImage();
      } catch (e: any) {
        await this.handleFailedAttempt((e && e.message) || 'no_document', selfieResult);
        return false;
      }

      // 3) Pipeline Dual en paralelo:
      //    - Extracción biométrica de alta resolución (`mode: 'document'`, `inputSize: 608` + ROI crop)
      //    - OCR Tesseract desacoplado y no bloqueante (timeout suave de 5.5s)
      this.setStatus('⏳ Verificando biometría facial contra tu documento...', 'warn');

      const [docDesc, ocr] = await Promise.all([
        getDescriptor(docCapture.img, { mode: 'document', inputSize: 608, pickLargestFace: true }),
        this.scanDocumentOCR(docCapture.img, OCR_NON_BLOCKING_TIMEOUT_MS)
      ]);

      if (docDesc.error || !docDesc.descriptor) {
        const errCode = docDesc.error === 'no_face' ? 'sin_rostro_documento' : docDesc.error;
        await this.handleFailedAttempt(errCode || 'sin_rostro_documento', selfieResult, docCapture, ocr);
        return false;
      }

      // 4) Evaluación biométrica primaria (distancia euclídea <= 0.52).
      //    El OCR actúa como señal de refuerzo, nunca como bloqueador si Tesseract hizo timeout.
      const verdict = evaluateIdentity(
        selfieResult.descriptor,
        docDesc.descriptor,
        ocr.rawText || '',
        PRIMARY_BIOMETRIC_THRESHOLD,
        /* allowBiometricPrimary */ true
      );

      if (verdict.ok) {
        this.failedAttempts = 0;
        // Principio de minimización de datos (Art. 4 Ley 1581):
        // cuando la validación local en el dispositivo es exitosa, NO se suben fotos de rostro ni documento a Firestore,
        // y queda registrada como solicitud pendiente de confirmación del operador (sin auto-aprobación del cliente).
        const precheckRes = await this.submitOperatorVerificationMethod(
          'biometric_local_precheck',
          'Pre-validación biométrica local superada (sin almacenamiento de imágenes)',
          { distance: verdict.distance, livenessPassed: selfieResult.livenessPassed }
        );
        const distLabel = typeof verdict.distance === 'number' ? ` (dist: ${verdict.distance.toFixed(2)})` : '';
        if (precheckRes.queued) {
          this.setStatus(
            `⏳ Pre-validación local completada${distLabel}. Tu solicitud quedó pendiente de aprobación del operador (sin almacenar fotografías).`,
            'warn'
          );
        } else {
          this.setStatus(`✓ Pre-validación local completada${distLabel}.`, 'ok');
        }
        return false;
      }

      // Si la distancia supera 0.52, registrar en kycReviews y procesar intento
      await this.handleFailedAttempt(verdict.reason || 'rostro_no_coincide', selfieResult, docCapture, ocr, verdict);
      return false;
    } catch (e: any) {
      console.error('[KYC] Error inesperado:', e);
      await this.handleFailedAttempt('unknown');
      return false;
    } finally {
      this.stopCameraStream(videoEl);
      const clearCtx = canvasEl.getContext('2d');
      clearCtx?.clearRect(0, 0, canvasEl.width, canvasEl.height);
      const wrapperEl = document.getElementById('kyc-camera-wrapper');
      if (wrapperEl) wrapperEl.style.display = 'none';
    }
  }

  // --- 4. Verificación de Perfil de LinkedIn (Profesionales de Alto Valor) ---

  /**
   * Valida sintáctica y estructuralmente una URL o identificador de LinkedIn.
   */
  validateLinkedInUrl(input: string): { valid: boolean; normalizedUrl: string; slug: string; error?: string } {
    if (!input || typeof input !== 'string') {
      return { valid: false, normalizedUrl: '', slug: '', error: 'Ingresa la URL de tu perfil de LinkedIn.' };
    }
    const clean = input.trim();
    if (!clean) {
      return { valid: false, normalizedUrl: '', slug: '', error: 'La URL de LinkedIn no puede estar vacía.' };
    }

    let slug = '';
    const inMatch = clean.match(/(?:linkedin\.com\/in\/|in\/)([a-zA-Z0-9_-]+)/i);
    if (inMatch && inMatch[1]) {
      slug = inMatch[1];
    } else if (/^[a-zA-Z0-9_-]{3,100}$/.test(clean) && !clean.includes('.') && !clean.includes('/')) {
      slug = clean;
    } else {
      const urlPattern = /^(https?:\/\/)?([a-z]{2,3}\.)?linkedin\.com\/in\/([a-zA-Z0-9_-]+)\/?/i;
      const match = clean.match(urlPattern);
      if (match && match[3]) {
        slug = match[3];
      }
    }

    if (!slug || slug.length < 3) {
      return {
        valid: false,
        normalizedUrl: '',
        slug: '',
        error: 'Formato no válido. Debe ser estilo: https://linkedin.com/in/tu-perfil'
      };
    }

    const normalizedUrl = `https://www.linkedin.com/in/${slug}`;
    return {
      valid: true,
      normalizedUrl,
      slug
    };
  }

  /**
   * Ejecuta la verificación del perfil de LinkedIn del cliente.
   */
  async verifyLinkedInProfile(
    url: string,
    _userInfo?: { name?: string; email?: string }
  ): Promise<{
    success: boolean;
    data?: {
      slug: string;
      url: string;
      verifiedAt: string;
      headline: string;
      badge: string;
    };
    error?: string;
  }> {
    const validation = this.validateLinkedInUrl(url);
    if (!validation.valid) {
      return { success: false, error: validation.error };
    }

    await new Promise((resolve) => setTimeout(resolve, 400));

    // Veracidad y calidad del dato (Art. 4 lit. d Ley 1581 de 2012):
    // solo se valida y normaliza el enlace público declarado por el usuario;
    // jamás se inventan cargos profesionales ni se marca como verificado biométrico (`this.isVerified`).
    return {
      success: true,
      data: {
        slug: validation.slug,
        url: validation.normalizedUrl,
        verifiedAt: new Date().toISOString(),
        headline: '',
        badge: '💼 LinkedIn Enlazado'
      }
    };
  }
}

export const Verification = new VerificationService();