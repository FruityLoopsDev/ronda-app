/**
 * kyc-panel.ts — Módulo independiente "Verificación KYC" del panel SuperAdmin.
 *
 * Antes vivía embebido en el Resumen como una tarjeta de dos columnas; ahora es
 * una sección propia (`data-section="kyc"`) montada por el shell.
 *
 * Responsabilidades:
 *  - Paginar la cola `kycReviews` (status = pending) de 10 en 10 con cursor.
 *  - Servir las fotos Base64 **solo** al expandir la tarjeta (memoria, no DOM).
 *  - Aprobar (Tier 2) o rechazar un caso y refrescar la cola.
 *
 * El shell solo necesita: `render(stage)` y `refresh()`.
 */
import {
  collection,
  query,
  where,
  getDocs,
  doc,
  limit,
  startAfter,
  getCountFromServer,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { RondaServices } from '../firebase-config.js';
import { DB, type User } from '../db.js';
import { buildRondaEmailHtml, sendRondaEmailSafe } from '../services/mailer.js';
import { RondaDialog } from '../dialog.js';
import { Auth } from '../auth.js';
import { escapeHtml } from '../utils.js';
import type { SuperAdminPanel } from './context.js';
import { applyKycDecision } from '../kyc-review-decision.js';
import {
  ALL_VERIFICATION_METHODS,
  VERIFICATION_METHOD_CATALOG,
  loadOperatorVerificationPolicy,
  saveOperatorVerificationPolicy,
  type VerificationMethodId,
  type VerificationRequirement,
} from '../verification-config.js';

export interface KycReviewCase {
  reviewId: string;
  userId: string;
  userName: string;
  userEmail: string;
  registeredBirthDate: string;
  createdAt: string;
  status: 'pending' | 'approved' | 'rejected' | 'needs_info';
  method?: string;
  submittedInfo?: string;
  reasonsForManual: string[];
  metrics: { faceDistance?: number; livenessPassed?: boolean; livenessScore?: number; ocrExtractedName?: string; ocrExtractedNumber?: string };
  imageUrls: { selfie: string; docFront: string; docBack?: string };
  reviewedBy?: string;
  reviewedAt?: string;
  adminNotes?: string;
}

type KycPhotos = { selfie: string; docFront: string; docBack?: string };

export class KycPanel implements SuperAdminPanel {
  // --- Estado de paginación de la cola KYC (cursor de Firestore) ---
  private lastDoc: QueryDocumentSnapshot | null = null;
  private shown = 0;
  private total: number | null = null;
  private lastPageSize = 0;
  private loading = false;
  private readonly pageSize = 10;

  // Fotos Base64 fuera del DOM: se sirven solo bajo demanda.
  private readonly photos = new Map<string, KycPhotos>();

  async render(stage: HTMLElement): Promise<void> {
    stage.innerHTML = this.shell();
    this.bindQueueEvents();
    void this.loadPolicyCard();
    await this.loadQueue();
  }

  async refresh(): Promise<void> {
    await this.loadQueue();
  }

  // ==========================================================================
  // Plantilla del módulo
  // ==========================================================================
  private shell(): string {
    return `
      <div class="sa-module-grid">

        <!-- Cola de revisión -->
        <section class="sa-panel-card" style="display:flex; flex-direction:column; gap:16px; min-height:420px;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap;">
            <div>
              <h4 style="font-family:var(--font-display); font-size:17px; color:var(--papel); margin:0;">🛡️ Cola de verificación manual</h4>
              <p style="font-size:12px; color:var(--humo); margin:4px 0 0;">
                Casos escalados por el motor biométrico que requieren una decisión humana antes de habilitar la reserva.
              </p>
            </div>
            <span id="sa-kyc-total" style="font-size:10.5px; font-family:var(--font-mono); color:#79D3AC; background:rgba(121,211,172,0.1); border:1px solid rgba(121,211,172,0.3); border-radius:999px; padding:4px 10px; white-space:nowrap;">Escaneando…</span>
          </div>

          <div id="sa-kyc-list" style="display:flex; flex-direction:column; gap:12px; flex:1;">
            <p style="font-size:12px; color:var(--humo);">Cargando cola KYC…</p>
          </div>

          <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding-top:12px; border-top:1px dashed var(--linea); flex-wrap:wrap;">
            <span id="sa-kyc-count" style="font-size:11px; color:var(--humo); font-family:var(--font-mono);">Mostrando 0 de 0 casos pendientes</span>
            <button class="btn" id="sa-kyc-more" style="font-size:11px; padding:6px 12px; display:none; flex:0 0 auto; width:auto;">➕ Cargar más casos (10 más)</button>
          </div>
        </section>

        <!-- Política de verificación configurable por el operador -->
        <section class="sa-panel-card" id="sa-verif-policy" style="display:flex; flex-direction:column; gap:14px;">
          <div>
            <h4 style="font-family:var(--font-display); font-size:16px; color:var(--papel); margin:0;">⚙️ Política de verificación (operador)</h4>
            <p style="font-size:12px; color:var(--humo); margin:4px 0 0; line-height:1.5;">Regla por defecto para eventos sin política propia. El catálogo nunca se bloquea.</p>
          </div>
          <div class="sa-verif-field">
            <label class="sa-verif-label" for="sa-verif-requirement">Requisito por defecto</label>
            <select id="sa-verif-requirement" class="ronda-input-premium">
              <option value="not_required">No requerida</option>
              <option value="at_door">Validación en puerta</option>
              <option value="required_before_booking">Requerida antes de reservar</option>
            </select>
          </div>
          <div class="sa-verif-field">
            <span class="sa-verif-label">Métodos permitidos</span>
            <div id="sa-verif-methods" style="display:flex; flex-direction:column; gap:6px;">
              ${ALL_VERIFICATION_METHODS.map((m) => `<label class="sa-verif-method-item"><input type="checkbox" value="${m}" class="sa-verif-method"/><span class="sa-verif-method-icon">${VERIFICATION_METHOD_CATALOG[m].icon}</span><span>${escapeHtml(VERIFICATION_METHOD_CATALOG[m].label)}</span></label>`).join('')}
            </div>
          </div>
          <div class="sa-verif-field">
            <label class="sa-verif-label" for="sa-verif-instructions">Instrucciones visibles al cliente</label>
            <textarea id="sa-verif-instructions" class="ronda-input-premium" rows="3" maxlength="400" placeholder="Instrucciones visibles al cliente"></textarea>
          </div>
          <div class="sa-verif-footer">
            <span id="sa-verif-meta" style="font-size:10.5px; color:var(--humo); font-family:var(--font-mono);">Cargando…</span>
            <button class="btn ambar" id="sa-verif-save" style="font-size:11px; padding:8px 14px; flex:0 0 auto; width:auto;">Guardar política</button>
          </div>
        </section>

        <!-- Protocolo de revisión -->
        <aside class="sa-panel-card" style="display:flex; flex-direction:column; gap:14px;">
          <h4 style="font-family:var(--font-display); font-size:15px; color:var(--papel); margin:0;">📋 Protocolo de revisión</h4>
          <ol style="margin:0; padding-left:18px; font-size:12px; color:var(--humo); line-height:1.75;">
            <li>La selfie y la cédula deben corresponder a la misma persona.</li>
            <li>La fecha de nacimiento registrada debe coincidir con el documento.</li>
            <li>Rechaza documentos vencidos, recortados o ilegibles.</li>
          </ol>
          <div style="border:1px dashed rgba(240,168,48,0.35); background:rgba(240,168,48,0.06); border-radius:10px; padding:12px; font-size:11.5px; color:var(--humo); line-height:1.6;">
            <b style="color:var(--luz);">Aprobar</b> eleva al usuario a <b style="color:var(--papel);">Tier 2</b> y desbloquea reservas.
            <b style="color:#ff8ca8;">Rechazar</b> archiva el caso con el motivo indicado y conserva la auditoría.
          </div>
          <div style="font-size:10.5px; color:var(--humo); font-family:var(--font-mono); border-top:1px dashed var(--linea); padding-top:12px; line-height:1.6;">
            La cola se pagina de 10 en 10 para cuidar la cuota de Firestore.
          </div>
        </aside>

      </div>
    `;
  }

  // ==========================================================================
  // Carga y paginación
  // ==========================================================================
  private async loadPolicyCard(): Promise<void> {
    const meta = document.getElementById('sa-verif-meta');
    try {
      const policy = await loadOperatorVerificationPolicy(true);
      const sel = document.getElementById('sa-verif-requirement') as HTMLSelectElement | null;
      if (sel) sel.value = policy.requirement;
      document.querySelectorAll<HTMLInputElement>('.sa-verif-method').forEach((cb) => {
        cb.checked = policy.allowedMethods.includes(cb.value as VerificationMethodId);
      });
      const ta = document.getElementById('sa-verif-instructions') as HTMLTextAreaElement | null;
      if (ta) ta.value = policy.instructions || '';
      if (meta) meta.textContent = policy.updatedAt ? `Actualizada ${policy.updatedAt.slice(0, 16).replace('T', ' ')}` : 'Política por defecto';
    } catch (e) {
      console.warn('[KycPanel] No se pudo cargar la política:', e);
      if (meta) meta.textContent = '⚠️ Error cargando política';
    }
    document.getElementById('sa-verif-save')?.addEventListener('click', () => void this.savePolicy());
  }

  private async savePolicy(): Promise<void> {
    const btn = document.getElementById('sa-verif-save') as HTMLButtonElement | null;
    const actor = Auth.currentUser?.uid;
    if (!actor) return;
    const requirement = ((document.getElementById('sa-verif-requirement') as HTMLSelectElement | null)?.value || 'at_door') as VerificationRequirement;
    const allowedMethods = Array.from(document.querySelectorAll<HTMLInputElement>('.sa-verif-method'))
      .filter((cb) => cb.checked)
      .map((cb) => cb.value as VerificationMethodId);
    if (allowedMethods.length === 0) {
      await RondaDialog.alert({ title: 'Política inválida', message: 'Habilita al menos un método de verificación.', icon: '⚠️', type: 'danger' });
      return;
    }
    const instructions = (document.getElementById('sa-verif-instructions') as HTMLTextAreaElement | null)?.value || '';
    if (btn) { btn.disabled = true; btn.textContent = 'Guardando…'; }
    try {
      const saved = await saveOperatorVerificationPolicy({ requirement, allowedMethods, instructions }, actor);
      const meta = document.getElementById('sa-verif-meta');
      if (meta) meta.textContent = `Actualizada ${saved.updatedAt?.slice(0, 16).replace('T', ' ')}`;
    } catch (e) {
      console.error('[KycPanel] Error guardando política:', e);
      await RondaDialog.alert({ title: 'Error', message: 'No se pudo guardar la política.', icon: '⚠️', type: 'danger' });
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Guardar política'; }
    }
  }

  private bindQueueEvents(): void {
    document.getElementById('sa-kyc-more')?.addEventListener('click', () => void this.loadQueue({ append: true }));
    // Delegación estable: sobrevive a los re-renders de paginación.
    const list = document.getElementById('sa-kyc-list');
    if (list) this.bindCardActions(list);
  }

  private async loadQueue(opts: { append?: boolean } = {}): Promise<void> {
    const list = document.getElementById('sa-kyc-list');
    if (!list) return;
    // Guard anti-spam: una sola lectura en vuelo para no quemar cuota Spark.
    if (this.loading) return;
    const append = opts.append === true && this.lastDoc !== null;
    this.loading = true;
    this.setRefreshState(true);
    try {
      if (!append) {
        this.lastDoc = null;
        this.shown = 0;
        list.innerHTML = `<p style="font-size:12px; color:var(--humo);">Cargando cola…</p>`;
        // Conteo total de pendientes (lectura agregada barata) para el contador.
        try {
          const agg = await getCountFromServer(query(collection(RondaServices.db, 'kycReviews'), where('status', '==', 'pending')));
          this.total = agg.data().count;
        } catch (e) {
          console.warn('[KycPanel] No se pudo contar la cola KYC:', e);
          this.total = null;
        }
      }

      const base = query(collection(RondaServices.db, 'kycReviews'), where('status', '==', 'pending'), limit(this.pageSize));
      const q = append && this.lastDoc ? query(base, startAfter(this.lastDoc)) : base;
      const snap = await getDocs(q);

      const cases: KycReviewCase[] = [];
      snap.forEach((d) => {
        const raw = d.data() as Partial<KycReviewCase> & {
          reason?: string;
          distance?: number;
          livenessPassed?: boolean;
          ocrHits?: string[];
          selfieDataUrl?: string;
          documentDataUrl?: string;
        };
        cases.push({
          ...raw,
          userName: raw.userName || '',
          userEmail: raw.userEmail || '',
          registeredBirthDate: raw.registeredBirthDate || '',
          reasonsForManual: raw.reasonsForManual || [raw.reason, ...(raw.ocrHits || [])].filter(Boolean),
          metrics: raw.metrics || {
            ...(typeof raw.distance === 'number' ? { faceDistance: raw.distance } : {}),
            livenessPassed: raw.livenessPassed ?? false
          },
          imageUrls: raw.imageUrls || {
            selfie: raw.selfieDataUrl || '',
            docFront: raw.documentDataUrl || ''
          },
          reviewId: d.id
        } as KycReviewCase);
      });

      // Cursor para la siguiente página.
      this.lastDoc = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : this.lastDoc;
      this.lastPageSize = cases.length;

      // Purga automática de retención máxima (30 días calendario — Ley 1581):
      // cualquier caso pendiente vencido se purga antes de exponer fotografías en memoria.
      const MAX_PENDING_MS = 30 * 24 * 60 * 60 * 1000;
      const reviewerUid = Auth.currentUser?.uid || '';
      const activeCases: KycReviewCase[] = [];
      for (const c of cases) {
        const createdMs = c.createdAt ? Date.parse(c.createdAt) : NaN;
        if (reviewerUid && Number.isFinite(createdMs) && Date.now() - createdMs > MAX_PENDING_MS) {
          try {
            await applyKycDecision(RondaServices.db, {
              reviewId: c.reviewId,
              userId: c.userId,
              reviewerUid,
              decision: 'rejected',
              adminNotes: 'expired_30d_retention_purge'
            });
            if (this.total !== null) this.total = Math.max(0, this.total - 1);
            continue;
          } catch (purgeErr) {
            console.warn('[KycPanel] No se pudo purgar caso vencido (>30d):', c.reviewId, purgeErr);
          }
        }
        activeCases.push(c);
      }

      // Fotos Base64 fuera del DOM: solo se guardan en memoria para casos vigentes.
      activeCases.forEach((c) => {
        if (c.imageUrls) this.photos.set(c.reviewId, c.imageUrls);
      });

      if (activeCases.length === 0 && !append) {
        list.innerHTML = `
          <div style="text-align:center; padding:32px 16px; background:rgba(243,237,226,0.02); border:1px solid rgba(121,211,172,0.18); border-radius:12px;">
            <span style="font-size:26px; display:block; margin-bottom:6px;">✅</span>
            <b style="color:var(--papel); font-size:13px; display:block;">Sin casos pendientes</b>
            <span style="font-size:11px; color:var(--humo); display:block; margin-top:2px;">No hay verificaciones manuales esperando revisión.</span>
          </div>
        `;
      } else if (activeCases.length > 0) {
        const html = activeCases.map((c) => this.renderCard(c)).join('');
        if (append) list.insertAdjacentHTML('beforeend', html);
        else list.innerHTML = html;
        this.bindCardActions(list);
      }

      this.shown += activeCases.length;
      this.updateFooter();
    } catch (err) {
      console.error('[KycPanel] Error cargando kycReviews:', err);
      if (!append) list.innerHTML = `<p style="font-size:12px; color:var(--vino);">⚠️ No se pudo cargar la cola KYC.</p>`;
    } finally {
      this.loading = false;
      this.setRefreshState(false);
    }
  }

  private updateFooter(): void {
    const countEl = document.getElementById('sa-kyc-count');
    const totalEl = document.getElementById('sa-kyc-total');
    const moreBtn = document.getElementById('sa-kyc-more') as HTMLButtonElement | null;

    if (countEl) {
      countEl.textContent = this.total === null
        ? `Mostrando ${this.shown} casos pendientes`
        : `Mostrando ${this.shown} de ${this.total} casos pendientes`;
    }
    if (totalEl) {
      totalEl.textContent = this.total === null ? `${this.shown} en pantalla` : `${this.total} pendientes`;
    }
    if (moreBtn) {
      const hasMore = this.lastDoc !== null
        && this.lastPageSize >= this.pageSize
        && (this.total === null || this.shown < this.total);
      moreBtn.style.display = hasMore ? '' : 'none';
      moreBtn.disabled = false;
      moreBtn.textContent = '➕ Cargar más casos (10 más)';
    }
  }

  /** El botón de refresco vive en la cabecera del shell (`#sa-kyc-refresh`). */
  private setRefreshState(loading: boolean): void {
    const btn = document.getElementById('sa-kyc-refresh') as HTMLButtonElement | null;
    if (!btn) return;
    btn.disabled = loading;
    btn.innerHTML = loading ? '<span class="sa-spin">↻</span> Cargando…' : '↻ Actualizar cola';
  }

  // ==========================================================================
  // Tarjetas de caso
  // ==========================================================================
  private bindCardActions(list: HTMLElement): void {
    if (list.dataset.bound === '1') return;
    list.dataset.bound = '1';

    list.addEventListener('click', (e) => {
      const target = (e.target as HTMLElement).closest('.sa-kyc-approve, .sa-kyc-reject, .sa-kyc-needinfo, .sa-kyc-photos-toggle') as HTMLElement | null;
      if (!target || !list.contains(target)) return;

      if (target.classList.contains('sa-kyc-photos-toggle')) {
        this.togglePhotos(target);
        return;
      }

      const card = target.closest('article');
      if (!card || target.dataset.busy === '1') return;
      // Bloquear doble clic inmediatamente (todos los botones de decisión de la tarjeta).
      card.querySelectorAll<HTMLButtonElement>('.sa-kyc-approve, .sa-kyc-reject, .sa-kyc-needinfo').forEach((b) => {
        b.dataset.busy = '1';
        b.disabled = true;
        b.textContent = 'Procesando…';
      });

      const reviewId = target.getAttribute('data-review') || '';
      if (target.classList.contains('sa-kyc-approve')) {
        void this.approveCase(reviewId, target.getAttribute('data-user') || '', card);
      } else if (target.classList.contains('sa-kyc-needinfo')) {
        void this.needInfoCase(reviewId, target.getAttribute('data-user') || '', card);
      } else {
        void this.rejectCase(reviewId, target.getAttribute('data-user') || '', card);
      }
    });
  }

  /** Re-habilita los botones tras un fallo para permitir reintento. */
  private releaseCard(card: Element): void {
    const approveBtn = card.querySelector('.sa-kyc-approve') as HTMLButtonElement | null;
    const rejectBtn = card.querySelector('.sa-kyc-reject') as HTMLButtonElement | null;
    if (approveBtn) {
      approveBtn.disabled = false;
      delete approveBtn.dataset.busy;
      approveBtn.textContent = '✅ Aprobar Tier 2';
    }
    if (rejectBtn) {
      rejectBtn.disabled = false;
      delete rejectBtn.dataset.busy;
      rejectBtn.textContent = '✕ Rechazar';
    }
    const infoBtn = card.querySelector('.sa-kyc-needinfo') as HTMLButtonElement | null;
    if (infoBtn) {
      infoBtn.disabled = false;
      delete infoBtn.dataset.busy;
      infoBtn.textContent = '📝 Pedir info';
    }
  }

  /** Las fotos Base64 se sirven solo al expandir la tarjeta. */
  private togglePhotos(btn: HTMLElement): void {
    const card = btn.closest('article');
    if (!card) return;
    const reviewId = btn.getAttribute('data-review') || '';
    const holder = card.querySelector('.sa-kyc-photos') as HTMLElement | null;
    if (!holder) return;

    if (holder.childElementCount > 0) {
      // Colapsar: liberar nodos de imagen del DOM.
      holder.innerHTML = '';
      holder.style.display = 'none';
      btn.textContent = '[👁️ Ver Fotografías KYC]';
      return;
    }

    const imgs = this.photos.get(reviewId);
    if (!imgs) {
      btn.textContent = '[⚠️ Fotos no disponibles]';
      return;
    }
    const fig = (label: string, src?: string) => src
      ? `<figure style="margin:0; contain:content;"><figcaption style="font-size:10px; color:var(--humo);">${label}</figcaption><img src="${escapeHtml(src)}" alt="${label}" loading="lazy" style="width:100%; border-radius:8px; border:1px solid var(--linea);"/></figure>`
      : '';
    holder.innerHTML =
      fig('SELFIE', imgs.selfie) + fig('DOC FRENTE', imgs.docFront) + fig('DOC REVERSO', imgs.docBack);
    holder.style.display = 'grid';
    btn.textContent = '[🙈 Ocultar Fotografías]';
  }

  private renderCard(c: KycReviewCase): string {
    const dist = typeof c.metrics?.faceDistance === 'number' ? c.metrics.faceDistance : null;
    const sim = dist === null ? '—' : Math.max(0, Math.min(100, Math.round((1 - Math.min(dist, 1)) * 100))) + '%';
    const reasons = (c.reasonsForManual || []).map((r) => escapeHtml(r)).join(', ') || '—';
    const photoCount = [c.imageUrls?.selfie, c.imageUrls?.docFront, c.imageUrls?.docBack].filter(Boolean).length;
    const methodId = (c.method || 'biometric_selfie') as VerificationMethodId;
    const methodMeta = VERIFICATION_METHOD_CATALOG[methodId];
    const methodLabel = methodMeta ? `${methodMeta.icon} ${methodMeta.label}` : escapeHtml(c.method || '—');
    const infoHtml = c.submittedInfo
      ? `<div style="font-size:11.5px; color:var(--papel); background:rgba(243,237,226,.04); border:1px dashed var(--linea); border-radius:8px; padding:8px; margin-bottom:10px; word-break:break-word;">📎 ${escapeHtml(c.submittedInfo)}</div>`
      : '';
    const photosHtml = photoCount > 0
      ? `<button type="button" class="btn sa-kyc-photos-toggle" data-review="${escapeHtml(c.reviewId)}" style="font-size:11px; padding:8px 12px; margin-bottom:10px; flex:0 0 auto; width:auto;">[👁️ Ver Fotografías KYC (${photoCount})]</button>
      <div class="sa-kyc-photos" style="display:none; grid-template-columns:repeat(auto-fit,minmax(140px,1fr)); gap:10px; margin-bottom:10px; contain:content;"></div>`
      : `<div style="font-size:11px; color:var(--humo); margin-bottom:10px;">Solicitud sin archivos adjuntos (minimización de datos).</div>`;

    return `<article style="border:1px solid var(--linea); border-radius:12px; padding:14px; background:rgba(243,237,226,.03);">
      <div style="display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
        <div>
          <b style="color:var(--papel); font-size:13px;">${escapeHtml(c.userName || c.userId)}</b>
          <div style="font-size:11px; color:var(--humo); font-family:var(--font-mono);">${escapeHtml(c.userEmail || '')} · ${escapeHtml(c.createdAt || '')}</div>
          <div style="font-size:11px; color:var(--luz);">Método: ${methodLabel}</div>
          <div style="font-size:11px; color:var(--humo);">Motivos: ${reasons}</div>
        </div>
        <div style="font-size:11px; color:var(--luz); font-family:var(--font-mono); text-align:right;">
          distancia: <b>${dist ?? '—'}</b><br/>similitud: <b>${sim}</b><br/>liveness: <b>${c.metrics?.livenessPassed === true ? 'Superada' : c.metrics?.livenessPassed === false ? 'No superada' : c.metrics?.livenessScore ?? '—'}</b>
        </div>
      </div>
      ${infoHtml}
      ${photosHtml}
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button class="btn ambar sa-kyc-approve" data-review="${escapeHtml(c.reviewId)}" data-user="${escapeHtml(c.userId)}" style="font-size:11px; padding:9px 14px; font-weight:700; flex:0 0 auto; width:auto;">✅ Aprobar Tier 2</button>
        <button class="btn sa-kyc-reject" data-review="${escapeHtml(c.reviewId)}" data-user="${escapeHtml(c.userId)}" style="font-size:11px; padding:9px 14px; border-color:var(--vino); flex:0 0 auto; width:auto;">✕ Rechazar</button>
        <button class="btn sa-kyc-needinfo" data-review="${escapeHtml(c.reviewId)}" data-user="${escapeHtml(c.userId)}" style="font-size:11px; padding:9px 14px; flex:0 0 auto; width:auto;">📝 Pedir info</button>
      </div>
    </article>`;
  }

  // ==========================================================================
  // Decisiones
  // ==========================================================================
  private async notifyUserByEmail(
    userId: string,
    subject: string,
    title: string,
    bodyHtml: string
  ): Promise<void> {
    try {
      const targetUser = await DB.getUser(userId);
      if (!targetUser?.email) return;
      const greeting = `<p>Hola <strong>${escapeHtml(targetUser.name || 'Miembro RONDA')}</strong>,</p>`;
      await sendRondaEmailSafe({
        to: targetUser.email,
        subject,
        html: buildRondaEmailHtml(title, `${greeting}${bodyHtml}`)
      });
    } catch {
      // Notificación secundaria: no debe bloquear la decisión KYC.
    }
  }

  private async approveCase(reviewId: string, userId: string, card?: Element): Promise<void> {
    if (!reviewId || !userId) { if (card) this.releaseCard(card); return; }
    try {
      const reviewer = Auth.currentUser?.uid;
      if (!reviewer) throw new Error('Se requiere una sesión staff autenticada.');
      await applyKycDecision(RondaServices.db, { reviewId, userId, reviewerUid: reviewer, decision: 'approved' });
      void this.notifyUserByEmail(
        userId,
        'Verificación de identidad aprobada — RONDA',
        '¡Tu verificación KYC fue aprobada!',
        '<p>Tu identidad ha sido verificada y tu cuenta ahora cuenta con acceso <strong>Tier 2</strong> en RONDA.</p>'
      );
      this.photos.delete(reviewId);
      if (this.total !== null) this.total = Math.max(0, this.total - 1);
      await RondaDialog.alert({ title: 'KYC Aprobado', message: 'Usuario elevado a Tier 2. Datos biométricos del caso purgados; auditoría conservada.', icon: '✅' });
      await this.loadQueue();
    } catch (err) {
      console.error('[KycPanel] Error aprobando KYC:', err);
      if (card) this.releaseCard(card);
      await RondaDialog.alert({ title: 'Error', message: 'No se pudo aprobar el caso.', icon: '⚠️', type: 'danger' });
    }
  }

  private async needInfoCase(reviewId: string, userId: string, card?: Element): Promise<void> {
    if (!reviewId || !userId) { if (card) this.releaseCard(card); return; }
    const note = await RondaDialog.prompt({
      title: 'Solicitar información adicional',
      message: 'Indica qué debe aportar el usuario (visible para él):',
      placeholder: 'Ej. Enlace de LinkedIn público o empresa actual',
      defaultValue: '',
      confirmText: 'Enviar solicitud',
      cancelText: 'Cancelar',
    });
    if (note === null || !note.trim()) { if (card) this.releaseCard(card); return; }
    try {
      const reviewer = Auth.currentUser?.uid;
      if (!reviewer) throw new Error('Se requiere una sesión staff autenticada.');
      await applyKycDecision(RondaServices.db, { reviewId, userId, reviewerUid: reviewer, decision: 'needs_info', adminNotes: note.trim().slice(0, 400) });
      void this.notifyUserByEmail(
        userId,
        'Necesitamos información adicional — Verificación RONDA',
        'Tu verificación requiere un paso adicional',
        `<p>Nuestro equipo solicitó información adicional para completar tu verificación:</p><p><strong>${escapeHtml(note.trim().slice(0, 400))}</strong></p><p>Ingresa a la app para actualizar y reenviar tu solicitud.</p>`
      );
      this.photos.delete(reviewId);
      if (this.total !== null) this.total = Math.max(0, this.total - 1);
      await RondaDialog.alert({ title: 'Información solicitada', message: 'El usuario verá la nota y podrá reenviar su solicitud.', icon: '📝' });
      await this.loadQueue();
    } catch (err) {
      console.error('[KycPanel] Error solicitando info:', err);
      if (card) this.releaseCard(card);
      await RondaDialog.alert({ title: 'Error', message: 'No se pudo registrar la solicitud.', icon: '⚠️', type: 'danger' });
    }
  }

  private async rejectCase(reviewId: string, userId: string, card?: Element): Promise<void> {
    if (!reviewId || !userId) { if (card) this.releaseCard(card); return; }
    const rawReason = await RondaDialog.prompt({
      title: 'Rechazar caso KYC',
      message: 'Motivo del rechazo (opcional):',
      placeholder: 'documento_no_reconocido',
      defaultValue: 'documento_no_reconocido',
      confirmText: 'Rechazar',
      cancelText: 'Cancelar',
      type: 'danger',
    });
    if (rawReason === null) {
      // Cancelado por el usuario: abortar y re-habilitar para permitir reintento.
      if (card) this.releaseCard(card);
      return;
    }
    try {
      const reviewer = Auth.currentUser?.uid;
      if (!reviewer) throw new Error('Se requiere una sesión staff autenticada.');
      await applyKycDecision(RondaServices.db, { reviewId, userId, reviewerUid: reviewer, decision: 'rejected', adminNotes: rawReason });
      void this.notifyUserByEmail(
        userId,
        'Actualización sobre tu verificación de identidad — RONDA',
        'No pudimos aprobar tu verificación KYC',
        `<p>Tu solicitud de verificación fue rechazada.</p>${rawReason ? `<p><strong>Motivo:</strong> ${escapeHtml(rawReason)}</p>` : ''}<p>Puedes intentar de nuevo desde tu perfil en la app.</p>`
      );
      this.photos.delete(reviewId);
      if (this.total !== null) this.total = Math.max(0, this.total - 1);
      await RondaDialog.alert({ title: 'KYC Rechazado', message: 'Caso marcado como rechazado. Datos biométricos purgados; auditoría conservada.', icon: '✕' });
      await this.loadQueue();
    } catch (err) {
      console.error('[KycPanel] Error rechazando KYC:', err);
      if (card) this.releaseCard(card);
      await RondaDialog.alert({ title: 'Error', message: 'No se pudo rechazar el caso.', icon: '⚠️', type: 'danger' });
    }
  }
}
