/**
 * nequi-payments-panel.ts — Módulo independiente "Historial y Verificación de Pagos"
 * del panel SuperAdmin.
 *
 * Responsabilidades:
 *  - Suscripción en tiempo real a `paymentReviews` vía `DB.subscribeToPaymentReviews`.
 *  - Micro-KPIs en vivo: Pendientes, Monto pendiente, Aprobados (recaudado), Rechazados.
 *  - Filtros por estado (Todos / Pendientes / Aprobados / Rechazados) + buscador.
 *  - Historial completo de pagos con fechas de envío y resolución, referencia y comprobante.
 *  - Modal/lightbox de inspección del comprobante con acciones Aprobar / Rechazar que
 *    llaman a `DB.resolveNequiPaymentReview` (actualización transaccional de `paymentReviews` y `users`).
 *  - Exportación a CSV del historial filtrado.
 */
import { DB, type NequiPaymentReview } from '../db.js';
import { RondaDialog } from '../dialog.js';
import { Auth } from '../auth.js';
import { escapeHtml, formatDateTime } from '../utils.js';
import { formatCop as formatCopSafe, toNonNegativeNumber } from '../utils/number-format.js';
import { matchesSearchQuery } from '../utils/panel-filters.js';
import { buildRondaEmailHtml, sendRondaEmailSafe } from '../services/mailer.js';
import type { SuperAdminPanel } from './context.js';

export type PaymentsStatusFilter = 'all' | 'pending' | 'approved' | 'rejected';

function formatCop(amount: unknown): string {
  return formatCopSafe(amount, { suffix: false });
}

function isSafeImageDataUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  return /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(url.trim());
}

export class NequiPaymentsPanel implements SuperAdminPanel {
  private unsubscribe: (() => void) | null = null;
  private allReviews: NequiPaymentReview[] = [];
  private statusFilter: PaymentsStatusFilter = 'all';
  private searchQuery = '';
  private stageEl: HTMLElement | null = null;
  private loading = true;

  async render(stage: HTMLElement): Promise<void> {
    this.stageEl = stage;
    this.loading = true;
    stage.innerHTML = this.shell();
    this.bindShellEvents();
    this.startRealtimeSubscription();
  }

  async refresh(): Promise<void> {
    this.destroy();
    this.loading = true;
    this.renderList();
    this.startRealtimeSubscription();
  }

  destroy(): void {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
  }

  private startRealtimeSubscription(): void {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }

    const liveBadge = document.getElementById('sa-payments-live-badge');
    if (liveBadge) {
      liveBadge.textContent = '● Conectando en tiempo real…';
      liveBadge.style.color = '#f0a830';
    }

