import { DB } from '../db.js';
import { RondaDialog } from '../dialog.js';
import { escapeHtml } from '../utils.js';
import { matchesSearchQuery } from '../utils/panel-filters.js';
import type { SuperAdminPanel } from './context.js';

export type TicketStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';

interface SupportTicketRow {
  id: string;
  topic: string;
  priority: string;
  status: TicketStatus;
  message: string;
  createdByUid: string;
  venueId?: string;
  contextRoute?: string;
  eventCode?: string;
  createdAtMs: number;
}

function normalizeTicketStatus(raw: any): TicketStatus {
  const up = String(raw || 'OPEN').toUpperCase();
  if (up === 'IN_PROGRESS' || up === 'EN_PROCESO') return 'IN_PROGRESS';
  if (up === 'RESOLVED' || up === 'CLOSED' || up === 'RESUELTO') return 'RESOLVED';
  return 'OPEN';
}

function normalizePriorityKey(raw: any): string {
  const s = String(raw || 'P3').toUpperCase();
  if (s.includes('P1') || s.includes('ALTA') || s.includes('URG')) return 'P1';
  if (s.includes('P2') || s.includes('MEDIA')) return 'P2';
  return 'P3';
}

function getStatusBadge(status: TicketStatus): { label: string; color: string; bg: string } {
  switch (status) {
    case 'IN_PROGRESS':
      return { label: 'En Proceso', color: '#93c5fd', bg: 'rgba(59,130,246,0.16)' };
    case 'RESOLVED':
      return { label: 'Resuelto', color: '#79D3AC', bg: 'rgba(121,211,172,0.14)' };
    default:
      return { label: 'Abierto', color: '#f0a830', bg: 'rgba(240,168,48,0.16)' };
  }
}

function getPriorityBadge(priority: string): { label: string; color: string; bg: string } {
  const p = normalizePriorityKey(priority);
  if (p === 'P1') return { label: 'P1 · Urgente', color: '#f87171', bg: 'rgba(239,68,68,0.18)' };
  if (p === 'P2') return { label: 'P2 · Media', color: '#fbbf24', bg: 'rgba(245,158,11,0.16)' };
  return { label: 'P3 · Baja', color: '#a89bb0', bg: 'rgba(243,237,226,0.08)' };
}

function getTimestampMs(val: any): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val.toMillis === 'function') return val.toMillis();
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

export class TicketsPanel implements SuperAdminPanel {
  private stage: HTMLElement | null = null;
  private tickets: SupportTicketRow[] = [];
  private filterStatus: 'all' | TicketStatus = 'all';
  private filterPriority: 'all' | 'P1' | 'P2' | 'P3' = 'all';
  private searchQuery = '';

  async render(stage: HTMLElement): Promise<void> {
    this.stage = stage;
    this.syncHeaderFilters();
    await this.loadTickets();
    this.draw();
  }

  private syncHeaderFilters(): void {
    const searchEl = document.getElementById('sa-tickets-search') as HTMLInputElement | null;
    const statusEl = document.getElementById('sa-tickets-status') as HTMLSelectElement | null;
    const priorityEl = document.getElementById('sa-tickets-priority') as HTMLSelectElement | null;
    if (searchEl) searchEl.value = this.searchQuery;
    if (statusEl) statusEl.value = this.filterStatus;
    if (priorityEl) priorityEl.value = this.filterPriority;
  }

  async refresh(): Promise<void> {
    if (!this.stage) return;
    await this.loadTickets();
    this.draw();
  }

  setStatusFilter(status: 'all' | TicketStatus): void {
    this.filterStatus = status;
    this.draw();
  }

  setPriorityFilter(priority: 'all' | 'P1' | 'P2' | 'P3'): void {
    this.filterPriority = priority;
    this.draw();
  }

  setSearch(query: string): void {
    this.searchQuery = query;
    this.draw();
  }

  private async loadTickets(): Promise<void> {
    const raw = await DB.getSupportTickets();
    this.tickets = raw
      .map((t: any): SupportTicketRow => ({
        id: String(t.id || ''),
        topic: String(t.topic || 'general'),
        priority: String(t.priority || 'P3'),
        status: normalizeTicketStatus(t.status),
        message: String(t.message || ''),
        createdByUid: String(t.createdByUid || ''),
        venueId: t.venueId ? String(t.venueId) : undefined,
        contextRoute: t.contextRoute ? String(t.contextRoute) : undefined,
        eventCode: t.eventCode ? String(t.eventCode) : undefined,
        createdAtMs: getTimestampMs(t.createdAt)
      }))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  }

