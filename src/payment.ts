import { User } from './db.js';
import { API } from './api-client.js';
import { escapeHtml } from './utils.js';
import {
  isWompiEnabled,
  NEQUI_PHONE,
  formatNequiPhone,
  NEQUI_QR_URL,
  CONCIERGE_WHATSAPP,
  generateNequiReference
} from './config/payment.js';
import { scanNequiReceiptImage, type NequiOcrSummary } from './nequi-ocr.js';

export interface PaymentIntentResponse {
  checkoutReady: boolean;
  status?: string;
  error?: string;
  reference: string;
  amountInCents: number;
  currency?: string;
  publicKey?: string;
  signature?: { integrity: string };
  environment?: string;
}

export interface PaymentStatusResponse {
  reference: string;
  status: string;
  amountInCents?: number;
  currency?: string;
  wompiTransactionId?: string | null;
}

export interface PaymentCheckoutOptions {
  eventId: string;
  venueName: string;
  amountInCents: number; // e.g. 5500000 = $55.000 COP
  reference?: string;
  publicKey?: string;
  signature?: { integrity: string };
  user: User;
  onStatusChange?: (status: string) => void;
  onSuccess?: (payment: any) => void;
  onError?: (err: any) => void;
}

export interface NequiProofCheckoutOptions {
  eventId: string;
  venueName: string;
  amountInCents: number; // Acepta centavos (>= 1_000_000) o COP directo (< 1_000_000)
  user: User;
  reference?: string;
}

export interface NequiProofCheckoutResult {
  confirmed: boolean;
  reference: string;
  proofImageBase64: string;
  submittedAt: string;
  ocrSummary?: NequiOcrSummary;
}

const MAX_PROOF_BASE64_CHARS = 340_000; // Margen seguro bajo el límite de 350.000 en firestore.rules

function normalizeAmountCop(amountInCentsOrCop: number): number {
  const n = Math.max(0, Math.round(Number(amountInCentsOrCop) || 0));
  // En Colombia un ticket de RONDA cuesta >= $10.000 COP (1.000.000 centavos).
  // Si llega < 1.000.000 fue pasado en COP directo; si >= 1.000.000 está en centavos.
  return n >= 1_000_000 ? Math.round(n / 100) : n;
}

/**
 * Comprime una captura de comprobante a data URL JPEG base64 <= 340 KB
 * compatible con la regla estricta de Firestore (`^data:image/jpeg;base64,...`).
 */
export async function compressProofImageToJpeg(file: File): Promise<string> {
  if (!file || !file.type.startsWith('image/')) {
    throw new Error('Selecciona un archivo de imagen válido (JPG, PNG o WebP).');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('La imagen supera el tamaño máximo permitido (15 MB).');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('La imagen seleccionada está dañada o no es compatible.'));
    el.src = dataUrl;
  });

  const scales = [1080, 900, 720, 560];
  const qualities = [0.78, 0.64, 0.5, 0.38];

  for (const maxSide of scales) {
    const ratio = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round(img.width * ratio));
    const height = Math.max(1, Math.round(img.height * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No se pudo inicializar el procesador gráfico del navegador.');

    // Fondo oscuro sólido en caso de PNG con transparencia
    ctx.fillStyle = '#140f1a';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    for (const q of qualities) {
      const out = canvas.toDataURL('image/jpeg', q);
      if (out.length <= MAX_PROOF_BASE64_CHARS) {
        return out;
      }
    }
  }

  throw new Error('No fue posible comprimir el comprobante por debajo de 350 KB. Intenta con una captura más liviana.');
}

class PaymentService {
  private get wompiPublicKey(): string {
    return (import.meta as any).env?.VITE_WOMPI_PUBLIC_KEY || '';
  }