    this.unsubscribe = DB.subscribeToPaymentReviews(
      (reviews) => {
        this.allReviews = reviews;
        this.loading = false;
        this.updateKpis();
        this.renderList();
        const badge = document.getElementById('sa-payments-live-badge');
        if (badge) {
          badge.textContent = `● Sincronizado en tiempo real (${reviews.length} registros)`;
          badge.style.color = '#79D3AC';
        }
      },
      (err) => {
        console.error('[NequiPaymentsPanel] Error en suscripción en vivo:', err);
        this.loading = false;
        const listEl = document.getElementById('nequi-payments-list');
        if (listEl) {
          listEl.innerHTML = `
            <div style="padding:28px; text-align:center; color:#ff8ca8; font-size:12.5px;">
              ⚠️ No se pudo conectar al historial de pagos: ${escapeHtml(err.message || 'Error de permisos')}
            </div>
          `;
        }
      }
    );
  }

  private shell(): string {
    return `
      <div class="nequi-payments-panel" style="display:flex; flex-direction:column; gap:18px;">
        <!-- KPIs Superiores -->
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:12px;">
          <div style="background:rgba(240,168,48,0.08); border:1px solid rgba(240,168,48,0.28); border-radius:14px; padding:16px;">
            <div style="font-size:10.5px; font-family:var(--font-mono); color:var(--luz); text-transform:uppercase; letter-spacing:0.08em; margin-bottom:6px;">⏳ Pendientes</div>
            <div id="nequi-kpi-pending" style="font-size:26px; font-weight:700; color:var(--papel); font-family:var(--font-display);">0</div>
            <div id="nequi-kpi-pending-cop" style="font-size:11px; color:var(--humo); font-family:var(--font-mono); margin-top:4px;">$0 COP por verificar</div>
          </div>

          <div style="background:rgba(121,211,172,0.08); border:1px solid rgba(121,211,172,0.28); border-radius:14px; padding:16px;">
            <div style="font-size:10.5px; font-family:var(--font-mono); color:#79D3AC; text-transform:uppercase; letter-spacing:0.08em; margin-bottom:6px;">✅ Aprobados</div>
            <div id="nequi-kpi-approved" style="font-size:26px; font-weight:700; color:var(--papel); font-family:var(--font-display);">0</div>
            <div id="nequi-kpi-approved-cop" style="font-size:11px; color:#79D3AC; font-family:var(--font-mono); margin-top:4px;">$0 COP recaudados</div>
          </div>

          <div style="background:rgba(239,68,68,0.08); border:1px solid rgba(239,68,68,0.25); border-radius:14px; padding:16px;">
            <div style="font-size:10.5px; font-family:var(--font-mono); color:#ff8ca8; text-transform:uppercase; letter-spacing:0.08em; margin-bottom:6px;">✕ Rechazados</div>
            <div id="nequi-kpi-rejected" style="font-size:26px; font-weight:700; color:var(--papel); font-family:var(--font-display);">0</div>
            <div style="font-size:11px; color:var(--humo); font-family:var(--font-mono); margin-top:4px;">Comprobantes rechazados</div>
          </div>

          <div style="background:rgba(243,237,226,0.03); border:1px solid var(--linea); border-radius:14px; padding:16px;">
            <div style="font-size:10.5px; font-family:var(--font-mono); color:var(--humo); text-transform:uppercase; letter-spacing:0.08em; margin-bottom:6px;">📒 Total Historial</div>
            <div id="nequi-kpi-total" style="font-size:26px; font-weight:700; color:var(--papel); font-family:var(--font-display);">0</div>
            <div style="font-size:11px; color:var(--humo); font-family:var(--font-mono); margin-top:4px;">Transacciones registradas</div>
          </div>
        </div>

        <!-- Filtros y búsqueda -->
        <div style="padding:14px 16px; background:rgba(243,237,226,0.03); border:1px solid rgba(243,237,226,0.08); border-radius:14px; display:flex; gap:10px; align-items:center; flex-wrap:wrap; justify-content:space-between;">
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap; flex:1;">
            <select id="nequi-payments-status-filter" class="ronda-input" style="margin-bottom:0; max-width:190px; font-size:12px; padding:8px 12px;">
              <option value="all" ${this.statusFilter === 'all' ? 'selected' : ''}>📒 Todos los estados</option>
              <option value="pending" ${this.statusFilter === 'pending' ? 'selected' : ''}>⏳ Pendientes</option>
              <option value="approved" ${this.statusFilter === 'approved' ? 'selected' : ''}>✅ Aprobados</option>
              <option value="rejected" ${this.statusFilter === 'rejected' ? 'selected' : ''}>✕ Rechazados</option>
            </select>
            <input
              type="text"
              id="nequi-payments-search"
              class="ronda-input"
              value="${escapeHtml(this.searchQuery)}"
              style="margin-bottom:0; max-width:300px; font-size:12px; padding:8px 12px;"
              placeholder="🔍 Buscar por referencia, nombre, correo o bar…"
            >
          </div>
          <div style="display:flex; gap:8px; align-items:center;">
            <button class="btn" id="nequi-payments-export-csv" style="padding:8px 14px; font-size:11.5px; background:rgba(243,237,226,0.06); border:1px solid var(--linea); color:var(--papel);">
              📥 Exportar CSV
            </button>
          </div>
        </div>

        <!-- Tabla de historial de pagos -->
        <div style="background:rgba(20,15,26,0.85); border:1px solid var(--linea); border-radius:16px; overflow:hidden;">
          <div style="overflow-x:auto;">
            <table style="width:100%; border-collapse:collapse; text-align:left; font-size:12.5px;">
              <thead>
                <tr style="border-bottom:1px solid rgba(243,237,226,0.1); background:rgba(243,237,226,0.03); font-family:var(--font-mono); font-size:10.5px; color:var(--humo); text-transform:uppercase;">
                  <th style="padding:12px 14px;">Referencia</th>
                  <th style="padding:12px 14px;">Asistente</th>
                  <th style="padding:12px 14px;">Evento / Bar</th>
                  <th style="padding:12px 14px;">Monto</th>
                  <th style="padding:12px 14px;">Estado</th>
                  <th style="padding:12px 14px;">Fechas</th>
                  <th style="padding:12px 14px; text-align:right;">Acciones</th>
                </tr>
              </thead>
              <tbody id="nequi-payments-list">
                <tr>
                  <td colspan="7" style="padding:36px; text-align:center; color:var(--humo); font-size:12.5px;">
                    ⏳ Cargando historial de pagos en tiempo real…
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  private bindShellEvents(): void {
    const statusSelect = document.getElementById('nequi-payments-status-filter') as HTMLSelectElement | null;
    statusSelect?.addEventListener('change', () => {
      this.statusFilter = (statusSelect.value as PaymentsStatusFilter) || 'all';
      this.renderList();
    });

    const searchInput = document.getElementById('nequi-payments-search') as HTMLInputElement | null;
    searchInput?.addEventListener('input', () => {
      this.searchQuery = searchInput.value;
      this.renderList();
    });

    document.getElementById('nequi-payments-export-csv')?.addEventListener('click', () => {
      this.exportCsv();
    });
  }

  private updateKpis(): void {
    const pending = this.allReviews.filter((r) => r.status === 'pending');
    const approved = this.allReviews.filter((r) => r.status === 'approved');
    const rejected = this.allReviews.filter((r) => r.status === 'rejected');

    const pendingCop = pending.reduce((sum, r) => sum + toNonNegativeNumber(r.amountCop), 0);
    const approvedCop = approved.reduce((sum, r) => sum + toNonNegativeNumber(r.amountCop), 0);

    const set = (id: string, text: string) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };

    set('nequi-kpi-pending', String(pending.length));
    set('nequi-kpi-pending-cop', `${formatCop(pendingCop)} COP por verificar`);
    set('nequi-kpi-approved', String(approved.length));
    set('nequi-kpi-approved-cop', `${formatCop(approvedCop)} COP recaudados`);
    set('nequi-kpi-rejected', String(rejected.length));
    set('nequi-kpi-total', String(this.allReviews.length));
  }

  private getFilteredReviews(): NequiPaymentReview[] {
    return this.allReviews.filter((r) => {
      if (this.statusFilter !== 'all' && r.status !== this.statusFilter) {
        return false;
      }
      return matchesSearchQuery(
        [r.reference, r.userName, r.userEmail, r.userPhone, r.venueName, r.eventId],
        this.searchQuery
      );
    });
  }

  private renderList(): void {
    const tbody = document.getElementById('nequi-payments-list');
    if (!tbody) return;

    if (this.loading) {
      tbody.innerHTML = `
        <tr>
          <td colspan="7" style="padding:36px; text-align:center; color:var(--humo); font-size:12.5px;">
            ⏳ Cargando historial de pagos en tiempo real…
          </td>
        </tr>
      `;
      return;
    }

    const items = this.getFilteredReviews();
    if (items.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="7" style="padding:36px; text-align:center; color:var(--humo); font-size:12.5px;">
            📒 No hay pagos que coincidan con los filtros actuales.
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = items
      .map((r) => {
        const statusBadge =
          r.status === 'approved'
            ? `<span style="font-size:10.5px; font-family:var(--font-mono); color:#79D3AC; background:rgba(121,211,172,0.12); padding:3px 9px; border-radius:999px;">✅ Aprobado</span>`
            : r.status === 'rejected'
            ? `<span style="font-size:10.5px; font-family:var(--font-mono); color:#ff8ca8; background:rgba(239,68,68,0.14); padding:3px 9px; border-radius:999px;">✕ Rechazado</span>`
            : `<span style="font-size:10.5px; font-family:var(--font-mono); color:#f0a830; background:rgba(240,168,48,0.14); padding:3px 9px; border-radius:999px;">⏳ Pendiente</span>`;

        const reasonHtml =
          r.status === 'rejected' && r.rejectionReason
            ? `<div style="font-size:10.5px; color:#ff8ca8; margin-top:4px; max-width:200px;">Motivo: ${escapeHtml(r.rejectionReason)}</div>`
            : '';

        const hasProof = isSafeImageDataUrl(r.proofImage);

        return `
          <tr style="border-bottom:1px solid rgba(243,237,226,0.06);">
            <td style="padding:13px 14px; font-family:var(--font-mono); font-weight:700; color:var(--luz); white-space:nowrap;">
              ${escapeHtml(r.reference || r.reviewId)}
            </td>
            <td style="padding:13px 14px;">
              <b style="color:var(--papel); display:block;">${escapeHtml(r.userName || 'Miembro RONDA')}</b>
              <span style="font-size:10.5px; color:var(--humo); font-family:var(--font-mono); display:block;">${escapeHtml(r.userEmail || '—')}</span>
              ${r.userPhone ? `<span style="font-size:10.5px; color:var(--humo); font-family:var(--font-mono);">${escapeHtml(r.userPhone)}</span>` : ''}
            </td>
            <td style="padding:13px 14px; color:var(--papel);">
              ${escapeHtml(r.venueName || 'Evento RONDA')}
              <div style="font-size:10px; color:var(--humo); font-family:var(--font-mono);">${escapeHtml(r.eventId || '')}</div>
            </td>
            <td style="padding:13px 14px; font-family:var(--font-mono); font-weight:700; color:var(--papel); white-space:nowrap;">
              ${formatCop(r.amountCop)}
            </td>
            <td style="padding:13px 14px;">
              ${statusBadge}
              ${reasonHtml}
            </td>
            <td style="padding:13px 14px; font-size:11px; color:var(--humo); font-family:var(--font-mono); white-space:nowrap;">
              <div>Envío: ${escapeHtml(formatDateTime(r.createdAt))}</div>
              ${r.resolvedAt ? `<div style="color:#79D3AC;">Resuelto: ${escapeHtml(formatDateTime(r.resolvedAt))}</div>` : ''}
            </td>
            <td style="padding:13px 14px; text-align:right; white-space:nowrap;">
              <div style="display:inline-flex; gap:6px; align-items:center;">
                ${
                  hasProof
                    ? `<button class="btn btn-nequi-inspect" data-review-id="${escapeHtml(r.reviewId)}" style="padding:6px 10px; font-size:11px; background:rgba(243,237,226,0.06); border:1px solid var(--linea); color:var(--papel);">🧾 Comprobante</button>`
                    : `<span style="font-size:10.5px; color:var(--humo); font-family:var(--font-mono);">Sin imagen</span>`
                }
                ${
                  r.status === 'pending'
                    ? `
                      <button class="btn ambar btn-nequi-approve" data-review-id="${escapeHtml(r.reviewId)}" style="padding:6px 10px; font-size:11px; font-weight:700;">✓ Aprobar</button>
                      <button class="btn btn-nequi-reject" data-review-id="${escapeHtml(r.reviewId)}" style="padding:6px 10px; font-size:11px; background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.35); color:#ff8ca8;">✕ Rechazar</button>
                    `
                    : ''
                }
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    this.bindRowActions(tbody);
  }

  private bindRowActions(tbody: HTMLElement): void {
    tbody.querySelectorAll<HTMLButtonElement>('.btn-nequi-inspect').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.reviewId;
        const review = this.allReviews.find((r) => r.reviewId === id);
        if (review) this.openProofModal(review);
      });
    });

    tbody.querySelectorAll<HTMLButtonElement>('.btn-nequi-approve').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.reviewId;
        const review = this.allReviews.find((r) => r.reviewId === id);
        if (review) void this.handleApprove(review);
      });
    });

    tbody.querySelectorAll<HTMLButtonElement>('.btn-nequi-reject').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.reviewId;
        const review = this.allReviews.find((r) => r.reviewId === id);
        if (review) void this.handleReject(review);
      });
    });
  }

  private openProofModal(review: NequiPaymentReview): void {
    const existing = document.getElementById('nequi-proof-lightbox');
    if (existing) existing.remove();

    const safeImg = isSafeImageDataUrl(review.proofImage) ? review.proofImage : '';
    const overlay = document.createElement('div');
    overlay.id = 'nequi-proof-lightbox';
    overlay.style.cssText =
      'position:fixed; inset:0; z-index:9999; background:rgba(10,6,14,0.88); backdrop-filter:blur(6px); display:flex; align-items:center; justify-content:center; padding:20px;';

    overlay.innerHTML = `
      <div style="background:#1c1424; border:1px solid var(--linea); border-radius:18px; max-width:680px; width:100%; max-height:90vh; overflow-y:auto; padding:22px; display:flex; flex-direction:column; gap:16px;">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px;">
          <div>
            <span style="font-size:10.5px; font-family:var(--font-mono); color:var(--luz); text-transform:uppercase;">Inspección de Comprobante Nequi</span>
            <h3 style="margin:4px 0 0; font-family:var(--font-display); color:var(--papel); font-size:20px;">Ref: ${escapeHtml(review.reference)}</h3>
          </div>
          <button id="nequi-lightbox-close" class="btn" style="padding:6px 12px; font-size:12px;">✕</button>
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:10px; background:rgba(243,237,226,0.03); padding:12px; border-radius:12px; font-size:12px;">
          <div><span style="color:var(--humo); display:block; font-size:10px;">ASISTENTE</span><b style="color:var(--papel);">${escapeHtml(review.userName || '—')}</b></div>
          <div><span style="color:var(--humo); display:block; font-size:10px;">EVENTO / BAR</span><b style="color:var(--papel);">${escapeHtml(review.venueName || '—')}</b></div>
          <div><span style="color:var(--humo); display:block; font-size:10px;">MONTO</span><b style="color:#79D3AC; font-family:var(--font-mono);">${formatCop(review.amountCop)} COP</b></div>
          <div><span style="color:var(--humo); display:block; font-size:10px;">FECHA ENVÍO</span><b style="color:var(--papel); font-family:var(--font-mono);">${escapeHtml(formatDateTime(review.createdAt))}</b></div>
        </div>

        <div style="background:#0d0912; border:1px solid rgba(243,237,226,0.1); border-radius:12px; padding:12px; text-align:center;">
          ${
            safeImg
              ? `<img src="${safeImg}" alt="Comprobante Nequi ${escapeHtml(review.reference)}" style="max-width:100%; max-height:420px; border-radius:8px; object-fit:contain;">`
              : `<p style="color:var(--humo); padding:24px;">Imagen de comprobante no disponible o formato no válido.</p>`
          }
        </div>

        ${
          review.status === 'pending'
            ? `
              <div style="display:flex; gap:10px; justify-content:flex-end; flex-wrap:wrap;">
                <button id="nequi-lightbox-reject" class="btn" style="padding:10px 16px; background:rgba(239,68,68,0.14); border:1px solid rgba(239,68,68,0.4); color:#ff8ca8;">✕ Rechazar Pago</button>
                <button id="nequi-lightbox-approve" class="btn ambar" style="padding:10px 18px; font-weight:700;">✓ Aprobar y Confirmar Cupo</button>
              </div>
            `
            : ''
        }
      </div>
    `;

    document.body.appendChild(overlay);

    const close = () => overlay.remove();
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close();
    });
    document.getElementById('nequi-lightbox-close')?.addEventListener('click', close);
    document.getElementById('nequi-lightbox-approve')?.addEventListener('click', async () => {
      close();
      await this.handleApprove(review);
    });
    document.getElementById('nequi-lightbox-reject')?.addEventListener('click', async () => {
      close();
      await this.handleReject(review);
    });
  }

  private async handleApprove(review: NequiPaymentReview): Promise<void> {
    const ok = await RondaDialog.confirm({
      title: '✅ Aprobar Pago Nequi',
      message: `¿Confirmas que recibiste <b>${formatCop(review.amountCop)} COP</b> de <b>${escapeHtml(review.userName || review.userEmail)}</b> con referencia <b>${escapeHtml(review.reference)}</b>?<br><br>El cupo del asistente se confirmará al instante en tiempo real.`,
      icon: '✅',
      html: true,
      confirmText: 'Sí, aprobar pago',
      cancelText: 'Cancelar',
    });
    if (!ok) return;

    try {
      const reviewerUid = Auth.currentUser?.uid || 'superadmin';
      await DB.resolveNequiPaymentReview(review.reviewId, 'approved', reviewerUid);
      if (review.userEmail) {
        void sendRondaEmailSafe({
          to: review.userEmail,
          subject: `Pago aprobado — Cupo confirmado en ${review.venueName || 'RONDA'}`,
          html: buildRondaEmailHtml(
            '¡Tu pago Nequi fue aprobado!',
            `<p>Hola <strong>${escapeHtml(review.userName || 'Miembro RONDA')}</strong>, confirmamos tu transferencia por <strong>${formatCop(review.amountCop)} COP</strong> (ref: <strong>${escapeHtml(review.reference || '')}</strong>).</p>
             <p>Tu cupo en <strong>${escapeHtml(review.venueName || 'el evento RONDA')}</strong> está confirmado. ¡Nos vemos en la ronda!</p>`
          )
        });
      }
    } catch (err: any) {
      console.error('[NequiPaymentsPanel] Error aprobando pago:', err);
      await RondaDialog.alert({
        title: 'Error al aprobar pago',
        message: err?.message || 'No se pudo completar la aprobación.',
        icon: '⚠️',
      });
    }
  }

  private async handleReject(review: NequiPaymentReview): Promise<void> {
    const reason = window.prompt(
      `Motivo del rechazo para la referencia ${review.reference} (ej. comprobante ilegible o monto incompleto):`,
      'Comprobante no coincide con el monto o referencia'
    );
    if (reason === null) return;

    try {
      const reviewerUid = Auth.currentUser?.uid || 'superadmin';
      await DB.resolveNequiPaymentReview(review.reviewId, 'rejected', reviewerUid, reason.trim());
      if (review.userEmail) {
        const cleanReason = reason.trim();
        void sendRondaEmailSafe({
          to: review.userEmail,
          subject: `Actualización sobre tu pago Nequi — ${review.venueName || 'RONDA'}`,
          html: buildRondaEmailHtml(
            'No pudimos validar tu comprobante Nequi',
            `<p>Hola <strong>${escapeHtml(review.userName || 'Miembro RONDA')}</strong>, no fue posible aprobar tu comprobante (ref: <strong>${escapeHtml(review.reference || '')}</strong>) para <strong>${escapeHtml(review.venueName || 'el evento RONDA')}</strong>.</p>
             ${cleanReason ? `<p><strong>Motivo:</strong> ${escapeHtml(cleanReason)}</p>` : ''}
             <p>Puedes reenviar un nuevo comprobante desde tu perfil en la app o contactarnos por soporte.</p>`
          )
        });
      }
    } catch (err: any) {
      console.error('[NequiPaymentsPanel] Error rechazando pago:', err);
      await RondaDialog.alert({
        title: 'Error al rechazar pago',
        message: err?.message || 'No se pudo completar el rechazo.',
        icon: '⚠️',
      });
    }
  }

  exportCsv(): void {
    const items = this.getFilteredReviews();
    const headers = ['Referencia', 'Nombre', 'Correo', 'Teléfono', 'Evento', 'Bar', 'Monto COP', 'Estado', 'Fecha Envío', 'Fecha Resolución', 'Motivo Rechazo'];
    const escapeCsv = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = items.map((r) =>
      [
        r.reference,
        r.userName,
        r.userEmail,
        r.userPhone || '',
        r.eventId,
        r.venueName,
        r.amountCop,
        r.status,
        r.createdAt,
        r.resolvedAt || '',
        r.rejectionReason || '',
      ]
        .map(escapeCsv)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ronda-historial-pagos-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }
}
