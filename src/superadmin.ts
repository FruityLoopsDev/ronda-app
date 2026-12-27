import { DB, User, Scout, Host, Reservation, RondaEvent } from './db.js';
import { normalizeNightMenu, buildNightMenuStatusBadgeHtml, DEFAULT_DRINK_PRICE_COP } from './night-menu.js';
import { RondaDialog, promptCancelEventReason } from './dialog.js';
import { Auth } from './auth.js';
import { escapeHtml, formatDateTime } from './utils.js';
import { formatCop } from './utils/number-format.js';
import { collection, query, where, getDocs, doc, setDoc, updateDoc, deleteDoc, limit, getCountFromServer } from 'firebase/firestore';
import { RondaServices } from './firebase-config.js';
import { renderRondaFooter } from './footer.js';
import { APP_VERSION } from './version.js';
import { KycPanel } from './panels/kyc-panel.js';
import { TreasuryPanel } from './panels/treasury-panel.js';
import { VenuesPanel } from './panels/venues-panel.js';
import { WaitlistPanel } from './panels/waitlist-panel.js';
import { AcquisitionPanel } from './panels/acquisition-panel.js';
import { ServicesPanel } from './panels/services-panel.js';
import { TicketsPanel } from './panels/tickets-panel.js';
import { NequiPaymentsPanel } from './panels/nequi-payments-panel.js';
import type { SuperAdminSection } from './panels/context.js';
import {
  matchesBookingPaymentFilter,
  matchesMetricsPeriod,
  matchesSearchQuery,
  matchesSuperAdminEventFilter,
  type BookingPaymentFilter,
  type MetricsPeriodFilter,
  type SuperAdminEventFilter
} from './utils/panel-filters.js';

// El shell solo conoce identificadores de sección: cada módulo los declara en
// `src/panels/context.ts` para poder montarse sin depender de este archivo.
export type AdminSection = SuperAdminSection;

// Re-export por compatibilidad: el tipo del caso KYC ahora vive con su módulo.
export type { KycReviewCase } from './panels/kyc-panel.js';

export interface InvestToken {
  token: string;
  name: string;
  leadId: string;
  role: 'founder' | 'investor' | 'guest';
  ring: 'A1' | 'A2' | 'A3' | 'A4' | 'GEN';
  phone?: string;
  notes?: string;
  active: boolean;
  createdAt: string;
}

export class SuperAdminController {
  // --- Estado de Navegación del Shell Global ---
  public currentSection: AdminSection = 'summary';
  private currentUser: any = null;

  // --- Módulos independientes montados en #admin-stage ---
  private readonly kyc = new KycPanel();
  private readonly treasury = new TreasuryPanel({ navigate: (section) => void this.switchSection(section) });
  private readonly venues = new VenuesPanel();
  private readonly waitlist = new WaitlistPanel();
  private readonly acquisition = new AcquisitionPanel();
  private readonly services = new ServicesPanel();
  private readonly tickets = new TicketsPanel();
  private readonly payments = new NequiPaymentsPanel();
  private unsubBookings: Array<() => void> = [];
  private unsubPaymentsBadge: (() => void) | null = null;
  private eventsFilter: SuperAdminEventFilter = 'all';
  private bookingSearchQuery = '';
  private bookingFilterStatus: BookingPaymentFilter = 'all';
  private metricsPeriod: MetricsPeriodFilter = 'all';
  private rerenderBookingsRows: (() => void) | null = null;
  private rerenderMetricsVerdicts: (() => void) | null = null;

  // --- T-8.2: Tokens de inversión Pista Privada FFF ---
  private tokens: InvestToken[] = [];
  private tokensLoading = false;

  constructor() {}

  async init(user?: any) {
    console.log('[SuperAdminController] Inicializando Super Admin Global...');
    this.currentUser = user || Auth.currentUser;
    this.setupShellNavigation();
    this.startGlobalPaymentsBadgeSync();
    renderRondaFooter();
    await this.switchSection('summary');
  }

  private startGlobalPaymentsBadgeSync() {
    if (this.unsubPaymentsBadge) {
      this.unsubPaymentsBadge();
      this.unsubPaymentsBadge = null;
    }
    this.unsubPaymentsBadge = DB.subscribeToPaymentReviews(
      (reviews) => {
        const pendingCount = reviews.filter((r) => r.status === 'pending').length;
        const badge = document.getElementById('sa-nav-payments-badge');
        if (badge) {
          badge.textContent = String(pendingCount);
          badge.style.display = pendingCount > 0 ? 'inline-flex' : 'none';
        }
      },
      (err) => console.warn('[SuperAdmin] No se pudo sincronizar badge de pagos:', err)
    );
  }

  // Configura navegación lateral, menú móvil, selector de portal y logout único
  private setupShellNavigation() {
    // 1. Manejo del cajón (drawer) en móvil
    const openBtn = document.getElementById('admin-btn-menu-open');
    const closeBtn = document.getElementById('admin-btn-menu-close');
    const sidebar = document.getElementById('admin-sidebar');
    const overlay = document.getElementById('admin-sidebar-overlay');

    const toggleDrawer = (open: boolean) => {
      if (sidebar) sidebar.classList.toggle('open', open);
      if (overlay) overlay.style.display = open ? 'block' : 'none';
    };

    openBtn?.addEventListener('click', () => toggleDrawer(true));
    closeBtn?.addEventListener('click', () => toggleDrawer(false));
    overlay?.addEventListener('click', () => toggleDrawer(false));

    // 2. Navegación entre secciones
    document.querySelectorAll<HTMLElement>('.admin-nav-item').forEach((item) => {
      item.addEventListener('click', () => {
        const sec = item.getAttribute('data-section') as AdminSection;
        if (sec) {
          void this.switchSection(sec);
          toggleDrawer(false);
        }
      });
    });

    // 3. Selector de saltar a portal
    const portalSelect = document.getElementById('admin-portal-switch') as HTMLSelectElement | null;
    portalSelect?.addEventListener('change', () => {
      if (portalSelect.value) {
        window.location.href = portalSelect.value;
      }
    });

    // 4. Logout único en el pie del sidebar
    const logoutBtn = document.getElementById('admin-btn-logout');
    logoutBtn?.addEventListener('click', async () => {
      const confirmLogout = await RondaDialog.confirm({
        title: 'Cerrar Sesión',
        message: '¿Estás seguro de que deseas salir del panel SuperAdmin?',
        confirmText: 'Cerrar Sesión',
        cancelText: 'Cancelar',
        icon: '🚪'
      });
      if (confirmLogout) {
        await Auth.logout();
        window.location.href = '/index.html';
      }
    });

    // 5. Cargar perfil de usuario en el sidebar
    this.updateUserSidebarProfile();
  }

  private updateUserSidebarProfile() {
    const user = this.currentUser || Auth.currentUser;
    const nameEl = document.getElementById('admin-user-name');
    const roleEl = document.getElementById('admin-user-role');
    const avatarEl = document.getElementById('admin-user-avatar');

    const displayName = user?.name || user?.displayName || user?.email?.split('@')[0] || 'César Dela Croix';
    const initial = displayName.charAt(0).toUpperCase();

    if (nameEl) nameEl.textContent = displayName;
    if (roleEl) roleEl.textContent = user?.role ? user.role.toUpperCase() : 'SUPERADMIN';
    if (avatarEl) avatarEl.textContent = initial;
  }

  // Cambia la vista activa del SuperAdmin
  public async switchSection(section: AdminSection): Promise<void> {
    if (this.currentSection === 'waitlist' && section !== 'waitlist') {
      this.waitlist.destroy();
    }
    if (this.currentSection === 'payments' && section !== 'payments') {
      this.payments.destroy();
    }
    if (this.currentSection === 'bookings' && section !== 'bookings') {
      this.unsubBookings.forEach((u) => u());
      this.unsubBookings = [];
      this.rerenderBookingsRows = null;
    }
    if (this.currentSection === 'metrics' && section !== 'metrics') {
      this.rerenderMetricsVerdicts = null;
    }
    this.currentSection = section;

    // Actualizar clase activa en el menú lateral
    document.querySelectorAll<HTMLElement>('.admin-nav-item').forEach((item) => {
      const isTarget = item.getAttribute('data-section') === section;
      item.classList.toggle('active', isTarget);
    });

    // Renderizar cabecera modular
    this.renderHeader(section);

    // Renderizar cuerpo del escenario
    await this.renderSectionContent(section);
  }

  private bindRefreshButton(btnId: string, action: () => Promise<void> | void): void {
    const btn = document.getElementById(btnId) as HTMLButtonElement | null;
    if (!btn) return;
    btn.addEventListener('click', async () => {
      const prevHtml = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '↻ Actualizando…';
      try {
        await action();
        btn.innerHTML = '✓ Actualizado';
        setTimeout(() => {
          if (btn.isConnected) btn.innerHTML = prevHtml;
        }, 1200);
      } catch (err) {
        console.error(`[SuperAdmin] Error en ${btnId}:`, err);
        btn.innerHTML = prevHtml;
      } finally {
        btn.disabled = false;
      }
    });
  }