  private async loadWompiWidget(): Promise<any> {
    if ((window as any).WidgetCheckout) {
      return (window as any).WidgetCheckout;
    }
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.wompi.co/widget.js';
      script.onload = () => resolve((window as any).WidgetCheckout);
      script.onerror = () => reject(new Error('Error cargando el widget de Wompi'));
      document.body.appendChild(script);
    });
  }

  async createPaymentIntent(eventId: string, _venueName: string, _user: User): Promise<PaymentIntentResponse> {
    if (!isWompiEnabled()) {
      return {
        checkoutReady: false,
        status: 'ERROR',
        error: 'La pasarela Wompi está desactivada temporalmente. Usa pago con Nequi.',
        reference: '',
        amountInCents: 0
      };
    }

    const data = await API.post<any>('/api/payment-intent', { eventId });
    return {
      checkoutReady: Boolean(data?.reference && data?.amountInCents),
      status: 'CREATED',
      reference: data.reference,
      amountInCents: Number(data.amountInCents),
      currency: data.currency || 'COP',
      publicKey: data.publicKey || this.wompiPublicKey,
      signature: data.signature,
      environment: data.environment
    };
  }

  async checkPaymentStatus(reference: string): Promise<PaymentStatusResponse> {
    return API.get<PaymentStatusResponse>(
      `/api/transaction-status?reference=${encodeURIComponent(reference)}`
    );
  }

  /**
   * Modal de pago Nequi con subida obligatoria de comprobante (comprimido a JPEG <= 340 KB),
   * validación de referencia (>= 4 caracteres) y canal directo de soporte WhatsApp.
   */
  async openNequiProofCheckout(options: NequiProofCheckoutOptions): Promise<NequiProofCheckoutResult | null> {
    const { venueName, amountInCents, user } = options;
    const defaultRef = (options.reference || generateNequiReference()).trim();
    const amountCop = normalizeAmountCop(amountInCents);
    const priceFormatted = `$${amountCop.toLocaleString('es-CO')} COP`;
    const phoneDisplay = formatNequiPhone(NEQUI_PHONE);
    const phoneRaw = NEQUI_PHONE.replace(/\D/g, '');
    const waText = encodeURIComponent(
      `Hola equipo RONDA, tengo una consulta sobre mi pago Nequi (${priceFormatted}) para ${venueName}. Ref sugerida: ${defaultRef}`
    );
    const waUrl = `https://wa.me/${CONCIERGE_WHATSAPP}?text=${waText}`;

    return new Promise<NequiProofCheckoutResult | null>((resolve) => {
      document.getElementById('ronda-nequi-proof-overlay')?.remove();

      const overlay = document.createElement('div');
      overlay.id = 'ronda-nequi-proof-overlay';
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.style.cssText = [
        'position:fixed',
        'inset:0',
        'z-index:10050',
        'background:rgba(10,6,14,0.86)',
        'backdrop-filter:blur(10px)',
        '-webkit-backdrop-filter:blur(10px)',
        'display:flex',
        'align-items:center',
        'justify-content:center',
        'padding:16px',
        'overflow-y:auto'
      ].join(';');

      overlay.innerHTML = `
        <div style="width:100%; max-width:430px; max-height:92vh; overflow-y:auto; background:#191222; border:1px solid rgba(240,168,48,0.35); border-radius:22px; padding:22px 20px; color:var(--papel,#F3EDE2); box-shadow:0 24px 64px rgba(0,0,0,0.65); font-family:var(--font-body,Inter,sans-serif);">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; margin-bottom:12px;">
            <div>
              <span style="font-family:var(--font-mono,monospace); font-size:10.5px; color:var(--luz,#F0A830); text-transform:uppercase; letter-spacing:0.08em; font-weight:700;">💚 Pasarela Manual Nequi</span>
              <h3 style="font-family:var(--font-display,'Bodoni Moda',serif); font-size:22px; margin:3px 0 0; color:var(--papel,#F3EDE2);">Confirmar Cupo en ${escapeHtml(venueName)}</h3>
            </div>
            <button type="button" id="nequi-modal-close" aria-label="Cerrar" style="background:rgba(243,237,226,0.08); border:1px solid rgba(243,237,226,0.16); color:var(--papel,#F3EDE2); width:32px; height:32px; border-radius:999px; cursor:pointer; font-size:14px;">✕</button>
          </div>

          <div style="background:rgba(240,168,48,0.1); border:1px solid rgba(240,168,48,0.3); border-radius:14px; padding:12px 14px; margin-bottom:14px;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <span style="font-size:12px; color:var(--humo,#B9B0A2);">Valor pase + cóctel de bienvenida</span>
              <strong style="font-family:var(--font-mono,monospace); font-size:15px; color:var(--luz,#F0A830);">${escapeHtml(priceFormatted)}</strong>
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:10px; padding-top:10px; border-top:1px solid rgba(243,237,226,0.1);">
              <div>
                <span style="display:block; font-size:10.5px; font-family:var(--font-mono,monospace); color:var(--humo,#B9B0A2);">1. Envía por Nequi al número:</span>
                <strong style="font-family:var(--font-mono,monospace); font-size:17px; color:#79D3AC; letter-spacing:0.04em;">${escapeHtml(phoneDisplay)}</strong>
              </div>
              <button type="button" id="nequi-btn-copy-phone" style="background:rgba(121,211,172,0.15); border:1px solid rgba(121,211,172,0.4); color:#79D3AC; font-family:var(--font-mono,monospace); font-size:11px; font-weight:700; padding:7px 12px; border-radius:999px; cursor:pointer;">Copiar</button>
            </div>
            <div id="nequi-qr-wrap" style="margin-top:10px; text-align:center; display:none;">
              <img id="nequi-qr-img" alt="QR Nequi RONDA" style="max-width:165px; border-radius:12px; border:1px solid rgba(243,237,226,0.15);" />
            </div>
          </div>

          <div style="margin-bottom:12px;">
            <label for="nequi-ref-input" style="display:block; font-size:11.5px; font-weight:600; color:var(--papel,#F3EDE2); margin-bottom:5px;">
              2. Código o referencia del comprobante Nequi <span style="color:var(--luz,#F0A830);">*</span>
            </label>
            <input
              id="nequi-ref-input"
              type="text"
              maxlength="64"
              value="${escapeHtml(defaultRef)}"
              placeholder="Ej. M12345678 o ${escapeHtml(defaultRef)}"
              style="width:100%; box-sizing:border-box; padding:10px 12px; border-radius:11px; border:1px solid rgba(243,237,226,0.2); background:rgba(12,8,18,0.75); color:var(--papel,#F3EDE2); font-family:var(--font-mono,monospace); font-size:13px;"
            />
            <small style=\"display:block; margin-top:4px; font-size:10.5px; color:var(--humo,#B9B0A2);\">Puedes escribir el número de referencia M... de Nequi o conservar el código generado (mín. 4 caracteres).</small>
            <div id=\"nequi-ocr-mismatch-box\" style=\"display:none; margin-top:10px; padding:10px; border-radius:10px; background:rgba(239,68,68,0.14); border:1px solid rgba(239,68,68,0.4);\">
              <div style=\"font-size:11px; color:#fca5a5; margin-bottom:6px;\">⚠️ <span id=\"nequi-ocr-mismatch-msg\"></span></div>
              <label style=\"display:flex; align-items:center; gap:8px; cursor:pointer; font-size:11.5px; color:var(--papel,#F3EDE2);\">
                <input type=\"checkbox\" id=\"nequi-ocr-confirm-mismatch\" style=\"accent-color:#79D3AC;\"/>
                <span>Confirmo que esta captura corresponde a mi pago</span>
              </label>
            </div>
          </div>

          <div style="margin-bottom:14px;">
            <label for="nequi-proof-file" style="display:block; font-size:11.5px; font-weight:600; color:var(--papel,#F3EDE2); margin-bottom:5px;">
              3. Adjunta captura del comprobante <span style="color:var(--luz,#F0A830);">*</span>
            </label>
            <input
              id="nequi-proof-file"
              type="file"
              accept="image/*"
              style="width:100%; box-sizing:border-box; padding:9px 10px; border-radius:11px; border:1px dashed rgba(240,168,48,0.45); background:rgba(12,8,18,0.55); color:var(--papel,#F3EDE2); font-size:12px; cursor:pointer;"
            />
            <div id="nequi-proof-preview-wrap" style="display:none; margin-top:8px; align-items:center; gap:10px; background:rgba(121,211,172,0.08); border:1px solid rgba(121,211,172,0.28); border-radius:11px; padding:8px 10px;">
              <img id="nequi-proof-preview" alt="Vista previa comprobante" style="width:46px; height:46px; object-fit:cover; border-radius:8px; border:1px solid rgba(243,237,226,0.2);" />
              <div style="min-width:0; flex:1;">
                <strong style="display:block; font-size:11.5px; color:#79D3AC;">✓ Comprobante listo para envío</strong>
                <span id="nequi-proof-meta" style="font-size:10.5px; font-family:var(--font-mono,monospace); color:var(--humo,#B9B0A2);"></span>
                <div id="nequi-ocr-status" style="font-size:10.5px; margin-top:4px; color:var(--humo,#B9B0A2);"></div>
                <div id="nequi-ocr-semaphore" style="margin-top:6px; padding:6px 10px; border-radius:10px; font-size:11px; font-weight:700; display:none;"></div>
              </div>
            </div>
          </div>

          <div id="nequi-modal-error" style="display:none; margin-bottom:12px; padding:9px 12px; border-radius:10px; background:rgba(239,68,68,0.14); border:1px solid rgba(239,68,68,0.4); color:#fca5a5; font-size:12px;"></div>

          <div style="display:flex; flex-direction:column; gap:8px;">
            <button type="button" id="nequi-btn-submit" class="btn ambar" style="width:100%; padding:12px 16px; border-radius:12px; font-weight:700; font-size:13.5px; cursor:pointer;">
              ✅ Enviar comprobante y reservar cupo
            </button>
            <div style="display:flex; gap:8px;">
              <a href="${escapeHtml(waUrl)}" target="_blank" rel="noopener noreferrer" class="btn" style="flex:1; text-align:center; text-decoration:none; padding:9px 12px; border-radius:11px; font-size:11.5px; background:rgba(37,211,102,0.12); border:1px solid rgba(37,211,102,0.35); color:#79D3AC;">
                💬 Dudas por WhatsApp
              </a>
              <button type="button" id="nequi-btn-cancel" class="btn" style="padding:9px 14px; border-radius:11px; font-size:11.5px; cursor:pointer;">
                Cancelar
              </button>
            </div>
          </div>

          <p style="margin:11px 0 0; font-size:10.5px; color:var(--humo,#B9B0A2); text-align:center; line-height:1.4;">
            Reservando como <b>${escapeHtml(user.name || user.email || 'Miembro RONDA')}</b>. Tu cupo queda bloqueado de inmediato mientras el equipo valida la transferencia.
          </p>
        </div>
      `;

      document.body.appendChild(overlay);

      // Cargar QR solo si el recurso existe realmente en public/
      const qrImg = overlay.querySelector('#nequi-qr-img') as HTMLImageElement | null;
      const qrWrap = overlay.querySelector('#nequi-qr-wrap') as HTMLElement | null;
      if (qrImg && qrWrap && NEQUI_QR_URL) {
        qrImg.onload = () => { qrWrap.style.display = 'block'; };
        qrImg.onerror = () => { qrWrap.style.display = 'none'; };
        qrImg.src = NEQUI_QR_URL;
      }

      const refInput = overlay.querySelector('#nequi-ref-input') as HTMLInputElement;
      const fileInput = overlay.querySelector('#nequi-proof-file') as HTMLInputElement;
      const previewWrap = overlay.querySelector('#nequi-proof-preview-wrap') as HTMLElement;
      const previewImg = overlay.querySelector('#nequi-proof-preview') as HTMLImageElement;
      const previewMeta = overlay.querySelector('#nequi-proof-meta') as HTMLElement;
      const errBox = overlay.querySelector('#nequi-modal-error') as HTMLElement;
      const submitBtn = overlay.querySelector('#nequi-btn-submit') as HTMLButtonElement;
      const copyBtn = overlay.querySelector('#nequi-btn-copy-phone') as HTMLButtonElement;
      const ocrStatusEl = overlay.querySelector('#nequi-ocr-status') as HTMLElement;
      const ocrSemaphoreEl = overlay.querySelector('#nequi-ocr-semaphore') as HTMLElement;
      const ocrMismatchBox = overlay.querySelector('#nequi-ocr-mismatch-box') as HTMLElement;
      const ocrMismatchMsg = overlay.querySelector('#nequi-ocr-mismatch-msg') as HTMLElement;
      const ocrConfirmCheckbox = overlay.querySelector('#nequi-ocr-confirm-mismatch') as HTMLInputElement;

      let compressedBase64 = '';
      let compressing = false;
      let ocrRunning = false;
      let ocrResult: NequiOcrSummary | null = null;
      let closed = false;

      const showError = (msg: string) => {
        if (!msg) {
          errBox.style.display = 'none';
          errBox.textContent = '';
        } else {
          errBox.textContent = msg;
          errBox.style.display = 'block';
        }
      };

      const finish = (result: NequiProofCheckoutResult | null) => {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKeyDown);
        overlay.remove();
        resolve(result);
      };

      const onKeyDown = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') finish(null);
      };
      document.addEventListener('keydown', onKeyDown);

      copyBtn?.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(phoneRaw);
          copyBtn.textContent = '¡Copiado!';
          setTimeout(() => { copyBtn.textContent = 'Copiar'; }, 1800);
        } catch {
          copyBtn.textContent = phoneRaw;
        }
      });

      fileInput?.addEventListener('change', async () => {
        showError('');
        ocrRunning = false;
        ocrResult = null;
        ocrStatusEl.textContent = '';
        ocrSemaphoreEl.style.display = 'none';
        ocrMismatchBox.style.display = 'none';
        ocrConfirmCheckbox.checked = false;
        const file = fileInput.files?.[0];
        if (!file) {
          compressedBase64 = '';
          previewWrap.style.display = 'none';
          return;
        }
        compressing = true;
        ocrRunning = true;
        submitBtn.disabled = true;
        submitBtn.textContent = 'Procesando comprobante...';
        ocrStatusEl.textContent = '🔍 Leyendo datos del comprobante...';
        try {
          // Ejecutar compresión y OCR en paralelo
          const [compressed, ocr] = await Promise.all([
            compressProofImageToJpeg(file),
            scanNequiReceiptImage(file, { amountCop, nequiPhone: phoneRaw }),
          ]);
          compressedBase64 = compressed;
          ocrResult = ocr ?? null;
          previewImg.src = compressedBase64;
          const kb = Math.max(1, Math.round((compressedBase64.length * 0.75) / 1024));
          previewMeta.textContent = `${file.name.slice(0, 28)} · ~${kb} KB JPEG`;
          previewWrap.style.display = 'flex';

          // Mostrar estado OCR
          if (ocrResult) {
            const { verdict, confidence, extractedReference, extractedAmountCop, extractedPhoneLast4, nequiKeywordsFound } = ocrResult;
            ocrStatusEl.textContent = `OCR: ${verdict} (${confidence}%) · señales: ${nequiKeywordsFound}`;

            // Semáforo visual
            let semaphoreColor, semaphoreText;
            switch (verdict) {
              case 'match':
                semaphoreColor = 'rgba(121,211,172,0.2)';
                semaphoreText = `🟢 OCR Match · $${(extractedAmountCop ?? amountCop).toLocaleString('es-CO')} COP · Ref ${extractedReference ?? '—'}`;
                break;
              case 'partial':
                semaphoreColor = 'rgba(240,168,48,0.2)';
                semaphoreText = '🟡 OCR Parcial · Nuestro equipo verificará el comprobante manualmente.';
                break;
              case 'mismatch':
                semaphoreColor = 'rgba(239,68,68,0.2)';
                semaphoreText = `⚠️ El monto o número destino detectado no coincide con $${amountCop.toLocaleString('es-CO')} COP al Nequi ${phoneDisplay}.`;
                break;
              default:
                semaphoreColor = 'rgba(156,163,175,0.2)';
                semaphoreText = '⚪ Sin OCR legible · Se enviará para revisión manual.';
                break;
            }
            ocrSemaphoreEl.style.background = semaphoreColor;
            ocrSemaphoreEl.style.border = `1px solid ${semaphoreColor.replace('0.2', '0.5')}`;
            ocrSemaphoreEl.style.color = verdict === 'match' ? '#79D3AC' : verdict === 'partial' ? '#F0A830' : '#fca5a5';
            ocrSemaphoreEl.textContent = semaphoreText;
            ocrSemaphoreEl.style.display = 'block';

            // Autocompletar referencia
            if (extractedReference && extractedReference.length >= 4) {
              const currentRef = (refInput?.value || '').trim();
              const isSynthetic = currentRef.startsWith('NEQ-') || currentRef.length === 0;
              if (isSynthetic) {
                refInput.value = extractedReference;
                refInput.style.borderColor = '#79D3AC';
              }
            }

            // Mismatch: mostrar checkbox obligatorio
            if (verdict === 'mismatch') {
              ocrMismatchMsg.textContent = `El monto o número destino detectado no coincide con $${amountCop.toLocaleString('es-CO')} COP al Nequi ${phoneDisplay}.`;
              ocrMismatchBox.style.display = 'block';
              submitBtn.disabled = true;
            }
          } else {
            ocrStatusEl.textContent = 'OCR: no disponible';
          }
        } catch (err: any) {
          compressedBase64 = '';
          previewWrap.style.display = 'none';
          ocrStatusEl.textContent = 'OCR: error de lectura';
          showError(err?.message || 'No se pudo procesar la imagen del comprobante.');
        } finally {
          compressing = false;
          ocrRunning = false;
          submitBtn.disabled = false;
          submitBtn.textContent = '✅ Enviar comprobante y reservar cupo';
        }
      });

      submitBtn?.addEventListener('click', () => {
        if (compressing || ocrRunning) return;
        showError('');
        const cleanRef = (refInput?.value || '').trim();
        if (cleanRef.length < 4) {
          showError('Ingresa una referencia válida de al menos 4 caracteres.');
          refInput?.focus();
          return;
        }
        if (!compressedBase64) {
          showError('Adjunta la captura de pantalla de tu transferencia Nequi para continuar.');
          fileInput?.focus();
          return;
        }
        // Si hay discrepancia de OCR, exigir checkbox de confirmación
        if (ocrResult?.verdict === 'mismatch' && !ocrConfirmCheckbox?.checked) {
          showError('Confirma que esta captura corresponde a tu pago para continuar.');
          ocrConfirmCheckbox?.focus();
          return;
        }
        finish({
          confirmed: true,
          reference: cleanRef,
          proofImageBase64: compressedBase64,
          submittedAt: new Date().toISOString(),
          ocrSummary: ocrResult ?? undefined,
        });
      });

      ocrConfirmCheckbox?.addEventListener('change', () => {
        if (ocrConfirmCheckbox.checked && ocrResult?.verdict === 'mismatch') {
          submitBtn.disabled = false;
          showError('');
        }
      });

      overlay.querySelector('#nequi-modal-close')?.addEventListener('click', () => finish(null));
      overlay.querySelector('#nequi-btn-cancel')?.addEventListener('click', () => finish(null));
    });
  }

  async openCheckout(options: PaymentCheckoutOptions): Promise<boolean> {
    const {
      eventId,
      venueName,
      amountInCents,
      user,
      onStatusChange,
      onSuccess,
      onError
    } = options;

    if (!isWompiEnabled()) {
      const nequiRes = await this.openNequiProofCheckout({
        eventId,
        venueName,
        amountInCents,
        user,
        reference: options.reference
      });
      if (!nequiRes?.confirmed) {
        if (onError) onError(new Error('Pago cancelado por el usuario.'));
        return false;
      }
      user.paymentPending = true;
      user.paymentMethod = 'nequi';
      user.paymentReference = nequiRes.reference;
      user.paymentSubmittedAt = nequiRes.submittedAt;
      user.activeEventId = eventId;
      if (onSuccess) {
        onSuccess({
          id: 'nequi_' + Date.now(),
          status: 'PENDING_VERIFICATION',
          reference: nequiRes.reference,
          proofImageBase64: nequiRes.proofImageBase64,
          amount_in_cents: amountInCents
        });
      }
      return true;
    }

    const publicKey = options.publicKey || this.wompiPublicKey;
    const reference = options.reference || `TICKET-${user.uid}-${Date.now()}`;

    if (!publicKey) {
      throw new Error('Llave pública de Wompi no configurada.');
    }

    const WidgetCheckout = await this.loadWompiWidget();
    return new Promise<boolean>((resolve) => {
      const widgetConfig: Record<string, any> = {
        currency: 'COP',
        amountInCents,
        reference,
        publicKey,
        customerData: {
          email: user.email || '',
          fullName: user.name || 'Usuario RONDA'
        }
      };
      if (options.signature?.integrity) {
        widgetConfig.signature = { integrity: options.signature.integrity };
      }

      const checkout = new WidgetCheckout(widgetConfig);
      checkout.open((result: any) => {
        const tx = result?.transaction;
        if (!tx) {
          resolve(false);
          return;
        }
        if (onStatusChange && tx.status) {
          onStatusChange(tx.status);
        }
        if (tx.status === 'APPROVED' || tx.status === 'PENDING') {
          user.paymentPending = tx.status === 'PENDING';
          user.paymentMethod = 'wompi';
          user.activeEventId = eventId;
          if (onSuccess) {
            onSuccess({
              id: tx.id,
              status: tx.status,
              reference: tx.reference,
              amount_in_cents: tx.amountInCents
            });
          }
          resolve(true);
        } else {
          if (onError) onError(new Error(`Transacción Wompi: ${tx.status}`));
          resolve(false);
        }
      });
    });
  }
}

export const Payment = new PaymentService();