  private draw(): void {
    if (!this.stage) return;

    const openCount = this.tickets.filter((t) => t.status === 'OPEN').length;
    const progressCount = this.tickets.filter((t) => t.status === 'IN_PROGRESS').length;
    const urgentOpenCount = this.tickets.filter(
      (t) => t.status !== 'RESOLVED' && normalizePriorityKey(t.priority) === 'P1'
    ).length;
    const resolvedCount = this.tickets.filter((t) => t.status === 'RESOLVED').length;

    const filtered = this.tickets.filter((t) => {
      if (this.filterStatus !== 'all' && t.status !== this.filterStatus) return false;
      if (this.filterPriority !== 'all' && normalizePriorityKey(t.priority) !== this.filterPriority) return false;
      return matchesSearchQuery(
        [t.id, t.topic, t.message, t.createdByUid, t.eventCode, t.contextRoute, t.venueId],
        this.searchQuery
      );
    });

    this.stage.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:18px;">
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:12px;">
          <div class="sa-kpi-card">
            <span class="sa-kpi-label">Abiertos</span>
            <b class="sa-kpi-value" style="color:var(--luz);">${openCount}</b>
          </div>
          <div class="sa-kpi-card">
            <span class="sa-kpi-label">En Proceso</span>
            <b class="sa-kpi-value" style="color:#93c5fd;">${progressCount}</b>
          </div>
          <div class="sa-kpi-card">
            <span class="sa-kpi-label">P1 / Urgentes Activos</span>
            <b class="sa-kpi-value" style="color:#f87171;">${urgentOpenCount}</b>
          </div>
          <div class="sa-kpi-card">
            <span class="sa-kpi-label">Resueltos</span>
            <b class="sa-kpi-value" style="color:#79D3AC;">${resolvedCount}</b>
          </div>
        </div>

        <div class="sa-panel-card" style="display:flex; flex-direction:column; gap:10px;">
          ${filtered.length === 0 ? `
            <div style="text-align:center; padding:36px 20px;">
              <span style="font-size:28px; display:block; margin-bottom:8px;">🎫</span>
              <b style="color:var(--papel); font-size:14px; display:block; margin-bottom:4px;">Sin Tickets en esta Vista</b>
              <p style="color:var(--humo); font-size:12px; margin:0;">Los reportes enviados desde Portal Anfitrión (/admin → Soporte & Ayuda) aparecerán aquí.</p>
            </div>
          ` : filtered.map((t) => {
            const st = getStatusBadge(t.status);
            const pr = getPriorityBadge(t.priority);
            const shortId = `#${t.id.slice(-6).toUpperCase()}`;
            const dt = t.createdAtMs
              ? new Date(t.createdAtMs).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' })
              : 'Reciente';
            return `
              <div style="background:rgba(243,237,226,0.03); border:1px solid var(--linea); border-radius:12px; padding:14px 16px; display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap;">
                <div style="min-width:240px; flex:1;">
                  <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:6px;">
                    <b style="font-family:var(--font-mono); font-size:12.5px; color:var(--papel);">${escapeHtml(shortId)}</b>
                    <span style="font-size:10px; font-family:var(--font-mono); color:${pr.color}; background:${pr.bg}; padding:2px 8px; border-radius:999px; font-weight:700;">${escapeHtml(pr.label)}</span>
                    <span style="font-size:10px; font-family:var(--font-mono); color:${st.color}; background:${st.bg}; padding:2px 8px; border-radius:999px; font-weight:700;">${escapeHtml(st.label)}</span>
                    <span style="font-size:11px; color:var(--luz); font-family:var(--font-mono);">${escapeHtml(t.topic)}</span>
                  </div>
                  <p style="font-size:13px; color:var(--papel); margin:0 0 8px; line-height:1.45; white-space:pre-wrap;">${escapeHtml(t.message || '(Sin mensaje detallado)')}</p>
                  <div style="display:flex; gap:12px; flex-wrap:wrap; font-size:11px; color:var(--humo); font-family:var(--font-mono);">
                    <span>UID: ${escapeHtml(t.createdByUid || '—')}</span>
                    ${t.contextRoute ? `<span>Ruta: ${escapeHtml(t.contextRoute)}</span>` : ''}
                    ${t.eventCode ? `<span>Evento: ${escapeHtml(t.eventCode)}</span>` : ''}
                    <span>${escapeHtml(dt)}</span>
                  </div>
                </div>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                  ${t.status === 'OPEN' ? `<button type="button" class="btn sa-tkt-status-btn" data-id="${escapeHtml(t.id)}" data-status="IN_PROGRESS" style="font-size:11px; padding:6px 12px; background:rgba(59,130,246,0.14); border-color:rgba(59,130,246,0.35); color:#93c5fd;">▶ En Proceso</button>` : ''}
                  ${t.status !== 'RESOLVED' ? `<button type="button" class="btn sa-tkt-status-btn" data-id="${escapeHtml(t.id)}" data-status="RESOLVED" style="font-size:11px; padding:6px 12px; background:rgba(121,211,172,0.12); border-color:rgba(121,211,172,0.35); color:#79D3AC;">✓ Resolver</button>` : ''}
                  ${t.status === 'RESOLVED' ? `<button type="button" class="btn sa-tkt-status-btn" data-id="${escapeHtml(t.id)}" data-status="OPEN" style="font-size:11px; padding:6px 12px;">↺ Reabrir</button>` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;

    this.stage.querySelectorAll('.sa-tkt-status-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const el = btn as HTMLElement;
        const id = el.dataset.id || '';
        const status = (el.dataset.status || 'RESOLVED') as TicketStatus;
        await this.updateStatus(id, status);
      });
    });
  }

  private async updateStatus(id: string, status: TicketStatus): Promise<void> {
    if (!id) return;
    try {
      await DB.saveSupportTicket({
        id,
        status,
        updatedAt: new Date().toISOString()
      });
      await this.refresh();
    } catch (err: any) {
      await RondaDialog.alert({
        title: 'Error actualizando ticket',
        message: err?.message || 'No se pudo actualizar el estado del ticket.',
        icon: '⚠️',
        type: 'danger'
      });
    }
  }
}