  // Renderiza la cabecera dinámica de cada vista
  private renderHeader(section: AdminSection) {
    const titleEl = document.getElementById('admin-view-title');
    const subtitleEl = document.getElementById('admin-view-subtitle');
    const actionsEl = document.getElementById('admin-header-actions');
    const filtersEl = document.getElementById('admin-header-filters');

    if (!titleEl || !subtitleEl || !actionsEl || !filtersEl) return;

    switch (section) {
      case 'summary':
        titleEl.textContent = 'Resumen General';
        subtitleEl.textContent = 'Indicadores clave del ecosistema y accesos directos a los módulos operativos.';
        actionsEl.innerHTML = `
          <button class="btn ambar" id="sa-header-refresh-summary" style="font-size: 11.5px; padding: 8px 16px; font-weight: 700;">
            ↻ Actualizar
          </button>
        `;
        filtersEl.innerHTML = `
          <span style="font-size: 10.5px; color: #79D3AC; font-family: var(--font-mono); background: rgba(121,211,172,0.1); border: 1px solid rgba(121,211,172,0.3); padding: 4px 10px; border-radius: 999px;">
            ● Ecosistema Operativo
          </span>
          <span style="font-size: 10.5px; color: var(--humo); font-family: var(--font-mono);">
            Bogotá D.C. · Versión ${APP_VERSION}
          </span>
        `;
        this.bindRefreshButton('sa-header-refresh-summary', () => this.loadRealMetrics());
        break;

      case 'kyc':
        titleEl.textContent = 'Verificación KYC';
        subtitleEl.textContent = 'Cola prioritaria de verificación manual: selfie vs documento y validación del umbral biométrico.';
        actionsEl.innerHTML = `
          <button class="btn" id="sa-kyc-refresh" style="font-size: 11.5px; padding: 8px 16px; background: rgba(243,237,226,0.06); border: 1px solid var(--linea); color: var(--papel);">
            ↻ Actualizar cola
          </button>
        `;
        filtersEl.innerHTML = `
          <span style="font-size: 10.5px; color: var(--luz); font-family: var(--font-mono); background: rgba(240,168,48,0.1); border: 1px solid rgba(240,168,48,0.3); padding: 4px 10px; border-radius: 999px;">
            ● Revisión manual · Tier 2
          </span>
          <span style="font-size: 10.5px; color: var(--humo); font-family: var(--font-mono);">
            Aprobar eleva al usuario a Tier 2 y desbloquea reservas
          </span>
        `;
        this.bindRefreshButton('sa-kyc-refresh', () => this.kyc.refresh());
        break;

      case 'treasury':
        titleEl.textContent = 'Liquidaciones B2B & Tesorería';
        subtitleEl.textContent = 'Gestión de comisiones para Scouts de expansión y Hosters de sala, con bloqueo fiscal por RUT y PILA.';
        actionsEl.innerHTML = `
          <button class="btn" id="sa-liq-refresh" style="font-size: 11.5px; padding: 8px 16px; background: rgba(243,237,226,0.06); border: 1px solid var(--linea); color: var(--papel);">
            ↻ Actualizar
          </button>
        `;
        filtersEl.innerHTML = `
          <span style="font-size: 10.5px; color: var(--humo); font-family: var(--font-mono); border: 1px dashed rgba(240,168,48,0.35); background: rgba(240,168,48,0.06); padding: 4px 10px; border-radius: 999px;">
            🛡️ Validación obligatoria: RUT activo + PILA del mes
          </span>
          <span style="font-size: 10.5px; color: var(--humo); font-family: var(--font-mono);">
            Desembolso exclusivamente manual aprobado por SuperAdmin
          </span>
        `;
        this.bindRefreshButton('sa-liq-refresh', () => this.treasury.refresh());
        break;

      case 'venues':
        titleEl.textContent = 'Bares y Anfitriones';
        subtitleEl.textContent = 'Alta, ficha comercial y estado operativo de los locales aliados, con exclusividad territorial de 500 m.';
        actionsEl.innerHTML = `
          <button class="btn" id="sa-venues-refresh" style="font-size: 11.5px; padding: 8px 16px; background: rgba(243,237,226,0.06); border: 1px solid var(--linea); color: var(--papel); white-space: nowrap; width: auto; flex: 0 0 auto;">
            ↻ Actualizar
          </button>
          <button class="btn ambar" id="sa-btn-new-venue" style="font-size: 11.5px; padding: 8px 16px; font-weight: 700; white-space: nowrap; width: auto; flex: 0 0 auto;">
            + Registrar Local
          </button>
        `;
        filtersEl.innerHTML = `
          <input type="text" id="sa-venues-search" class="ronda-input" placeholder="🔍 Buscar por nombre, zona o NIT…" style="margin-bottom:0; max-width:260px; font-size:11.5px; padding:6px 12px;">
          <select id="sa-venues-filter" class="ronda-input" style="margin-bottom:0; max-width:180px; font-size:11.5px; padding:6px 10px;">
            <option value="all">Todos los locales</option>
            <option value="active">Activos en red</option>
            <option value="paused">Pausados</option>
          </select>
        `;
        this.bindRefreshButton('sa-venues-refresh', () => this.venues.refresh());
        document.getElementById('sa-btn-new-venue')?.addEventListener('click', () => this.venues.openCreate());
        break;

      case 'events':
        titleEl.textContent = 'Noches y Eventos';
        subtitleEl.textContent = 'Programación de citas Speed Dating, aforos vendidos y orquestación del motor MEM-RR.';
        actionsEl.innerHTML = `
          <button class="btn ambar" id="sa-btn-new-event" style="font-size: 11.5px; padding: 8px 16px; font-weight: 700;">
            + Programar Noche
          </button>
        `;
        filtersEl.innerHTML = `
          <select id="sa-filter-events" class="ronda-input" style="margin-bottom:0; max-width:210px; font-size:11.5px; padding:6px 10px;">
            <option value="all">Todas las noches</option>
            <option value="upcoming">Próximas noches</option>
            <option value="live">En curso ahora</option>
            <option value="past">Finalizadas</option>
            <option value="pending_approval">Por aprobar</option>
            <option value="cancelled">Canceladas</option>
          </select>
          <span style="font-size:11px; color:var(--humo); font-family:var(--font-mono);">Rotación: Rondas de 6 minutos</span>
        `;
        {
          const eventsSelect = document.getElementById('sa-filter-events') as HTMLSelectElement | null;
          if (eventsSelect) {
            eventsSelect.value = this.eventsFilter;
            eventsSelect.addEventListener('change', async () => {
              this.eventsFilter = (eventsSelect.value as SuperAdminEventFilter) || 'all';
              const stage = document.getElementById('admin-stage');
              if (!stage) return;
              await this.renderEventsSection(stage);
            });
          }
          document.getElementById('sa-btn-new-event')?.addEventListener('click', async () => {
            const stage = document.getElementById('admin-stage');
            if (!stage) return;
            await this.openCreateNightForm(stage, () => this.renderEventsSection(stage));
          });
        }
        break;

      case 'bookings':
        titleEl.textContent = 'Reservas y Asistentes';
        subtitleEl.textContent = 'Comprobantes de pago Nequi, estado de verificación de identidad y control de acceso.';
        actionsEl.innerHTML = `
          <button class="btn" id="sa-btn-export-bookings" style="font-size: 11.5px; padding: 8px 16px; background: rgba(243,237,226,0.06); border: 1px solid var(--linea); color: var(--papel);">
            📥 Exportar Asistentes
          </button>
        `;
        filtersEl.innerHTML = `
          <input type="text" id="sa-search-booking" class="ronda-input" placeholder="🔍 Buscar por nombre, correo, teléfono o UID…" style="margin-bottom:0; max-width:280px; font-size:11.5px; padding:6px 12px;">
          <select id="sa-filter-booking" class="ronda-input" style="margin-bottom:0; max-width:190px; font-size:11.5px; padding:6px 10px;">
            <option value="all">Todas las reservas</option>
            <option value="confirmed">Confirmadas / Pagadas</option>
            <option value="pending">Pendientes de pago</option>
          </select>
        `;
        {
          const searchEl = document.getElementById('sa-search-booking') as HTMLInputElement | null;
          const filterEl = document.getElementById('sa-filter-booking') as HTMLSelectElement | null;
          if (searchEl) {
            searchEl.value = this.bookingSearchQuery;
            searchEl.addEventListener('input', () => {
              this.bookingSearchQuery = searchEl.value;
              this.rerenderBookingsRows?.();
            });
          }
          if (filterEl) {
            filterEl.value = this.bookingFilterStatus;
            filterEl.addEventListener('change', () => {
              this.bookingFilterStatus = (filterEl.value as BookingPaymentFilter) || 'all';
              this.rerenderBookingsRows?.();
            });
          }
        }
        break;

      case 'waitlist':
        titleEl.textContent = 'Lista de Espera';
        subtitleEl.textContent = 'Demanda acumulada por zonas en tiempo real para apertura y balanceo de fechas.';
        actionsEl.innerHTML = `
          <button class="btn" id="sa-btn-csv-waitlist" style="font-size: 11.5px; padding: 8px 14px; background: rgba(243,237,226,0.06); border-color: var(--linea); color: var(--papel);">
            📥 Exportar CSV
          </button>
          <button class="btn ambar" id="sa-btn-export-waitlist" style="font-size: 11.5px; padding: 8px 16px; font-weight: 700;">
            📢 Notificar Nueva Fecha
          </button>
        `;
        filtersEl.innerHTML = `
          <span id="sa-waitlist-live-badge" style="font-size: 11px; color: #79D3AC; font-family: var(--font-mono);">
            ● Conectando en tiempo real…
          </span>
        `;
        document.getElementById('sa-btn-csv-waitlist')?.addEventListener('click', () => this.waitlist.exportCsv());
        document.getElementById('sa-btn-export-waitlist')?.addEventListener('click', () => this.waitlist.openNotifyModal());
        break;

      case 'users':
        titleEl.textContent = 'Usuarios y Permisos';
        subtitleEl.textContent = 'Simulador de roles, permisos de staff, red de Scouts/Hosters y Pista Privada FFF.';
        actionsEl.innerHTML = ``;
        filtersEl.innerHTML = `
          <span style="font-size: 11px; color: var(--humo); font-family: var(--font-mono);">
            Control administrativo central y emisión de credenciales
          </span>
        `;
        break;

      case 'metrics': {
        const now = new Date();
        const monthName = now.toLocaleDateString('es-CO', { month: 'long' });
        const monthLabel = monthName.charAt(0).toUpperCase() + monthName.slice(1);
        const quarterNum = Math.floor(now.getMonth() / 3) + 1;
        titleEl.textContent = 'Métricas y Finanzas';
        subtitleEl.textContent = 'Desglose analítico de las 4 líneas de ingresos, márgenes de liquidación y retención.';
        actionsEl.innerHTML = `
          <button class="btn ambar" id="sa-btn-download-report" style="font-size: 11.5px; padding: 8px 16px; font-weight: 700;">
            📊 Descargar Reporte
          </button>
        `;
        filtersEl.innerHTML = `
          <select id="sa-metrics-period" class="ronda-input" style="margin-bottom:0; max-width:210px; font-size:11.5px; padding:6px 10px;">
            <option value="all">Histórico completo</option>
            <option value="month">Mes en curso (${escapeHtml(monthLabel)})</option>
            <option value="quarter">Q${quarterNum} ${now.getFullYear()}</option>
          </select>
        `;
        const periodSel = document.getElementById('sa-metrics-period') as HTMLSelectElement | null;
        if (periodSel) {
          periodSel.value = this.metricsPeriod;
          periodSel.addEventListener('change', () => {
            this.metricsPeriod = (periodSel.value as MetricsPeriodFilter) || 'all';
            this.rerenderMetricsVerdicts?.();
          });
        }
        break;
      }

      case 'settings':
        titleEl.textContent = 'Configuración del Sistema';
        subtitleEl.textContent = 'Parámetros del motor MEM-RR, reglas de acceso KYC y pasarela de pago.';
        actionsEl.innerHTML = `
          <button class="btn ambar" id="sa-btn-save-settings" style="font-size: 11.5px; padding: 8px 18px; font-weight: 700;">
            💾 Guardar Cambios
          </button>
        `;
        filtersEl.innerHTML = `
          <span style="font-size: 11px; color: var(--humo); font-family: var(--font-mono);">
            Modo de alta seguridad · Cambios auditados en Firebase
          </span>
        `;
        break;

      case 'acquisition':
        titleEl.textContent = 'Dashboard de Adquisición';
        subtitleEl.textContent = 'Métricas reales del funnel de fundadores: leads, conversión, pagos y rendimiento por embajador.';
        actionsEl.innerHTML = `
          <button class="btn ambar" id="sa-acq-refresh" style="font-size: 11.5px; padding: 8px 16px; font-weight: 700;">
            ↻ Actualizar Métricas
          </button>
        `;
        filtersEl.innerHTML = `
          <span style="font-size: 10.5px; color: var(--luz); font-family: var(--font-mono); background: rgba(240,168,48,0.1); border: 1px solid rgba(240,168,48,0.3); padding: 4px 10px; border-radius: 999px;">
            ● Datos en tiempo real desde Firestore
          </span>
        `;
        this.bindRefreshButton('sa-acq-refresh', () => this.acquisition.refresh());
        break;

      case 'payments':
        titleEl.textContent = 'Historial y Verificación de Pagos';
        subtitleEl.textContent = 'Auditoría en tiempo real de comprobantes Nequi, aprobaciones, rechazos y recaudo histórico.';
        actionsEl.innerHTML = `
          <button class="btn ambar" id="sa-payments-refresh" style="font-size: 11.5px; padding: 8px 16px; font-weight: 700;">
            ↻ Actualizar
          </button>
        `;
        filtersEl.innerHTML = `
          <span id="sa-payments-live-badge" style="font-size: 11px; color: #79D3AC; font-family: var(--font-mono);">
            ● Sincronizando en tiempo real…
          </span>
        `;
        this.bindRefreshButton('sa-payments-refresh', () => this.payments.refresh());
        break;

      case 'services':
        titleEl.textContent = 'Servicios Exclusivos';
        subtitleEl.textContent = 'Solicitudes Concierge de clientes (Fotógrafo Pro, Imagen, Coaching) y catálogo activo.';
        actionsEl.innerHTML = `
          <button class="btn" id="sa-services-refresh" style="font-size: 11.5px; padding: 8px 14px; background: rgba(243,237,226,0.06); border-color: var(--linea); color: var(--papel);">
            ↻ Actualizar
          </button>
          <button class="btn ambar" id="sa-services-new" style="font-size: 11.5px; padding: 8px 16px; font-weight: 700;">
            + Nuevo Servicio
          </button>
        `;
        filtersEl.innerHTML = `
          <input type="text" id="sa-services-search" class="ronda-input" placeholder="🔍 Buscar cliente o servicio…" style="margin-bottom:0; max-width:240px; font-size:11.5px; padding:6px 12px;">
          <select id="sa-services-filter" class="ronda-input" style="margin-bottom:0; max-width:170px; font-size:11.5px; padding:6px 10px;">
            <option value="all">Todas las solicitudes</option>
            <option value="pending">Pendientes</option>
            <option value="scheduled">Agendadas</option>
            <option value="completed">Completadas</option>
            <option value="cancelled">Canceladas</option>
          </select>
        `;
        this.bindRefreshButton('sa-services-refresh', () => this.services.refresh());
        document.getElementById('sa-services-new')?.addEventListener('click', () => void this.services.openServiceModal());
        document.getElementById('sa-services-search')?.addEventListener('input', (ev) => {
          this.services.setSearch((ev.target as HTMLInputElement).value);
        });
        document.getElementById('sa-services-filter')?.addEventListener('change', (ev) => {
          this.services.setFilter((ev.target as HTMLSelectElement).value as any);
        });
        break;

      case 'tickets':
        titleEl.textContent = 'Soporte & Tickets';
        subtitleEl.textContent = 'Reportes técnicos y urgencias enviadas desde los locales aliados (tickets_test / tickets_prod).';
        actionsEl.innerHTML = `
          <button class="btn" id="sa-tickets-refresh" style="font-size: 11.5px; padding: 8px 14px; background: rgba(243,237,226,0.06); border-color: var(--linea); color: var(--papel);">
            ↻ Actualizar
          </button>
        `;
        filtersEl.innerHTML = `
          <input type="text" id="sa-tickets-search" class="ronda-input" placeholder="🔍 Buscar ticket, UID, ruta o evento…" style="margin-bottom:0; max-width:250px; font-size:11.5px; padding:6px 12px;">
          <select id="sa-tickets-status" class="ronda-input" style="margin-bottom:0; max-width:150px; font-size:11.5px; padding:6px 10px;">
            <option value="all">Todos los estados</option>
            <option value="OPEN">Abiertos</option>
            <option value="IN_PROGRESS">En Proceso</option>
            <option value="RESOLVED">Resueltos</option>
          </select>
          <select id="sa-tickets-priority" class="ronda-input" style="margin-bottom:0; max-width:140px; font-size:11.5px; padding:6px 10px;">
            <option value="all">Todas las prioridades</option>
            <option value="P1">P1 · Urgente</option>
            <option value="P2">P2 · Media</option>
            <option value="P3">P3 · Baja</option>
          </select>
        `;
        this.bindRefreshButton('sa-tickets-refresh', () => this.tickets.refresh());
        document.getElementById('sa-tickets-search')?.addEventListener('input', (ev) => {
          this.tickets.setSearch((ev.target as HTMLInputElement).value);
        });
        document.getElementById('sa-tickets-status')?.addEventListener('change', (ev) => {
          this.tickets.setStatusFilter((ev.target as HTMLSelectElement).value as any);
        });
        document.getElementById('sa-tickets-priority')?.addEventListener('change', (ev) => {
          this.tickets.setPriorityFilter((ev.target as HTMLSelectElement).value as any);
        });
        break;
    }
  }

  // Renderiza el contenido del contenedor `#admin-stage`
  private async renderSectionContent(section: AdminSection): Promise<void> {
    const stage = document.getElementById('admin-stage');
    if (!stage) return;

    switch (section) {
      case 'summary':
        this.renderSummarySection(stage);
        break;
      case 'venues':
        await this.venues.render(stage);
        break;
      case 'events':
        await this.renderEventsSection(stage);
        break;
      case 'bookings':
        await this.renderBookingsSection(stage);
        break;
      case 'waitlist':
        await this.waitlist.render(stage);
        break;
      case 'users':
        this.renderUsersSection(stage);
        break;
      case 'metrics':
        await this.renderMetricsSection(stage);
        break;
      case 'settings':
        this.renderSettingsSection(stage);
        break;
      // Módulos independientes: cada uno se pinta a sí mismo en el escenario.
      case 'kyc':
        await this.kyc.render(stage);
        break;
      case 'treasury':
        await this.treasury.render(stage);
        break;
      case 'acquisition':
        await this.acquisition.render(stage);
        break;
      case 'payments':
        await this.payments.render(stage);
        break;
      case 'services':
        await this.services.render(stage);
        break;
      case 'tickets':
        await this.tickets.render(stage);
        break;
    }
  }

  // --- SECCIÓN 1: RESUMEN GENERAL ---
  private renderSummarySection(stage: HTMLElement) {
    const venuesCount = Object.keys(DB.memoryDb?.venues || {}).length || 6;

    stage.innerHTML = `
      <div style="display: flex; flex-direction: column; gap: 24px;">
        
        <!-- 4 Líneas de Negocio (KPIs Principales) -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px;">
          <div id="sa-card-b2c" style="background: rgba(243,237,226,0.04); border: 1px solid var(--linea); border-radius: 14px; padding: 20px;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span style="font-size: 11px; color: var(--humo); font-family: var(--font-mono); text-transform: uppercase;">🎟️ Línea 1: Tickets B2C</span>
              <span style="font-size: 9.5px; font-family: var(--font-mono); color: #79D3AC; background: rgba(121,211,172,0.12); padding: 2px 6px; border-radius: 4px;">Activo</span>
            </div>
            <b id="sa-metric-b2c-value" style="font-size: 28px; color: var(--papel); font-family: var(--font-display); display: block; margin-top: 6px;">$12.450.000</b>
            <span id="sa-metric-b2c-badge" style="display:none; font-size:10px; font-family: var(--font-mono); color: #f0a830; border: 1px dashed rgba(240,168,48,0.5); border-radius: 6px; padding: 2px 6px; margin-top: 4px;">📈 Estimado / Proyectado</span>
            <span id="sa-metric-b2c-sub" style="font-size: 10.5px; color: var(--botella); font-family: var(--font-mono); display:block; margin-top: 6px;">+18% vs semana anterior</span>
          </div>

          <div style="background: rgba(243,237,226,0.04); border: 1px solid var(--linea); border-radius: 14px; padding: 20px;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span style="font-size: 11px; color: var(--humo); font-family: var(--font-mono); text-transform: uppercase;">🏢 Línea 2: SaaS Bares B2B</span>
              <span style="font-size: 9.5px; font-family: var(--font-mono); color: var(--luz); background: rgba(240,168,48,0.12); padding: 2px 6px; border-radius: 4px;">Recurrente</span>
            </div>
            <b style="font-size: 28px; color: var(--luz); font-family: var(--font-display); display: block; margin-top: 6px;">$3.800.000</b>
            <span id="sa-metric-venues-sub" style="font-size: 10.5px; color: var(--humo); font-family: var(--font-mono); display:block; margin-top:6px;">${venuesCount} locales bajo suscripción</span>
          </div>

          <div style="background: rgba(243,237,226,0.04); border: 1px solid var(--linea); border-radius: 14px; padding: 20px;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span style="font-size: 11px; color: var(--humo); font-family: var(--font-mono); text-transform: uppercase;">📊 Línea 3: Data Insights</span>
              <span style="font-size: 9.5px; font-family: var(--font-mono); color: #79D3AC; background: rgba(121,211,172,0.12); padding: 2px 6px; border-radius: 4px;">B2B</span>
            </div>
            <b style="font-size: 28px; color: var(--papel); font-family: var(--font-display); display: block; margin-top: 6px;">$2.100.000</b>
            <span style="font-size: 10.5px; color: var(--humo); font-family: var(--font-mono); display:block; margin-top:6px;">Reportes de Maridaje & Consumo</span>
          </div>

          <div style="background: rgba(243,237,226,0.04); border: 1px solid var(--linea); border-radius: 14px; padding: 20px;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span style="font-size: 11px; color: var(--humo); font-family: var(--font-mono); text-transform: uppercase;">🍸 Línea 4: Segunda Cita</span>
              <span style="font-size: 9.5px; font-family: var(--font-mono); color: #ff8ca8; background: rgba(255,140,168,0.12); padding: 2px 6px; border-radius: 4px;">Comisión 25%</span>
            </div>
            <b style="font-size: 28px; color: #ff8ca8; font-family: var(--font-display); display: block; margin-top: 6px;">$1.650.000</b>
            <span style="font-size: 10.5px; color: var(--humo); font-family: var(--font-mono); display:block; margin-top:6px;">Monetización de Match Exitoso</span>
          </div>
        </div>

        <!-- Infrastructure & Security Health Status -->
        <div style="background: rgba(20, 15, 26, 0.6); border: 1px solid var(--linea); border-radius: 16px; padding: 20px;">
          <h4 style="font-family: var(--font-display); font-size: 16px; color: var(--papel); margin: 0 0 14px;">⚡ Estado del Ecosistema RONDA</h4>
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px;">
            <div style="display: flex; align-items: center; gap: 12px; background: rgba(243,237,226,0.03); padding: 12px 14px; border-radius: 10px; border: 1px solid rgba(243,237,226,0.08);">
              <span style="font-size: 20px;">🔥</span>
              <div>
                <b style="font-size: 12px; color: var(--papel); display: block;">Firebase Firestore</b>
                <span style="font-size: 10px; color: #79D3AC; font-family: var(--font-mono);">● Operativo (v10)</span>
              </div>
            </div>

            <div style="display: flex; align-items: center; gap: 12px; background: rgba(243,237,226,0.03); padding: 12px 14px; border-radius: 10px; border: 1px solid rgba(243,237,226,0.08);">
              <span style="font-size: 20px;">💚</span>
              <div>
                <b style="font-size: 12px; color: var(--papel); display: block;">Pagos Nequi</b>
                <span style="font-size: 10px; color: #79D3AC; font-family: var(--font-mono);">● Cobro Manual Activo</span>
              </div>
            </div>

            <div style="display: flex; align-items: center; gap: 12px; background: rgba(243,237,226,0.03); padding: 12px 14px; border-radius: 10px; border: 1px solid rgba(243,237,226,0.08);">
              <span style="font-size: 20px;">🛡️</span>
              <div>
                <b style="font-size: 12px; color: var(--papel); display: block;">Biometría & OCR</b>
                <span style="font-size: 10px; color: #79D3AC; font-family: var(--font-mono);">● MediaPipe + Tesseract</span>
              </div>
            </div>

            <div style="display: flex; align-items: center; gap: 12px; background: rgba(243,237,226,0.03); padding: 12px 14px; border-radius: 10px; border: 1px solid rgba(243,237,226,0.08);">
              <span style="font-size: 20px;">🔄</span>
              <div>
                <b style="font-size: 12px; color: var(--papel); display: block;">Motor Round-Robin</b>
                <span style="font-size: 10px; color: #79D3AC; font-family: var(--font-mono);">● Algoritmo MEM-RR</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Banner de solicitudes de cambio de carta pendientes -->
        <div id="sa-pending-menus-banner" style="display:none;"></div>

        <!-- Accesos rápidos: cada bloque vive ahora en su propia sección del menú -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px;">
          <button id="sa-goto-kyc" class="sa-quick-link">
            <span style="font-size:22px;">🛡️</span>
            <span style="display:flex; flex-direction:column; gap:3px; flex:1;">
              <b style="font-family:var(--font-display); font-size:14px; color:var(--papel);">Verificación KYC</b>
              <span style="font-size:11.5px; color:var(--humo);">Cola prioritaria de verificación manual de identidad.</span>
            </span>
            <span style="font-size:15px; color:var(--luz);">→</span>
          </button>

          <button id="sa-goto-treasury" class="sa-quick-link">
            <span style="font-size:22px;">💸</span>
            <span style="display:flex; flex-direction:column; gap:3px; flex:1;">
              <b style="font-family:var(--font-display); font-size:14px; color:var(--papel);">Liquidaciones B2B & Tesorería</b>
              <span style="font-size:11.5px; color:var(--humo);">Comisiones de Scouts y Hosters, desembolsos y validación RUT/PILA.</span>
            </span>
            <span style="font-size:15px; color:var(--luz);">→</span>
          </button>

          <button id="sa-goto-events" class="sa-quick-link">
            <span style="font-size:22px;">🍸</span>
            <span style="display:flex; flex-direction:column; gap:3px; flex:1;">
              <b style="font-family:var(--font-display); font-size:14px; color:var(--papel);">Cartas de Cortesía & Noches</b>
              <span id="sa-events-menu-sub" style="font-size:11.5px; color:var(--humo);">Autorizar cambios de cócteles de bienvenida y programar eventos.</span>
            </span>
            <span style="font-size:15px; color:var(--luz);">→</span>
          </button>
        </div>

      </div>
    `;

    this.attachSummaryListeners();
    void this.loadRealMetrics();
  }

