/**
 * waitlist-panel.ts — Módulo "Lista de Espera" en tiempo real del panel SuperAdmin.
 *
 * Conecta directamente con la colección `waitlist` de Firestore vía `onSnapshot`,
 * calcula demanda geográfica, tiempos promedio de espera, gestión de estados
 * (en espera / notificado / convertido / archivado), contacto directo por WhatsApp,
 * notificación por lotes y exportación CSV.
 */
import type { Unsubscribe } from 'firebase/firestore';
import { DB } from '../db.js';
import type { WaitlistEntry } from '../db.js';
import { RondaDialog } from '../dialog.js';
import { escapeHtml } from '../utils.js';
import { matchesSearchQuery } from '../utils/panel-filters.js';
import type { SuperAdminPanel } from './context.js';

type WaitlistStatus = NonNullable<WaitlistEntry['status']>;

const STATUS_LABELS: Record<WaitlistStatus, string> = {
  waiting: 'En espera',
  notified: 'Notificado',
  converted: 'Convertido',
  archived: 'Archivado',
};

const STATUS_STYLES: Record<WaitlistStatus, { color: string; bg: string; border: string }> = {
  waiting: { color: '#F0A830', bg: 'rgba(240,168,48,0.12)', border: 'rgba(240,168,48,0.35)' },
  notified: { color: '#60a5fa', bg: 'rgba(96,165,250,0.12)', border: 'rgba(96,165,250,0.35)' },
  converted: { color: '#79D3AC', bg: 'rgba(121,211,172,0.12)', border: 'rgba(121,211,172,0.35)' },
  archived: { color: '#9ca3af', bg: 'rgba(156,163,175,0.12)', border: 'rgba(156,163,175,0.3)' },
};

const BAR_COLORS = ['var(--luz)', '#79D3AC', '#ff8ca8', '#60a5fa', '#c084fc'];

function toWaPhone(raw: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('57') && digits.length >= 12) return digits;
  if (digits.length === 10 && digits.startsWith('3')) return `57${digits}`;
  return digits;
}

function normalizeZone(raw?: string): string {
  const z = (raw || '').trim();
  return z || 'Sin zona especificada';
}

function formatWaitDuration(avgDays: number | null): { value: string; hint: string } {
  if (avgDays === null || !Number.isFinite(avgDays)) {
    return { value: '—', hint: 'Sin registros aún' };
  }
  if (avgDays < 1) {
    const hours = Math.max(1, Math.round(avgDays * 24));
    return { value: `${hours} h`, hint: 'Promedio desde registro' };
  }
  return { value: `${avgDays.toFixed(1)} días`, hint: 'Promedio desde registro' };
}

type WaitlistCollection = 'waitlist' | 'landing_waitlist';
type WaitlistItem = WaitlistEntry & { _collection?: WaitlistCollection };

export class WaitlistPanel implements SuperAdminPanel {
  private entries: WaitlistItem[] = [];
  private waitlistEntries: WaitlistItem[] = [];
  private landingEntries: WaitlistItem[] = [];
  private unsub: Unsubscribe | null = null;
  private unsubLanding: Unsubscribe | null = null;
  private stage: HTMLElement | null = null;
  private loading = true;
  private search = '';
  private zoneFilter = 'all';
  private statusFilter: 'all' | WaitlistStatus = 'all';

  private syncMergedEntries(): void {
    this.entries = [...this.landingEntries, ...this.waitlistEntries]
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    this.loading = false;
    this.updateView();
  }

  private async updateEntryStatus(entry: WaitlistItem | undefined, id: string, status: WaitlistStatus, extra?: { notifiedAt?: string; notes?: string }): Promise<void> {
    if (entry?._collection === 'landing_waitlist') {
      await DB.updateLandingWaitlistEntryStatus(id, status, extra);
    } else {
      await DB.updateWaitlistEntryStatus(id, status, extra);
    }
  }

  private async deleteEntry(entry: WaitlistItem | undefined, id: string): Promise<void> {
    if (entry?._collection === 'landing_waitlist') {
      await DB.deleteLandingWaitlistEntry(id);
    } else {
      await DB.deleteWaitlistEntry(id);
    }
  }

  async render(stage: HTMLElement): Promise<void> {
    this.stage = stage;
    this.loading = true;
    stage.innerHTML = this.shell();
    this.bindControls();
    this.startRealtime();
  }

