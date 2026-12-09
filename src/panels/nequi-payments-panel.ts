/**
 * nequi-payments-panel.ts — Módulo independiente "Verificación Manual de Pagos Nequi vs. Comprobante"
 * del panel SuperAdmin.
 *
 * Responsabilidades:
 *  - Listar, filtrar y visualizar revisiones de pago `paymentReviews` con su comprobante.
 *  - Micro-KPIs: Pendientes, Monto pendiente, Aprobados, Rechazados.
 *  - Pestañas + buscador por referencia, nombre o correo.
 *  - Lightbox/modal de inspección lado a lado del comprobante con acciones Aprobar/Rechazar.
 *  - Sanitizar TODO texto dinámico con `escapeHtml()` y validar `proofImage` con prefijo `data:image/jpeg;base64,`.
 *
 * El shell solo necesita: `render(stage)` y `refresh()`.
 */
import {
  collection,
  query,
  where,
  getDocs,
  doc,
  onSnapshot,
  orderBy,
} from 'firebase/firestore';
import { RondaServices } from '../firebase-config.js';
import type { User } from '../db.js';
import { RondaDialog } from '../dialog.js';
import { Auth } from '../auth.js';
import { escapeHtml } from '../utils.js';
import type { SuperAdminPanel } from './context.js';

export interface NequiPaymentReviewCard {
  reviewId: string;
  uid: string;
  userName: string;
  userEmail: string;
  eventId: string;
  venueName: string;
  amountCop: number;
  reference: string;
  proofImage: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
}

/** Filtro de búsqueda en la UI */
export type PaymentsSearchFilter = 'pending' | 'approved' | 'rejected' | '';

export class NequiPaymentsPanel implements SuperAdminPanel {
  // --- Estado de suscripción en vivo ---
  private unsubscribe: (() => void) | null = null;
  private lastDoc: any = null;
  private shown = 0;
  private total: number | null = null;
  private pageSize = 20;
  private loading = false;

  async render(stage: HTMLElement): Promise<void> {
    stage.innerHTML = this.shell();
    this.bindShellEvents();
    void this.loadPage();
  }

  async refresh(): Promise<void> {
    void this.loadPage();
  }

  // ==========================================================================
  // Plantilla del módulo
  // ==========================================================================
  private shell(): string {
    return `
      <div class="nequi-payments-panel">

        <!-- KPIs Superiores -->
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:12px; margin-bottom:20px;">
          <div style="background:rgba(240,168,48,0.1); border:1px solid rgba(240,168,48,0.3); border-radius:12px; padding:16px; text-align:center;">
            <div style="font-size:24px; font-weight:700; color:#79D3AC; margin-bottom:4px;">${escapeHtml(this.totalPending ?? 0)}</div>
            <div style="font-size:11px; color:var(--humo);">Pendientes por verificar</div>
          </div>
          <div style="background:rgba(240,168,48,0.1); border:1px solid rgba(240,168,48,0.3); border-radius:12px; padding:16px; text-align:center;">
            <div style="font-size:24px; color:var(--luz);">${escapeHtml(this.totalAmountCop ?? '0')}</div>
            <div style="font-size:11px; color:var(--humo);">Monto pendiente (COP)</div>
          </div>
          <div style="background:rgba(121,211,172,0.1); border:1px solid rgba(121,211,172,0.3); border-radius:12px; padding:16px; text-align:center;">
            <div style="font-size:24px; color:#79D3AC;">${escapeHtml(this.totalApproved ?? 0)}</div>
            <div style="font-size:11px; color:var(--humo);">Aprobados</div>
          </div>
          <div style="background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.3); border-radius:12px; padding:16px; text-align:center;">
            <div style="font-size:24px; color:#ff8ca8;">${escapeHtml(this.totalRejected ?? 0)}</div>
            <div style="font-size:11px; color:var(--humo);">Rechazados</div>
          </div>
        </div>

        <!-- Filtros y búsqueda -->
        <div style="margin-bottom:20px; padding:16px; background:rgba(243,237,226,0.03); border:1px solid rgba(243,237,226,0.08); border-radius:12px;;">
          <div style="display:flex; gap:12px; align-items:center; flex-wrap:wrap;">
            <select id="nequi-payments-status-filter" style="padding:8px 12px; font-size:13px; min-width:180px;">
              <option value="">Todos los estados</option>
              <option value="pending" ${'pending' === 'pending' ? 'selected' : ''}>⏳ Pendientes</option>
              <option value="approved" ${'approved' === 'approved' ? 'selected' : ''}>✅ Aprobados</option>
              <option value="rejected" ${'rejected' === 'rejected' ? 'selected' : ''}>✕ Rechazados</option>
            </select>
            <input type="text" id="nequi-payments-search" class="ronda-input-premium" style="padding:8px 12px; font-size:13px; min-width:260px;" placeholder="Buscar por referencia, nombre o correo...">
            <button class="btn ambar" id="nequi-payments-refresh" style="padding:8px 16px; font-size:12px;">↻ Actualizar</button>
          </div>
        </div>

        <!-- Lista de revisiones -->
        <div id="nequi-payments-list" style="display:flex; flex-direction:column; gap:12px; min-height:400px; max-height:600px; overflow-y:auto;">
          <p style="font-size:12px; color:var(--humo); text-align:center; padding:40px;">Cargando revisiones de pago...</p>
        </div>

      </div>
    `;
  }