  private attachSummaryListeners() {
    // Cada módulo vive ahora en su propia sección: el Resumen solo enlaza.
    document.getElementById('sa-goto-kyc')?.addEventListener('click', () => void this.switchSection('kyc'));
    document.getElementById('sa-goto-treasury')?.addEventListener('click', () => void this.switchSection('treasury'));
    document.getElementById('sa-goto-events')?.addEventListener('click', () => void this.switchSection('events'));
  }

  // --- SECCIÓN 2: BARES Y ANFITRIONES ---
  // --- SECCIÓN 3: NOCHES Y EVENTOS ---
  private async renderEventsSection(stage: HTMLElement) {
    const events = await DB.getAllEvents();
    const filteredEvents = events.filter((e) => matchesSuperAdminEventFilter(e.status, this.eventsFilter));
    const upcomingEvents = events.filter((e) => matchesSuperAdminEventFilter(e.status, 'upcoming'));
    const nextEvent = upcomingEvents[0];
    const totalSold = events.reduce((acc, e) => acc + (e.participants?.length || 0), 0);
    const totalCapacity = events.reduce((acc, e) => acc + (e.capacity || (e.tables ? e.tables * 2 : 24)), 0);
    const pendingMenuEvents = events.filter(e => e.menu?.pendingProposal?.status === 'pending');
    const reviewedMenuEvents = events.filter(e =>
      e.menu?.pendingProposal?.status === 'approved' || e.menu?.pendingProposal?.status === 'rejected'
    );
    const pendingNightProposals = events.filter(e => e.status === 'pending_approval');
    const isFiltering = this.eventsFilter !== 'all';

    // Sincronizar el selector de cabecera con el estado actual
    const headerSelect = document.getElementById('sa-filter-events') as HTMLSelectElement | null;
    if (headerSelect && headerSelect.value !== this.eventsFilter) {
      headerSelect.value = this.eventsFilter;
    }

    stage.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:20px;">
        <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap:14px;">
          <div style="background:rgba(243,237,226,0.04); border:1px solid var(--linea); border-radius:14px; padding:18px;">
            <span style="font-size:11px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase;">Próxima Noche Speed Dating</span>
            <b style="font-size:24px; color:var(--papel); font-family:var(--font-display); display:block; margin-top:4px;">${nextEvent?.dayDate || 'Por programar'}</b>
            <span style="font-size:11px; color:#79D3AC; font-family:var(--font-mono);">${nextEvent?.venueName || 'Local por asignar'}</span>
          </div>
          <div style="background:rgba(243,237,226,0.04); border:1px solid var(--linea); border-radius:14px; padding:18px;">
            <span style="font-size:11px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase;">Boletos Vendidos Global</span>
            <b style="font-size:24px; color:var(--luz); font-family:var(--font-display); display:block; margin-top:4px;">${totalSold} / ${totalCapacity || 24} Cupos</b>
            <span style="font-size:11px; color:var(--humo); font-family:var(--font-mono);">${totalCapacity > 0 ? Math.round((totalSold / totalCapacity) * 100) : 0}% aforo cubierto</span>
          </div>
          <div style="background:rgba(243,237,226,0.04); border:1px solid var(--linea); border-radius:14px; padding:18px;">
            <span style="font-size:11px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase;">Algoritmo en Puerta</span>
            <b style="font-size:24px; color:var(--papel); font-family:var(--font-display); display:block; margin-top:4px;">MEM-RR v2.4</b>
            <span style="font-size:11px; color:#79D3AC; font-family:var(--font-mono);">M2 (Mesas 1 a 1) + M4</span>
          </div>
        </div>

        ${this.renderPendingMenuProposalsHtml(pendingMenuEvents, reviewedMenuEvents)}

        ${this.renderPendingNightProposalsHtml(pendingNightProposals)}

        <div style="background:rgba(20,15,26,0.8); border:1px solid var(--linea); border-radius:16px; padding:22px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; flex-wrap:wrap; gap:10px;">
            <h4 style="font-family:var(--font-display); font-size:16px; color:var(--papel); margin:0;">
              Calendario de Noches Programadas (${isFiltering ? `${filteredEvents.length} de ${events.length}` : events.length})
            </h4>
            ${isFiltering ? `
              <button type="button" id="sa-btn-reset-events-filter" class="btn" style="font-size:11px; padding:5px 12px; background:rgba(243,237,226,0.05); border:1px solid var(--linea); color:var(--luz);">
                ✕ Mostrar todas
              </button>
            ` : ''}
          </div>

          ${filteredEvents.length > 0 ? `
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; background:rgba(243,237,226,0.03); border:1px solid var(--linea); border-radius:10px; padding:10px 14px; margin-bottom:14px;">
              <label style="display:flex; align-items:center; gap:10px; font-size:12px; color:var(--papel); cursor:pointer;">
                <input type="checkbox" id="sa-select-all-events" style="accent-color:#f0a830; width:15px; height:15px; cursor:pointer;">
                <span>Seleccionar todas (${filteredEvents.length})</span>
                <span id="sa-selected-events-count" style="font-family:var(--font-mono); font-size:11px; color:var(--humo);">0 seleccionadas</span>
              </label>
              <button type="button" id="sa-btn-bulk-delete-events" disabled style="background:rgba(239,68,68,0.14); border:1px solid rgba(239,68,68,0.45); color:#f87171; font-size:11.5px; font-weight:700; padding:6px 14px; border-radius:8px; cursor:pointer; opacity:0.45;">
                🗑️ Eliminar seleccionadas
              </button>
            </div>
          ` : ''}
          
          <div style="display:flex; flex-direction:column; gap:12px;">
            ${events.length === 0 ? `
              <div style="background:rgba(243,237,226,0.02); border:1px dashed var(--linea); border-radius:12px; padding:36px; text-align:center;">
                <span style="font-size:28px; display:block; margin-bottom:8px;">📅</span>
                <b style="color:var(--papel); font-size:14px; display:block; margin-bottom:4px;">Sin Noches Registradas</b>
                <p style="color:var(--humo); font-size:12px; margin:0;">Usa el botón "+ Programar Noche" o ejecuta el script de siembra para habilitar la primera convocatoria oficial.</p>
              </div>
            ` : filteredEvents.length === 0 ? `
              <div style="background:rgba(243,237,226,0.02); border:1px dashed var(--linea); border-radius:12px; padding:32px; text-align:center;">
                <span style="font-size:26px; display:block; margin-bottom:8px;">🔎</span>
                <b style="color:var(--papel); font-size:14px; display:block; margin-bottom:4px;">Sin noches para el filtro seleccionado</b>
                <p style="color:var(--humo); font-size:12px; margin:0 0 12px;">Hay ${events.length} noche(s) registrada(s) en total, pero ninguna coincide con este estado.</p>
                <button type="button" class="btn sa-btn-clear-events-filter" style="font-size:11.5px; padding:7px 14px; border-color:var(--luz); color:var(--luz);">
                  Ver todas las noches
                </button>
              </div>
            ` : this.buildEventsListHtml(filteredEvents)}
          </div>
        </div>
      </div>
    `;

    this.attachPendingMenuListeners(stage, pendingMenuEvents);
    this.attachPendingNightProposalsListeners(stage, pendingNightProposals);

    stage.querySelectorAll('#sa-btn-reset-events-filter, .sa-btn-clear-events-filter').forEach((btn) => {
      btn.addEventListener('click', async () => {
        this.eventsFilter = 'all';
        const sel = document.getElementById('sa-filter-events') as HTMLSelectElement | null;
        if (sel) sel.value = 'all';
        await this.renderEventsSection(stage);
      });
    });

    this.bindEventsListActions(stage, () => this.renderEventsSection(stage));
  }

  private bindEventsListActions(stage: HTMLElement, rerender: () => Promise<void>): void {

    stage.querySelectorAll('.sa-btn-cancel-event').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const eventId = btn.getAttribute('data-event-id');
        if (!eventId) return;

        const reason = await promptCancelEventReason(eventId, { isSuperadmin: true });
        if (!reason) return;

        try {
          const actorUid = this.currentUser?.uid || 'superadmin';
          const result = await DB.cancelEvent(eventId, { actorUid, actorRole: 'superadmin', reason });
          await RondaDialog.alert({
            title: 'Evento Cancelado',
            message: `La noche ${eventId} quedó marcada como cancelada (${result.affectedBookingsCount} reserva(s) actualizada(s)).`,
            icon: '✓'
          });
          await rerender();
        } catch (err: any) {
          await RondaDialog.alert({
            title: 'Error al cancelar evento',
            message: err?.message || 'No se pudo cancelar el evento.',
            icon: '⚠️',
            type: 'danger'
          });
        }
      });
    });

    // Selección múltiple y eliminación conjunta en Superadmin
    const saSelectAll = document.getElementById('sa-select-all-events') as HTMLInputElement | null;
    const saItemCbs = Array.from(stage.querySelectorAll('.sa-event-select-cb')) as HTMLInputElement[];
    const saCountEl = document.getElementById('sa-selected-events-count');
    const saBulkDeleteBtn = document.getElementById('sa-btn-bulk-delete-events') as HTMLButtonElement | null;

    const getSaSelectedIds = () => saItemCbs.filter(c => c.checked).map(c => c.getAttribute('data-event-id') || '').filter(Boolean);
    const syncSaSelectionUi = () => {
      const count = getSaSelectedIds().length;
      if (saCountEl) saCountEl.textContent = `${count} seleccionada(s)`;
      if (saSelectAll) saSelectAll.checked = saItemCbs.length > 0 && count === saItemCbs.length;
      if (saBulkDeleteBtn) {
        saBulkDeleteBtn.disabled = count === 0;
        saBulkDeleteBtn.style.opacity = count === 0 ? '0.45' : '1';
        saBulkDeleteBtn.textContent = count > 0 ? `🗑️ Eliminar seleccionadas (${count})` : '🗑️ Eliminar seleccionadas';
      }
    };

    saSelectAll?.addEventListener('change', () => {
      saItemCbs.forEach(cb => { cb.checked = !!saSelectAll.checked; });
      syncSaSelectionUi();
    });
    saItemCbs.forEach(cb => cb.addEventListener('change', syncSaSelectionUi));

    const runSaDeleteIds = async (ids: string[]) => {
      if (ids.length === 0) return;
      const ok = await RondaDialog.confirm({
        title: ids.length === 1 ? 'Eliminar Evento' : `Eliminar ${ids.length} Eventos`,
        message: `¿Confirmas eliminar permanentemente ${ids.length} noche(s) de Firestore? Se actualizarán las reservas asociadas.`,
        icon: '🗑️',
        type: 'danger',
        confirmText: `🗑️ Eliminar (${ids.length})`,
        cancelText: 'Volver'
      });
      if (!ok) return;

      try {
        const actorUid = this.currentUser?.uid || 'superadmin';
        const res = await DB.deleteEvents(ids, { actorUid, actorRole: 'superadmin' });
        await RondaDialog.alert({
          title: 'Eventos Eliminados',
          message: `Se eliminaron ${res.deletedCount} noche(s) (${res.affectedBookingsCount} reserva(s) actualizada(s)).`,
          icon: '✓'
        });
        await rerender();
      } catch (err: any) {
        await RondaDialog.alert({
          title: 'Error al eliminar',
          message: err?.message || 'No se pudieron eliminar los eventos.',
          icon: '⚠️',
          type: 'danger'
        });
      }
    };

    stage.querySelectorAll('.sa-btn-delete-event').forEach((btn) => {
      btn.addEventListener('click', () => {
        const eventId = btn.getAttribute('data-event-id');
        if (eventId) void runSaDeleteIds([eventId]);
      });
    });

    saBulkDeleteBtn?.addEventListener('click', () => {
      void runSaDeleteIds(getSaSelectedIds());
    });
  }

  private async openCreateNightForm(stage: HTMLElement, rerender: () => Promise<void>): Promise<void> {
    // Cargar venues activos para el selector
    const venues = await DB.getVenues() || [];
    const activeVenues = venues.filter((v: any) => v.status === 'active');

    if (activeVenues.length === 0) {
      await RondaDialog.alert({
        title: 'Sin locales disponibles',
        message: 'No hay locales activos en la red. Registra un local aliado primero usando el botón "+ Registrar Local" en la sección "Bares y Anfitriones".',
        icon: '🏢'
      });
      return;
    }

    // Inyectar formulario simple con selector de venue
    const venueOptions = activeVenues.map((v: any) => `<option value="${escapeHtml(v.id)}">${escapeHtml(v.name || v.id)}</option>`).join('');
    stage.innerHTML = `
      <div style="background:rgba(243,237,226,0.04); border:1px solid var(--linea); border-radius:14px; padding:20px;">
        <h4 style="font-family:var(--font-display); font-size:16px; color:var(--papel); margin:0 0 12px;">🌟 Nueva Noche Speed Dating</h4>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:12px; margin-bottom:16px;">
          <div>
            <label style="display:flex; flex-direction:column; gap:5px; font-size:11px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase;">Nombre del evento *</label>
            <input type="text" id="sa-night-name" class="ronda-input" style="margin-bottom:0; padding:8px; width:100%; box-sizing:border-box; background:#0e0a12; color:#f3ede2; border:1px solid var(--linea); border-radius:8; font-size:13px;" placeholder="Noche Speed Dating - Noviembre 2026">
          </div>
          <div>
            <label style="display:flex; flex-direction:column; gap:5px; font-size:11px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase;">Venue *</label>
            <select id="sa-night-venue" class="ronda-input" style="margin-bottom:0; padding:8px; width:100%; box-sizing:border-box; background:#0e0a12; color:#f3ede2; border:1px solid var(--linea); border-radius:8; font-size:13px;">
              <option value="" disabled selected>-- Seleccionar venue --</option>
              ${venueOptions}
            </select>
          </div>
        </div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:12px;">
          <div>
            <label style="display:flex; flex-direction:column; gap:5px; font-size:11px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase;">Fecha y Hora *</label>
            <input type="datetime-local" id="sa-night-datetime" class="ronda-input" style="margin-bottom:0; padding:8px; width:100%; box-sizing:border-box; background:#0e0a12; color:#f3ede2; border:1px solid var(--linea); border-radius:8; font-size:13px;" required>
          </div>
          <div>
            <label style="display:flex; flex-direction:column; gap:5px; font-size:11px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase;">Hora fin *</label>
            <input type="time" id="sa-night-end" class="ronda-input" style="margin-bottom:0; padding:8px; width:100%; box-sizing:border-box; background:#0e0a12; color:#f3ede2; border:1px solid var(--linea); border-radius:8; font-size:13px;" required>
          </div>
        </div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:12px; margin-top:12px;">
          <div>
            <label style="display:flex; flex-direction:column; gap:5px; font-size:11px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase;">Mesas *</label>
            <input type="number" id="sa-night-tables" class="ronda-input" style="margin-bottom:0; padding:8px; width:100%; box-sizing:border-box; background:#0e0a12; color:#f3ede2; border:1px solid var(--linea); border-radius:8; font-size:13px;" value="12" min="1" required>
          </div>
          <div>
            <label style="display:flex; flex-direction:column; gap:5px; font-size:11px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase;">Precio (COP)</label>
            <input type="number" id="sa-night-price" class="ronda-input" style="margin-bottom:0; padding:8px; width:100%; box-sizing:border-box; background:#0e0a12; color:#f3ede2; border:1px solid var(--linea); border-radius:8; font-size:13px;" min="0" placeholder="0">
          </div>
          <div>
            <label style="display:flex; flex-direction:column; gap:5px; font-size:11px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase;">Zona</label>
            <input type="text" id="sa-night-zone" class="ronda-input" style="margin-bottom:0; padding:8px; width:100%; box-sizing:border-box; background:#0e0a12; color:#f3ede2; border:1px solid var(--linea); border-radius:8; font-size:13px;" placeholder="Ej. Zona Norte">
          </div>
        </div>
        <div style="margin-top:16px; padding-top:16px; border-top:1px solid var(--linea);">
          <label style="display:flex; flex-direction:column; gap:5px; font-size:11px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase;">Estado inicial *</label>
          <select id="sa-night-status" class="ronda-input" style="margin-bottom:0; padding:8px; width:100%; box-sizing:border-box; background:#0e0a12; color:#f3ede2; border:1px solid var(--linea); border-radius:8; font-size:13px;">
            <option value="waiting">Waiting</option>
            <option value="in_progress">In Progress</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
        <div style="display:flex; gap:12px; margin-top:24px; justify-content:flex-end;">
          <button id="sa-night-cancel" class="btn" style="flex:1; padding:10px; font-size:12px; background:rgba(243,237,226,0.05); border-color:var(--linea); color:var(--humo);">Cancelar</button>
          <button id="sa-night-save" class="btn ambar" style="flex:2; padding:10px; font-size:12px; font-weight:700;">Crear Noche</button>
        </div>
      </div>
    `;

    // Attach listeners
    const self = this;
    document.getElementById('sa-night-cancel')?.addEventListener('click', () => void rerender());
    document.getElementById('sa-night-save')?.addEventListener('click', async () => await self.saveNewEvent(stage, rerender));
  }

  private async saveNewEvent(stage: HTMLElement, rerender: () => Promise<void>): Promise<void> {
    // Read form values safely
    const name = (document.getElementById('sa-night-name') as HTMLInputElement | null)?.value?.trim() || '';
    const venueId = (document.getElementById('sa-night-venue') as HTMLSelectElement | null)?.value || '';
    const dateTime = (document.getElementById('sa-night-datetime') as HTMLInputElement | null)?.value?.trim() || '';
    const endTime = (document.getElementById('sa-night-end') as HTMLInputElement | null)?.value?.trim() || '';
    const tables = (document.getElementById('sa-night-tables') as HTMLInputElement | null)?.value?.trim() || '12';
    const price = (document.getElementById('sa-night-price') as HTMLInputElement | null)?.value?.trim() || '';
    const zone = (document.getElementById('sa-night-zone') as HTMLInputElement | null)?.value?.trim() || '';
    const status = (document.getElementById('sa-night-status') as HTMLSelectElement | null)?.value || 'waiting';

    // Validate required fields
    if (!name) {
      await RondaDialog.alert({
        title: 'Validación requerida',
        message: 'El nombre del evento es obligatorio.',
        icon: '⚠️'
      });
      return;
    }

    if (!venueId) {
      await RondaDialog.alert({
        title: 'Validación requerida',
        message: 'Debes seleccionar un venue aliado.',
        icon: '⚠️'
      });
      return;
    }

    if (!dateTime) {
      await RondaDialog.alert({
        title: 'Validación requerida',
        message: 'La fecha y hora son obligatorias.',
        icon: '⚠️'
      });
      return;
    }

    if (!endTime) {
      await RondaDialog.alert({
        title: 'Validación requerida',
        message: 'La hora de fin es obligatoria.',
        icon: '⚠️'
      });
      return;
    }

    if (!tables || Number(tables) < 1) {
      await RondaDialog.alert({
        title: 'Validación requerida',
        message: 'Debes especificar al menos 1 mesa.',
        icon: '⚠️'
      });
      return;
    }

    // Get venue info
    const venues = await DB.getVenues() || [];
    const venue = venues.find((v: any) => v.id === venueId);
    const venueName = venue ? venue.name : 'Venue ' + venueId;

    // Build the RondaEvent object
    const event: RondaEvent = {
      id: `evt_${Date.now()}`,
      venueId: venueId,
      venueName: venueName,
      name: name,
      dayDate: formatDateTime(dateTime),
      timeRange: `${dateTime ? dateTime.split('T')[1] : ''} - ${endTime}`,
      tables: Number(tables) || 12,
      tablesCount: Number(tables) || 12,
      capacity: (Number(tables) || 12) * 2,
      price: price ? Number(price) : undefined,
      priceFormatted: price ? formatCop(price, { suffix: false }) : undefined,
      zone: zone || (venue ? venue.zone || '' : ''),
      status: status || 'waiting',
      participants: [],
      currentRound: 0,
      activeMatches: [],
      playedPairs: [],
      verificationPolicy: {
        requirement: 'not_required',
        allowedMethods: []
      },
      roundEndsAt: undefined,
      menu: undefined,
      cancelledAt: undefined,
      cancelledBy: undefined,
      cancelledByRole: undefined,
      cancellationReason: undefined,
      scheduledAt: undefined,
      proposedBy: undefined,
      proposedByName: undefined,
      proposedAt: undefined,
      proposalNotes: undefined,
      approvedAt: undefined,
      approvedBy: undefined,
      rejectedReason: undefined,
      reviewedAt: undefined,
      reviewedBy: undefined
    };

    // Show saving indicator
    const saveBtn = document.getElementById('sa-night-save') as HTMLButtonElement | null;
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = 'Guardando…';
    }

    try {
      // Save the event to Firestore
      const savedEvent = await DB.saveEvent(event);

      // Register audit log
      const actorUid = this.currentUser?.uid || 'superadmin';
      await DB.logAudit({
        action: 'event_created',
        actor_uid: actorUid,
        actor_type: 'superadmin',
        entity_type: 'event',
        entity_id: savedEvent.id,
        new_state: {
          id: savedEvent.id,
          name: savedEvent.name,
          venueName: savedEvent.venueName,
          dayDate: savedEvent.dayDate,
          status: savedEvent.status,
          tables: savedEvent.tables
        },
        reason: 'Nueva noche creada desde panel SuperAdmin',
        timestamp: new Date().toISOString()
      });

      // Show success alert
      await RondaDialog.alert({
        title: 'Noche creada 🍸',
        message: `<b>${escapeHtml(savedEvent.name)}</b> fue programada exitosamente.<br/>Fecha: ${escapeHtml(savedEvent.dayDate)} · Venue: ${escapeHtml(savedEvent.venueName)} · Mesas: ${savedEvent.tables} · Estado: <b>${savedEvent.status}</b>`,
        icon: '✅',
        html: true
      });

      // Re-render the events section
      void this.renderEventsSection(stage);
    } catch (err: any) {
      console.error('[SuperAdmin] Error creating event:', err);
      await RondaDialog.alert({
        title: 'Error al crear noche',
        message: err?.message || 'No se pudo crear la noche en Firestore. Revisa las reglas y los datos.',
        icon: '⚠️',
        type: 'danger'
      });
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Crear Noche';
      }
    }
  }

  private formatEventDateBadge(e: RondaEvent): { top: string; day: string; month: string } {
    const MONTHS = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
    const WEEKDAYS = ['DOM', 'LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB'];

    if (e.scheduledAt) {
      const parsed = new Date(e.scheduledAt);
      if (!Number.isNaN(parsed.getTime())) {
        return {
          top: WEEKDAYS[parsed.getDay()] || 'EVE',
          day: String(parsed.getDate()).padStart(2, '0'),
          month: MONTHS[parsed.getMonth()] || '',
        };
      }
    }

    const raw = (e.dayDate || '').trim();
    const weekdayMatch = raw.match(/^[a-záéíóúñ]{3}/i);
    const top = weekdayMatch ? weekdayMatch[0].toUpperCase() : 'EVE';
    const dayMatch = raw.match(/\b(\d{1,2})\b/);
    const day = dayMatch ? dayMatch[1].padStart(2, '0') : '—';
    const monthMatch = raw.match(/\b(ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|may(?:o)?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|sep(?:tiembre)?|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?)\b/i);
    const month = monthMatch ? monthMatch[1].slice(0, 3).toUpperCase() : '';
    return { top, day, month };
  }

  private buildEventsListHtml(events: RondaEvent[]): string {
    if (events.length === 0) return `<div style="background:rgba(243,237,226,0.02); border:1px dashed var(--linea); border-radius:12px; padding:36px; text-align:center;"><span style="font-size:28px; display:block; margin-bottom:8px;">📅</span><b style="color:var(--papel); font-size:14px; display:block; margin-bottom:4px;">Sin Noches Registradas</b><p style="color:var(--humo); font-size:12px; margin:0;">Usa el botón "+ Nueva Noche" para programar tu primera convocatoria oficial.</p></div>`;
    return events.map((e) => {
      const badge = this.formatEventDateBadge(e);
      const isCancelled = e.status === 'cancelled';
      const isFinished = e.status === 'finished' || e.status === 'completed';
      const statusLabel = isCancelled ? 'Cancelada' : (isFinished ? 'Finalizada' : (e.status || 'Activa'));
      const statusColor = isCancelled ? '#f87171' : (isFinished ? 'var(--luz)' : '#79D3AC');
      const statusBg = isCancelled ? 'rgba(239,68,68,0.12)' : (isFinished ? 'rgba(240,168,48,0.14)' : 'rgba(121,211,172,0.1)');
      return `<div style="display:flex; justify-content:space-between; align-items:center; background:rgba(243,237,226,0.03); border:1px solid var(--linea); border-radius:12px; padding:16px; flex-wrap:wrap; gap:12px;"><div style="display:flex; align-items:center; gap:14px;"><input type="checkbox" class="sa-event-select-cb" data-event-id="${escapeHtml(e.id)}"><div class="sa-event-date-tile${isCancelled ? ' is-cancelled' : ''}"><div class="sa-event-date-top">${escapeHtml(badge.top)}</div><div class="sa-event-date-body"><span class="sa-event-date-day">${escapeHtml(badge.day)}</span>${badge.month ? `<span class="sa-event-date-month">${escapeHtml(badge.month)}</span>` : ''}</div></div><div><b style="font-size:14px; color:var(--papel); display:block;">${escapeHtml(e.name || 'Speed Dating · Noche Clásica')}</b><span style="font-size:11.5px; color:var(--humo);">${escapeHtml(e.dayDate || 'Fecha por confirmar')} · ${escapeHtml(e.venueName || 'Local asignado')} · ${e.participants?.length || 0} confirmados</span></div></div><div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">${buildNightMenuStatusBadgeHtml(e.menu)}<span style="font-size:10.5px; font-family:var(--font-mono); color:${statusColor}; background:${statusBg}; padding:4px 10px; border-radius:999px;">${escapeHtml(statusLabel)}</span>${!isCancelled && !isFinished ? `<button type="button" class="btn sa-btn-cancel-event" data-event-id="${escapeHtml(e.id)}" style="background:rgba(240,168,48,0.12); border:1px solid rgba(240,168,48,0.35); color:var(--luz); font-size:11px; padding:7px 12px; border-radius:8px; cursor:pointer;">✕ Cancelar</button>` : ''}<button type="button" class="btn sa-btn-delete-event" data-event-id="${escapeHtml(e.id)}" style="background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.35); color:#f87171; font-size:11px; padding:7px 12px; border-radius:8px; cursor:pointer;" title="Eliminar evento permanentemente">🗑️ Eliminar</button><a href="/admin.html" class="btn ambar" style="font-size:11px; padding:7px 14px; text-decoration:none; font-weight:700;">Control en Sala</a></div></div>`;
    }).join('');
  }

  private renderPendingMenuProposalsHtml(pendingEvents: RondaEvent[], reviewedEvents: RondaEvent[] = []): string {
    if (pendingEvents.length === 0 && reviewedEvents.length === 0) {
      return `
        <div style="background:rgba(20,15,26,0.6); border:1px solid var(--linea); border-radius:14px; padding:14px 18px; display:flex; justify-content:space-between; align-items:center; gap:10px;">
          <span style="font-size:12.5px; color:var(--humo);">🍸 <strong style="color:var(--papel);">Cartas de Cortesía:</strong> No hay modificaciones pendientes ni historial reciente.</span>
        </div>
      `;
    }

    const pendingCards = pendingEvents.map((ev) => {
      const currentMenu = normalizeNightMenu(ev.menu);
      const proposal = currentMenu.pendingProposal!;
      const currentPrice = ev.price ?? currentMenu.priceCop ?? DEFAULT_DRINK_PRICE_COP;
      const proposedPrice = proposal.priceCop ?? currentPrice;

      return `
        <div style="background:rgba(243,237,226,0.03); border:1px solid rgba(240,168,48,0.35); border-radius:12px; padding:16px;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap; margin-bottom:10px;">
            <div>
              <b style="font-size:14px; color:var(--papel); display:block;">${escapeHtml(ev.venueName || 'Local aliado')} · ${escapeHtml(ev.name || 'Noche RONDA')}</b>
              <span style="font-size:11.5px; color:var(--humo);">
                Solicitado por <strong style="color:var(--papel);">${escapeHtml(proposal.requestedByName || proposal.requestedBy || 'Bar')}</strong>
                · ${escapeHtml(new Date(proposal.requestedAt).toLocaleString('es-CO'))}
              </span>
              ${proposal.notes ? `<div style="margin-top:4px;font-size:12px;color:var(--luz);">Motivo: "${escapeHtml(proposal.notes)}"</div>` : ''}
            </div>
            ${buildNightMenuStatusBadgeHtml(currentMenu)}
          </div>

          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:12px; margin:12px 0;">
            <div style="background:rgba(239,68,68,0.06); border:1px solid rgba(239,68,68,0.22); border-radius:10px; padding:10px 12px;">
              <div style="font-size:10.5px; font-family:var(--font-mono); color:#f87171; text-transform:uppercase; font-weight:700; margin-bottom:6px;">Carta Vigente (${formatCop(currentPrice)})</div>
              ${currentMenu.cocktails.map((c, i) => `
                <div style="font-size:12px; color:var(--papel); margin-bottom:4px;">
                  ${i + 1}. <strong>${escapeHtml(c.name)}</strong>${c.ingredients ? ` <span style="color:var(--humo);">(${escapeHtml(c.ingredients)})</span>` : ''}
                </div>
              `).join('')}
            </div>

            <div style="background:rgba(121,211,172,0.07); border:1px solid rgba(121,211,172,0.28); border-radius:10px; padding:10px 12px;">
              <div style="font-size:10.5px; font-family:var(--font-mono); color:#79D3AC; text-transform:uppercase; font-weight:700; margin-bottom:6px;">Carta Propuesta (${formatCop(proposedPrice)})</div>
              ${proposal.cocktails.map((c, i) => `
                <div style="font-size:12px; color:var(--papel); margin-bottom:4px;">
                  ${i + 1}. <strong>${escapeHtml(c.name)}</strong>${c.ingredients ? ` <span style="color:var(--humo);">(${escapeHtml(c.ingredients)})</span>` : ''}
                </div>
              `).join('')}
            </div>
          </div>

          <div style="display:flex; justify-content:flex-end; gap:10px; margin-top:12px; flex-wrap:wrap;">
            <button type="button" class="btn sa-btn-reject-menu" data-event-id="${escapeHtml(ev.id)}" style="background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.35); color:#f87171; font-size:12px; padding:8px 14px; border-radius:8px; cursor:pointer;">✕ Rechazar</button>
            <button type="button" class="btn ambar sa-btn-approve-menu" data-event-id="${escapeHtml(ev.id)}" style="font-size:12px; font-weight:700; padding:8px 16px; border-radius:8px; cursor:pointer;">✓ Autorizar y Publicar</button>
          </div>
        </div>
      `;
    }).join('');

    const reviewedCards = reviewedEvents.map((ev) => {
      const currentMenu = normalizeNightMenu(ev.menu);
      const proposal = currentMenu.pendingProposal!;
      const isApproved = proposal.status === 'approved';
      const activePrice = ev.price ?? currentMenu.priceCop ?? DEFAULT_DRINK_PRICE_COP;

      return `
        <div style="background:rgba(243,237,226,0.025); border:1px solid ${isApproved ? 'rgba(121,211,172,0.32)' : 'rgba(239,68,68,0.28)'}; border-radius:12px; padding:14px 16px;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap; margin-bottom:8px;">
            <div>
              <b style="font-size:13.5px; color:var(--papel); display:block;">${escapeHtml(ev.venueName || 'Local aliado')} · ${escapeHtml(ev.name || 'Noche RONDA')}</b>
              <span style="font-size:11px; color:var(--humo);">
                ${isApproved ? 'Aprobada' : 'Rechazada'}${proposal.reviewedBy ? ` por <strong style="color:var(--papel);">${escapeHtml(proposal.reviewedBy)}</strong>` : ''}${proposal.reviewedAt ? ` · ${escapeHtml(new Date(proposal.reviewedAt).toLocaleString('es-CO'))}` : ''}
              </span>
            </div>
            ${buildNightMenuStatusBadgeHtml(currentMenu)}
          </div>
          <div style="font-size:12px; color:var(--papel); line-height:1.45;">
            ${(isApproved ? currentMenu.cocktails : proposal.cocktails).map((c, i) => `${i + 1}. <strong>${escapeHtml(c.name)}</strong>${c.ingredients ? ` <span style="color:var(--humo);">(${escapeHtml(c.ingredients)})</span>` : ''}`).join(' · ')}
            <span style="color:var(--luz); font-family:var(--font-mono); margin-left:6px;">(${formatCop(activePrice)})</span>
          </div>
          ${!isApproved && proposal.rejectedReason ? `<div style="margin-top:4px;font-size:11.5px;color:#f87171;">Motivo rechazo: ${escapeHtml(proposal.rejectedReason)}</div>` : ''}
        </div>
      `;
    }).join('');

    return `
      <div style="background:rgba(20,15,26,0.85); border:1px solid ${pendingEvents.length > 0 ? 'rgba(240,168,48,0.4)' : 'rgba(121,211,172,0.35)'}; border-radius:16px; padding:22px;">
        <h4 style="font-family:var(--font-display); font-size:16px; color:${pendingEvents.length > 0 ? 'var(--luz)' : '#79D3AC'}; margin:0 0 14px;">
          🍸 Cartas de Cortesía · ${pendingEvents.length > 0 ? `Solicitudes Pendientes (${pendingEvents.length})` : `Actualizaciones Revisadas (${reviewedEvents.length})`}
        </h4>
        <div style="display:flex; flex-direction:column; gap:12px;">
          ${pendingCards}
          ${reviewedCards}
        </div>
      </div>
    `;
  }

  private attachPendingMenuListeners(stage: HTMLElement, pendingEvents: RondaEvent[]) {
    const reviewer = this.currentUser?.email || this.currentUser?.uid || 'superadmin';

    stage.querySelectorAll('.sa-btn-approve-menu').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const eventId = btn.getAttribute('data-event-id');
        const ev = pendingEvents.find((e) => e.id === eventId);
        const proposal = ev?.menu?.pendingProposal;
        if (!ev || !proposal) return;

        const ok = await RondaDialog.confirm({
          title: 'Autorizar Carta de Cortesía',
          message: `¿Publicar la nueva carta propuesta para ${ev.venueName || ev.name || 'este evento'}? Se actualizará en sala de inmediato.`,
          icon: '🍸',
          confirmText: '✓ Autorizar y Publicar',
          cancelText: '✕ Cancelar'
        });
        if (!ok) return;

        const now = new Date().toISOString();
        const nextPrice = proposal.priceCop ?? ev.price ?? ev.menu?.priceCop ?? DEFAULT_DRINK_PRICE_COP;

        ev.price = nextPrice;
        ev.priceFormatted = formatCop(nextPrice);
        ev.menu = {
          cocktails: proposal.cocktails,
          priceCop: nextPrice,
          updatedAt: now,
          updatedBy: reviewer,
          pendingProposal: {
            ...proposal,
            status: 'approved',
            reviewedAt: now,
            reviewedBy: reviewer
          }
        };

        await DB.saveEvent(ev);
        await RondaDialog.alert({
          title: 'Carta Autorizada',
          message: 'La nueva carta de cortesía ya está activa para la sala.',
          icon: '✅'
        });
        await this.renderEventsSection(stage);
      });
    });

    stage.querySelectorAll('.sa-btn-reject-menu').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const eventId = btn.getAttribute('data-event-id');
        const ev = pendingEvents.find((e) => e.id === eventId);
        const proposal = ev?.menu?.pendingProposal;
        if (!ev || !proposal || !ev.menu) return;

        const reason = await RondaDialog.prompt({
          title: 'Rechazar Cambio de Carta',
          message: 'Indica el motivo del rechazo para que el bar pueda corregirlo:',
          icon: '⚠️',
          placeholder: 'Ej. Mantener al menos una opción sin alcohol o ajustar gramaje',
          confirmText: '✕ Confirmar Rechazo',
          cancelText: 'Volver'
        });
        if (reason === null) return;

        const now = new Date().toISOString();
        ev.menu = {
          ...ev.menu,
          pendingProposal: {
            ...proposal,
            status: 'rejected',
            rejectedReason: reason.trim() || 'No autorizado por Superadmin.',
            reviewedAt: now,
            reviewedBy: reviewer
          }
        };

        await DB.saveEvent(ev);
        await RondaDialog.alert({
          title: 'Solicitud Rechazada',
          message: 'El bar verá el motivo del rechazo en su consola.',
          icon: 'ℹ️'
        });
        await this.renderEventsSection(stage);
      });
    });
  }

  private renderPendingNightProposalsHtml(pending: RondaEvent[]): string {
    if (pending.length === 0) return '';
    const cards = pending.map((ev) => {
      const tables = ev.tables || ev.tablesCount || 0;
      const capacity = ev.capacity ?? tables * 2;
      const day = ev.dayDate || ev.scheduledAt || 'Fecha por confirmar';
      const readable = day ? new Date(day).toLocaleString('es-CO', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
      return `
        <div style="background:rgba(240,168,48,0.10); border:1px solid rgba(240,168,48,0.35); border-radius:14px; padding:16px 18px; display:flex; flex-direction:column; gap:10px;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">
            <div>
              <b style="font-size:13px; color:var(--papel); display:block;">${escapeHtml(ev.name || 'Sin nombre')}</b>
              <span style="font-size:11.5px; color:var(--humo);">${escapeHtml(ev.venueName || 'Local asignado')} · ${escapeHtml(readable)}</span>
            </div>
            <span style="font-size:10.5px; color:var(--luz); background:rgba(240,168,48,0.18); color:#0e0a12; padding:4px 10px; border-radius:999px; font-weight:700; font-family:var(--font-mono); text-transform:uppercase;">pending approval</span>
          </div>
          <div style="font-size:12px; color:var(--papel); font-family:var(--font-mono); gap:8px; display:flex; flex-wrap:wrap;">
            <span>🪑 ${tables} mesas · ${capacity} cupo</span>
            <span>👤 por ${escapeHtml(ev.proposedByName || ev.proposedBy || 'anfitrión')}</span>
            ${ev.proposedAt ? `<span>🕐 ${new Date(ev.proposedAt).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>` : ''}
          </div>
          ${ev.proposalNotes ? `<div style="font-size:11.5px; color:var(--humo); font-style:italic; border-top:1px solid rgba(240,168,48,0.2); padding-top:8px; margin-top:4px;">${escapeHtml(ev.proposalNotes)}</div>` : ''}
          <div style="display:flex; gap:10px; margin-top:6px;">
            <button type="button" class="btn sa-btn-approve-night" data-event-id="${escapeHtml(ev.id)}" style="background:rgba(121,211,172,0.12); border:1px solid rgba(121,211,172,0.4); color:#79D3AC; font-size:11.5px; font-weight:700; padding:8px 14px; border-radius:8px; cursor:pointer;">✓ Aprobar y Habilitar</button>
            <button type="button" class="btn sa-btn-reject-night" data-event-id="${escapeHtml(ev.id)}" style="background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.35); color:#f87171; font-size:11.5px; font-weight:700; padding:8px 14px; border-radius:8px; cursor:pointer;">✕ Rechazar</button>
          </div>
        </div>
      `;
    }).join('');
    return `
      <div style="background:rgba(20,15,26,0.8); border:1px solid rgba(240,168,48,0.4); border-radius:16px; padding:22px; margin-bottom:14px;">
        <h4 style="font-family:var(--font-display); font-size:16px; color:var(--luz); margin:0 0 14px; display:flex; align-items:center; gap:8px;">📅 Solicitudes de Nuevas Noches (${pending.length})</h4>
        <div style="display:flex; flex-direction:column; gap:10px;">${cards}</div>
      </div>
    `;
  }

  private async attachPendingNightProposalsListeners(stage: HTMLElement, pending: RondaEvent[]) {
    const reviewer = this.currentUser?.email || this.currentUser?.uid || 'superadmin';

    stage.querySelectorAll('.sa-btn-approve-night').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const eventId = btn.getAttribute('data-event-id');
        const ev = pending.find((e) => e.id === eventId);
        if (!ev) return;

        const priceInput = await RondaDialog.prompt({
          title: 'Aprobar y Habilitar Noche',
          message: 'Confirma el precio de entrada (COP) para esta noche:',
          icon: '✅',
          placeholder: '55000',
          inputType: 'text',
          defaultValue: String(ev.price ?? 55000),
          confirmText: '✓ Aprobar y Habilitar',
          cancelText: 'Cancelar'
        });
        if (priceInput === null) return;
        const price = Math.max(0, parseInt(priceInput.replace(/[^0-9]/g, ''), 10) || 55000);

        const now = new Date().toISOString();
        const updated: RondaEvent = {
          ...ev,
          status: 'upcoming',
          price,
          priceFormatted: formatCop(price),
          approvedAt: now,
          approvedBy: reviewer
        };
        await DB.saveEvent(updated);
        await RondaDialog.alert({ title: 'Noche Habilitada', message: 'La propuesta fue aprobada y la noche quedó programada.', icon: '✅' });
        await this.renderEventsSection(stage);
      });
    });

    stage.querySelectorAll('.sa-btn-reject-night').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const eventId = btn.getAttribute('data-event-id');
        const ev = pending.find((e) => e.id === eventId);
        if (!ev) return;

        const reason = await RondaDialog.prompt({
          title: 'Rechazar Propuesta de Noche',
          message: 'Indica el motivo del rechazo:',
          icon: '⚠️',
          placeholder: 'Ej. Fecha no disponible o aforo insuficiente',
          confirmText: '✕ Confirmar Rechazo',
          cancelText: 'Volver'
        });
        if (reason === null) return;

        const now = new Date().toISOString();
        const updated: RondaEvent = {
          ...ev,
          status: 'rejected',
          rejectedReason: reason.trim() || 'No autorizado por Superadmin.',
          reviewedAt: now,
          reviewedBy: reviewer
        };
        await DB.saveEvent(updated);
        await RondaDialog.alert({ title: 'Propuesta Rechazada', message: 'El anfitrión verá el motivo en su consola.', icon: 'ℹ️' });
        await this.renderEventsSection(stage);
      });
    });
  }

  // --- SECCIÓN 4: RESERVAS Y ASISTENTES ---
  private async renderBookingsSection(stage: HTMLElement) {
    this.unsubBookings.forEach((u) => u());
    this.unsubBookings = [];

    const events = await DB.getAllEvents();
    const bookingsByEvent = new Map<string, { user: User; reservation: Reservation }[]>();

    const renderRows = () => {
      const allBookings = Array.from(bookingsByEvent.values()).flat();
      const filteredBookings = allBookings.filter((b) => {
        if (!matchesBookingPaymentFilter(b.user, this.bookingFilterStatus)) return false;
        return matchesSearchQuery(
          [
            b.user.name,
            b.user.email,
            b.user.phoneNumber,
            b.user.uid,
            b.user.paymentReference,
            b.reservation.venueName,
            b.reservation.dayDate,
            b.reservation.bookingCode
          ],
          this.bookingSearchQuery
        );
      });

      const isFiltering = Boolean(this.bookingSearchQuery.trim()) || this.bookingFilterStatus !== 'all';
      const titleEl = document.getElementById('sa-bookings-count-title');
      if (titleEl) {
        titleEl.textContent = isFiltering
          ? `Monitor de Asistentes & Check-in (${filteredBookings.length} de ${allBookings.length})`
          : `Monitor de Asistentes & Check-in (${allBookings.length})`;
      }

      const tbody = document.getElementById('sa-bookings-table-body');
      if (!tbody) return;

      tbody.innerHTML = allBookings.length === 0 ? `
        <tr>
          <td colspan="6" style="padding:36px; text-align:center; color:var(--humo);">
            <span style="font-size:24px; display:block; margin-bottom:6px;">🎟️</span>
            No hay reservas confirmadas registradas en el sistema aún.
          </td>
        </tr>
      ` : filteredBookings.length === 0 ? `
        <tr>
          <td colspan="6" style="padding:32px; text-align:center; color:var(--humo);">
            <span style="font-size:22px; display:block; margin-bottom:6px;">🔎</span>
            Ninguna reserva coincide con el filtro o búsqueda actual.
            <div style="margin-top:10px;">
              <button type="button" id="sa-btn-clear-booking-filters" class="btn" style="font-size:11px; padding:6px 14px; border-color:var(--luz); color:var(--luz);">
                Limpiar filtros
              </button>
            </div>
          </td>
        </tr>
      ` : filteredBookings.map(b => `
        <tr style="border-bottom:1px solid rgba(243,237,226,0.06);">
          <td style="padding:14px 16px;">
            <div style="display:flex; align-items:center; gap:10px;">
              <div style="width:32px; height:32px; border-radius:50%; background:var(--barra-alta); border:1px solid var(--luz); display:flex; align-items:center; justify-content:center; font-size:12px; color:var(--luz); font-weight:700;">${escapeHtml(b.user.name || 'I')[0].toUpperCase()}</div>
              <div>
                <b style="color:var(--papel); font-size:13px; display:block;">${escapeHtml(b.user.name || 'Invitado RONDA')}</b>
                <span style="font-size:10.5px; color:var(--humo); font-family:var(--font-mono);">${escapeHtml(b.user.email || 'Confidencial')}</span>
              </div>
            </div>
          </td>
          <td style="padding:14px 16px; font-family:var(--font-mono); font-size:11.5px; color:var(--papel);">
            ${escapeHtml(b.user.phoneNumber || 'N/A')}
          </td>
          <td style="padding:14px 16px; font-size:12px; color:var(--papel);">
            ${escapeHtml(b.reservation.venueName)} · ${escapeHtml(b.reservation.dayDate)}
          </td>
          <td style="padding:14px 16px;">
            <span style="font-size:10.5px; font-family:var(--font-mono); color:${b.user.paymentPending ? '#f0a830' : '#79D3AC'}; background:rgba(${b.user.paymentPending ? '240,168,48' : '121,211,172'},0.1); padding:2px 8px; border-radius:999px;">${b.user.paymentPending ? '⏳ Comprobante Nequi por verificar · Ref: ' + escapeHtml(b.user.paymentReference || '-') : b.user.hasTicket ? '✅ Pagado (' + escapeHtml(b.user.paymentMethod || 'nequi') + ')' : '⚠️ Sin pago'}</span>
          </td>
          <td style="padding:14px 16px;">
            <span style="font-size:10.5px; font-family:var(--font-mono); color:var(--luz); background:rgba(240,168,48,0.1); padding:2px 8px; border-radius:999px;">🛡️ Tier ${b.user.trustTier || 1}</span>
          </td>
          <td style="padding:14px 16px; text-align:right;">
            <span style="font-size:10.5px; font-family:var(--font-mono); color:${b.user.checkedIn ? '#79D3AC' : 'var(--humo)'};">${b.user.checkedIn ? '✅ En Sala' : '⏳ Esperando'}</span>
          </td>
        </tr>
      `).join('');

      document.getElementById('sa-btn-clear-booking-filters')?.addEventListener('click', () => {
        this.bookingSearchQuery = '';
        this.bookingFilterStatus = 'all';
        const searchEl = document.getElementById('sa-search-booking') as HTMLInputElement | null;
        const filterEl = document.getElementById('sa-filter-booking') as HTMLSelectElement | null;
        if (searchEl) searchEl.value = '';
        if (filterEl) filterEl.value = 'all';
        renderRows();
      });
    };

    this.rerenderBookingsRows = renderRows;

    stage.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:20px;">
        <div style="background:rgba(20,15,26,0.8); border:1px solid var(--linea); border-radius:16px; overflow:hidden;">
          <div style="padding:16px 20px; border-bottom:1px solid var(--linea); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
            <h4 id="sa-bookings-count-title" style="font-family:var(--font-display); font-size:16px; color:var(--papel); margin:0;">Monitor de Asistentes & Check-in (0)</h4>
            <span style="font-size:11px; color:#79D3AC; font-family:var(--font-mono);">● Sincronización en tiempo real</span>
          </div>
          <div style="overflow-x:auto;">
            <table style="width:100%; border-collapse:collapse; text-align:left;">
              <thead>
                <tr style="border-bottom:1px solid var(--linea); background:rgba(243,237,226,0.02);">
                  <th style="padding:12px 16px; font-size:11px; font-family:var(--font-mono); color:var(--humo); font-weight:600;">ASISTENTE</th>
                  <th style="padding:12px 16px; font-size:11px; font-family:var(--font-mono); color:var(--humo); font-weight:600;">CONTACTO</th>
                  <th style="padding:12px 16px; font-size:11px; font-family:var(--font-mono); color:var(--humo); font-weight:600;">SEDE & NOCHE</th>
                  <th style="padding:12px 16px; font-size:11px; font-family:var(--font-mono); color:var(--humo); font-weight:600;">ESTADO PAGO</th>
                  <th style="padding:12px 16px; font-size:11px; font-family:var(--font-mono); color:var(--humo); font-weight:600;">TIER KYC</th>
                  <th style="padding:12px 16px; font-size:11px; font-family:var(--font-mono); color:var(--humo); font-weight:600; text-align:right;">CHECK-IN</th>
                </tr>
              </thead>
              <tbody id="sa-bookings-table-body">
                <tr>
                  <td colspan="6" style="padding:36px; text-align:center; color:var(--humo);">
                    ⏳ Conectando reservas en tiempo real…
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    events.forEach((ev) => {
      const unsub = DB.subscribeToBookings(ev.id, (bookings) => {
        bookingsByEvent.set(ev.id, bookings);
        renderRows();
      });
      this.unsubBookings.push(unsub);
    });

    if (events.length === 0) {
      renderRows();
    }

    document.getElementById('sa-btn-export-bookings')?.addEventListener('click', () => {
      alert('Generando archivo CSV para personal en puerta...');
    });
  }

  // --- SECCIÓN 6: USUARIOS Y PERMISOS ---
  private renderUsersSection(stage: HTMLElement) {
    stage.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:24px;">
        
        <!-- Simulador Rápido de Roles (Permite alternar sin desloguearse) -->
        <div style="background: rgba(240,168,48,0.06); border: 1px dashed rgba(240,168,48,0.35); border-radius: 16px; padding: 22px;">
          <h4 style="font-family: var(--font-display); font-size: 17px; color: var(--papel); margin: 0 0 6px;">👑 Simulador y Asignación de Roles</h4>
          <p style="font-size: 12px; color: var(--humo); margin: 0 0 16px;">
            Cambia el rol del usuario activo en memoria para auditar y verificar cualquier perfil sin reiniciar la sesión:
          </p>
          <div style="display: flex; gap: 10px; flex-wrap: wrap;">
            <button class="btn ambar sa-set-role" data-role="superadmin" style="font-size: 11px; padding: 10px 16px; font-weight: 700;">👑 Rol: Super Admin</button>
            <button class="btn sa-set-role" data-role="sales" style="font-size: 11px; padding: 10px 16px; background: rgba(0,0,0,0.3); border-color: var(--luz); color: var(--luz);">💼 Rol: Vendedor (Sales)</button>
            <button class="btn sa-set-role" data-role="admin" style="font-size: 11px; padding: 10px 16px; background: rgba(0,0,0,0.3); border-color: var(--linea);">🏢 Rol: Anfitrión Bar</button>
            <button class="btn sa-set-role" data-role="client" style="font-size: 11px; padding: 10px 16px; background: rgba(0,0,0,0.3); border-color: var(--linea);">🍸 Rol: Cliente / Usuario</button>
          </div>
        </div>

        <!-- T2: Gestión de Scouts y Hosters B2B -->
        <div style="background: rgba(20,15,26,0.8); border: 1px solid var(--linea); border-radius: 16px; padding: 22px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px;">
            <div>
              <h4 style="font-family: var(--font-display); font-size: 17px; color: var(--papel); margin: 0;">👥 Scouts y Hosters B2B</h4>
              <p style="font-size: 12px; color: var(--humo); margin: 4px 0 0;">Alta de personal comercial y coordinadores de sala con validación tributaria.</p>
            </div>
            <button class="btn" id="sa-people-toggle" style="font-size: 11px; padding: 8px 14px; background:rgba(243,237,226,0.06); border-color:var(--linea);">+ Nuevo Agente</button>
          </div>

          <div id="sa-people-panel" style="display:none; margin-bottom: 20px; padding: 16px; background:rgba(0,0,0,0.3); border: 1px dashed var(--linea); border-radius:12px;">
            <b style="font-family: var(--font-display); font-size: 14px; color: var(--papel); display:block; margin-bottom:10px;">Formulario de Registro</b>
            <form id="sa-people-form" style="display:grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap:10px; margin-bottom:14px;">
              <select id="sa-people-type" class="ronda-input" style="margin-bottom:0;">
                <option value="scout">Scout (Comercial)</option>
                <option value="host">Hoster (Anfitrión Sala)</option>
              </select>
              <input id="sa-people-uid" class="ronda-input" placeholder="UID (requerido)" required style="margin-bottom:0;">
              <input id="sa-people-name" class="ronda-input" placeholder="Nombre Completo" style="margin-bottom:0;">
              <input id="sa-people-email" class="ronda-input" type="email" placeholder="Email" style="margin-bottom:0;">
              <select id="sa-people-status" class="ronda-input" style="margin-bottom:0;">
                <option value="active">Activo</option>
                <option value="inactive">Inactivo</option>
              </select>
              <input id="sa-people-contract" class="ronda-input" placeholder="contract_id" style="margin-bottom:0;">
              <label style="display:flex; align-items:center; gap:6px; font-size:11.5px; color:var(--papel); font-family:var(--font-mono);">
                <input type="checkbox" id="sa-people-rut"> RUT verificado
              </label>
              <label style="display:flex; align-items:center; gap:6px; font-size:11.5px; color:var(--papel); font-family:var(--font-mono);">
                <input type="checkbox" id="sa-people-pila"> PILA vigente
              </label>
              <button type="submit" class="btn ambar" style="font-size:11px; padding:10px; font-weight:700;">Guardar Agente</button>
            </form>
          </div>

          <div id="sa-people-list" style="display:flex; flex-direction:column; gap:8px;">
            <p style="font-size:12px; color:var(--humo);">Cargando lista de agentes…</p>
          </div>
        </div>

        <!-- T-8.2: Tokens de inversión Pista Privada FFF (/invest) -->
        <div style="background: rgba(20,15,26,0.8); border: 1px solid var(--linea); border-radius: 16px; padding: 22px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 12px;">
            <div>
              <h4 style="font-family: var(--font-display); font-size: 17px; color: var(--papel); margin: 0;">🎟️ Pista Privada FFF: Tokens de Inversión (/invest)</h4>
              <p style="font-size: 12px; color: var(--humo); margin: 4px 0 0;">Emisión de tokens para inversionistas ángeles y acceso a la ronda Friends & Family.</p>
            </div>
            <span id="sa-tokens-count" style="font-size:10.5px; color:var(--humo); font-family:var(--font-mono);"></span>
          </div>

          <form id="sa-token-form" style="display:grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap:10px; margin-bottom:16px; align-items:end;">
            <input id="sa-token-name" class="ronda-input" placeholder="Nombre del Invitado" required style="margin-bottom:0;">
            <select id="sa-token-ring" class="ronda-input" style="margin-bottom:0;">
              <option value="A1">A1: Núcleo</option>
              <option value="A2">A2: Amigos</option>
              <option value="A3">A3: Red Profesional</option>
              <option value="A4">A4: Mentores</option>
              <option value="GEN">GEN: General</option>
            </select>
            <input id="sa-token-token" class="ronda-input" placeholder="Slug/Token (rnd-…)" required style="margin-bottom:0;">
            <input id="sa-token-phone" class="ronda-input" placeholder="WhatsApp (opcional)" style="margin-bottom:0;">
            <input id="sa-token-notes" class="ronda-input" placeholder="Notas (opcional)" style="margin-bottom:0;">
            <button type="submit" class="btn ambar" style="font-size:11px; padding:10px 16px; font-weight:700;">➕ Emitir Token</button>
          </form>

          <p id="sa-tokens-empty" style="font-size:12px; color:var(--humo); display:none;">Sin tokens emitidos.</p>
          <div id="sa-tokens-list" style="display:flex; flex-direction:column; gap:8px;"></div>
        </div>

      </div>
    `;

    this.attachUsersListeners();
    void this.loadPeople();
    void this.loadTokens();
  }

  private attachUsersListeners() {
    // Simulador de roles
    document.querySelectorAll('.sa-set-role').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        const role = (e.currentTarget as HTMLElement).getAttribute('data-role');
        if (!role) return;

        const user = Auth.currentUser;
        if (user) {
          user.role = role;
          await DB.saveUser(user);
        }

        const select = document.getElementById('admin-portal-switch') as HTMLSelectElement | null;
        if (select) {
          if (role === 'admin') select.value = '/admin.html';
          else if (role === 'sales') select.value = '/crm.html';
        }

        this.updateUserSidebarProfile();

        await RondaDialog.alert({
          title: 'Rol Asignado en Memoria',
          message: `Tu usuario actual ahora tiene el rol: ${role.toUpperCase()}.\nPuedes usar el menú lateral para probar los permisos de la plataforma.`,
          icon: '✨'
        });
      });
    });

    // Toggle panel personas
    document.getElementById('sa-people-toggle')?.addEventListener('click', () => {
      const panel = document.getElementById('sa-people-panel');
      if (panel) panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
    });

    // Formulario personas
    document.getElementById('sa-people-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.savePerson();
    });

    // Formulario tokens FFF
    document.getElementById('sa-token-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.emitToken();
    });
  }

  // --- SECCIÓN 7: MÉTRICAS Y FINANZAS ---
  private async renderMetricsSection(stage: HTMLElement) {
    stage.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:20px;">
        <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap:14px;">
          <div style="background:rgba(243,237,226,0.04); border:1px solid var(--linea); border-radius:14px; padding:18px;">
            <span style="font-size:11px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase;">Facturación Bruta (Run-Rate)</span>
            <b style="font-size:26px; color:var(--papel); font-family:var(--font-display); display:block; margin-top:4px;">$20.000.000 COP</b>
            <span style="font-size:11px; color:#79D3AC; font-family:var(--font-mono);">Meta Q4: $35.000.000</span>
          </div>
          <div style="background:rgba(243,237,226,0.04); border:1px solid var(--linea); border-radius:14px; padding:18px;">
            <span style="font-size:11px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase;">Tasa de Match Mutuo</span>
            <b style="font-size:26px; color:var(--luz); font-family:var(--font-display); display:block; margin-top:4px;">74.2%</b>
            <span style="font-size:11px; color:var(--humo); font-family:var(--font-mono);">Matches recíprocos en app</span>
          </div>
          <div style="background:rgba(243,237,226,0.04); border:1px solid var(--linea); border-radius:14px; padding:18px;">
            <span style="font-size:11px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase;">CAC vs LTV</span>
            <b style="font-size:26px; color:#79D3AC; font-family:var(--font-display); display:block; margin-top:4px;">1 : 4.8</b>
            <span style="font-size:11px; color:var(--humo); font-family:var(--font-mono);">Retorno altamente saludable</span>
          </div>
        </div>

        <div style="background:rgba(20,15,26,0.8); border:1px solid var(--linea); border-radius:16px; padding:22px;">
          <h4 style="font-family:var(--font-display); font-size:16px; color:var(--papel); margin:0 0 16px;">Desglose de Rentabilidad por Línea de Negocio</h4>
          
          <div style="display:flex; flex-direction:column; gap:14px;">
            <div style="display:flex; justify-content:space-between; align-items:center; padding:12px 14px; background:rgba(243,237,226,0.02); border-radius:10px; border:1px solid var(--linea);">
              <div>
                <b style="color:var(--papel); font-size:13px; display:block;">🎟️ Tickets B2C (Boletos Speed Dating)</b>
                <span style="font-size:11px; color:var(--humo);">$45.000 COP por asistente · 276 tickets emitidos</span>
              </div>
              <div style="text-align:right;">
                <b style="color:var(--papel); font-family:var(--font-display); font-size:15px;">$12.450.000 COP</b>
                <span style="font-size:10.5px; color:#79D3AC; font-family:var(--font-mono); display:block;">Margen Bruto: 82%</span>
              </div>
            </div>

            <div style="display:flex; justify-content:space-between; align-items:center; padding:12px 14px; background:rgba(243,237,226,0.02); border-radius:10px; border:1px solid var(--linea);">
              <div>
                <b style="color:var(--papel); font-size:13px; display:block;">🏢 SaaS Bares B2B (Suscripción recurrente mensual)</b>
                <span style="font-size:11px; color:var(--humo);">$650.000 COP / mes por local · Exclusividad de 500m</span>
              </div>
              <div style="text-align:right;">
                <b style="color:var(--luz); font-family:var(--font-display); font-size:15px;">$3.800.000 COP</b>
                <span style="font-size:10.5px; color:#79D3AC; font-family:var(--font-mono); display:block;">Margen Bruto: 95%</span>
              </div>
            </div>

            <div style="display:flex; justify-content:space-between; align-items:center; padding:12px 14px; background:rgba(243,237,226,0.02); border-radius:10px; border:1px solid var(--linea);">
              <div>
                <b style="color:var(--papel); font-size:13px; display:block;">🍸 Segunda Cita (Comisión sobre consumo posterior)</b>
                <span style="font-size:11px; color:var(--humo);">25% comisión de RONDA sobre cuentas en citas agendadas</span>
              </div>
              <div style="text-align:right;">
                <b style="color:#ff8ca8; font-family:var(--font-display); font-size:15px;">$1.650.000 COP</b>
                <span style="font-size:10.5px; color:#79D3AC; font-family:var(--font-mono); display:block;">Margen Bruto: 90%</span>
              </div>
            </div>
          </div>
        </div>

        <div id="sa-metrics-verdicts" style="background:rgba(20,15,26,0.8); border:1px solid var(--linea); border-radius:16px; padding:22px;">
          <h4 style="font-family:var(--font-display); font-size:16px; color:var(--papel); margin:0 0 8px;">🥂 Veredictos de Noches (Satisfacción Real)</h4>
          <span style="font-size:12px; color:var(--humo);">Cargando testimonios y veredictos registrados…</span>
        </div>
      </div>
    `;

    document.getElementById('sa-btn-download-report')?.addEventListener('click', () => {
      alert('Descargando informe consolidado en formato PDF/Excel...');
    });

    const verdictsEl = document.getElementById('sa-metrics-verdicts');
    if (!verdictsEl) return;

    try {
      const snap = await getDocs(collection(RondaServices.db, 'users'));
      const feedbacks: { name: string; email: string; vibeLabel: string; tags: string[]; comment: string; timestamp: number }[] = [];

      snap.forEach((uDoc) => {
        const u = uDoc.data() as any;
        const fb = u.satisfactionFeedback;
        if (!fb) return;
        const label = String(fb.vibeLabel || fb.vibe || 'Sin etiqueta');
        feedbacks.push({
          name: String(u.name || 'Asistente RONDA'),
          email: String(u.email || uDoc.id),
          vibeLabel: label,
          tags: Array.isArray(fb.tags) ? fb.tags.map((t: any) => String(t)) : [],
          comment: fb.comment ? String(fb.comment) : '',
          timestamp: Number(fb.timestamp) || 0
        });
      });

      feedbacks.sort((a, b) => b.timestamp - a.timestamp);

      const renderVerdicts = () => {
        const filteredFeedbacks = feedbacks.filter((f) => matchesMetricsPeriod(f.timestamp, this.metricsPeriod));
        const filteredVibeCounts = new Map<string, number>();
        for (const f of filteredFeedbacks) {
          filteredVibeCounts.set(f.vibeLabel, (filteredVibeCounts.get(f.vibeLabel) || 0) + 1);
        }

        const summaryChips = Array.from(filteredVibeCounts.entries())
          .map(([label, count]) => `<span class="chip ambar" style="font-size:10.5px; padding:3px 10px;">${escapeHtml(label)}: ${count}</span>`)
          .join('');
        const countLabel = this.metricsPeriod === 'all'
          ? `${filteredFeedbacks.length}`
          : `${filteredFeedbacks.length} de ${feedbacks.length}`;

        verdictsEl.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:14px;">
            <h4 style="font-family:var(--font-display); font-size:16px; color:var(--papel); margin:0;">🥂 Veredictos de Noches (${countLabel})</h4>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">${summaryChips}</div>
          </div>
          ${filteredFeedbacks.length === 0 ? `
            <p style="font-size:12px; color:var(--humo); margin:0;">${feedbacks.length === 0 ? 'Aún no hay veredictos registrados por los asistentes.' : 'No hay veredictos registrados en el periodo seleccionado.'}</p>
          ` : `
            <div style="display:flex; flex-direction:column; gap:10px;">
              ${filteredFeedbacks.map((f) => {
                const dt = f.timestamp ? new Date(f.timestamp).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' }) : 'Reciente';
                return `
                  <div style="background:rgba(243,237,226,0.03); border:1px solid var(--linea); border-radius:12px; padding:12px 14px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:4px;">
                      <b style="font-size:13px; color:var(--papel);">${escapeHtml(f.name)} <span style="font-weight:400; color:var(--humo); font-size:11px;">(${escapeHtml(f.email)})</span></b>
                      <span class="chip verde" style="font-size:10px; padding:2px 8px;">${escapeHtml(f.vibeLabel)}</span>
                    </div>
                    ${f.tags.length > 0 ? `<div style="display:flex; gap:6px; flex-wrap:wrap; margin:6px 0;">${f.tags.map((t) => `<span class="chip gris" style="font-size:9.5px; padding:2px 7px;">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
                    ${f.comment ? `<p style="font-size:12px; color:var(--papel); margin:6px 0 4px; font-style:italic;">"${escapeHtml(f.comment)}"</p>` : ''}
                    <span style="font-size:10.5px; color:var(--humo); font-family:var(--font-mono);">${escapeHtml(dt)}</span>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        `;
      };

      this.rerenderMetricsVerdicts = renderVerdicts;
      renderVerdicts();
    } catch (err) {
      console.warn('[SuperAdmin] Error cargando veredictos:', err);
      verdictsEl.innerHTML = `<span style="font-size:12px; color:#f87171;">No se pudieron cargar los veredictos desde Firestore.</span>`;
    }
  }

  // --- SECCIÓN 8: CONFIGURACIÓN GLOBAL ---
  private renderSettingsSection(stage: HTMLElement) {
    stage.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:20px;">
        <div style="background:rgba(20,15,26,0.8); border:1px solid var(--linea); border-radius:16px; padding:24px;">
          <h4 style="font-family:var(--font-display); font-size:17px; color:var(--papel); margin:0 0 16px;">Parámetros del Motor Algorítmico (MEM-RR)</h4>
          
          <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap:16px;">
            <div>
              <label style="display:block; font-size:12px; font-family:var(--font-mono); color:var(--humo); margin-bottom:6px;">DURACIÓN DE RONDAS (MINUTOS)</label>
              <input type="number" id="sa-setting-duration" class="ronda-input" value="6" min="3" max="15" style="margin-bottom:0;">
              <span style="font-size:10.5px; color:var(--humo); display:block; margin-top:4px;">Tiempo de conversación 1 a 1 por mesa.</span>
            </div>

            <div>
              <label style="display:block; font-size:12px; font-family:var(--font-mono); color:var(--humo); margin-bottom:6px;">DELTA DE AFINIDAD MÍNIMA</label>
              <input type="number" id="sa-setting-delta" class="ronda-input" value="0.15" step="0.05" min="0" max="1" style="margin-bottom:0;">
              <span style="font-size:10.5px; color:var(--humo); display:block; margin-top:4px;">Tolerancia de compatibilidad en el grafo.</span>
            </div>

            <div>
              <label style="display:block; font-size:12px; font-family:var(--font-mono); color:var(--humo); margin-bottom:6px;">FORMATO DE MESA POR DEFECTO</label>
              <select id="sa-setting-tablesize" class="ronda-input" style="margin-bottom:0;">
                <option value="2" selected>Mesas de 2 (Cita clásica 1 a 1)</option>
                <option value="4">Mesas de 4 (Formato Grupal / Coctel)</option>
              </select>
              <span style="font-size:10.5px; color:var(--humo); display:block; margin-top:4px;">Distribución espacial en el local.</span>
            </div>
          </div>
        </div>

        <div style="background:rgba(20,15,26,0.8); border:1px solid var(--linea); border-radius:16px; padding:24px;">
          <h4 style="font-family:var(--font-display); font-size:17px; color:var(--papel); margin:0 0 16px;">Políticas de Acceso & Modelo de Confianza</h4>
          
          <div style="display:flex; flex-direction:column; gap:12px;">
            <label style="display:flex; align-items:center; gap:10px; font-size:13px; color:var(--papel); cursor:pointer;">
              <input type="checkbox" id="sa-setting-kyc-req" checked disabled>
              <span>Exigir KYC Tier 1 (Selfie + Cédula) para visualizar sedes aliadas y reservar (Acuerdo de Negocio Vigente).</span>
            </label>

            <label style="display:flex; align-items:center; gap:10px; font-size:13px; color:var(--papel); cursor:pointer;">
              <input type="checkbox" id="sa-setting-biometry" checked>
              <span>Validar prueba de vida (Liveness) con MediaPipe antes de permitir envío a cola de revisión.</span>
            </label>
          </div>
        </div>

        <div style="background:rgba(20,15,26,0.8); border:1px solid var(--linea); border-radius:16px; padding:24px;">
          <h4 style="font-family:var(--font-display); font-size:17px; color:var(--papel); margin:0 0 16px;">Pasarela de Pago</h4>
          
          <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap:16px;">
            <div>
              <label style="display:block; font-size:12px; font-family:var(--font-mono); color:var(--humo); margin-bottom:6px;">MÉTODO ACTIVO</label>
              <select class="ronda-input" style="margin-bottom:0;">
                <option value="nequi" selected>Nequi (Verificación Manual de Comprobante)</option>
                <option value="wompi_test">Wompi Sandbox (Pruebas)</option>
                <option value="wompi_live">Wompi Producción (Tarjetas / PSE / Bancolombia)</option>
              </select>
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById('sa-btn-save-settings')?.addEventListener('click', async () => {
      await RondaDialog.alert({
        title: 'Configuración Guardada',
        message: 'Los parámetros del sistema han sido actualizados en Firestore y propagados a la red de salas.',
        icon: '✅'
      });
    });
  }

  private escapeKyc(s: unknown): string {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
  }

  // Tarea 5: métricas reales de venues/tickets desde Firestore (lecturas agregadas baratas).
  private async loadRealMetrics(): Promise<void> {
    const valueEl = document.getElementById('sa-metric-b2c-value');
    const badgeEl = document.getElementById('sa-metric-b2c-badge');
    const subEl = document.getElementById('sa-metric-b2c-sub');
    const venuesSub = document.getElementById('sa-metric-venues-sub');
    try {
      const fs = RondaServices.db;

      // Venues reales (conteo agregado, 1 lectura).
      try {
        const venuesAgg = await getCountFromServer(collection(fs, 'venues'));
        const n = venuesAgg.data().count;
        if (venuesSub && n > 0) venuesSub.textContent = `${n} locales bajo suscripción`;
      } catch (e) {
        console.warn('[SuperAdmin] No se pudo contar venues:', e);
      }

      // Solicitudes de cambio de carta pendientes y aprobadas.
      try {
        const [pendingMenusAgg, approvedMenusAgg] = await Promise.all([
          getCountFromServer(query(collection(fs, 'events'), where('menu.pendingProposal.status', '==', 'pending'))),
          getCountFromServer(query(collection(fs, 'events'), where('menu.pendingProposal.status', '==', 'approved')))
        ]);
        const pendingCount = pendingMenusAgg.data().count;
        const approvedCount = approvedMenusAgg.data().count;
        const quickSubEl = document.getElementById('sa-events-menu-sub');
        if (quickSubEl) {
          if (pendingCount > 0) {
            quickSubEl.textContent = `⏳ ${pendingCount} ${pendingCount === 1 ? 'carta pendiente' : 'cartas pendientes'} de autorización${approvedCount > 0 ? ` · ✅ ${approvedCount} aprobada${approvedCount === 1 ? '' : 's'}` : ''}`;
            quickSubEl.style.color = 'var(--luz)';
          } else if (approvedCount > 0) {
            quickSubEl.textContent = `✅ ${approvedCount} ${approvedCount === 1 ? 'carta aprobada' : 'cartas aprobadas'} · Sin pendientes.`;
            quickSubEl.style.color = '#79D3AC';
          } else {
            quickSubEl.textContent = 'Al día · Sin solicitudes de carta pendientes.';
          }
        }
        const bannerEl = document.getElementById('sa-pending-menus-banner');
        if (bannerEl && pendingCount > 0) {
          bannerEl.style.display = 'block';
          bannerEl.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;background:rgba(240,168,48,0.12);border:1px solid rgba(240,168,48,0.45);border-radius:14px;padding:14px 18px;">
              <div>
                <b style="color:var(--luz);font-size:13.5px;display:block;">🍸 ${pendingCount} ${pendingCount === 1 ? 'solicitud' : 'solicitudes'} de cambio de carta de cortesía</b>
                <span style="color:var(--papel);font-size:12px;">Un bar aliado propuso modificar su carta de bebidas de bienvenida y requiere tu autorización.</span>
              </div>
              <button id="sa-goto-pending-menus" class="btn ambar" style="font-size:12px;font-weight:700;padding:8px 16px;">Revisar Solicitudes →</button>
            </div>
          `;
          document.getElementById('sa-goto-pending-menus')?.addEventListener('click', () => void this.switchSection('events'));
        }
      } catch (e) {
        console.warn('[SuperAdmin] No se pudo contar cartas pendientes:', e);
      }

      // Eventos cerrados = eventos con status 'finished' (db.ts).
      const closedAgg = await getCountFromServer(query(collection(fs, 'events'), where('status', '==', 'finished')));
      const closedEvents = closedAgg.data().count;

      // Reservas confirmadas: NO existe colección `confirmedBookings`; viven en
      // users/{uid}.activeReservation.status == 'confirmed' (client.ts:confirmBooking).
      const bookingsAgg = await getCountFromServer(query(collection(fs, 'users'), where('activeReservation.status', '==', 'confirmed')));
      const confirmedBookings = bookingsAgg.data().count;

      const subText = `${closedEvents} eventos cerrados · ${confirmedBookings} reservas confirmadas`;

      if (confirmedBookings === 0) {
        // Sin data histórica suficiente: mantener cifra estática y marcarla como estimada.
        if (badgeEl) badgeEl.style.display = '';
        if (subEl) subEl.textContent = `Estimado · ${subText}`;
        return;
      }

      // Volumen B2C real: suma de priceFormatted de las reservas confirmadas (muestra limitada).
      const snap = await getDocs(query(collection(fs, 'users'),
        where('activeReservation.status', '==', 'confirmed'),
        limit(50)));
      let sum = 0;
      let priced = 0;
      snap.forEach((d) => {
        const res = (d.data() as User).activeReservation;
        const n = this.parseCopAmount(res?.priceFormatted);
        if (n > 0) { sum += n; priced += 1; }
      });

      if (priced > 0 && valueEl) {
        const exact = confirmedBookings <= snap.size;
        const projected = exact ? sum : Math.round((sum / snap.size) * confirmedBookings);
        valueEl.textContent = formatCop(projected, { suffix: false });
        if (badgeEl) {
          badgeEl.style.display = '';
          badgeEl.textContent = exact ? '✅ Datos reales' : '📈 Estimado / Proyectado';
        }
        if (subEl) subEl.textContent = subText;
      } else {
        if (badgeEl) badgeEl.style.display = '';
        if (subEl) subEl.textContent = `Estimado · ${subText}`;
      }
    } catch (err) {
      console.warn('[SuperAdmin] No se pudieron cargar métricas reales:', err);
      // Fallback silencioso: se conservan las cifras estáticas del template.
      if (badgeEl) badgeEl.style.display = '';
    }
  }

  // ============ Perfil fiscal (compartido con Usuarios y permisos) ============
  private currentBogotaMonth(): string {
    try {
      const iso = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' });
      return String(iso).slice(0, 7);
    } catch {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    }
  }

  private isPilaCurrent(pilaVerified?: boolean, pilaPeriod?: string): boolean {
    return !!pilaVerified && pilaPeriod === this.currentBogotaMonth();
  }

  // ============ T2: Alta/gestión de Scouts y Hosters ============
  private async loadPeople(): Promise<void> {
    const list = document.getElementById('sa-people-list');
    if (!list) return;
    list.innerHTML = `<p style="font-size:12px;color:var(--humo);">Cargando…</p>`;
    try {
      const [scouts, hosts] = await Promise.all([
        DB.getScouts().catch(() => [] as Scout[]),
        DB.getHosts().catch(() => [] as Host[]),
      ]);
      const month = this.currentBogotaMonth();
      const card = (kind: 'scout' | 'hoster', uid: string, name: string, email: string, status: string, rut?: boolean, pila?: boolean, pilaPeriod?: string) => {
        const pilaOk = this.isPilaCurrent(pila, pilaPeriod);
        const badge = (ok: boolean, label: string) =>
          `<span style="font-size:9.5px;font-family:var(--font-mono);padding:2px 8px;border-radius:999px;border:1px solid ${ok ? 'var(--botella)' : 'var(--vino)'};color:${ok ? 'var(--botella)' : '#ff8ca8'};">${ok ? '✓' : '✕'} ${label}</span>`;
        return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11.5px;color:var(--humo);border:1px solid var(--linea);border-radius:10px;padding:10px 12px;">
          <span><b style="color:var(--papel);">${this.escapeKyc(name || uid)}</b>
          <span style="font-family:var(--font-mono);font-size:10px;"> · ${kind} · ${this.escapeKyc(status)}${email ? ` · ${this.escapeKyc(email)}` : ''}</span><br/>
          <span style="display:inline-flex;gap:6px;margin-top:6px;flex-wrap:wrap;">${badge(!!rut, 'RUT')}${badge(pilaOk, pilaPeriod === month ? `PILA ${month}` : 'PILA vigente')}</span></span>
          <span style="font-family:var(--font-mono);font-size:10px;color:var(--humo);">${this.escapeKyc(uid)}</span>
        </div>`;
      };
      const html = [
        ...scouts.map((s) => card('scout', s.uid, s.name || '', s.email || '', s.status, s.rutVerified, s.pilaVerified, s.pilaPeriod)),
        ...hosts.map((h) => card('hoster', h.uid, h.name || '', h.email || '', h.status, h.rutVerified, h.pilaVerified, h.pilaPeriod)),
      ].join('');
      list.innerHTML = html || `<p style="font-size:12px;color:var(--humo);">Sin scouts ni hosters registrados.</p>`;
    } catch (err) {
      console.error('[SuperAdmin] Error cargando personas:', err);
      list.innerHTML = `<p style="font-size:12px;color:var(--vino);">⚠️ No se pudo cargar la lista.</p>`;
    }
  }

  private async savePerson(): Promise<void> {
    const type = (document.getElementById('sa-people-type') as HTMLSelectElement | null)?.value === 'host' ? 'host' : 'scout';
    const uid = ((document.getElementById('sa-people-uid') as HTMLInputElement | null)?.value || '').trim();
    const name = ((document.getElementById('sa-people-name') as HTMLInputElement | null)?.value || '').trim();
    const email = ((document.getElementById('sa-people-email') as HTMLInputElement | null)?.value || '').trim();
    const status = ((document.getElementById('sa-people-status') as HTMLSelectElement | null)?.value === 'inactive' ? 'inactive' : 'active') as 'active' | 'inactive';
    const contract = ((document.getElementById('sa-people-contract') as HTMLInputElement | null)?.value || '').trim();
    const rut = (document.getElementById('sa-people-rut') as HTMLInputElement | null)?.checked === true;
    const pila = (document.getElementById('sa-people-pila') as HTMLInputElement | null)?.checked === true;
    if (!uid) {
      await RondaDialog.alert({ title: 'UID requerido', message: 'Ingresa el UID de Firebase Auth del colaborador.', icon: '⚠️', type: 'danger' });
      return;
    }
    const by = Auth.currentUser?.uid || 'superadmin';
    const now = new Date().toISOString();
    try {
      if (type === 'host') {
        const prev = await DB.getHost(uid).catch(() => null);
        await DB.saveHost({
          uid, name: name || prev?.name || uid, email: email || prev?.email || '',
          status, contract_id: contract || prev?.contract_id || '',
          rutVerified: rut, pilaVerified: pila, pilaPeriod: pila ? this.currentBogotaMonth() : prev?.pilaPeriod,
          tax_verified_by: by, tax_verified_at: now,
        });
      } else {
        const prev = await DB.getScout(uid).catch(() => null);
        await DB.saveScout({
          uid, name: name || prev?.name || uid, email: email || prev?.email || '',
          status, contract_id: contract || prev?.contract_id || '',
          rutVerified: rut, pilaVerified: pila, pilaPeriod: pila ? this.currentBogotaMonth() : prev?.pilaPeriod,
          tax_verified_by: by, tax_verified_at: now,
        });
      }
      await DB.logAudit({
        actor_uid: by, actor_type: 'superadmin', entity_type: type === 'host' ? 'host' : 'scout',
        entity_id: uid, action: type === 'host' ? 'host_upserted' : 'scout_upserted',
        new_state: { uid, status, rutVerified: rut, pilaVerified: pila }, timestamp: now,
        reason: 'Alta/gestión manual desde SuperAdmin',
      });
      await this.loadPeople();
      await RondaDialog.alert({ title: 'Guardado ✅', message: `Colaborador <b>${this.escapeKyc(uid)}</b> (${type}) guardado con RUT ${rut ? '✓' : '✕'} y PILA ${pila ? `✓ ${this.currentBogotaMonth()}` : '✕'}.`, icon: '✅', html: true });
    } catch (err: any) {
      console.error('[SuperAdmin] Error guardando persona:', err);
      await RondaDialog.alert({ title: 'No se pudo guardar', message: err?.message || String(err), icon: '⚠️', type: 'danger' });
    }
  }

  private parseCopAmount(formatted?: string): number {
    if (!formatted) return 0;
    const digits = String(formatted).replace(/[^\d]/g, '');
    if (!digits) return 0;
    const n = Number(digits);
    return Number.isFinite(n) ? n : 0;
  }

  // =========================================================================
  // T-8.2: Tokens de inversión Pista Privada FFF (colección invest_tokens)
  // =========================================================================

  private async loadTokens(): Promise<void> {
    const list = document.getElementById('sa-tokens-list');
    const empty = document.getElementById('sa-tokens-empty');
    const count = document.getElementById('sa-tokens-count');
    if (!list) return;
    this.tokensLoading = true;
    try {
      const q = query(collection(RondaServices.db, 'invest_tokens'), limit(200));
      const snap = await getDocs(q);
      this.tokens = [];
      snap.forEach((d) => {
        const data = d.data() as Partial<InvestToken>;
        this.tokens.push({
          token: d.id,
          name: data.name || '',
          leadId: data.leadId || '',
          role: (data.role || 'investor') as InvestToken['role'],
          ring: (data.ring || 'GEN') as InvestToken['ring'],
          active: data.active ?? true,
          createdAt: data.createdAt || new Date().toISOString(),
          phone: data.phone || undefined,
          notes: data.notes || undefined,
        });
      });
      this.tokens.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      if (count) count.textContent = `${this.tokens.length} token${this.tokens.length === 1 ? '' : 's'} emitido${this.tokens.length === 1 ? '' : 's'}`;
      if (this.tokens.length === 0) {
        list.style.display = 'none';
        if (empty) empty.style.display = '';
      } else {
        list.style.display = '';
        if (empty) empty.style.display = 'none';
        list.innerHTML = this.renderTokens();
        this.bindTokenListeners();
      }
    } catch (err) {
      console.error('[SuperAdmin] Error cargando tokens de inversión:', err);
      if (list) list.innerHTML = `<p style="font-size:12px;color:var(--vino);">⚠️ No se pudo cargar los tokens.</p>`;
    } finally {
      this.tokensLoading = false;
    }
  }

  private renderTokens(): string {
    return this.tokens.map((t) => {
      const active = t.active !== false;
      const badge = active
        ? '<span style="display:inline-block;font-size:10px;font-family:var(--font-mono);font-weight:700;color:#79D3AC;border:1px solid rgba(121,211,172,0.45);border-radius:6px;padding:2px 8px;background:rgba(46,107,84,0.12);">✅ Activo</span>'
        : '<span style="display:inline-block;font-size:10px;font-family:var(--font-mono);font-weight:700;color:#ff5252;border:1px solid rgba(255,82,82,0.45);border-radius:6px;padding:2px 8px;background:rgba(155,39,72,0.12);">🚫 Revocado</span>';
      return `
        <div style="display:flex;justify-content:space-between;gap:10px;align-items:center;border:1px solid var(--linea);border-radius:10px;padding:10px 12px;background:rgba(243,237,226,0.03);font-size:12.5px;color:var(--papel);flex-wrap:wrap;">
          <div style="min-width:170px;">
            <div style="display:flex;align-items:center;gap:8px;"><b style="color:var(--papel);">${this.escapeKyc(t.name)}</b> <span style="font-family:var(--font-mono);font-size:10.5px;color:var(--humo);">${this.escapeKyc(t.token)}</span></div>
            <div style="font-size:10px;color:var(--humo);margin-top:2px;">${this.escapeKyc(t.leadId || t.token)} · ${this.escapeKyc(t.ring)}${t.phone ? ` · ${this.escapeKyc(t.phone)}` : ''}</div>
            ${t.notes ? `<div style="font-size:10px;color:var(--humo);margin-top:2px;">${this.escapeKyc(t.notes)}</div>` : ''}
          </div>
          ${badge}
          <div style="display:flex;gap:6px;">
            <button class="btn-mini" data-action="copy" data-token="${this.escapeKyc(t.token)}" title="Copiar enlace de inversión">📋 Link</button>
            <button class="btn-mini" data-action="wa" data-token="${this.escapeKyc(t.token)}" data-name="${this.escapeKyc(t.name)}" title="Enviar por WhatsApp">💬 WhatsApp</button>
            <button class="btn-mini" data-action="toggle" data-token="${this.escapeKyc(t.token)}" data-active="${active}" title="${active ? 'Revocar token' : 'Activar token'}">${active ? '🚫 Revocar' : '✅ Activar'}</button>
            <button class="btn-mini" data-action="delete" data-token="${this.escapeKyc(t.token)}" title="Eliminar token">🗑️ Eliminar</button>
          </div>
        </div>
      `;
    }).join('');
  }

  private bindTokenListeners(): void {
    const list = document.getElementById('sa-tokens-list');
    if (!list || list.dataset.bound === '1') return;
    list.dataset.bound = '1';
    list.addEventListener('click', async (e) => {
      const target = (e.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
      if (!target || !list.contains(target)) return;
      const action = target.getAttribute('data-action');
      const token = target.getAttribute('data-token') || '';
      if (!token) return;
      try {
        const baseOrigin = window.location.hostname.includes('localhost') || window.location.hostname.includes('127.0.0.1')
          ? window.location.origin
          : 'https://ronda.uno';
        if (action === 'copy') {
          await navigator.clipboard.writeText(`${baseOrigin}/invest?token=${token}`);
          const prev = target.textContent;
          target.textContent = '✅ Copiado';
          setTimeout(() => { target.textContent = prev; }, 1500);
        } else if (action === 'wa') {
          const name = target.getAttribute('data-name') || '';
          const text = `Hola ${name}, este es tu enlace de acceso privado a la Pista Privada FFF de RONDA:\n${baseOrigin}/invest?token=${token}`;
          await navigator.clipboard.writeText(text);
          const prev = target.textContent;
          target.textContent = '✅ Copiado';
          setTimeout(() => { target.textContent = prev; }, 1500);
        } else if (action === 'toggle') {
          const active = target.getAttribute('data-active') === 'true';
          await this.toggleToken(token, !active);
        } else if (action === 'delete') {
          const confirmed = await RondaDialog.confirm({
            title: 'Eliminar token',
            message: `¿Seguro que deseas revocar y eliminar el token <b>${this.escapeKyc(token)}</b>? Esta acción no se puede deshacer.`,
            icon: '🗑️',
            html: true,
            type: 'danger',
            confirmText: '✓ Eliminar',
            cancelText: '✕ Cancelar',
          });
          if (confirmed) await this.deleteToken(token);
        }
      } catch (err) {
        console.error('[SuperAdmin] Error en acción de token:', err);
        await RondaDialog.alert({ title: 'Error', message: err instanceof Error ? err.message : String(err), icon: '⚠️', type: 'danger' });
      }
    });
  }

  private async emitToken(): Promise<void> {
    const nameEl = document.getElementById('sa-token-name') as HTMLInputElement | null;
    const ringEl = document.getElementById('sa-token-ring') as HTMLSelectElement | null;
    const tokenEl = document.getElementById('sa-token-token') as HTMLInputElement | null;
    const phoneEl = document.getElementById('sa-token-phone') as HTMLInputElement | null;
    const notesEl = document.getElementById('sa-token-notes') as HTMLInputElement | null;
    if (!nameEl || !ringEl || !tokenEl) return;
    const name = nameEl.value.trim();
    const ring = ringEl.value || 'GEN';
    let token = tokenEl.value.trim().toLowerCase();
    const phone = phoneEl ? phoneEl.value.trim() || undefined : undefined;
    const notes = notesEl ? notesEl.value.trim() || undefined : undefined;
    if (!name) {
      await RondaDialog.alert({ title: 'Nombre requerido', message: 'Ingresa el Nombre Completo del invitado.', icon: '⚠️', type: 'danger' });
      nameEl.focus();
      return;
    }
    if (!token) {
      const randBytes = new Uint8Array(6);
      crypto.getRandomValues(randBytes);
      const randHex = Array.from(randBytes, (b) => b.toString(16).padStart(2, '0')).join('');
      token = `rnd-${ring.toLowerCase()}-${randHex}`;
    }
    if (!/^[a-z0-9-]+$/.test(token)) {
      await RondaDialog.alert({ title: 'Token inválido', message: 'Usa solo minúsculas, números y guiones (ej. rnd-a1-9f3a2c1b).', icon: '⚠️', type: 'danger' });
      tokenEl.focus();
      return;
    }
    if (!token.startsWith('rnd-')) token = `rnd-${token}`;
    const by = Auth.currentUser?.uid || 'superadmin';
    const now = new Date().toISOString();
    const entry: InvestToken = { token, name, leadId: '', role: 'investor', ring: ring as InvestToken['ring'], active: true, createdAt: now };
    try {
      await setDoc(doc(RondaServices.db, 'invest_tokens', token), entry);
      if (phone || notes) {
        await setDoc(doc(RondaServices.db, 'invest_tokens_private', token), {
          token,
          ...(phone ? { phone } : {}),
          ...(notes ? { notes } : {}),
          createdAt: now,
          createdBy: by
        });
      }
      try {
        await DB.logAudit({
          actor_uid: by, actor_type: 'superadmin', entity_type: 'invest_token', entity_id: token,
          action: 'invest_token_issued', new_state: { token, name, ring, active: true }, timestamp: now,
          reason: 'Emisión de token Pista Privada FFF desde SuperAdmin',
        });
      } catch {}
      tokenEl.value = '';
      await this.loadTokens();
    } catch (err: any) {
      console.error('[SuperAdmin] Error emitiendo token:', err);
      await RondaDialog.alert({ title: 'No se pudo emitir', message: err?.message || String(err), icon: '⚠️', type: 'danger' });
    }
  }

  private async toggleToken(tokenId: string, active: boolean): Promise<void> {
    try {
      await updateDoc(doc(RondaServices.db, 'invest_tokens', tokenId), { active, updatedAt: new Date().toISOString(), updated_by: Auth.currentUser?.uid || 'superadmin' });
      await this.loadTokens();
    } catch (err: any) {
      console.error('[SuperAdmin] Error toggle token:', err);
      await RondaDialog.alert({ title: 'No se pudo actualizar', message: err?.message || String(err), icon: '⚠️', type: 'danger' });
    }
  }

  private async deleteToken(tokenId: string): Promise<void> {
    try {
      await deleteDoc(doc(RondaServices.db, 'invest_tokens', tokenId));
      await this.loadTokens();
    } catch (err: any) {
      console.error('[SuperAdmin] Error eliminando token:', err);
      await RondaDialog.alert({ title: 'No se pudo eliminar', message: err?.message || String(err), icon: '⚠️', type: 'danger' });
    }
  }

  private slugify(name: string): string {
    return String(name)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60);
  }
}

export const SuperAdmin = new SuperAdminController();