  async refresh(): Promise<void> {
    const [wl, lwl] = await Promise.all([
      DB.getWaitlistEntries(),
      DB.getLandingWaitlistEntries(),
    ]);
    this.waitlistEntries = wl.map((e) => ({ ...e, _collection: 'waitlist' as const }));
    this.landingEntries = lwl.map((e) => ({ ...e, _collection: 'landing_waitlist' as const }));
    this.syncMergedEntries();
  }

  destroy(): void {
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    if (this.unsubLanding) {
      this.unsubLanding();
      this.unsubLanding = null;
    }
    this.stage = null;
  }

  openNotifyModal(): void {
    document.getElementById('sa-wl-notify-overlay')?.remove();

    const zones = this.getZoneStats().map((z) => z.zone);
    const defaultZone = this.zoneFilter !== 'all' ? this.zoneFilter : (zones[0] || 'all');

    const overlay = document.createElement('div');
    overlay.id = 'sa-wl-notify-overlay';
    overlay.style.cssText = 'position:fixed; inset:0; z-index:10050; display:flex; align-items:center; justify-content:center; background:rgba(10,7,14,0.88); backdrop-filter:blur(8px); padding:16px;';

    overlay.innerHTML = `
      <div style="background:rgba(22,16,27,0.98); border:1px solid var(--linea); border-radius:18px; width:100%; max-width:540px; max-height:90vh; overflow-y:auto; padding:24px 22px; color:var(--papel);">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; margin-bottom:14px;">
          <div>
            <h4 style="font-family:var(--font-display); font-size:18px; color:var(--papel); margin:0;">📢 Notificar Nueva Fecha</h4>
            <p style="font-size:11.5px; color:var(--humo); margin:4px 0 0;">Segmenta por zona, copia contactos o marca el lote como notificado.</p>
          </div>
          <button type="button" id="sa-wl-notify-close" style="background:none; border:none; color:var(--humo); font-size:20px; cursor:pointer;">✕</button>
        </div>

        <label style="display:flex; flex-direction:column; gap:5px; font-size:10.5px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase; margin-bottom:12px;">
          Zona objetivo
          <select id="sa-wl-notify-zone" class="ronda-input" style="margin-bottom:0;">
            <option value="all">Todas las zonas (pendientes)</option>
            ${zones.map((z) => `<option value="${escapeHtml(z)}"${z === defaultZone ? ' selected' : ''}>${escapeHtml(z)}</option>`).join('')}
          </select>
        </label>

        <div id="sa-wl-notify-count" style="font-size:12px; font-family:var(--font-mono); color:var(--luz); background:rgba(240,168,48,0.08); border:1px solid rgba(240,168,48,0.28); border-radius:10px; padding:10px 12px; margin-bottom:12px;"></div>

        <label style="display:flex; flex-direction:column; gap:5px; font-size:10.5px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase; margin-bottom:14px;">
          Plantilla de mensaje
          <textarea id="sa-wl-notify-msg" class="ronda-input" rows="3" style="margin-bottom:0; resize:vertical; font-size:12.5px;">¡Hola! Abrimos nueva fecha RONDA en tu zona este jueves a las 8:00 p.m. Cupos limitados en ronda.uno — te reservamos prioridad.</textarea>
        </label>

        <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:16px;">
          <button type="button" id="sa-wl-copy-emails" class="btn" style="flex:1; font-size:11.5px; padding:8px 10px; background:rgba(243,237,226,0.05); border-color:var(--linea);">📋 Copiar correos</button>
          <button type="button" id="sa-wl-copy-phones" class="btn" style="flex:1; font-size:11.5px; padding:8px 10px; background:rgba(243,237,226,0.05); border-color:var(--linea);">📱 Copiar WhatsApps</button>
        </div>

        <div style="display:flex; gap:10px;">
          <button type="button" id="sa-wl-notify-cancel" class="btn" style="flex:1; padding:10px; font-size:12px; background:rgba(243,237,226,0.05); border-color:var(--linea);">Cerrar</button>
          <button type="button" id="sa-wl-notify-mark" class="btn ambar" style="flex:2; padding:10px; font-size:12.5px; font-weight:700;">✓ Marcar lote como Notificados</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    const zoneSelect = document.getElementById('sa-wl-notify-zone') as HTMLSelectElement;
    const countEl = document.getElementById('sa-wl-notify-count')!;
    const markBtn = document.getElementById('sa-wl-notify-mark') as HTMLButtonElement;

    const getTargets = () => {
      const targetZone = zoneSelect.value;
      return this.entries.filter((e) => {
        const st = e.status || 'waiting';
        if (st !== 'waiting') return false;
        return targetZone === 'all' || normalizeZone(e.interestZone) === targetZone;
      });
    };

    const refreshPreview = () => {
      const targets = getTargets();
      countEl.textContent = targets.length > 0
        ? `🎯 ${targets.length} ${targets.length === 1 ? 'persona en espera lista' : 'personas en espera listas'} para notificar.`
        : 'Sin personas en estado "En espera" para esta selección.';
      markBtn.disabled = targets.length === 0;
      markBtn.style.opacity = targets.length > 0 ? '1' : '0.5';
    };
    refreshPreview();
    zoneSelect.addEventListener('change', refreshPreview);

    const close = () => overlay.remove();
    document.getElementById('sa-wl-notify-close')?.addEventListener('click', close);
    document.getElementById('sa-wl-notify-cancel')?.addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

    document.getElementById('sa-wl-copy-emails')?.addEventListener('click', async () => {
      const emails = getTargets().map((e) => e.email).filter(Boolean).join(', ');
      if (!emails) return;
      await navigator.clipboard?.writeText(emails).catch(() => {});
      await RondaDialog.alert({ title: 'Correos copiados', message: `Se copiaron ${getTargets().length} direcciones al portapapeles.`, icon: '📋' });
    });

    document.getElementById('sa-wl-copy-phones')?.addEventListener('click', async () => {
      const phones = getTargets().map((e) => toWaPhone(e.whatsapp)).filter(Boolean).join('\n');
      if (!phones) return;
      await navigator.clipboard?.writeText(phones).catch(() => {});
      await RondaDialog.alert({ title: 'WhatsApps copiados', message: `Se copiaron ${getTargets().length} números al portapapeles.`, icon: '📱' });
    });

    markBtn.addEventListener('click', async () => {
      const targets = getTargets();
      if (targets.length === 0) return;
      markBtn.disabled = true;
      markBtn.textContent = 'Actualizando…';
      try {
        const now = new Date().toISOString();
        await Promise.all(targets.map((e) => this.updateEntryStatus(e, e.id, 'notified', { notifiedAt: now })));
        close();
        await RondaDialog.alert({
          title: 'Lote marcado como notificado',
          message: `Se actualizaron <b>${targets.length}</b> registros en Firestore.`,
          icon: '📢',
          html: true,
        });
      } catch (err: any) {
        console.error('[WaitlistPanel] Error marcando lote:', err);
        await RondaDialog.alert({ title: 'Error', message: err?.message || 'No se pudo actualizar el lote.', icon: '⚠️', type: 'danger' });
      }
    });
  }

  exportCsv(): void {
    const rows = this.getFilteredEntries();
    const header = ['Nombre', 'Correo', 'WhatsApp', 'Zona', 'LinkedIn', 'Fuente', 'Estado', 'Registro'];
    const esc = (v: string) => `"${(v || '').replace(/"/g, '""')}"`;
    const lines = [
      header.join(','),
      ...rows.map((e) => [
        esc(e.name),
        esc(e.email),
        esc(e.whatsapp),
        esc(normalizeZone(e.interestZone)),
        esc(e.linkedin || ''),
        esc(e.source || ''),
        esc(STATUS_LABELS[e.status || 'waiting']),
        esc(e.createdAt || ''),
      ].join(',')),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ronda-waitlist-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  private startRealtime(): void {
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    if (this.unsubLanding) {
      this.unsubLanding();
      this.unsubLanding = null;
    }
    const onErr = (label: string) => (err: Error) => {
      this.loading = false;
      const tbody = document.getElementById('sa-wl-tbody');
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="5" style="padding:20px; color:#ff8ca8; font-size:12px;">⚠️ Error cargando ${escapeHtml(label)} en tiempo real: ${escapeHtml(err.message)}</td></tr>`;
      }
    };
    this.unsub = DB.subscribeToWaitlistEntries(
      (entries) => {
        this.waitlistEntries = entries.map((e) => ({ ...e, _collection: 'waitlist' as const }));
        this.syncMergedEntries();
      },
      onErr('waitlist')
    );
    this.unsubLanding = DB.subscribeToLandingWaitlistEntries(
      (entries) => {
        this.landingEntries = entries.map((e) => ({ ...e, _collection: 'landing_waitlist' as const }));
        this.syncMergedEntries();
      },
      onErr('landing_waitlist')
    );
  }

  private shell(): string {
    return `
      <div style="display:flex; flex-direction:column; gap:20px;">
        <div id="sa-wl-kpis" style="display:grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap:14px;"></div>

        <section class="sa-panel-card" style="padding:20px 22px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:14px;">
            <h4 style="font-family:var(--font-display); font-size:16px; color:var(--papel); margin:0;">Demanda Geográfica para Apertura de Fechas</h4>
            <span style="font-size:10.5px; font-family:var(--font-mono); color:var(--humo);">Haz clic en una zona para filtrar inscritos</span>
          </div>
          <div id="sa-wl-zones" style="display:flex; flex-direction:column; gap:12px;"></div>
        </section>

        <section class="sa-panel-card" style="padding:0; overflow:hidden;">
          <div style="padding:16px 20px; border-bottom:1px solid var(--linea); display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
            <div>
              <h4 style="font-family:var(--font-display); font-size:16px; color:var(--papel); margin:0;">Inscritos en Lista de Espera</h4>
              <span id="sa-wl-showing" style="font-size:11px; color:var(--humo); font-family:var(--font-mono);">Conectando con Firestore…</span>
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
              <input id="sa-wl-search" class="ronda-input" placeholder="Buscar nombre, correo, WhatsApp…" style="margin-bottom:0; max-width:220px; font-size:12px; padding:7px 11px;">
              <select id="sa-wl-zone-filter" class="ronda-input" style="margin-bottom:0; max-width:170px; font-size:12px; padding:7px 10px;">
                <option value="all">Todas las zonas</option>
              </select>
              <select id="sa-wl-status-filter" class="ronda-input" style="margin-bottom:0; max-width:150px; font-size:12px; padding:7px 10px;">
                <option value="all">Todos los estados</option>
                <option value="waiting">En espera</option>
                <option value="notified">Notificado</option>
                <option value="converted">Convertido</option>
                <option value="archived">Archivado</option>
              </select>
            </div>
          </div>

          <div style="overflow-x:auto;">
            <table style="width:100%; border-collapse:collapse; text-align:left;">
              <thead>
                <tr style="border-bottom:1px solid var(--linea); background:rgba(243,237,226,0.02);">
                  <th style="padding:11px 16px; font-size:10.5px; font-family:var(--font-mono); color:var(--humo);">PERSONA</th>
                  <th style="padding:11px 16px; font-size:10.5px; font-family:var(--font-mono); color:var(--humo);">CONTACTO</th>
                  <th style="padding:11px 16px; font-size:10.5px; font-family:var(--font-mono); color:var(--humo);">ZONA & FECHA</th>
                  <th style="padding:11px 16px; font-size:10.5px; font-family:var(--font-mono); color:var(--humo);">ESTADO</th>
                  <th style="padding:11px 16px; font-size:10.5px; font-family:var(--font-mono); color:var(--humo); text-align:right;">ACCIONES</th>
                </tr>
              </thead>
              <tbody id="sa-wl-tbody">
                <tr><td colspan="5" style="padding:20px; color:var(--humo); font-size:12px;">Cargando lista de espera en tiempo real…</td></tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    `;
  }

  private bindControls(): void {
    const searchEl = document.getElementById('sa-wl-search') as HTMLInputElement | null;
    const zoneEl = document.getElementById('sa-wl-zone-filter') as HTMLSelectElement | null;
    const statusEl = document.getElementById('sa-wl-status-filter') as HTMLSelectElement | null;

    if (searchEl) {
      searchEl.value = this.search;
      searchEl.addEventListener('input', () => {
        this.search = searchEl.value;
        this.renderTable();
      });
    }
    if (zoneEl) {
      zoneEl.addEventListener('change', () => {
        this.zoneFilter = zoneEl.value;
        this.renderZones();
        this.renderTable();
      });
    }
    if (statusEl) {
      statusEl.value = this.statusFilter;
      statusEl.addEventListener('change', () => {
        this.statusFilter = statusEl.value as 'all' | WaitlistStatus;
        this.renderTable();
      });
    }

    document.getElementById('sa-wl-zones')?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-wl-zone]');
      if (!btn) return;
      const zone = btn.getAttribute('data-wl-zone') || 'all';
      this.zoneFilter = this.zoneFilter === zone ? 'all' : zone;
      const sel = document.getElementById('sa-wl-zone-filter') as HTMLSelectElement | null;
      if (sel) sel.value = this.zoneFilter;
      this.renderZones();
      this.renderTable();
    });

    const tbody = document.getElementById('sa-wl-tbody');
    tbody?.addEventListener('change', async (e) => {
      const sel = (e.target as HTMLElement).closest<HTMLSelectElement>('.sa-wl-status-select');
      if (!sel) return;
      const id = sel.getAttribute('data-id');
      const nextStatus = sel.value as WaitlistStatus;
      if (!id) return;
      try {
        const entry = this.entries.find((item) => item.id === id);
        await this.updateEntryStatus(entry, id, nextStatus);
      } catch (err: any) {
        console.error('[WaitlistPanel] Error actualizando estado:', err);
        await RondaDialog.alert({ title: 'Error', message: err?.message || 'No se pudo actualizar el estado.', icon: '⚠️', type: 'danger' });
      }
    });

    tbody?.addEventListener('click', async (e) => {
      const del = (e.target as HTMLElement).closest<HTMLElement>('.sa-wl-delete');
      if (!del) return;
      const id = del.getAttribute('data-id');
      const name = del.getAttribute('data-name') || 'este registro';
      if (!id) return;
      const ok = await RondaDialog.confirm({
        title: 'Eliminar de Lista de Espera',
        message: `¿Eliminar permanentemente a <b>${escapeHtml(name)}</b> de Firestore?`,
        html: true,
        icon: '🗑️',
        confirmText: 'Eliminar',
        cancelText: 'Cancelar',
      });
      if (!ok) return;
      try {
        const entry = this.entries.find((item) => item.id === id);
        await this.deleteEntry(entry, id);
      } catch (err: any) {
        console.error('[WaitlistPanel] Error eliminando registro:', err);
        await RondaDialog.alert({ title: 'Error', message: err?.message || 'No se pudo eliminar el registro.', icon: '⚠️', type: 'danger' });
      }
    });
  }

  private getZoneStats(): { zone: string; count: number; pct: number }[] {
    const counts = new Map<string, number>();
    for (const e of this.entries) {
      if (e.status === 'archived') continue;
      const z = normalizeZone(e.interestZone);
      counts.set(z, (counts.get(z) || 0) + 1);
    }
    const total = Array.from(counts.values()).reduce((a, b) => a + b, 0) || 1;
    return Array.from(counts.entries())
      .map(([zone, count]) => ({ zone, count, pct: Math.round((count / total) * 100) }))
      .sort((a, b) => b.count - a.count);
  }

  private getFilteredEntries(): WaitlistEntry[] {
    return this.entries.filter((e) => {
      const st: WaitlistStatus = e.status || 'waiting';
      if (this.statusFilter !== 'all' && st !== this.statusFilter) return false;
      if (this.zoneFilter !== 'all' && normalizeZone(e.interestZone) !== this.zoneFilter) return false;
      return matchesSearchQuery([e.name, e.email, e.whatsapp, e.interestZone, e.source], this.search);
    });
  }

  private updateView(): void {
    if (!this.stage) return;
    this.updateHeaderBadge();
    this.renderKpis();
    this.renderZones();
    this.syncZoneDropdown();
    this.renderTable();
  }

  private updateHeaderBadge(): void {
    const badge = document.getElementById('sa-waitlist-live-badge');
    if (!badge) return;
    const activeCount = this.entries.filter((e) => e.status !== 'converted' && e.status !== 'archived').length;
    const time = new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
    badge.textContent = `● EN VIVO · ${activeCount} personas activas en lista de espera (${time})`;
  }

  private renderKpis(): void {
    const container = document.getElementById('sa-wl-kpis');
    if (!container) return;

    const total = this.entries.length;
    const activeWaiting = this.entries.filter((e) => (e.status || 'waiting') === 'waiting').length;
    const notified = this.entries.filter((e) => e.status === 'notified').length;
    const converted = this.entries.filter((e) => e.status === 'converted').length;

    const zones = this.getZoneStats();
    const topZone = zones[0];

    const nowMs = Date.now();
    const durations = this.entries
      .map((e) => {
        const start = Date.parse(e.createdAt || '');
        if (!Number.isFinite(start)) return null;
        const end = e.notifiedAt ? Date.parse(e.notifiedAt) : nowMs;
        return Math.max(0, (Number.isFinite(end) ? end : nowMs) - start) / 86_400_000;
      })
      .filter((d): d is number => d !== null);
    const avgDays = durations.length > 0 ? durations.reduce((a, b) => a + b, 0) / durations.length : null;
    const avg = formatWaitDuration(avgDays);

    const withLinkedin = this.entries.filter((e) => (e.linkedin || '').trim().length > 0).length;
    const linkedinPct = total > 0 ? Math.round((withLinkedin / total) * 100) : 0;

    container.innerHTML = `
      <div class="sa-kpi-card">
        <span style="font-size:10.5px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase;">Total en Espera</span>
        <b style="font-size:26px; color:var(--papel); font-family:var(--font-display); display:block; margin-top:4px;">${activeWaiting} Usuarios</b>
        <span style="font-size:11px; color:var(--luz); font-family:var(--font-mono);">${notified} notificados · ${converted} convertidos</span>
      </div>
      <div class="sa-kpi-card">
        <span style="font-size:10.5px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase;">Zona Más Solicitada</span>
        <b style="font-size:22px; color:var(--papel); font-family:var(--font-display); display:block; margin-top:4px;">${escapeHtml(topZone ? topZone.zone : 'Sin datos')}</b>
        <span style="font-size:11px; color:#79D3AC; font-family:var(--font-mono);">${topZone ? `${topZone.count} registrados (${topZone.pct}%)` : 'Esperando registros'}</span>
      </div>
      <div class="sa-kpi-card">
        <span style="font-size:10.5px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase;">Tiempo Promedio</span>
        <b style="font-size:26px; color:var(--papel); font-family:var(--font-display); display:block; margin-top:4px;">${avg.value}</b>
        <span style="font-size:11px; color:var(--humo); font-family:var(--font-mono);">${avg.hint}</span>
      </div>
      <div class="sa-kpi-card">
        <span style="font-size:10.5px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase;">Con LinkedIn</span>
        <b style="font-size:26px; color:var(--papel); font-family:var(--font-display); display:block; margin-top:4px;">${linkedinPct}%</b>
        <span style="font-size:11px; color:var(--humo); font-family:var(--font-mono);">${withLinkedin} de ${total} totales</span>
      </div>
    `;
  }

  private renderZones(): void {
    const container = document.getElementById('sa-wl-zones');
    if (!container) return;
    const zones = this.getZoneStats();
    if (zones.length === 0) {
      container.innerHTML = `<p style="font-size:12px; color:var(--humo); margin:0;">Aún no hay registros en lista de espera.</p>`;
      return;
    }
    const max = zones[0].count || 1;
    container.innerHTML = zones.map((z, idx) => {
      const width = Math.max(8, Math.round((z.count / max) * 100));
      const color = BAR_COLORS[idx % BAR_COLORS.length];
      const selected = this.zoneFilter === z.zone;
      const readyHint = z.count >= 12 ? ' · ✓ Lista para abrir fecha' : '';
      return `
        <button type="button" data-wl-zone="${escapeHtml(z.zone)}" style="background:${selected ? 'rgba(240,168,48,0.08)' : 'transparent'}; border:1px solid ${selected ? 'rgba(240,168,48,0.45)' : 'transparent'}; border-radius:10px; padding:8px 10px; cursor:pointer; text-align:left; width:100%; transition:background 0.16s, border-color 0.16s;">
          <div style="display:flex; justify-content:space-between; font-size:12px; margin-bottom:6px; gap:8px; flex-wrap:wrap;">
            <b style="color:var(--papel);">${escapeHtml(z.zone)}</b>
            <span style="font-family:var(--font-mono); color:var(--luz);">${z.count} ${z.count === 1 ? 'persona' : 'personas'} (${z.pct}%)${readyHint}</span>
          </div>
          <div style="width:100%; height:8px; background:rgba(243,237,226,0.06); border-radius:999px; overflow:hidden;">
            <div style="width:${width}%; height:100%; background:${color}; border-radius:999px; transition:width 0.3s ease;"></div>
          </div>
        </button>
      `;
    }).join('');
  }

  private syncZoneDropdown(): void {
    const sel = document.getElementById('sa-wl-zone-filter') as HTMLSelectElement | null;
    if (!sel) return;
    const zones = this.getZoneStats().map((z) => z.zone);
    sel.innerHTML = `<option value="all">Todas las zonas</option>` +
      zones.map((z) => `<option value="${escapeHtml(z)}">${escapeHtml(z)}</option>`).join('');
    sel.value = zones.includes(this.zoneFilter) ? this.zoneFilter : 'all';
  }

  private renderTable(): void {
    const tbody = document.getElementById('sa-wl-tbody');
    const showing = document.getElementById('sa-wl-showing');
    if (!tbody) return;
    if (this.loading) return;

    const rows = this.getFilteredEntries();
    if (showing) showing.textContent = `Mostrando ${rows.length} de ${this.entries.length} registros`;

    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" style="padding:24px 16px; color:var(--humo); font-size:12px; text-align:center;">Sin registros que coincidan con el filtro actual.</td></tr>`;
      return;
    }

    tbody.innerHTML = rows.map((e) => {
      const st: WaitlistStatus = e.status || 'waiting';
      const style = STATUS_STYLES[st];
      const wa = toWaPhone(e.whatsapp);
      const waMsg = encodeURIComponent(`Hola ${e.name.split(' ')[0] || ''}, somos RONDA 🍸. Abrimos cupos para una nueva noche en ${normalizeZone(e.interestZone)}. ¿Te enviamos el enlace de reserva?`);
      const dateStr = e.createdAt ? new Date(e.createdAt).toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

      return `
        <tr style="border-bottom:1px solid rgba(243,237,226,0.06);">
          <td style="padding:12px 16px;">
            <b style="color:var(--papel); font-size:13px; display:block;">${escapeHtml(e.name || 'Sin nombre')}</b>
            <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-top:3px;">
              ${e.source ? `<span style="font-size:10px; font-family:var(--font-mono); color:var(--humo);">${escapeHtml(e.source)}</span>` : ''}
              ${e.linkedin ? `<a href="${escapeHtml(e.linkedin)}" target="_blank" rel="noopener" style="font-size:10.5px; font-family:var(--font-mono); color:#60a5fa; text-decoration:none;">🔗 LinkedIn</a>` : ''}
            </div>
          </td>
          <td style="padding:12px 16px; font-family:var(--font-mono); font-size:11.5px;">
            <span style="color:var(--papel); display:block;">${escapeHtml(e.whatsapp || '—')}</span>
            <span style="color:var(--humo); font-size:10.5px;">${escapeHtml(e.email || '—')}</span>
          </td>
          <td style="padding:12px 16px;">
            <span style="color:var(--papel); font-size:12px; display:block;">${escapeHtml(normalizeZone(e.interestZone))}</span>
            <span style="font-size:10.5px; color:var(--humo); font-family:var(--font-mono);">${escapeHtml(dateStr)}</span>
          </td>
          <td style="padding:12px 16px;">
            <select class="sa-wl-status-select" data-id="${escapeHtml(e.id)}" style="background:${style.bg}; color:${style.color}; border:1px solid ${style.border}; border-radius:999px; padding:4px 10px; font-size:11px; font-family:var(--font-mono); font-weight:700; cursor:pointer; outline:none;">
              ${(Object.keys(STATUS_LABELS) as WaitlistStatus[]).map((k) => `<option value="${k}" style="background:#18111e; color:#f3ede2;"${k === st ? ' selected' : ''}>${STATUS_LABELS[k]}</option>`).join('')}
            </select>
          </td>
          <td style="padding:12px 16px; text-align:right;">
            <div style="display:inline-flex; gap:6px; justify-content:flex-end;">
              ${wa ? `<a href="https://wa.me/${wa}?text=${waMsg}" target="_blank" rel="noopener" class="btn" style="font-size:11px; padding:5px 10px; width:auto; flex:0 0 auto; text-decoration:none; background:rgba(121,211,172,0.12); border-color:rgba(121,211,172,0.35); color:#79D3AC;">💬 WA</a>` : ''}
              <button type="button" class="btn sa-wl-delete" data-id="${escapeHtml(e.id)}" data-name="${escapeHtml(e.name)}" style="font-size:11px; padding:5px 9px; width:auto; flex:0 0 auto; background:rgba(239,68,68,0.1); border-color:rgba(239,68,68,0.3); color:#f87171;" title="Eliminar registro">🗑️</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }
}
