import { collection, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';
import { RondaServices } from '../firebase-config.js';
import { RondaDialog } from '../dialog.js';
import { escapeHtml } from '../utils.js';
import { formatCop } from '../utils/number-format.js';
import { matchesSearchQuery } from '../utils/panel-filters.js';
import type { SuperAdminPanel } from './context.js';

export type ServiceRequestStatus = 'pending' | 'scheduled' | 'completed' | 'cancelled';

export interface ServiceCatalogItem {
  id: string;
  icon: string;
  title: string;
  subtitle: string;
  priceCop: number;
  description: string;
  active: boolean;
}

interface FlatServiceRequest {
  userId: string;
  userName: string;
  userEmail: string;
  userPhone: string;
  requestIndex: number;
  serviceName: string;
  requestedAt: string;
  status: ServiceRequestStatus;
  scheduledFor?: string;
  notes?: string;
}

const DEFAULT_SERVICES_CATALOG: ServiceCatalogItem[] = [
  {
    id: 'fotografo-pro',
    icon: '📸',
    title: 'Sesión con Fotógrafo Pro',
    subtitle: 'Retrato Urbano & Editorial · 45 min',
    priceCop: 120000,
    description: '5 fotos profesionales retocadas en locaciones exclusivas de Zona G o Parque Virrey para multiplicar tu atractivo presencial.',
    active: true
  },
  {
    id: 'asesoria-imagen',
    icon: '💄',
    title: 'Asesoría de Imagen & Maquillaje',
    subtitle: 'Estilismo Personalizado & Grooming',
    priceCop: 95000,
    description: 'Consultoría de estilo, paleta de colores y preparación previa al evento para proyectar máxima sofisticación y confianza.',
    active: true
  },
  {
    id: 'coaching-habilidades',
    icon: '🧠',
    title: 'Coaching en Habilidades Blandas',
    subtitle: 'Comunicación & Conexión Auténtica',
    priceCop: 110000,
    description: 'Sesión 1 a 1 para dominar el arte de las citas cortas: lenguaje no verbal, escucha activa y cómo generar intriga en 6 minutos.',
    active: true
  }
];

function getStatusBadge(status: ServiceRequestStatus): { label: string; color: string; bg: string } {
  switch (status) {
    case 'scheduled':
      return { label: 'Agendada', color: '#79D3AC', bg: 'rgba(121,211,172,0.14)' };
    case 'completed':
      return { label: 'Completada', color: '#93c5fd', bg: 'rgba(59,130,246,0.16)' };
    case 'cancelled':
      return { label: 'Cancelada', color: '#f87171', bg: 'rgba(239,68,68,0.14)' };
    default:
      return { label: 'Pendiente', color: '#f0a830', bg: 'rgba(240,168,48,0.16)' };
  }
}

export class ServicesPanel implements SuperAdminPanel {
  private stage: HTMLElement | null = null;
  private requests: FlatServiceRequest[] = [];
  private rawUsersMap = new Map<string, any[]>();
  private catalog: ServiceCatalogItem[] = [...DEFAULT_SERVICES_CATALOG];
  private activeTab: 'requests' | 'catalog' = 'requests';
  private filterStatus: 'all' | ServiceRequestStatus = 'all';
  private searchQuery = '';

  async render(stage: HTMLElement): Promise<void> {
    this.stage = stage;
    this.syncHeaderFilters();
    await this.loadData();
    this.draw();
  }

  private syncHeaderFilters(): void {
    const searchEl = document.getElementById('sa-services-search') as HTMLInputElement | null;
    const filterEl = document.getElementById('sa-services-filter') as HTMLSelectElement | null;
    if (searchEl) searchEl.value = this.searchQuery;
    if (filterEl) filterEl.value = this.filterStatus;
  }

  async refresh(): Promise<void> {
    if (!this.stage) return;
    await this.loadData();
    this.draw();
  }

  setFilter(status: 'all' | ServiceRequestStatus): void {
    this.filterStatus = status;
    this.draw();
  }

  setSearch(query: string): void {
    this.searchQuery = query;
    this.draw();
  }

  private async loadData(): Promise<void> {
    const fs = RondaServices.db;
    this.requests = [];
    this.rawUsersMap.clear();

    try {
      const catSnap = await getDoc(doc(fs, 'platform_settings', 'services_catalog'));
      if (catSnap.exists()) {
        const data = catSnap.data() as any;
        if (Array.isArray(data?.items) && data.items.length > 0) {
          this.catalog = data.items;
        }
      }
    } catch (err) {
      console.warn('[ServicesPanel] Usando catálogo base:', err);
    }

    try {
      const usersSnap = await getDocs(collection(fs, 'users'));
      usersSnap.forEach((uDoc) => {
        const u = uDoc.data() as any;
        const list = Array.isArray(u.serviceRequests) ? u.serviceRequests : [];
        if (list.length === 0) return;
        this.rawUsersMap.set(uDoc.id, list);
        list.forEach((req: any, idx: number) => {
          this.requests.push({
            userId: uDoc.id,
            userName: String(u.name || 'Cliente RONDA'),
            userEmail: String(u.email || ''),
            userPhone: String(u.phone || u.whatsapp || ''),
            requestIndex: idx,
            serviceName: String(req.serviceName || 'Servicio RONDA'),
            requestedAt: String(req.requestedAt || ''),
            status: (req.status as ServiceRequestStatus) || 'pending',
            scheduledFor: req.scheduledFor ? String(req.scheduledFor) : undefined,
            notes: req.notes ? String(req.notes) : undefined
          });
        });
      });

      this.requests.sort((a, b) => (b.requestedAt || '').localeCompare(a.requestedAt || ''));
    } catch (err) {
      console.error('[ServicesPanel] Error cargando solicitudes:', err);
    }
  }

  private estimatePriceForName(serviceName: string): number {
    const lower = serviceName.toLowerCase();
    const match = this.catalog.find((c) => lower.includes(c.title.toLowerCase().slice(0, 10)) || lower.includes(c.id.split('-')[0]));
    if (match) return match.priceCop;
    if (lower.includes('fot')) return 120000;
    if (lower.includes('imagen') || lower.includes('maquill')) return 95000;
    if (lower.includes('coach') || lower.includes('habil')) return 110000;
    return 100000;
  }

  private draw(): void {
    if (!this.stage) return;

    const pendingCount = this.requests.filter((r) => r.status === 'pending').length;
    const scheduledCount = this.requests.filter((r) => r.status === 'scheduled').length;
    const completedCount = this.requests.filter((r) => r.status === 'completed').length;
    const activeRevenue = this.requests
      .filter((r) => r.status !== 'cancelled')
      .reduce((acc, r) => acc + this.estimatePriceForName(r.serviceName), 0);

    const filtered = this.requests.filter((r) => {
      if (this.filterStatus !== 'all' && r.status !== this.filterStatus) return false;
      return matchesSearchQuery([r.userName, r.userEmail, r.userPhone, r.serviceName, r.userId], this.searchQuery);
    });

    this.stage.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:18px;">
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:12px;">
          <div class="sa-kpi-card">
            <span class="sa-kpi-label">Pendientes Concierge</span>
            <b class="sa-kpi-value" style="color:var(--luz);">${pendingCount}</b>
          </div>
          <div class="sa-kpi-card">
            <span class="sa-kpi-label">Sesiones Agendadas</span>
            <b class="sa-kpi-value" style="color:#79D3AC;">${scheduledCount}</b>
          </div>
          <div class="sa-kpi-card">
            <span class="sa-kpi-label">Completadas</span>
            <b class="sa-kpi-value">${completedCount}</b>
          </div>
          <div class="sa-kpi-card">
            <span class="sa-kpi-label">Pipeline Estimado</span>
            <b class="sa-kpi-value" style="color:var(--luz);">${formatCop(activeRevenue)}</b>
          </div>
        </div>

        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" id="sa-srv-tab-requests" class="btn ${this.activeTab === 'requests' ? 'ambar' : ''}" style="font-size:12px; padding:8px 16px; font-weight:700;">
            📋 Solicitudes (${this.requests.length})
          </button>
          <button type="button" id="sa-srv-tab-catalog" class="btn ${this.activeTab === 'catalog' ? 'ambar' : ''}" style="font-size:12px; padding:8px 16px; font-weight:700;">
            ✨ Catálogo Exclusivo (${this.catalog.length})
          </button>
        </div>

        ${this.activeTab === 'requests' ? this.renderRequestsHtml(filtered) : this.renderCatalogHtml()}
      </div>
    `;

    document.getElementById('sa-srv-tab-requests')?.addEventListener('click', () => {
      this.activeTab = 'requests';
      this.draw();
    });
    document.getElementById('sa-srv-tab-catalog')?.addEventListener('click', () => {
      this.activeTab = 'catalog';
      this.draw();
    });

    if (this.activeTab === 'requests') {
      this.stage.querySelectorAll('.sa-srv-status-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const el = btn as HTMLElement;
          const uid = el.dataset.uid || '';
          const idx = Number(el.dataset.idx);
          const nextStatus = (el.dataset.status || 'scheduled') as ServiceRequestStatus;
          await this.updateRequestStatus(uid, idx, nextStatus);
        });
      });
    } else {
      this.stage.querySelectorAll('.sa-srv-edit-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = (btn as HTMLElement).dataset.id || '';
          const item = this.catalog.find((c) => c.id === id);
          if (item) void this.openServiceModal(item);
        });
      });
      this.stage.querySelectorAll('.sa-srv-toggle-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = (btn as HTMLElement).dataset.id || '';
          const item = this.catalog.find((c) => c.id === id);
          if (!item) return;
          item.active = !item.active;
          await this.saveCatalog();
          this.draw();
        });
      });
    }
  }

  private renderRequestsHtml(list: FlatServiceRequest[]): string {
    if (list.length === 0) {
      return `
        <div class="sa-panel-card" style="text-align:center; padding:36px 20px;">
          <span style="font-size:28px; display:block; margin-bottom:8px;">✨</span>
          <b style="color:var(--papel); font-size:14px; display:block; margin-bottom:4px;">Sin Solicitudes de Servicios</b>
          <p style="color:var(--humo); font-size:12px; margin:0;">Cuando un cliente solicite Fotógrafo, Imagen o Coaching desde /app aparecerá aquí.</p>
        </div>
      `;
    }

    return `
      <div class="sa-panel-card" style="display:flex; flex-direction:column; gap:10px;">
        ${list.map((r) => {
          const badge = getStatusBadge(r.status);
          const dtLabel = r.requestedAt ? new Date(r.requestedAt).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' }) : 'Reciente';
          return `
            <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; background:rgba(243,237,226,0.03); border:1px solid var(--linea); border-radius:12px; padding:14px 16px;">
              <div style="min-width:220px; flex:1;">
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:4px;">
                  <b style="color:var(--papel); font-size:14px;">${escapeHtml(r.serviceName)}</b>
                  <span style="font-size:10px; font-family:var(--font-mono); color:${badge.color}; background:${badge.bg}; padding:2px 8px; border-radius:999px; font-weight:700;">${badge.label}</span>
                </div>
                <span style="font-size:12px; color:var(--luz); display:block;">${escapeHtml(r.userName)} · ${escapeHtml(r.userEmail || r.userId)}</span>
                <span style="font-size:11px; color:var(--humo); font-family:var(--font-mono);">Solicitado: ${escapeHtml(dtLabel)}${r.scheduledFor ? ` · Agenda: ${escapeHtml(r.scheduledFor)}` : ''}</span>
              </div>
              <div style="display:flex; gap:6px; flex-wrap:wrap;">
                ${r.status !== 'scheduled' && r.status !== 'completed' ? `<button type="button" class="btn ambar sa-srv-status-btn" data-uid="${escapeHtml(r.userId)}" data-idx="${r.requestIndex}" data-status="scheduled" style="font-size:11px; padding:6px 12px;">📅 Agendar</button>` : ''}
                ${r.status !== 'completed' ? `<button type="button" class="btn sa-srv-status-btn" data-uid="${escapeHtml(r.userId)}" data-idx="${r.requestIndex}" data-status="completed" style="font-size:11px; padding:6px 12px; background:rgba(121,211,172,0.12); border-color:rgba(121,211,172,0.35); color:#79D3AC;">✓ Completar</button>` : ''}
                ${r.status !== 'cancelled' && r.status !== 'completed' ? `<button type="button" class="btn sa-srv-status-btn" data-uid="${escapeHtml(r.userId)}" data-idx="${r.requestIndex}" data-status="cancelled" style="font-size:11px; padding:6px 10px; background:rgba(239,68,68,0.12); border-color:rgba(239,68,68,0.35); color:#f87171;">✕</button>` : ''}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  private renderCatalogHtml(): string {
    return `
      <div class="sa-panel-card" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:14px;">
        ${this.catalog.map((c) => `
          <div style="background:rgba(243,237,226,0.03); border:1px solid ${c.active ? 'rgba(240,168,48,0.35)' : 'var(--linea)'}; border-radius:14px; padding:16px; display:flex; flex-direction:column; justify-content:space-between; gap:12px; opacity:${c.active ? '1' : '0.6'};">
            <div>
              <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; margin-bottom:6px;">
                <b style="font-size:14.5px; color:var(--papel);">${escapeHtml(c.icon)} ${escapeHtml(c.title)}</b>
                <span class="chip ambar" style="font-size:10px; white-space:nowrap;">${formatCop(c.priceCop)}</span>
              </div>
              <span style="font-size:11px; color:var(--luz); display:block; margin-bottom:6px; font-family:var(--font-mono);">${escapeHtml(c.subtitle)}</span>
              <p style="font-size:12px; color:var(--humo); margin:0; line-height:1.45;">${escapeHtml(c.description)}</p>
            </div>
            <div style="display:flex; gap:8px; justify-content:space-between; align-items:center; padding-top:8px; border-top:1px dashed var(--linea);">
              <span style="font-size:10.5px; font-family:var(--font-mono); color:${c.active ? '#79D3AC' : '#f87171'};">${c.active ? '● Activo en App' : '○ Pausado'}</span>
              <div style="display:flex; gap:6px;">
                <button type="button" class="btn sa-srv-toggle-btn" data-id="${escapeHtml(c.id)}" style="font-size:11px; padding:5px 10px;">${c.active ? 'Pausar' : 'Activar'}</button>
                <button type="button" class="btn ambar sa-srv-edit-btn" data-id="${escapeHtml(c.id)}" style="font-size:11px; padding:5px 10px;">Editar</button>
              </div>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  private async updateRequestStatus(uid: string, idx: number, status: ServiceRequestStatus): Promise<void> {
    const arr = this.rawUsersMap.get(uid);
    if (!arr || !arr[idx]) return;

    let scheduledFor = arr[idx].scheduledFor || '';
    if (status === 'scheduled') {
      const ok = await RondaDialog.confirm({
        title: 'Agendar Servicio Concierge',
        message: `¿Confirmar agendamiento de "${arr[idx].serviceName}"?`,
        icon: '📅',
        confirmText: '✓ Marcar Agendada',
        cancelText: 'Cancelar'
      });
      if (!ok) return;
      if (!scheduledFor) scheduledFor = 'Coordinado vía Concierge';
    }

    const updated = arr.map((item, i) => (
      i === idx ? { ...item, status, ...(scheduledFor ? { scheduledFor } : {}), updatedAt: new Date().toISOString() } : item
    ));

    try {
      await updateDoc(doc(RondaServices.db, 'users', uid), { serviceRequests: updated });
      await this.refresh();
    } catch (err: any) {
      await RondaDialog.alert({
        title: 'Error actualizando solicitud',
        message: err?.message || 'No se pudo actualizar el estado en Firestore.',
        icon: '⚠️',
        type: 'danger'
      });
    }
  }

  async openServiceModal(existing?: ServiceCatalogItem): Promise<void> {
    const isEdit = Boolean(existing);
    const modal = document.createElement('div');
    modal.className = 'modal-overlay active';
    modal.style.zIndex = '10200';
    modal.innerHTML = `
      <div class="tel" style="width:100%; max-width:440px; background:#150e1c; border:1px solid rgba(240,168,48,0.35); border-radius:20px;">
        <div class="tel-in" style="padding:22px 20px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px;">
            <h3 style="margin:0; font-family:var(--font-display); color:var(--papel); font-size:18px;">${isEdit ? 'Editar Servicio' : 'Nuevo Servicio Exclusivo'}</h3>
            <button type="button" id="sa-srv-modal-close" class="modal-icon-btn">✕</button>
          </div>
          <div style="display:flex; flex-direction:column; gap:10px;">
            <input id="sa-srv-icon" class="ronda-input" placeholder="Emoji (ej. ✨)" value="${escapeHtml(existing?.icon || '✨')}">
            <input id="sa-srv-title" class="ronda-input" placeholder="Nombre del servicio" value="${escapeHtml(existing?.title || '')}">
            <input id="sa-srv-sub" class="ronda-input" placeholder="Subtítulo / Duración" value="${escapeHtml(existing?.subtitle || '')}">
            <input id="sa-srv-price" type="number" class="ronda-input" placeholder="Precio COP (ej. 120000)" value="${existing?.priceCop ?? 100000}">
            <textarea id="sa-srv-desc" class="ronda-input" rows="3" placeholder="Descripción para el cliente">${escapeHtml(existing?.description || '')}</textarea>
            <button type="button" id="sa-srv-save" class="btn ambar" style="font-weight:700; padding:11px;">Guardar en Catálogo</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    const close = () => modal.remove();
    modal.querySelector('#sa-srv-modal-close')?.addEventListener('click', close);
    modal.querySelector('#sa-srv-save')?.addEventListener('click', async () => {
      const title = (modal.querySelector('#sa-srv-title') as HTMLInputElement).value.trim();
      if (!title) return;
      const item: ServiceCatalogItem = {
        id: existing?.id || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32),
        icon: (modal.querySelector('#sa-srv-icon') as HTMLInputElement).value.trim() || '✨',
        title,
        subtitle: (modal.querySelector('#sa-srv-sub') as HTMLInputElement).value.trim(),
        priceCop: Number((modal.querySelector('#sa-srv-price') as HTMLInputElement).value) || 0,
        description: (modal.querySelector('#sa-srv-desc') as HTMLTextAreaElement).value.trim(),
        active: existing?.active ?? true
      };
      if (isEdit) {
        this.catalog = this.catalog.map((c) => (c.id === existing!.id ? item : c));
      } else {
        this.catalog = [...this.catalog, item];
      }
      await this.saveCatalog();
      close();
      this.activeTab = 'catalog';
      this.draw();
    });
  }

  private async saveCatalog(): Promise<void> {
    await setDoc(doc(RondaServices.db, 'platform_settings', 'services_catalog'), {
      items: this.catalog,
      updatedAt: new Date().toISOString()
    }, { merge: true });
  }
}
