import { DB, User, RondaEvent, Venue, NightClosing, BenefitRedemption, Reservation } from './db.js';
import type { Unsubscribe } from 'firebase/firestore';
import { Auth } from './auth.js';
import { RondaDialog, promptCancelEventReason } from './dialog.js';
import notifications from './notifications.js';
import { renderRondaFooter } from './footer.js';
import { escapeHtml, formatDateTime } from './utils.js';
import {
  formatCop as formatCopSafe,
  safeDivide,
  safePercent,
  toNonNegativeNumber
} from './utils/number-format.js';
import {
  matchesBookingPaymentFilter,
  matchesHostNightFilter,
  matchesSearchQuery,
  type BookingPaymentFilter,
  type HostNightFilter
} from './utils/panel-filters.js';
import { buildNightMenuHtml, buildNightMenuStatusBadgeHtml, normalizeNightMenu, openNightMenuEditorModal, DEFAULT_DRINK_PRICE_COP } from './night-menu.js';
import { db } from './firebase-config.js';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  serverTimestamp,
  where,
  Timestamp,
  arrayUnion,
  increment
} from 'firebase/firestore';
import { buildNightPlan } from './mem-rr-v2/engine.ts';
import type { Participant as RRParticipant } from './mem-rr-v2/types.ts';
import { pairKey } from './mem-rr-v2/weights.ts';
import { evaluatePassportStatus, getPassportCode, parsePassportQrPayload } from './passport.js';
import { RRHistory } from './mem-rr-history.js';

export type HostSection =
  | 'summary'
  | 'nights'
  | 'live'
  | 'bookings'
  | 'settlements'
  | 'perks'
  | 'analytics'
  | 'venue'
  | 'team'
  | 'support';

export interface HostSectionConfig {
  id: HostSection;
  label: string;
  icon: string;
  badge?: string;
  group: 'general' | 'operation' | 'finance' | 'venue';
}

export const HOST_SECTIONS: HostSectionConfig[] = [
  { id: 'summary', label: 'Resumen', icon: '📊', group: 'general' },
  { id: 'nights', label: 'Mis Noches', icon: '📅', group: 'operation' },
  { id: 'live', label: 'Operación en Vivo', icon: '⚡', group: 'operation' },
  { id: 'bookings', label: 'Reservas & Recepción', icon: '🎟️', group: 'operation' },
  { id: 'settlements', label: 'Consumos y Cierre', icon: '🧾', group: 'finance' },
  { id: 'perks', label: 'Beneficios & Barra', icon: '🍸', group: 'finance' },
  { id: 'analytics', label: 'Resultados & Métricas', icon: '📈', group: 'finance' },
  { id: 'venue', label: 'Mi Local', icon: '🏢', group: 'venue' },
  { id: 'team', label: 'Equipo y Accesos', icon: '👥', group: 'venue' },
  { id: 'support', label: 'Soporte', icon: '🛎️', group: 'venue' },
];

export class HostAdminController {
  public currentSection: HostSection = 'summary';
  public currentUser: User | null = null;
  public activeVenue: Venue | null = null;
  public authorizedVenues: Venue[] = [];
  public currentEvent: RondaEvent | null = null;

  // Estado del escáner QR
  private qrScanner: any = null;
  private qrScanning: boolean = false;
  private unsubs: Unsubscribe[] = [];
  private bookingsUnsubscribe: Unsubscribe | null = null;
  private bookingEventId: string | null = null;
  private venueEvents: RondaEvent[] = [];
  private activeBookings: { user: User; reservation: Reservation }[] = [];
  private venueClosings: NightClosing[] = [];
  private venueRedemptions: BenefitRedemption[] = [];
  private venueStaff: User[] = [];

  // --- FASE 21: Caja / Cierre de Noche ---
  private readonly DRINK_UNIT_PRICE_COP = 25000; // precio unitario por copa incluida (COP)

  // Filtros de Reservas
  private bookingSearchQuery: string = '';
  private bookingFilterPayment: string = 'all';
  private bookingFilterCheckin: string = 'all';

  // Filtro de Noches
  private nightsFilterStatus: string = 'all';

  // --- Estado del Motor MEM-RR v2 & Temporizador de Sala (Server-Side Time) ---
  private timerInterval: any = null;
  private timerSeconds: number = 360; // 6 minutos por defecto (valor inicial)
  private timerRunning: boolean = false;
  private roundEndsAt: number | null = null; // Timestamp (ms) de fin de ronda, fuente de verdad en Firestore
  private nightPlan: any = null;
  private nightPlanFor: string = '';
  private nightPlanStartRound: number = 0;
  private playedPairs: string[] = [];
  private currentMetrics: any = null;
  private participantProfiles: Record<string, any> = {};
  private bellAudioCtx: any = null;
  private notifOpen: boolean = false;

  async init(user: User) {
    this.currentUser = user;
    console.log(`[HostAdmin] Inicializando consola de anfitrión para usuario: ${user.email} (rol: ${user.role})`);

    // 1. Resolver los locales autorizados para este usuario
    await this.resolveAuthorizedVenues();

    // 2. Montar estructura visual del shell de anfitrión
    this.renderShell();

    // 3. Inicializar navegación y sincronización de rutas por hash
    this.setupNavigation();
    this.startVenueSubscriptions();

    // 4. Cargar sección activa inicial
    const initialSection = this.getSectionFromHash();
    this.switchSection(initialSection);

    // Sincronizar timer si el evento ya está en progreso al recargar
    if (this.currentEvent?.status === 'in_progress' && this.currentEvent.roundEndsAt && this.currentEvent.roundEndsAt > Date.now()) {
      this.roundEndsAt = this.currentEvent.roundEndsAt;
    }
  }

  /**
   * Resuelve los locales a los que el anfitrión tiene acceso.
   * Si es SuperAdmin, tiene acceso a todos los locales.
   */
  private async resolveAuthorizedVenues() {
    const allVenues = await DB.getVenues();

    const isSuper = this.currentUser?.role === 'superadmin' || ((this.currentUser as any)?.customClaims?.role === 'superadmin');

    if (isSuper) {
      this.authorizedVenues = allVenues;
    } else {
      const venueIdsList = [
        ...(this.currentUser?.venueIds || []),
        ...(this.currentUser?.venueId ? [this.currentUser.venueId] : [])
      ];
      this.authorizedVenues = allVenues.filter(v => venueIdsList.includes(v.id));
    }

    // Seleccionar el local activo por defecto
    const savedVenueId = sessionStorage.getItem('ronda_host_active_venue');
    const match = this.authorizedVenues.find(v => v.id === savedVenueId);
    this.activeVenue = match || this.authorizedVenues[0] || null;

  }

  private clearSubscriptions() {
    this.unsubs.forEach(unsubscribe => unsubscribe());
    this.unsubs = [];
    this.bookingsUnsubscribe?.();
    this.bookingsUnsubscribe = null;
    this.bookingEventId = null;
  }

  private startVenueSubscriptions() {
    const venue = this.activeVenue;
    if (!venue) {
      this.updateNightIndicator();
      return;
    }

    this.unsubs.push(DB.subscribeToVenue(venue.id, (updatedVenue) => {
      if (this.activeVenue?.id !== venue.id) return;
      if (!updatedVenue) {
        this.clearSubscriptions();
        this.activeVenue = null;
        this.currentEvent = null;
        this.venueEvents = [];
        this.activeBookings = [];
        this.venueClosings = [];
        this.venueRedemptions = [];
        this.venueStaff = [];
        this.updateVenueHeader();
        this.updateNightIndicator();
        this.updateNotificationsModule();
        this.renderActiveSectionPreservingInput();
        return;
      }
      this.activeVenue = updatedVenue;
      this.authorizedVenues = this.authorizedVenues.map(item => item.id === updatedVenue.id ? updatedVenue : item);
      void this.loadVenueStaff(updatedVenue);
      this.updateVenueHeader();
      this.updateNotificationsModule();
      this.renderActiveSectionPreservingInput();
    }));

    this.unsubs.push(DB.subscribeToEventsForVenue(venue.id, (events) => {
      if (this.activeVenue?.id !== venue.id) return;
      this.venueEvents = events;
      const nextEvent = this.selectCurrentEvent(events);
      const previousEventId = this.currentEvent?.id || null;
      this.currentEvent = nextEvent;
      this.updateNightIndicator();
      this.updateNotificationsModule();
      if (previousEventId !== (nextEvent?.id || null)) {
        this.subscribeToCurrentBookings();
      }
      this.renderActiveSectionPreservingInput();
    }));

    this.unsubs.push(DB.subscribeToClosingsForVenue(venue.id, (closings) => {
      if (this.activeVenue?.id !== venue.id) return;
      this.venueClosings = closings;
      this.renderActiveSectionPreservingInput();
    }));

    this.unsubs.push(DB.subscribeToBenefitRedemptions(venue.id, (redemptions) => {
      if (this.activeVenue?.id !== venue.id) return;
      this.venueRedemptions = redemptions;
      this.renderActiveSectionPreservingInput();
    }));

  }

  private selectCurrentEvent(events: RondaEvent[]): RondaEvent | null {
    const eligible = events.filter(event =>
      !event.id.endsWith('-mar-25') &&
      ['in_progress', 'waiting', 'active', 'upcoming'].includes(event.status)
    );
    eligible.sort((a, b) => {
      const priority = (status: string) => status === 'in_progress' ? 0 : 1;
      const priorityDiff = priority(a.status) - priority(b.status);
      if (priorityDiff) return priorityDiff;
      const dateA = this.getEventTimestamp(a);
      const dateB = this.getEventTimestamp(b);
      if (Number.isFinite(dateA) && Number.isFinite(dateB)) return dateA - dateB;
      if (Number.isFinite(dateA)) return -1;
      if (Number.isFinite(dateB)) return 1;
      return (a.dayDate || '').localeCompare(b.dayDate || '');
    });
    return eligible[0] || null;
  }

  private getEventTimestamp(event: RondaEvent): number {
    const closing = this.venueClosings.find(item => item.eventId === event.id);
    const closingTime = closing?.closedAt ? Date.parse(closing.closedAt) : Number.NaN;
    if (Number.isFinite(closingTime)) return closingTime;

    const parsedDate = event.dayDate ? Date.parse(event.dayDate) : Number.NaN;
    if (Number.isFinite(parsedDate)) return parsedDate;

    const match = event.dayDate?.match(/\b(\d{1,2})\s+de\s+([a-záéíóúñ]+)/i);
    if (!match) return Number.NaN;
    const monthNames = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    const normalizedMonth = match[2].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const month = monthNames.indexOf(normalizedMonth);
    if (month < 0) return Number.NaN;
    const now = new Date();
    let timestamp = new Date(now.getFullYear(), month, Number(match[1])).getTime();
    if (timestamp < now.getTime() - 180 * 24 * 60 * 60 * 1000) {
      timestamp = new Date(now.getFullYear() + 1, month, Number(match[1])).getTime();
    }
    return timestamp;
  }

  private subscribeToCurrentBookings() {
    this.bookingsUnsubscribe?.();
    this.bookingsUnsubscribe = null;
    this.bookingEventId = this.currentEvent?.id || null;
    this.activeBookings = [];
    if (!this.bookingEventId) return;

    const eventId = this.bookingEventId;
    this.bookingsUnsubscribe = DB.subscribeToBookings(eventId, (bookings) => {
      if (this.bookingEventId !== eventId) return;
      this.activeBookings = bookings;
      this.updateNotificationsModule();
      this.renderActiveSectionPreservingInput();
    });
  }

  private async loadVenueStaff(venue: Venue) {
    const staffUids = [...new Set(venue.staffUids || [])];
    try {
      const members = await Promise.all(staffUids.map(uid => DB.getUser(uid)));
      if (this.activeVenue?.id !== venue.id) return;
      this.venueStaff = members.filter((member): member is User => member !== null);
      if (this.currentSection === 'team') this.renderActiveSectionPreservingInput();
    } catch (error) {
      console.error(`[HostAdmin] No se pudo cargar el equipo de ${venue.id}:`, error);
    }
  }

  private updateNightIndicator() {
    const indicator = document.getElementById('host-night-indicator');
    if (!indicator) return;
    const event = this.currentEvent;
    indicator.textContent = event
      ? `${event.status === 'in_progress' ? 'EN VIVO' : 'PRÓXIMA'} · ${event.dayDate || event.name || 'Fecha por confirmar'}`
      : 'Sin noche programada';
  }

  private setNotifOpen(open: boolean) {
    this.notifOpen = open;
    const bellBtn = document.getElementById('host-notif-bell-btn');
    const popover = document.getElementById('host-notif-popover');
    if (bellBtn) bellBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (popover) popover.hidden = !open;
  }

  private updateNotificationsModule() {
    const badge = document.getElementById('host-notif-badge');
    const body = document.getElementById('host-notif-popover-body');
    if (!badge || !body) return;

    const event = this.currentEvent;
    const venue = this.activeVenue;
    const tablesCount = event?.tablesCount ?? event?.tables ?? venue?.tablesCount ?? 0;
    const pendingDoorCount = this.activeBookings.filter(({ user }) => user.paymentPending).length;
    const menuNames = event ? normalizeNightMenu(event.menu).cocktails.map((c) => c.name) : [];
    const menuSummary = menuNames.length > 1
      ? `${menuNames.slice(0, -1).join(', ')} y ${menuNames[menuNames.length - 1]}`
      : (menuNames[0] || 'Sin carta publicada');

    const menuNeedsAttention = Boolean(
      event && (!event.menu || event.menu.pendingProposal?.status === 'pending' || event.menu.pendingProposal?.status === 'rejected')
    );
    const alertCount = (pendingDoorCount > 0 ? 1 : 0) + (menuNeedsAttention ? 1 : 0) + (!tablesCount ? 1 : 0);

    if (alertCount > 0) {
      badge.textContent = String(alertCount);
      badge.className = 'host-notif-badge has-alerts';
    } else {
      badge.textContent = '';
      badge.className = 'host-notif-badge is-ok';
    }

    body.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding-bottom:12px; margin-bottom:12px; border-bottom:1px solid rgba(243,237,226,0.08);">
        <span style="font-family:var(--font-mono); font-size:10px; letter-spacing:0.12em; color:var(--luz); text-transform:uppercase; font-weight:700;">
          Pendientes Operativos de Sala
        </span>
        <span style="font-family:var(--font-mono); font-size:9.5px; font-weight:700; padding:3px 8px; border-radius:999px; background:${alertCount > 0 ? 'rgba(240,168,48,0.14)' : 'rgba(121,211,172,0.12)'}; color:${alertCount > 0 ? 'var(--luz)' : '#79D3AC'};">
          ${alertCount > 0 ? `${alertCount} por revisar` : 'Al día'}
        </span>
      </div>
      <div style="display:flex; flex-direction:column; gap:10px;">
        <div style="background:${pendingDoorCount ? 'rgba(240,168,48,0.08)' : 'rgba(121,211,172,0.08)'}; border-left:3px solid ${pendingDoorCount ? 'var(--luz)' : '#79D3AC'}; padding:10px 12px; border-radius:6px; font-size:12px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <b style="color:var(--papel);">${pendingDoorCount ? `⚠️ ${pendingDoorCount} Pagos Pendientes en Puerta` : '✓ Pagos al día'}</b>
            ${pendingDoorCount ? `<button id="btn-host-notif-goto-bookings" type="button" style="background:rgba(240,168,48,0.14); border:1px solid rgba(240,168,48,0.4); color:var(--luz); font-size:10px; font-weight:700; padding:2px 8px; border-radius:999px; cursor:pointer; font-family:var(--font-mono);">Revisar</button>` : ''}
          </div>
          <span style="color:var(--humo); display:block; margin-top:2px;">${pendingDoorCount ? 'Revisa las reservas pendientes de conciliación por pasarela.' : 'No hay reservas con pago pendiente registradas.'}</span>
        </div>

        <div style="background:rgba(121,211,172,0.08); border-left:3px solid #79D3AC; padding:10px 12px; border-radius:6px; font-size:12px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
              <b style="color:var(--papel);">${event?.menu ? 'Carta de Bienvenida' : 'Carta de la Noche'}</b>
              ${buildNightMenuStatusBadgeHtml(event?.menu)}
            </div>
            ${event ? `<button id="btn-host-notif-edit-carta" type="button" style="background:rgba(240,168,48,0.14); border:1px solid rgba(240,168,48,0.4); color:var(--luz); font-size:10.5px; font-weight:700; padding:3px 9px; border-radius:999px; cursor:pointer; font-family:var(--font-mono);">
              ${event?.menu?.pendingProposal?.status === 'pending' ? '✏️ Editar propuesta' : '✏️ Modificar'}
            </button>` : ''}
          </div>
          <span style="color:var(--humo); display:block; margin-top:2px;">Cóctel de bienvenida: <i>${escapeHtml(menuSummary)}</i>.</span>
          ${event?.menu?.pendingProposal?.status === 'pending' ? `
            <span style="display:block; margin-top:4px; color:var(--luz); font-size:11px; font-weight:700;">⏳ Cambio de carta enviado · Esperando autorización Superadmin</span>
          ` : event?.menu?.pendingProposal?.status === 'approved' ? `
            <span style="display:block; margin-top:4px; color:#79D3AC; font-size:11px; font-weight:700;">✅ Actualización de carta aprobada por Superadmin${event.menu.pendingProposal.reviewedAt ? ` · ${escapeHtml(new Date(event.menu.pendingProposal.reviewedAt).toLocaleString('es-CO'))}` : ''}</span>
          ` : event?.menu?.pendingProposal?.status === 'rejected' ? `
            <span style="display:block; margin-top:4px; color:#f87171; font-size:11px; font-weight:700;">✕ Propuesta rechazada: ${escapeHtml(event.menu.pendingProposal.rejectedReason || 'Revisa y reenvía')}</span>
          ` : ''}
        </div>

        <div style="background:rgba(243,237,226,0.03); border-left:3px solid ${tablesCount ? 'var(--humo)' : 'var(--luz)'}; padding:10px 12px; border-radius:6px; font-size:12px;">
          <b style="color:var(--papel); display:block; margin-bottom:2px;">📋 Aforo del Local</b>
          <span style="color:var(--humo);">${tablesCount ? `${tablesCount} mesas registradas.` : 'No hay mesas registradas para este local.'}</span>
        </div>
      </div>
    `;

    document.getElementById('btn-host-notif-edit-carta')?.addEventListener('click', () => {
      this.setNotifOpen(false);
      this.openCartaEditor();
    });
    document.getElementById('btn-host-notif-goto-bookings')?.addEventListener('click', () => {
      this.setNotifOpen(false);
      this.switchSection('bookings');
    });
  }

  private updateVenueHeader() {
    const badge = document.getElementById('host-header-badge');
    const venueLabel = this.activeVenue?.name || 'Sin local asignado';
    const group = HOST_SECTIONS.find(section => section.id === this.currentSection)?.group.toUpperCase() || 'SALA';
    if (badge) badge.textContent = `${venueLabel} · ${group}`;
    const name = document.getElementById('host-active-venue-name');
    const zone = document.getElementById('host-active-venue-zone');
    if (name) name.textContent = venueLabel;
    if (zone) zone.textContent = this.activeVenue?.zone || 'Zona no registrada';
    const dropdown = document.getElementById('host-venue-dropdown') as HTMLSelectElement | null;
    const option = dropdown?.selectedOptions[0];
    if (option && this.activeVenue) option.textContent = `${this.activeVenue.name} (${this.activeVenue.zone || ''})`;
  }

  private renderActiveSectionPreservingInput() {
    const stage = document.getElementById('host-stage');
    if (!stage) return;
    const active = document.activeElement;
    const focusedControl = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || active instanceof HTMLSelectElement
      ? active
      : null;
    const focusedId = focusedControl?.id;
    const values = new Map<string, { value: string; checked?: boolean }>();
    stage.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input[id], textarea[id], select[id]').forEach(control => {
      if (control instanceof HTMLInputElement && control.type === 'file') return;
      values.set(control.id, {
        value: control.value,
        ...(control instanceof HTMLInputElement ? { checked: control.checked } : {})
      });
    });
    void this.renderSectionContent(this.currentSection).then(() => {
      values.forEach((state, id) => {
        const replacement = document.getElementById(id);
        if (!(replacement instanceof HTMLInputElement || replacement instanceof HTMLTextAreaElement || replacement instanceof HTMLSelectElement)) return;
        if (replacement instanceof HTMLInputElement && replacement.type === 'file') return;
        if (!replacement.disabled) {
          replacement.value = state.value;
          if (replacement instanceof HTMLInputElement && state.checked !== undefined) replacement.checked = state.checked;
        }
      });
      if (focusedId) document.getElementById(focusedId)?.focus();
    });
  }

  private getSectionFromHash(): HostSection {
    const hash = window.location.hash.replace('#', '') as HostSection;
    const valid = HOST_SECTIONS.some(s => s.id === hash);
    return valid ? hash : 'summary';
  }

  /**
   * Renderiza el contenedor del portal con navegación lateral fija en escritorio
   * y drawer desplegable en móvil.
   */
  private renderShell() {
    const viewAdmin = document.getElementById('view-admin');
    if (!viewAdmin) return;

    viewAdmin.className = 'panel on';
    viewAdmin.style.cssText = 'position:fixed; top:0; left:0; width:100vw; height:100vh; background:#110A15; z-index:1000; overflow:hidden; padding:0; margin:0;';

    const multiVenue = this.authorizedVenues.length > 1;
    const venueOptionsHtml = this.authorizedVenues.map(v => 
      `<option value="${escapeHtml(v.id)}" ${v.id === this.activeVenue?.id ? 'selected' : ''}>${escapeHtml(v.name)} (${escapeHtml(v.zone || '')})</option>`
    ).join('');

    viewAdmin.innerHTML = `
      <!-- Topbar móvil -->
      <header class="host-mobile-topbar" style="display:none; background:#160F1D; border-bottom:1px solid var(--linea); padding:12px 16px; align-items:center; justify-content:space-between; position:sticky; top:0; z-index:110;">
        <div style="display:flex; align-items:center; gap:12px;">
          <button id="host-btn-hamburger" class="btn" style="background:transparent; border:1px solid var(--linea); color:var(--papel); padding:6px 10px; font-size:16px; border-radius:8px;" aria-label="Abrir Menú">☰</button>
          <div style="font-family:var(--font-display); font-size:18px; font-weight:700; color:var(--papel); letter-spacing:0.05em;">RONDA <span style="font-family:var(--font-mono); font-size:10px; color:var(--luz); letter-spacing:0.1em;">ANFITRIÓN</span></div>
        </div>
        <div style="display:flex; align-items:center; gap:8px;">
          <span style="font-family:var(--font-mono); font-size:10.5px; color:#79D3AC; display:flex; align-items:center; gap:4px;">
            <span style="width:6px; height:6px; border-radius:50%; background:#79D3AC; box-shadow:0 0 6px #79D3AC;"></span> En vivo
          </span>
        </div>
      </header>

      <!-- Layout Principal del Shell -->
      <div class="host-shell-layout" style="display:flex; height:100vh; width:100vw; overflow:hidden; background:#110A15;">
        
        <!-- Backdrop móvil -->
        <div id="host-sidebar-overlay" style="display:none; position:fixed; inset:0; background:rgba(10,7,14,0.75); backdrop-filter:blur(4px); z-index:190;"></div>

        <!-- Sidebar / Menú Lateral -->
        <aside id="host-sidebar" class="host-sidebar" style="width:260px; min-width:260px; background:#160F1D; border-right:1px solid var(--linea); display:flex; flex-direction:column; height:100vh; z-index:200; box-sizing:border-box;">
          
          <!-- Encabezado Sidebar -->
          <div style="padding:22px 20px 18px; border-bottom:1px solid rgba(243,237,226,0.08); display:flex; justify-content:space-between; align-items:center;">
            <div>
              <div style="font-family:var(--font-serif); font-size:24px; font-weight:800; letter-spacing:0.14em; color:var(--papel); line-height:1; margin:0;">RONDA</div>
              <div style="font-family:var(--font-mono); font-size:9.5px; letter-spacing:0.12em; color:var(--luz); text-transform:uppercase; font-weight:700; margin-top:4px;">
                CENTRO OPERATIVO DE SALA
              </div>
            </div>
            <button id="host-btn-close-drawer" class="btn" style="display:none; background:transparent; border:none; color:var(--humo); font-size:18px; padding:4px;" aria-label="Cerrar menú">✕</button>
          </div>

          <!-- Selector / Ficha de Local Activo -->
          <div style="padding:14px 16px; border-bottom:1px solid rgba(243,237,226,0.06); background:rgba(240,168,48,0.04);">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
              <span style="font-family:var(--font-mono); font-size:9px; letter-spacing:0.1em; color:var(--humo); text-transform:uppercase;">Establecimiento Activo</span>
              <span style="font-family:var(--font-mono); font-size:9.5px; color:#79D3AC; font-weight:700;">● CONECTADO</span>
            </div>
            ${multiVenue ? `
              <select id="host-venue-dropdown" class="ronda-input" style="padding:7px 10px; font-size:11.5px; font-weight:700; margin-bottom:0; background:rgba(22,16,27,0.9); border-color:rgba(240,168,48,0.3); color:var(--papel);">
                ${venueOptionsHtml}
              </select>
            ` : `
              <div id="host-active-venue-name" style="font-size:13px; font-weight:700; color:var(--papel); font-family:var(--font-sans);">${escapeHtml(this.activeVenue?.name || 'Sin local asignado')}</div>
              <div id="host-active-venue-zone" style="font-size:10.5px; color:var(--humo); font-family:var(--font-mono);">${escapeHtml(this.activeVenue?.zone || 'Zona no registrada')}</div>
            `}
          </div>

          <!-- Navegación de 10 Secciones -->
          <nav class="host-sidebar-nav" style="flex:1; overflow-y:auto; padding:16px 12px; display:flex; flex-direction:column; gap:16px;">
            
            <!-- Grupo: General -->
            <div>
              <div class="admin-nav-group-label" style="font-family:var(--font-mono); font-size:9px; font-weight:700; letter-spacing:0.14em; color:var(--humo); text-transform:uppercase; padding:0 8px; margin-bottom:4px;">General</div>
              <button class="host-nav-item ${this.currentSection === 'summary' ? 'active' : ''}" data-section="summary">
                <span class="host-nav-icon">📊</span>
                <span style="flex:1;">Resumen</span>
              </button>
            </div>

            <!-- Grupo: Operación de Sala -->
            <div>
              <div class="admin-nav-group-label" style="font-family:var(--font-mono); font-size:9px; font-weight:700; letter-spacing:0.14em; color:var(--humo); text-transform:uppercase; padding:0 8px; margin-bottom:4px;">Operación de Sala</div>
              <button class="host-nav-item ${this.currentSection === 'nights' ? 'active' : ''}" data-section="nights">
                <span class="host-nav-icon">📅</span>
                <span style="flex:1;">Mis Noches</span>
              </button>
              <button class="host-nav-item ${this.currentSection === 'live' ? 'active' : ''}" data-section="live">
                <span class="host-nav-icon">⚡</span>
                <span style="flex:1;">Operación en Vivo</span>
                <span class="admin-nav-badge" style="background:rgba(121,211,172,0.15); color:#79D3AC; border:1px solid rgba(121,211,172,0.4);">LIVE</span>
              </button>
              <button class="host-nav-item ${this.currentSection === 'bookings' ? 'active' : ''}" data-section="bookings">
                <span class="host-nav-icon">🎟️</span>
                <span style="flex:1;">Reservas & Recepción</span>
              </button>
            </div>

            <!-- Grupo: Finanzas & Caja -->
            <div>
              <div class="admin-nav-group-label" style="font-family:var(--font-mono); font-size:9px; font-weight:700; letter-spacing:0.14em; color:var(--humo); text-transform:uppercase; padding:0 8px; margin-bottom:4px;">Caja & Métricas</div>
              <button class="host-nav-item ${this.currentSection === 'settlements' ? 'active' : ''}" data-section="settlements">
                <span class="host-nav-icon">🧾</span>
                <span style="flex:1;">Consumos & Cierre</span>
              </button>
              <button class="host-nav-item ${this.currentSection === 'perks' ? 'active' : ''}" data-section="perks">
                <span class="host-nav-icon">🍸</span>
                <span style="flex:1;">Beneficios & Barra</span>
              </button>
              <button class="host-nav-item ${this.currentSection === 'analytics' ? 'active' : ''}" data-section="analytics">
                <span class="host-nav-icon">📈</span>
                <span style="flex:1;">Resultados</span>
              </button>
            </div>

            <!-- Grupo: Configuración y Equipo -->
            <div>
              <div class="admin-nav-group-label" style="font-family:var(--font-mono); font-size:9px; font-weight:700; letter-spacing:0.14em; color:var(--humo); text-transform:uppercase; padding:0 8px; margin-bottom:4px;">Establecimiento</div>
              <button class="host-nav-item ${this.currentSection === 'venue' ? 'active' : ''}" data-section="venue">
                <span class="host-nav-icon">🏢</span>
                <span style="flex:1;">Mi Local</span>
              </button>
              <button class="host-nav-item ${this.currentSection === 'team' ? 'active' : ''}" data-section="team">
                <span class="host-nav-icon">👥</span>
                <span style="flex:1;">Equipo & Accesos</span>
              </button>
              <button class="host-nav-item ${this.currentSection === 'support' ? 'active' : ''}" data-section="support">
                <span class="host-nav-icon">🛎️</span>
                <span style="flex:1;">Soporte & Ayuda</span>
              </button>
            </div>

          </nav>

          <!-- Footer Sidebar: Usuario, Selector de Portales y Logout Único -->
          <div style="padding:14px 12px; border-top:1px solid rgba(243,237,226,0.08); background:rgba(14,9,18,0.6); display:flex; flex-direction:column; gap:10px;">
            <div style="display:flex; align-items:center; gap:10px;">
              <div style="width:32px; height:32px; border-radius:50%; background:#24162a; border:1px solid var(--luz); display:flex; align-items:center; justify-content:center; font-family:var(--font-serif); font-size:13px; font-weight:700; color:var(--luz);">
                ${this.currentUser?.name ? this.currentUser.name.charAt(0).toUpperCase() : 'A'}
              </div>
              <div style="overflow:hidden; line-height:1.25; flex:1;">
                <div style="font-size:12px; font-weight:700; color:var(--papel); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                  ${escapeHtml(this.currentUser?.name || this.currentUser?.email || 'Anfitrión de Sala')}
                </div>
                <div style="font-family:var(--font-mono); font-size:9.5px; color:#79D3AC; text-transform:uppercase; font-weight:700;">
                  ${this.currentUser?.role === 'superadmin' ? '👑 SUPERADMIN' : '🏢 ANFITRIÓN SALA'}
                </div>
              </div>
            </div>

            <!-- Selector de salto entre portales -->
            <select id="host-portal-switcher" class="ronda-input" style="padding:6px 8px; font-size:10.5px; font-family:var(--font-mono); margin-bottom:0; background:rgba(243,237,226,0.04); border-color:var(--linea); color:var(--humo);">
              <option value="/admin" selected>🏢 Portal Anfitrión</option>
              <option value="/superadmin">👑 SuperAdmin Global</option>
              <option value="/crm">💼 CRM Ventas</option>
              <option value="/network">🗺️ Red de Aliados</option>
            </select>

            <!-- Cierre de sesión único -->
            <button id="host-btn-logout" class="btn" style="width:100%; background:transparent; border:1px solid rgba(142,36,58,0.4); color:#ff8ca8; font-size:11px; padding:7px 10px; border-radius:8px; font-weight:600; cursor:pointer;" title="Cerrar sesión segura">
              🚪 Cerrar Sesión
            </button>
          </div>

        </aside>

        <!-- Área de Contenido Principal -->
        <main style="flex:1; display:flex; flex-direction:column; height:100vh; overflow-y:auto; position:relative; background:#110A15;">
          
          <!-- Cabecera de la Vista Activa -->
          <header class="host-view-header" style="padding:20px 32px 18px; border-bottom:1px solid var(--linea); background:rgba(22,15,29,0.85); backdrop-filter:blur(8px); position:sticky; top:0; z-index:50; display:flex; justify-content:space-between; align-items:center;">
            <div>
              <div style="font-family:var(--font-mono); font-size:10px; letter-spacing:0.12em; color:var(--luz); text-transform:uppercase; margin-bottom:4px;" id="host-header-badge">
                ${escapeHtml(this.activeVenue?.name || 'Local')} · Sala Activa
              </div>
              <h1 id="host-header-title" style="font-family:'Bodoni Moda',serif; font-size:26px; font-weight:700; color:var(--papel); margin:0; letter-spacing:0.02em;">
                Resumen General
              </h1>
            </div>

            <div style="display:flex; align-items:center; gap:12px;">
              <div id="host-header-actions" style="display:flex; gap:8px;"></div>
              
              <!-- Badge de Noche Activa -->
              <div style="background:rgba(240,168,48,0.1); border:1px solid rgba(240,168,48,0.3); padding:6px 12px; border-radius:8px; display:flex; align-items:center; gap:8px;">
                <span style="font-size:14px;">🍸</span>
                <div>
                  <div style="font-family:var(--font-mono); font-size:9px; color:var(--humo); text-transform:uppercase;">Noche en Sala</div>
                      <div id="host-night-indicator" style="font-family:var(--font-mono); font-size:11px; color:var(--papel); font-weight:700;">${escapeHtml(this.currentEvent?.dayDate || 'Sin noche programada')}</div>
                </div>
              </div>

              <!-- Campana de Notificaciones Operativas -->
              <div id="host-notif-wrapper" class="host-notif-wrapper">
                <button id="host-notif-bell-btn" type="button" class="host-notif-bell-btn" aria-label="Pendientes operativos de sala" aria-expanded="false" aria-haspopup="true" title="Pendientes Operativos de Sala">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
                    <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
                  </svg>
                  <span id="host-notif-badge" class="host-notif-badge is-ok"></span>
                </button>
                <div id="host-notif-popover" class="host-notif-popover" hidden>
                  <div id="host-notif-popover-body"></div>
                </div>
              </div>
            </div>
          </header>

          <!-- Escenario Dinámico de Secciones -->
          <div id="host-stage" style="flex:1; padding:28px 32px; box-sizing:border-box;">
            <!-- Contenido dinámico inyectado por switchSection -->
          </div>

          <!-- Footer del Portal de Anfitrión -->
          <div id="footer-root"></div>

        </main>
      </div>
    `;

    // Inyectar estilos específicos de navegación
    this.injectStyles();

    // Inyectar footer estándar
    renderRondaFooter(viewAdmin);
  }

  private injectStyles() {
    if (document.getElementById('host-admin-custom-styles')) return;
    const style = document.createElement('style');
    style.id = 'host-admin-custom-styles';
    style.innerHTML = `
      .host-nav-item {
        display: flex;
        align-items: center;
        gap: 12px;
        width: 100%;
        padding: 9px 12px;
        border-radius: 9px;
        color: var(--humo);
        font-size: 13px;
        font-family: var(--font-sans);
        font-weight: 500;
        cursor: pointer;
        transition: all 0.16s ease;
        border: 1px solid transparent;
        background: transparent;
        user-select: none;
        text-align: left;
        box-sizing: border-box;
      }
      .host-nav-item:visited {
        background: rgba(243, 237, 226, 0.05);
        color: var(--papel);
      }
      .host-nav-item.active {
        background: rgba(240, 168, 48, 0.12);
        color: var(--papel);
        font-weight: 700;
        border-color: rgba(240, 168, 48, 0.35);
        box-shadow: 0 2px 10px rgba(0, 0, 0, 0.25);
      }
      .host-nav-icon {
        font-size: 15px;
        line-height: 1;
        width: 18px;
        text-align: center;
      }
      @media (max-width: 960px) {
        .host-mobile-topbar { display: flex !important; }
        .host-sidebar {
          position: fixed !important;
          left: 0; top: 0; bottom: 0;
          transform: translateX(-100%);
          transition: transform 0.28s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .host-sidebar.open {
          transform: translateX(0) !important;
        }
        #host-btn-close-drawer { display: block !important; }
        .st-receipt-shell {
          margin: 4px auto 0;
          width: 100%;
          max-width: 356px;
        }
        .host-summary-grid {
          grid-template-columns: minmax(0, 1fr) !important;
          gap: 24px !important;
        }
      }
      
      @media (max-width: 520px) {
        .host-summary-metrics {
          grid-template-columns: minmax(0, 1fr) !important;
          gap: 14px !important;
        }
      }
      .st-layout {
        display: flex;
        gap: 26px;
        align-items: flex-start;
        flex-wrap: wrap;
      }

      /* Summary grid classes */
      .host-summary-grid {
        display: grid;
        grid-template-columns: minmax(0, 1fr) 420px;
        gap: 24px;
        align-items: start;
      }
      .host-summary-metrics {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 14px;
      }
      .host-summary-grid > *,
      .host-summary-metrics > *,
      .host-summary-grid .host-card,
      .host-summary-metrics .host-card {
        min-width: 0;
        overflow-wrap: anywhere;
      }

      @media (max-width: 960px) {
        .host-summary-grid {
          grid-template-columns: minmax(0, 1fr) !important;
        }
        .host-sidebar {
          position: fixed !important;
          left: 0; top: 0; bottom: 0;
          transform: translateX(-100%);
          transition: transform 0.28s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .host-sidebar.open {
          transform: translateX(0) !important;
        }
        #host-btn-close-drawer { display: block !important; }
        .st-receipt-shell {
          margin: 4px auto 0;
          width: 100%;
          max-width: 356px;
        }
      }
      .host-notif-wrapper {
        position: relative;
        display: flex;
        align-items: center;
      }
      .host-notif-bell-btn {
        position: relative;
        width: 40px;
        height: 40px;
        border-radius: 10px;
        background: rgba(243, 237, 226, 0.04);
        border: 1px solid var(--linea);
        color: var(--papel);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: all 0.16s ease;
      }
      .host-notif-bell-btn:hover,
      .host-notif-bell-btn[aria-expanded="true"] {
        border-color: rgba(240, 168, 48, 0.55);
        background: rgba(240, 168, 48, 0.12);
        color: var(--luz);
      }
      .host-notif-badge {
        position: absolute;
        top: 6px;
        right: 6px;
        min-width: 8px;
        height: 8px;
        border-radius: 999px;
        pointer-events: none;
      }
      .host-notif-badge.is-ok {
        background: #79D3AC;
        box-shadow: 0 0 6px rgba(121, 211, 172, 0.7);
      }
      .host-notif-badge.has-alerts {
        top: -4px;
        right: -4px;
        min-width: 18px;
        height: 18px;
        padding: 0 5px;
        background: var(--luz);
        color: #0e0a12;
        font-family: var(--font-mono);
        font-size: 10px;
        font-weight: 800;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 2px 8px rgba(240, 168, 48, 0.45);
      }
      .host-notif-popover {
        position: absolute;
        top: calc(100% + 10px);
        right: 0;
        width: min(390px, calc(100vw - 24px));
        background: #160F1D;
        border: 1px solid rgba(240, 168, 48, 0.35);
        border-radius: 16px;
        padding: 18px 20px;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.8);
        z-index: 300;
        box-sizing: border-box;
      }

      @media (max-width: 520px) {
        .host-summary-metrics {
          grid-template-columns: minmax(0, 1fr) !important;
          gap: 14px !important;
        }
      }
      #settlements-form {
        flex: 1 1 360px;
        min-width: 0;
        box-sizing: border-box;
      }
      #settlements-form input {
        box-sizing: border-box;
      }
      .st-form-actions {
        display: flex;
        gap: 12px;
        margin-top: 10px;
        flex-wrap: wrap;
      }
      .st-form-actions .btn {
        flex: 1 1 160px;
      }
      .st-receipt-shell {
        width: 344px;
        max-width: 100%;
        flex-shrink: 0;
        position: relative;
        padding: 7px 0;
        filter: drop-shadow(0 18px 34px rgba(0, 0, 0, 0.55));
        box-sizing: border-box;
      }
      .st-receipt {
        background-color: #F4F1E8;
        background-image:
          linear-gradient(174deg, rgba(255, 255, 255, 0.42) 0%, rgba(244, 241, 232, 0) 48%, rgba(214, 206, 192, 0.16) 100%),
          linear-gradient(180deg, transparent 0%, transparent 40%, rgba(27, 21, 32, 0.018) 49%, rgba(255, 255, 255, 0.18) 51%, transparent 60%, transparent 100%),
          repeating-linear-gradient(0deg, rgba(27, 21, 32, 0.008) 0px, rgba(27, 21, 32, 0.008) 1px, transparent 1px, transparent 3px);
        color: #151318;
        font-family: var(--font-mono, 'JetBrains Mono', ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace);
        font-variant-numeric: tabular-nums;
        padding: 28px 24px 26px;
        position: relative;
        border-radius: 0;
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.55),
          inset 1px 0 4px rgba(27, 21, 32, 0.04),
          inset -1px 0 4px rgba(27, 21, 32, 0.04);
        box-sizing: border-box;
      }
      .st-receipt::before,
      .st-receipt::after {
        content: "";
        position: absolute;
        left: 0;
        right: 0;
        height: 5px;
        pointer-events: none;
        background-size: 6px 5px;
        background-repeat: repeat-x;
      }
      .st-receipt::before {
        top: -4px;
        background-image:
          linear-gradient(45deg, #F6F4EC 50%, transparent 50%),
          linear-gradient(315deg, #F6F4EC 50%, transparent 50%);
      }
      .st-receipt::after {
        bottom: -4px;
        background-image:
          linear-gradient(135deg, #F1EDE2 50%, transparent 50%),
          linear-gradient(225deg, #F1EDE2 50%, transparent 50%);
      }
      .st-receipt-header {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 12px;
        margin-bottom: 6px;
      }
      .st-receipt-brand {
        font-size: 13.5px;
        font-weight: 400;
        letter-spacing: 0.02em;
        color: #161419;
        text-transform: uppercase;
        white-space: nowrap;
        flex-shrink: 0;
      }
      .st-receipt-venue {
        font-size: 13.5px;
        font-weight: 400;
        color: #161419;
        text-align: right;
        overflow-wrap: anywhere;
        line-height: 1.35;
      }
      .st-receipt-date {
        font-size: 13.5px;
        font-weight: 400;
        color: #161419;
        line-height: 1.45;
        margin: 4px 0 22px;
        overflow-wrap: break-word;
      }
      .st-receipt-date::first-letter {
        text-transform: uppercase;
      }
      .st-receipt-items {
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      .st-receipt-row {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 12px;
        font-size: 13px;
        font-weight: 400;
        line-height: 1.45;
        color: #1B191E;
      }
      .st-receipt-val {
        text-align: right;
        white-space: nowrap;
        flex-shrink: 0;
        font-variant-numeric: tabular-nums;
      }
      .st-receipt-dashed {
        border: 0;
        border-top: 1.5px dashed rgba(22, 20, 25, 0.72);
        margin: 14px 0;
      }
      .st-receipt-subtotal {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 12px;
        font-size: 15.5px;
        font-weight: 700;
        line-height: 1.35;
        color: #111014;
        letter-spacing: -0.01em;
        margin-bottom: 5px;
      }
      .st-receipt-solid {
        border: 0;
        border-top: 1.5px solid #161419;
        margin: 16px 0;
      }
      .st-receipt-net {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 12px;
        font-size: 17px;
        font-weight: 700;
        line-height: 1.3;
        color: #111014;
        letter-spacing: -0.01em;
        margin-bottom: 16px;
      }
      .st-receipt-margin {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 12px;
        font-size: 12.5px;
        font-weight: 400;
        line-height: 1.4;
        color: #242129;
      }
      @media (max-width: 600px) {
        #host-stage {
          padding: 18px 14px !important;
        }
        .st-receipt {
          padding: 22px 18px 20px;
        }
        .st-receipt-brand,
        .st-receipt-venue,
        .st-receipt-date {
          font-size: 12.5px;
        }
        .st-receipt-row {
          font-size: 12.5px;
        }
        .st-receipt-subtotal {
          font-size: 14.5px;
        }
        .st-receipt-net {
          font-size: 16px;
        }
        .st-receipt-margin {
          font-size: 12px;
        }
      }
    `;
    document.head.appendChild(style);
  }

  private setupNavigation() {
    // 1. Clicks en ítems del menú lateral
    document.querySelectorAll('.host-nav-item').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const sec = (e.currentTarget as HTMLElement).getAttribute('data-section') as HostSection;
        if (sec) {
          window.location.hash = sec;
          this.switchSection(sec);
          this.closeDrawer();
        }
      });
    });

    // 2. Control de Drawer Móvil
    const hamburger = document.getElementById('host-btn-hamburger');
    const closeBtn = document.getElementById('host-btn-close-drawer');
    const overlay = document.getElementById('host-sidebar-overlay');
    const sidebar = document.getElementById('host-sidebar');

    hamburger?.addEventListener('click', () => {
      sidebar?.classList.add('open');
      if (overlay) overlay.style.display = 'block';
    });

    closeBtn?.addEventListener('click', () => this.closeDrawer());
    overlay?.addEventListener('click', () => this.closeDrawer());

    // 3. Conmutador de Local
    const venueDropdown = document.getElementById('host-venue-dropdown') as HTMLSelectElement;
    venueDropdown?.addEventListener('change', async (e) => {
      const selectedId = (e.target as HTMLSelectElement).value;
      const match = this.authorizedVenues.find(v => v.id === selectedId);
      if (match) {
        this.clearSubscriptions();
        this.activeVenue = match;
        this.venueEvents = [];
        this.activeBookings = [];
        this.venueClosings = [];
        this.venueRedemptions = [];
        this.venueStaff = [];
        this.currentEvent = null;
        sessionStorage.setItem('ronda_host_active_venue', match.id);
        this.updateVenueHeader();
        this.updateNightIndicator();
        this.updateNotificationsModule();
        this.startVenueSubscriptions();
        this.switchSection(this.currentSection);
      }
    });

    // 4. Conmutador de Portales
    const portalSwitcher = document.getElementById('host-portal-switcher') as HTMLSelectElement;
    portalSwitcher?.addEventListener('change', (e) => {
      const target = (e.target as HTMLSelectElement).value;
      if (target && target !== '/admin') {
        window.location.href = target;
      }
    });

    // 5. Cierre de sesión único
    document.getElementById('host-btn-logout')?.addEventListener('click', async () => {
      const confirmed = await RondaDialog.confirm({
        title: 'Cerrar Sesión',
        message: '¿Estás seguro de que deseas salir de la consola del anfitrión?',
        icon: '🚪',
        confirmText: 'Cerrar Sesión',
        cancelText: 'Permanecer'
      });
      if (confirmed) {
        this.clearSubscriptions();
        Auth.logout();
      }
    });

    // 6. Sincronización hashchange
    window.addEventListener('hashchange', () => {
      const sec = this.getSectionFromHash();
      if (sec !== this.currentSection) {
        this.switchSection(sec);
      }
    });
    window.addEventListener('beforeunload', () => this.clearSubscriptions(), { once: true });

    // 7. Módulo campana de notificaciones (Pendientes Operativos de Sala)
    const bellBtn = document.getElementById('host-notif-bell-btn');
    const notifWrapper = document.getElementById('host-notif-wrapper');
    bellBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setNotifOpen(!this.notifOpen);
    });
    document.addEventListener('click', (e) => {
      if (this.notifOpen && notifWrapper && !notifWrapper.contains(e.target as Node)) {
        this.setNotifOpen(false);
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.notifOpen) {
        this.setNotifOpen(false);
      }
    });
    this.updateNotificationsModule();
  }

  private closeDrawer() {
    const sidebar = document.getElementById('host-sidebar');
    const overlay = document.getElementById('host-sidebar-overlay');
    sidebar?.classList.remove('open');
    if (overlay) overlay.style.display = 'none';
  }

  /**
   * Cambia la sección activa y actualiza cabecera y escenario.
   */
  public switchSection(section: HostSection) {
    this.currentSection = section;

    // Actualizar clases activas en sidebar
    document.querySelectorAll('.host-nav-item').forEach(btn => {
      if (btn.getAttribute('data-section') === section) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    // Actualizar cabecera
    const headerTitle = document.getElementById('host-header-title');
    const headerBadge = document.getElementById('host-header-badge');
    const headerActions = document.getElementById('host-header-actions');
    const secConfig = HOST_SECTIONS.find(s => s.id === section);

    if (headerTitle && secConfig) {
      headerTitle.textContent = secConfig.label;
    }
    if (headerBadge && this.activeVenue) {
      headerBadge.textContent = `${this.activeVenue.name} · ${secConfig?.group.toUpperCase() || 'SALA'}`;
    } else if (headerBadge) {
      headerBadge.textContent = `Sin local asignado · ${secConfig?.group.toUpperCase() || 'SALA'}`;
    }

    if (headerActions) {
      headerActions.innerHTML = '';
      if (section === 'nights') {
        headerActions.innerHTML = `
          <button id="btn-host-new-draft-night" class="btn ambar" style="font-size:12px; font-weight:700; padding:8px 16px;">
            + Proponer Nueva Noche
          </button>
        `;
        document.getElementById('btn-host-new-draft-night')?.addEventListener('click', () => {
          this.promptNewDraftNight();
        });
      } else if (section === 'bookings') {
        headerActions.innerHTML = `
          <button id="btn-host-open-qr-scanner" class="btn ambar" style="font-size:12px; font-weight:700; padding:8px 16px;">
            📷 Abrir Escáner QR
          </button>
        `;
        document.getElementById('btn-host-open-qr-scanner')?.addEventListener('click', () => {
          this.startQrScan();
        });
      }
    }

    // Renderizar sección en el escenario
    this.renderSectionContent(section);
  }

  private async renderSectionContent(section: HostSection) {
    const stage = document.getElementById('host-stage');
    if (!stage) return;
    if (!this.activeVenue) {
      stage.innerHTML = `
        <div style="max-width:720px; margin:48px auto; padding:32px; text-align:center; background:#160F1D; border:1px solid var(--linea); border-radius:16px;">
          <h2 style="font-family:'Bodoni Moda',serif; color:var(--papel);">No hay un local asignado</h2>
          <p style="color:var(--humo);">Esta cuenta no tiene acceso a establecimientos. Solicita al equipo RONDA que vincule un local autorizado.</p>
        </div>
      `;
      return;
    }

    switch (section) {
      case 'summary':
        this.renderSummarySection(stage);
        break;
      case 'nights':
        await this.renderNightsSection(stage);
        break;
      case 'bookings':
        await this.renderBookingsSection(stage);
        break;
      case 'live':
        this.renderLiveSection(stage);
        break;
      case 'settlements':
        this.renderSettlementsSection(stage);
        break;
      case 'perks':
        this.renderPerksSection(stage);
        break;
      case 'analytics':
        this.renderAnalyticsSection(stage);
        break;
      case 'venue':
        this.renderVenueSection(stage);
        break;
      case 'team':
        this.renderTeamSection(stage);
        break;
      case 'support':
        this.renderSupportSection(stage);
        break;
    }
  }

  /* =====================================================================
   * PASO 5: MÓDULO RESUMEN & MIS NOCHES
   * ===================================================================== */

  private getDrinkUnitPriceCop(): number {
    return toNonNegativeNumber(this.activeVenue?.bar_package_price_cop, this.DRINK_UNIT_PRICE_COP);
  }

  private getEventCapacity(event: RondaEvent, venue = this.activeVenue): number {
    const eventTables = toNonNegativeNumber(event.tablesCount ?? event.tables, 0);
    const venueTables = toNonNegativeNumber(venue?.tablesCount, 0);
    const rawCap = event.capacity ?? (eventTables ? eventTables * 2 : venue?.capacity ?? (venueTables ? venueTables * 2 : 0));
    return toNonNegativeNumber(rawCap, 0);
  }

  private getEventAttendees(event: RondaEvent): number {
    const closing = this.venueClosings.find(item => item.eventId === event.id);
    return toNonNegativeNumber(closing?.attendeesCount ?? event.participants?.length ?? 0, 0);
  }

  private renderSummarySection(stage: HTMLElement) {
    const event = this.currentEvent;
    const venue = this.activeVenue;
    const bookingsCount = this.activeBookings.length || event?.participants?.length || 0;
    const tablesCount = event?.tablesCount ?? event?.tables ?? venue?.tablesCount ?? 0;
    const guaranteedRev = bookingsCount * this.getDrinkUnitPriceCop();
    const weekStart = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const recentEvents = this.venueEvents.filter(item => {
      const eventTime = this.getEventTimestamp(item);
      return Number.isFinite(eventTime) && eventTime >= weekStart && eventTime <= Date.now();
    });
    const occupancyEvents = recentEvents.length ? recentEvents : (event ? [event] : []);
    const weeklyCapacity = occupancyEvents.reduce((sum, item) => sum + this.getEventCapacity(item), 0);
    const weeklyAttendees = occupancyEvents.reduce((sum, item) => {
      const count = item.id === event?.id && !this.venueClosings.some(closing => closing.eventId === item.id)
        ? Math.max(this.getEventAttendees(item), this.activeBookings.length)
        : this.getEventAttendees(item);
      return sum + count;
    }, 0);
    const occupancy = safePercent(weeklyAttendees, weeklyCapacity);
    const eligibleClosings = this.venueClosings
      .filter(item => ['submitted', 'approved', 'settled'].includes(item.status))
      .sort((a, b) => (b.closedAt || '').localeCompare(a.closedAt || ''));
    const previousClosing = eligibleClosings.find(item => ['submitted', 'approved'].includes(item.status));
    const averageClosings = eligibleClosings.filter(item => toNonNegativeNumber(item.attendeesCount) > 0);
    const totalAverageBarCop = averageClosings.reduce((sum, item) => sum + toNonNegativeNumber(item.barTotalCop), 0);
    const totalAverageAttendees = averageClosings.reduce((sum, item) => sum + toNonNegativeNumber(item.attendeesCount), 0);
    const averageConsumption = totalAverageAttendees > 0
      ? Math.round(safeDivide(totalAverageBarCop, totalAverageAttendees, 0))
      : null;
    const secondDateUsers = new Set(this.venueRedemptions
      .filter(item => item.benefitType === 'second_date_discount' && item.status === 'used')
      .map(item => item.userId));
    const historicalAttendees = new Set(this.venueEvents.flatMap(item => item.participants || []));
    const returningAttendees = [...secondDateUsers].filter(userId => historicalAttendees.has(userId)).length;
    const returnRate = historicalAttendees.size > 0
      ? Math.round((returningAttendees / historicalAttendees.size) * 100)
      : null;
    const latestClosing = eligibleClosings.find(item => ['approved', 'settled'].includes(item.status));
    const latestClosingEvent = latestClosing
      ? this.venueEvents.find(item => item.id === latestClosing.eventId)
      : undefined;
    const eventStatusLabel: Record<string, string> = {
      in_progress: 'EN SALA',
      waiting: 'PRÓXIMA',
      active: 'ACTIVA',
      upcoming: 'PROGRAMADA'
    };
    const closingDate = (closing: NightClosing | undefined) => closing?.closedAt
      ? new Date(closing.closedAt).toLocaleDateString('es-CO')
      : 'Fecha no disponible';

    stage.innerHTML = `
      <div style="max-width:1400px; margin:0 auto; display:flex; flex-direction:column; gap:28px;">
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:18px;">
          <div style="background:#160F1D; border:1px solid var(--linea); border-radius:14px; padding:20px 22px;">
            <div style="font-size:11.5px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase; letter-spacing:0.06em;">Ocupación Semanal</div>
            <div style="font-size:32px; font-weight:700; color:var(--papel); font-family:var(--font-mono); margin:8px 0 4px;">${occupancy} %</div>
            <div style="font-size:11px; color:var(--humo); font-family:var(--font-mono);">${weeklyCapacity ? `${weeklyAttendees} de ${weeklyCapacity} plazas · últimos 7 días` : 'Sin capacidad registrada'}</div>
          </div>
          <div style="background:#160F1D; border:1px solid var(--linea); border-radius:14px; padding:20px 22px;">
            <div style="font-size:11.5px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase; letter-spacing:0.06em;">Ticket Noche Anterior</div>
            <div style="font-size:32px; font-weight:700; color:var(--luz); font-family:var(--font-mono); margin:8px 0 4px;">${previousClosing ? this.formatCop(previousClosing.barTotalCop) : '$0 COP'}</div>
            <div style="font-size:11px; color:var(--humo); font-family:var(--font-mono);">${previousClosing ? `Cierre ${closingDate(previousClosing)}` : 'Sin cierres previos enviados o aprobados'}</div>
          </div>
          <div style="background:#160F1D; border:1px solid var(--linea); border-radius:14px; padding:20px 22px;">
            <div style="font-size:11.5px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase; letter-spacing:0.06em;">Consumo Promedio</div>
            <div style="font-size:32px; font-weight:700; color:#79D3AC; font-family:var(--font-mono); margin:8px 0 4px;">${averageConsumption === null ? '$0 COP' : this.formatCop(averageConsumption)}</div>
            <div style="font-size:11px; color:var(--humo); font-family:var(--font-mono);">${averageConsumption === null ? 'Sin cierres con asistentes registrados' : `Promedio ponderado · ${averageClosings.length} cierres`}</div>
          </div>
          <div style="background:#160F1D; border:1px solid var(--linea); border-radius:14px; padding:20px 22px;">
            <div style="font-size:11.5px; color:var(--humo); font-family:var(--font-mono); text-transform:uppercase; letter-spacing:0.06em;">Tasa de Retorno</div>
            <div style="font-size:32px; font-weight:700; color:var(--papel); font-family:var(--font-mono); margin:8px 0 4px;">${returnRate === null ? '0 %' : `${returnRate} %`}</div>
            <div style="font-size:11px; color:var(--humo); font-family:var(--font-mono);">${returnRate === null ? 'Sin participantes históricos para calcular' : `${returningAttendees} de ${historicalAttendees.size} participantes con bono de segunda cita`}</div>
          </div>
        </div>

        <div class="host-summary-grid">
          <div style="background:#160F1D; border:1px solid ${event ? 'var(--luz)' : 'var(--linea)'}; border-radius:18px; padding:28px 30px; position:relative; overflow:hidden;">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:20px;">
              <div>
                <span style="font-family:var(--font-mono); font-size:10px; color:var(--luz); letter-spacing:0.12em; text-transform:uppercase; font-weight:700;">
                  ${event?.status === 'in_progress' ? 'NOCHE EN CURSO' : 'PRÓXIMA NOCHE'}
                </span>
                <h2 style="font-family:'Bodoni Moda',serif; font-size:30px; color:var(--papel); margin:4px 0 0;">
                  ${escapeHtml(event?.dayDate || event?.name || 'Sin noche programada')}
                </h2>
              </div>
              ${event ? `<span style="background:rgba(240,168,48,0.15); border:1px solid var(--luz); color:var(--luz); font-family:var(--font-mono); font-size:11px; font-weight:700; padding:6px 12px; border-radius:999px;">${eventStatusLabel[event.status] || escapeHtml(event.status.toUpperCase())}</span>` : ''}
            </div>
            ${event ? `<div style="display:grid; grid-template-columns:repeat(2, 1fr); gap:14px; margin:24px 0;">
              <div style="background:rgba(243,237,226,0.03); border:1px solid rgba(243,237,226,0.06); border-radius:10px; padding:14px;">
                <div style="font-size:11px; color:var(--humo); font-family:var(--font-mono);">ASISTENTES CONFIRMADOS</div>
                <div style="font-size:22px; font-weight:700; color:var(--papel); font-family:var(--font-mono); margin-top:4px;">
                  ${bookingsCount} <span style="font-size:13px; color:var(--humo); font-weight:400;">reservas activas</span>
                </div>
              </div>
              <div style="background:rgba(243,237,226,0.03); border:1px solid rgba(243,237,226,0.06); border-radius:10px; padding:14px;">
                <div style="font-size:11px; color:var(--humo); font-family:var(--font-mono);">MESAS REQUERIDAS</div>
                <div style="font-size:22px; font-weight:700; color:var(--papel); font-family:var(--font-mono); margin-top:4px;">
                  ${tablesCount || '—'} <span style="font-size:13px; color:var(--humo); font-weight:400;">mesas</span>
                </div>
              </div>
              <div style="background:rgba(243,237,226,0.03); border:1px solid rgba(243,237,226,0.06); border-radius:10px; padding:14px;">
                <div style="font-size:11px; color:var(--humo); font-family:var(--font-mono);">CONSUMICIONES GARANTIZADAS</div>
                <div style="font-size:22px; font-weight:700; color:var(--luz); font-family:var(--font-mono); margin-top:4px;">
                  ${bookingsCount} consumos mínimos
                </div>
              </div>
              <div style="background:rgba(243,237,226,0.03); border:1px solid rgba(243,237,226,0.06); border-radius:10px; padding:14px;">
                <div style="font-size:11px; color:var(--humo); font-family:var(--font-mono);">INGRESO MÍNIMO ASEGURADO</div>
                <div style="font-size:22px; font-weight:700; color:#79D3AC; font-family:var(--font-mono); margin-top:4px;">
                  ${this.formatCop(guaranteedRev)}
                </div>
              </div>
            </div>` : `<p style="color:var(--humo); margin:20px 0 28px;">Todavía no hay noches activas o programadas para este local.</p>`}
            <div style="display:flex; gap:12px; margin-top:20px; flex-wrap:wrap;">
              <button id="btn-summary-start-live" class="btn ambar" style="font-size:13px; font-weight:700; padding:12px 22px;">
                ${event ? '⚡ Arrancar Sala en Vivo' : '+ Proponer Nueva Noche'}
              </button>
              ${event ? `<button id="btn-summary-view-bookings" class="btn" style="background:transparent; border-color:var(--linea); color:var(--papel); font-size:13px; padding:12px 18px;">🎟️ Ver Lista de Reservas</button>
              <button id="btn-summary-menu-carta" class="btn" style="background:transparent; border-color:var(--linea); color:var(--humo); font-size:13px; padding:12px 18px;">🍸 Carta de la Noche</button>` : ''}
            </div>
          </div>

          <div style="display:flex; flex-direction:column; gap:20px;">
            <div style="background:#160F1D; border:1px solid var(--linea); border-radius:16px; padding:22px 24px;">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                <span style="font-family:var(--font-mono); font-size:10px; color:var(--humo); text-transform:uppercase;">Último Cierre Conciliado</span>
                <span style="font-family:var(--font-mono); font-size:9.5px; color:${latestClosing?.status === 'approved' || latestClosing?.status === 'settled' ? '#79D3AC' : 'var(--luz)'}; font-weight:700;">${latestClosing ? latestClosing.status.toUpperCase() : 'SIN CIERRES'}</span>
              </div>
              <div style="font-size:18px; font-weight:700; color:var(--papel); font-family:var(--font-mono);">${latestClosing ? this.formatCop(latestClosing.barTotalCop) : 'Sin cierres registrados'}</div>
              <div style="font-size:11px; color:var(--humo); margin-top:4px;">${latestClosing ? `${escapeHtml(latestClosingEvent?.dayDate || latestClosingEvent?.name || latestClosing.eventId)} · ${closingDate(latestClosing)}` : 'Los cierres aprobados aparecerán aquí.'}</div>
              ${latestClosing ? `<button id="btn-summary-goto-settlements" class="btn" style="width:100%; margin-top:12px; background:rgba(243,237,226,0.04); border:1px solid var(--linea); font-size:11.5px; padding:8px;">Ver Recibo Detallado →</button>` : ''}
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById('btn-summary-start-live')?.addEventListener('click', () => {
      if (event) this.switchSection('live');
      else {
        this.switchSection('nights');
        void this.promptNewDraftNight();
      }
    });
    document.getElementById('btn-summary-view-bookings')?.addEventListener('click', () => {
      this.switchSection('bookings');
    });
    document.getElementById('btn-summary-goto-settlements')?.addEventListener('click', () => {
      this.switchSection('settlements');
    });
    document.getElementById('btn-summary-menu-carta')?.addEventListener('click', () => {
      this.promptMenuCarta();
    });
  }

  private async renderNightsSection(stage: HTMLElement) {
    const venue = this.activeVenue;
    const nightsList = this.venueEvents.filter(e => !e.id.endsWith('-mar-25'));

    const nights = nightsList.map(e => ({
      id: e.id,
      title: e.name || 'Noche sin nombre',
      date: e.dayDate || 'Fecha por confirmar',
      status: e.status || 'waiting',
      participants: e.participants?.length || 0,
      capacity: this.getEventCapacity(e, venue),
      tables: e.tables ?? e.tablesCount ?? venue?.tablesCount ?? 0,
      hostName: this.currentUser?.name || this.currentUser?.email || 'No asignado',
      menuReady: (e.menu?.cocktails?.length ?? 0) > 0
    }));

    const isSuperadmin = this.currentUser?.role === 'superadmin' || this.currentUser?.uid === 'hVX2RL2xJhRFurJJsAgdyVIaDT53';
    const canDeleteEvents = isSuperadmin || this.currentUser?.role === 'admin' || this.currentUser?.role === 'host';
    const activeCount = nights.filter(n => matchesHostNightFilter(n.status, 'all')).length;
    const cancelledCount = nights.filter(n => matchesHostNightFilter(n.status, 'cancelled')).length;
    const pendingApprovalCount = nights.filter(n => matchesHostNightFilter(n.status, 'pending_approval')).length;
    const filteredNights = nights.filter(n =>
      matchesHostNightFilter(n.status, this.nightsFilterStatus as HostNightFilter)
    );

    stage.innerHTML = `
      <div style="max-width:1400px; margin:0 auto; display:flex; flex-direction:column; gap:22px;">
        
        <!-- Barra de Filtros de Noches -->
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:14px; background:#160F1D; border:1px solid var(--linea); border-radius:14px; padding:14px 20px;">
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn ${this.nightsFilterStatus === 'all' ? 'ambar' : ''}" data-night-filter="all" style="font-size:11.5px; padding:6px 14px; border-radius:8px;">Todas las Fechas (${activeCount})</button>
            <button class="btn ${this.nightsFilterStatus === 'waiting' ? 'ambar' : ''}" data-night-filter="waiting" style="font-size:11.5px; padding:6px 14px; border-radius:8px;">Próxima en Sala</button>
            <button class="btn ${this.nightsFilterStatus === 'upcoming' ? 'ambar' : ''}" data-night-filter="upcoming" style="font-size:11.5px; padding:6px 14px; border-radius:8px;">Futuras</button>
            <button class="btn ${this.nightsFilterStatus === 'completed' ? 'ambar' : ''}" data-night-filter="completed" style="font-size:11.5px; padding:6px 14px; border-radius:8px;">Cerradas</button>
            <button class="btn ${this.nightsFilterStatus === 'cancelled' ? 'ambar' : ''}" data-night-filter="cancelled" style="font-size:11.5px; padding:6px 14px; border-radius:8px;">Canceladas (${cancelledCount})</button>
            <button class="btn ${this.nightsFilterStatus === 'pending_approval' ? 'ambar' : ''}" data-night-filter="pending_approval" style="font-size:11.5px; padding:6px 14px; border-radius:8px;">Por Aprobar (${pendingApprovalCount})</button>
          </div>

          <div style="font-size:12px; color:var(--humo); font-family:var(--font-mono);">
            Sede: <b style="color:var(--papel);">${escapeHtml(venue?.name || '—')}</b> (${escapeHtml(venue?.zone || '—')})
          </div>
        </div>

        ${filteredNights.length > 0 ? `
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; background:rgba(243,237,226,0.03); border:1px solid var(--linea); border-radius:12px; padding:10px 18px;">
            <label style="display:flex; align-items:center; gap:10px; font-size:12.5px; color:var(--papel); cursor:pointer;">
              <input type="checkbox" id="night-select-all" style="accent-color:#f0a830; width:15px; height:15px; cursor:pointer;">
              <span>Seleccionar todas (${filteredNights.length})</span>
              <span id="night-selected-count" style="font-family:var(--font-mono); font-size:11px; color:var(--humo);">0 seleccionadas</span>
            </label>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" id="btn-bulk-cancel-nights" disabled style="background:rgba(240,168,48,0.12); border:1px solid rgba(240,168,48,0.35); color:var(--luz); font-size:12px; padding:7px 14px; border-radius:8px; cursor:pointer; opacity:0.45;">
                ✕ Cancelar seleccionadas
              </button>
              ${canDeleteEvents ? `
                <button type="button" id="btn-bulk-delete-nights" disabled style="background:rgba(239,68,68,0.14); border:1px solid rgba(239,68,68,0.45); color:#f87171; font-size:12px; font-weight:700; padding:7px 14px; border-radius:8px; cursor:pointer; opacity:0.45;">
                  🗑️ Eliminar seleccionadas
                </button>
              ` : ''}
            </div>
          </div>
        ` : ''}

        <!-- Lista de Tarjetas de Noches -->
        <div style="display:flex; flex-direction:column; gap:16px;">
          ${filteredNights.length === 0 ? `
            <div style="background:#160F1D; border:1px dashed var(--linea); border-radius:16px; padding:36px; text-align:center;">
              <b style="color:var(--papel); font-size:15px; display:block; margin-bottom:4px;">Sin noches en esta vista</b>
              <span style="color:var(--humo); font-size:12.5px;">No hay eventos registrados para el filtro seleccionado.</span>
            </div>
          ` : filteredNights.map(n => `
            <div style="background:#160F1D; border:1px solid ${n.status === 'waiting' ? 'var(--luz)' : 'var(--linea)'}; border-radius:16px; padding:22px 24px;">
              <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:12px;">
                <div style="display:flex; align-items:flex-start; gap:12px;">
                  <input type="checkbox" class="night-select-cb" data-event-id="${escapeHtml(n.id)}" data-event-status="${escapeHtml(n.status)}" style="accent-color:#f0a830; width:16px; height:16px; margin-top:4px; cursor:pointer;">
                  <div>
                    <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
                      <span style="font-family:var(--font-mono); font-size:10px; color:var(--luz); letter-spacing:0.1em; text-transform:uppercase;">ID: ${escapeHtml(n.id)}</span>
                      <span style="background:${n.status === 'waiting' ? 'rgba(240,168,48,0.15)' : n.status === 'completed' || n.status === 'finished' ? 'rgba(121,211,172,0.15)' : n.status === 'cancelled' ? 'rgba(239,68,68,0.15)' : n.status === 'pending_approval' ? 'rgba(240,168,48,0.18)' : n.status === 'rejected' ? 'rgba(239,68,68,0.15)' : 'rgba(243,237,226,0.06)'}; color:${n.status === 'waiting' ? 'var(--luz)' : n.status === 'completed' || n.status === 'finished' ? '#79D3AC' : n.status === 'cancelled' ? '#f87171' : n.status === 'pending_approval' ? 'var(--luz)' : n.status === 'rejected' ? '#f87171' : 'var(--humo)'}; font-family:var(--font-mono); font-size:9.5px; padding:2px 8px; border-radius:999px; font-weight:700;">
                        ${n.status === 'waiting' ? '⚡ EN PREPARACIÓN' : n.status === 'completed' || n.status === 'finished' ? '✓ CERRADA' : n.status === 'cancelled' ? '✕ CANCELADA' : n.status === 'pending_approval' ? '⏳ POR APROBAR' : n.status === 'rejected' ? '✕ RECHAZADA' : (n.status === 'in_progress' || n.status === 'active') ? '🔴 EN VIVO' : '⏳ PROGRAMADA'}
                      </span>
                    </div>
                    <h3 style="font-family:'Bodoni Moda',serif; font-size:22px; color:var(--papel); margin:0;">${escapeHtml(n.title)}</h3>
                    <div style="font-size:13px; color:var(--humo); font-family:var(--font-mono); margin-top:2px;">${escapeHtml(n.date)}</div>
                  </div>
                </div>

                <div style="display:flex; gap:8px; flex-wrap:wrap;">
                  ${n.status === 'waiting' ? `
                    <button class="btn ambar btn-goto-live-night" data-event-id="${n.id}" style="font-size:12px; font-weight:700; padding:8px 16px;">
                      Arrancar Sala en Vivo
                    </button>
                  ` : ''}
                  <button class="btn btn-goto-bookings-night" data-event-id="${n.id}" style="background:rgba(243,237,226,0.05); border:1px solid var(--linea); font-size:12px; padding:8px 14px;">
                    Ver Reservas
                  </button>
                  <button class="btn btn-duplicate-night" data-event-id="${n.id}" style="background:transparent; border:1px solid var(--linea); color:var(--humo); font-size:12px; padding:8px 12px;" title="Duplicar configuración como borrador">
                    📋 Duplicar
                  </button>
                  ${n.status !== 'cancelled' && n.status !== 'completed' && n.status !== 'finished' ? `
                    <button type="button" class="btn btn-cancel-night" data-event-id="${escapeHtml(n.id)}" style="background:rgba(240,168,48,0.12); border:1px solid rgba(240,168,48,0.35); color:var(--luz); font-size:12px; padding:8px 12px; border-radius:8px; cursor:pointer;" title="Cancelar noche">
                      ✕ Cancelar
                    </button>
                  ` : ''}
                  ${canDeleteEvents ? `
                    <button type="button" class="btn btn-delete-night" data-event-id="${escapeHtml(n.id)}" style="background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.35); color:#f87171; font-size:12px; padding:8px 12px; border-radius:8px; cursor:pointer;" title="Eliminar noche permanentemente">
                      🗑️ Eliminar
                    </button>
                  ` : ''}
                </div>
              </div>

              <!-- Ficha Detallada de la Noche -->
              <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:12px; margin-top:18px; padding-top:16px; border-top:1px solid rgba(243,237,226,0.06);">
                <div>
                  <span style="font-size:10.5px; color:var(--humo); font-family:var(--font-mono);">AFORO / CUPOS</span>
                  <div style="font-size:14px; font-weight:700; color:var(--papel); font-family:var(--font-mono); margin-top:2px;">
                    ${n.participants} / ${n.capacity} Asistentes
                  </div>
                </div>

                <div>
                  <span style="font-size:10.5px; color:var(--humo); font-family:var(--font-mono);">MESAS REQUERIDAS</span>
                  <div style="font-size:14px; font-weight:700; color:var(--papel); font-family:var(--font-mono); margin-top:2px;">
                    ${n.tables} mesas (2 plazas)
                  </div>
                </div>

                <div>
                  <span style="font-size:10.5px; color:var(--humo); font-family:var(--font-mono);">ANFITRIÓN RESPONSABLE</span>
                  <div style="font-size:14px; font-weight:700; color:var(--papel); font-family:var(--font-mono); margin-top:2px;">
                    ${escapeHtml(n.hostName)}
                  </div>
                </div>

                <div>
                  <span style="font-size:10.5px; color:var(--humo); font-family:var(--font-mono);">CARTA COCTELES</span>
                  <div style="font-size:14px; font-weight:700; color:${n.menuReady ? '#79D3AC' : 'var(--luz)'}; font-family:var(--font-mono); margin-top:2px;">
                    ${n.menuReady ? '✓ Definida y Aprobada' : '⚠️ Pendiente de Seleccionar'}
                  </div>
                </div>
              </div>

            </div>
          `).join('')}
        </div>

      </div>
    `;

    // Listeners de Noches
    stage.querySelectorAll('[data-night-filter]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        this.nightsFilterStatus = (e.currentTarget as HTMLElement).getAttribute('data-night-filter') || 'all';
        this.renderNightsSection(stage);
      });
    });

    stage.querySelectorAll('.btn-goto-live-night').forEach(btn => {
      btn.addEventListener('click', () => this.switchSection('live'));
    });

    stage.querySelectorAll('.btn-goto-bookings-night').forEach(btn => {
      btn.addEventListener('click', () => this.switchSection('bookings'));
    });

    stage.querySelectorAll('.btn-duplicate-night').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const evtId = (e.currentTarget as HTMLElement).getAttribute('data-event-id');
        const confirmed = await RondaDialog.confirm({
          title: 'Duplicar Noche como Borrador',
          message: `¿Deseas crear un nuevo borrador basado en la noche <b>${escapeHtml(evtId || '')}</b>?<br><br><small style="color:var(--humo);">Nota canónica: No se copiarán asistentes, pagos ni resultados pasados.</small>`,
          icon: '📋',
          html: true,
          confirmText: 'Crear Borrador',
          cancelText: 'Cancelar'
        });
        if (confirmed) {
          notifications.showLegacyToast('✓ Borrador de noche creado con éxito.');
        }
      });
    });

    stage.querySelectorAll('.btn-cancel-night').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const evtId = (e.currentTarget as HTMLElement).getAttribute('data-event-id');
        if (!evtId) return;

        const reason = await promptCancelEventReason(evtId, { isSuperadmin: this.currentUser?.role === 'superadmin' });
        if (!reason) return;

        try {
          const actorRole: 'admin' | 'superadmin' = isSuperadmin ? 'superadmin' : 'admin';
          const actorUid = this.currentUser?.uid || 'host-admin';
          const result = await DB.cancelEvent(evtId, { actorUid, actorRole, reason });
          if (this.currentEvent?.id === evtId) {
            this.currentEvent.status = 'cancelled';
          }
          notifications.showLegacyToast(`✓ Noche cancelada (${result.affectedBookingsCount} reserva(s) actualizada(s)).`);
          await this.renderNightsSection(stage);
        } catch (err: any) {
          await RondaDialog.alert({
            title: 'No se pudo cancelar la noche',
            message: err?.message || 'Error inesperado al cancelar el evento.',
            icon: '⚠️',
            type: 'danger'
          });
        }
      });
    });

    // Selección múltiple y eliminación conjunta
    const selectAllCb = document.getElementById('night-select-all') as HTMLInputElement | null;
    const itemCbs = Array.from(stage.querySelectorAll('.night-select-cb')) as HTMLInputElement[];
    const countEl = document.getElementById('night-selected-count');
    const bulkCancelBtn = document.getElementById('btn-bulk-cancel-nights') as HTMLButtonElement | null;
    const bulkDeleteBtn = document.getElementById('btn-bulk-delete-nights') as HTMLButtonElement | null;

    const getSelectedIds = () => itemCbs.filter(c => c.checked).map(c => c.getAttribute('data-event-id') || '').filter(Boolean);
    const syncSelectionUi = () => {
      const selected = getSelectedIds();
      const count = selected.length;
      if (countEl) countEl.textContent = `${count} seleccionada(s)`;
      if (selectAllCb) selectAllCb.checked = itemCbs.length > 0 && count === itemCbs.length;
      if (bulkCancelBtn) {
        bulkCancelBtn.disabled = count === 0;
        bulkCancelBtn.style.opacity = count === 0 ? '0.45' : '1';
      }
      if (bulkDeleteBtn) {
        bulkDeleteBtn.disabled = count === 0;
        bulkDeleteBtn.style.opacity = count === 0 ? '0.45' : '1';
        bulkDeleteBtn.textContent = count > 0 ? `🗑️ Eliminar seleccionadas (${count})` : '🗑️ Eliminar seleccionadas';
      }
    };

    selectAllCb?.addEventListener('change', () => {
      itemCbs.forEach(cb => { cb.checked = !!selectAllCb.checked; });
      syncSelectionUi();
    });
    itemCbs.forEach(cb => cb.addEventListener('change', syncSelectionUi));

    const runDeleteIds = async (ids: string[]) => {
      if (ids.length === 0) return;
      const confirmed = await RondaDialog.confirm({
        title: ids.length === 1 ? 'Eliminar Noche Permanentemente' : `Eliminar ${ids.length} Noches Permanentemente`,
        message: `¿Seguro que deseas eliminar <b>${ids.length}</b> evento(s) de Firestore? Esta acción no se puede deshacer y marcará como canceladas las reservas vinculadas.`,
        icon: '🗑️',
        html: true,
        type: 'danger',
        confirmText: `🗑️ Eliminar (${ids.length})`,
        cancelText: 'Volver'
      });
      if (!confirmed) return;

      try {
        const actorRole: 'admin' | 'superadmin' = isSuperadmin ? 'superadmin' : 'admin';
        const actorUid = this.currentUser?.uid || 'host-admin';
        const res = await DB.deleteEvents(ids, { actorUid, actorRole });
        if (this.currentEvent && ids.includes(this.currentEvent.id)) {
          this.currentEvent = null;
        }
        notifications.showLegacyToast(`✓ ${res.deletedCount} noche(s) eliminada(s) (${res.affectedBookingsCount} reserva(s) actualizada(s)).`);
        await this.renderNightsSection(stage);
      } catch (err: any) {
        await RondaDialog.alert({
          title: 'No se pudo eliminar',
          message: err?.message || 'Error inesperado al eliminar las noches.',
          icon: '⚠️',
          type: 'danger'
        });
      }
    };

    stage.querySelectorAll('.btn-delete-night').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const evtId = (e.currentTarget as HTMLElement).getAttribute('data-event-id');
        if (evtId) void runDeleteIds([evtId]);
      });
    });

    bulkDeleteBtn?.addEventListener('click', () => {
      void runDeleteIds(getSelectedIds());
    });

    bulkCancelBtn?.addEventListener('click', async () => {
      const cancellableIds = itemCbs
        .filter(c => c.checked && !['cancelled', 'completed', 'finished'].includes(c.getAttribute('data-event-status') || ''))
        .map(c => c.getAttribute('data-event-id') || '')
        .filter(Boolean);
      if (cancellableIds.length === 0) {
        await RondaDialog.alert({ title: 'Sin noches cancelables', message: 'Las noches seleccionadas ya están canceladas o cerradas.', icon: 'ℹ️' });
        return;
      }
      const reason = await promptCancelEventReason(`${cancellableIds.length} noches`, { isSuperadmin: this.currentUser?.role === 'superadmin' });
      if (!reason) return;

      const actorRole: 'admin' | 'superadmin' = this.currentUser?.role === 'superadmin' ? 'superadmin' : 'admin';
      const actorUid = this.currentUser?.uid || 'host-admin';
      let okCount = 0;
      for (const id of cancellableIds) {
        try {
          await DB.cancelEvent(id, { actorUid, actorRole, reason });
          if (this.currentEvent?.id === id) this.currentEvent.status = 'cancelled';
          okCount++;
        } catch (err) {
          console.warn('Error cancelando noche en lote:', id, err);
        }
      }
      notifications.showLegacyToast(`✓ ${okCount} de ${cancellableIds.length} noche(s) cancelada(s).`);
      await this.renderNightsSection(stage);
    });
  }

  /* =====================================================================
   * PASO 6: MÓDULO RESERVAS & RECEPCIÓN CON QR IDEMPOTENTE
   * ===================================================================== */

  private async renderBookingsSection(stage: HTMLElement) {
    const event = this.currentEvent;
    const attendees = this.activeBookings.map(({ user, reservation }) => ({
      uid: user.uid,
      rawUser: user,
      name: user.name || 'Nombre no disponible',
      age: user.age ?? '—',
      email: user.email || '—',
      code: reservation.bookingCode || `RND-${user.uid.slice(-4).toUpperCase()}`,
      cocktail: reservation.cocktailName || user.favoriteCocktail || '—',
      table: reservation.tableNumber || '—',
      trustTier: user.trustTier || (user.isVerified ? 2 : 1),
      paymentStatus: user.paymentPending || !user.hasTicket ? 'pending_por_validar' : 'paid',
      paymentMethod: user.paymentMethod || '—',
      checkedIn: !!(user.checkedIn || event?.participants?.includes(user.uid))
    }));

    const buildRowsHtml = () => {
      const filtered = attendees.filter(a => {
        const matchQ = matchesSearchQuery([a.name, a.email, a.code, a.uid, a.cocktail], this.bookingSearchQuery);
        const matchPay = matchesBookingPaymentFilter(a.rawUser, this.bookingFilterPayment as BookingPaymentFilter);
        const matchCheck =
          this.bookingFilterCheckin === 'all' ||
          (this.bookingFilterCheckin === 'checked' ? a.checkedIn : !a.checkedIn);
        return matchQ && matchPay && matchCheck;
      });

      const countEl = document.getElementById('host-bookings-filter-count');
      if (countEl) {
        const isFiltering =
          Boolean(this.bookingSearchQuery.trim()) ||
          this.bookingFilterPayment !== 'all' ||
          this.bookingFilterCheckin !== 'all';
        countEl.textContent = isFiltering
          ? `Mostrando ${filtered.length} de ${attendees.length} asistentes`
          : `${attendees.length} asistente(s) registrado(s)`;
      }

      if (filtered.length === 0) {
        return `
          <tr>
            <td colspan="7" style="padding:32px; text-align:center; color:var(--humo);">
              No se encontraron asistentes con los filtros seleccionados.
              ${attendees.length > 0 ? `
                <div style="margin-top:10px;">
                  <button type="button" id="btn-host-clear-booking-filters" class="btn" style="font-size:11px; padding:6px 14px; border-color:var(--luz); color:var(--luz);">
                    Limpiar filtros
                  </button>
                </div>
              ` : ''}
            </td>
          </tr>
        `;
      }

      return filtered.map(a => `
        <tr style="border-bottom:1px solid rgba(243,237,226,0.04); transition:background 0.15s ease;" onmouseover="this.style.background='rgba(243,237,226,0.02)'" onmouseout="this.style.background='transparent'">
          <td style="padding:14px 18px;">
            <div style="font-weight:700; color:var(--papel); font-size:13px;">${escapeHtml(a.name)}</div>
            <div style="font-size:10.5px; color:var(--humo); font-family:var(--font-mono);">${escapeHtml(String(a.age))} años · ${escapeHtml(a.email)}</div>
          </td>
          <td style="padding:14px 14px; font-family:var(--font-mono); color:var(--luz); font-weight:700;">
            ${escapeHtml(a.code)}
          </td>
          <td style="padding:14px 14px;">
            ${a.trustTier >= 2 ? `
              <span style="background:rgba(121,211,172,0.12); color:#79D3AC; border:1px solid rgba(121,211,172,0.3); padding:3px 8px; border-radius:6px; font-family:var(--font-mono); font-size:9.5px; font-weight:700;">
                🛡️ TIER 2 VERIFICADO
              </span>
            ` : `
              <span style="background:rgba(240,168,48,0.12); color:var(--luz); border:1px solid rgba(240,168,48,0.3); padding:3px 8px; border-radius:6px; font-family:var(--font-mono); font-size:9.5px;">
                ⚠️ TIER 1 BÁSICO
              </span>
            `}
          </td>
          <td style="padding:14px 14px; font-style:italic; color:var(--papel);">
            ${escapeHtml(a.cocktail)}
          </td>
          <td style="padding:14px 14px; font-family:var(--font-mono); font-weight:700; color:var(--papel);">
            Mesa ${escapeHtml(String(a.table))}
          </td>
          <td style="padding:14px 14px;">
            ${a.paymentStatus === 'paid' ? `
              <span style="color:#79D3AC; font-family:var(--font-mono); font-size:11px; font-weight:700;">● PAGADO</span>
            ` : `
              <span style="color:var(--luz); font-family:var(--font-mono); font-size:11px; font-weight:700;">⚠️ PENDIENTE / PUERTA</span>
            `}
            <div style="font-size:9.5px; color:var(--humo);">${escapeHtml(a.paymentMethod)}</div>
          </td>
          <td style="padding:14px 18px; text-align:right;">
            ${a.checkedIn ? `
              <span style="background:rgba(121,211,172,0.15); color:#79D3AC; font-family:var(--font-mono); font-size:11px; font-weight:700; padding:6px 12px; border-radius:8px;">
                ✓ EN SALA
              </span>
            ` : `
              <button class="btn ambar btn-manual-checkin-row" data-uid="${escapeHtml(a.uid)}" data-name="${escapeHtml(a.name)}" data-payment="${escapeHtml(a.paymentStatus)}" style="font-size:11px; font-weight:700; padding:6px 12px;">
                Registrar Entrada
              </button>
            `}
          </td>
        </tr>
      `).join('');
    };

    stage.innerHTML = `
      <div style="max-width:1400px; margin:0 auto; display:flex; flex-direction:column; gap:20px;">
        
        <!-- Tarjeta de Controles de Recepción & Escaneo QR -->
        <div style="background:#160F1D; border:1px solid var(--linea); border-radius:16px; padding:20px 24px; display:flex; flex-direction:column; gap:16px;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
            <div>
              <span style="font-family:var(--font-mono); font-size:10px; color:var(--luz); letter-spacing:0.12em; text-transform:uppercase; font-weight:700;">
                CONTROL DE ACCESO EN PUERTA · ESCÁNER IDEMPOTENTE
              </span>
              <h2 style="font-family:'Bodoni Moda',serif; font-size:24px; color:var(--papel); margin:2px 0 0;">
                Recepción & Check-in
              </h2>
            </div>

            <div style="display:flex; gap:10px;">
              <button id="btn-bookings-start-scan" class="btn ambar" style="font-size:12.5px; font-weight:700; padding:10px 18px;">
                📷 Activar Escáner QR de Cámara
              </button>
            </div>
          </div>

          <!-- Región del escáner embebido -->
          <div id="host-qr-scanner-region" style="display:none; background:#0D0812; border:1px dashed var(--luz); border-radius:12px; padding:16px; max-width:360px; margin:0 auto; text-align:center;">
            <div id="host-qr-camera-target" style="width:100%; border-radius:8px; overflow:hidden;"></div>
            <button id="btn-host-stop-scan" class="btn" style="margin-top:12px; background:rgba(142,36,58,0.3); border:1px solid var(--vino); font-size:11px; padding:6px 14px;">
              ✕ Cerrar Cámara
            </button>
          </div>

          <!-- Entrada manual de UID o Código de Reserva -->
          <div style="display:flex; gap:10px; align-items:center; background:rgba(243,237,226,0.03); border:1px solid rgba(243,237,226,0.08); padding:12px 16px; border-radius:10px; flex-wrap:wrap;">
            <span style="font-size:12px; color:var(--humo); font-family:var(--font-mono);">Ingreso Manual:</span>
            <input id="host-manual-qr-input" type="text" placeholder="Ej: CHECKIN:usr-camila-01 o RND-7482" class="ronda-input" style="flex:1; min-width:200px; margin-bottom:0; font-size:12px; padding:8px 12px;">
            <button id="btn-host-submit-manual-checkin" class="btn" style="background:var(--barra-alta); border:1px solid var(--linea); font-size:12px; font-weight:600; padding:8px 16px;">
              Registrar Asistencia
            </button>
          </div>
        </div>

        <!-- Filtros y Búsqueda de Asistentes -->
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; background:#160F1D; border:1px solid var(--linea); border-radius:14px; padding:14px 20px;">
          <div style="display:flex; gap:10px; flex:1; max-width:360px; align-items:center;">
            <input id="input-booking-search" type="text" value="${escapeHtml(this.bookingSearchQuery)}" placeholder="🔍 Buscar por nombre, correo o código..." class="ronda-input" style="margin-bottom:0; font-size:12px; padding:8px 12px; width:100%;">
          </div>

          <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            <span id="host-bookings-filter-count" style="font-size:11px; color:var(--humo); font-family:var(--font-mono); margin-right:4px;"></span>
            <select id="select-filter-payment" class="ronda-input" style="margin-bottom:0; font-size:11.5px; padding:6px 10px; width:auto;">
              <option value="all" ${this.bookingFilterPayment === 'all' ? 'selected' : ''}>Todos los Pagos</option>
              <option value="paid" ${this.bookingFilterPayment === 'paid' ? 'selected' : ''}>Pagados</option>
              <option value="pending_door" ${this.bookingFilterPayment === 'pending_door' || this.bookingFilterPayment === 'pending_por_validar' ? 'selected' : ''}>Pendientes / En Puerta</option>
            </select>

            <select id="select-filter-checkin" class="ronda-input" style="margin-bottom:0; font-size:11.5px; padding:6px 10px; width:auto;">
              <option value="all" ${this.bookingFilterCheckin === 'all' ? 'selected' : ''}>Toda la Asistencia</option>
              <option value="checked" ${this.bookingFilterCheckin === 'checked' ? 'selected' : ''}>En Sala (Checked-in)</option>
              <option value="pending" ${this.bookingFilterCheckin === 'pending' ? 'selected' : ''}>Pendientes de Llegada</option>
            </select>
          </div>
        </div>

        <!-- Tabla de Asistentes -->
        <div style="background:#160F1D; border:1px solid var(--linea); border-radius:16px; overflow:hidden;">
          <table style="width:100%; border-collapse:collapse; text-align:left; font-size:12.5px;">
            <thead>
              <tr style="border-bottom:1px solid rgba(243,237,226,0.08); background:rgba(243,237,226,0.02); color:var(--humo); font-family:var(--font-mono); font-size:10px; text-transform:uppercase; letter-spacing:0.06em;">
                <th style="padding:14px 18px;">Asistente</th>
                <th style="padding:14px 14px;">Código</th>
                <th style="padding:14px 14px;">Verificación</th>
                <th style="padding:14px 14px;">Coctel Asignado</th>
                <th style="padding:14px 14px;">Mesa</th>
                <th style="padding:14px 14px;">Estado de Pago</th>
                <th style="padding:14px 18px; text-align:right;">Check-in</th>
              </tr>
            </thead>
            <tbody id="host-bookings-tbody"></tbody>
          </table>
        </div>

      </div>
    `;

    const tbody = document.getElementById('host-bookings-tbody');
    const refreshTbody = () => {
      if (!tbody) return;
      tbody.innerHTML = buildRowsHtml();
    };
    refreshTbody();

    // Listeners de búsqueda y filtros (actualizan solo tbody sin perder foco ni cerrar cámara QR)
    const searchInput = document.getElementById('input-booking-search') as HTMLInputElement | null;
    searchInput?.addEventListener('input', () => {
      this.bookingSearchQuery = searchInput.value;
      refreshTbody();
    });

    const paymentSelect = document.getElementById('select-filter-payment') as HTMLSelectElement | null;
    paymentSelect?.addEventListener('change', () => {
      this.bookingFilterPayment = paymentSelect.value;
      refreshTbody();
    });

    const checkinSelect = document.getElementById('select-filter-checkin') as HTMLSelectElement | null;
    checkinSelect?.addEventListener('change', () => {
      this.bookingFilterCheckin = checkinSelect.value;
      refreshTbody();
    });

    // Control de escáner QR
    document.getElementById('btn-bookings-start-scan')?.addEventListener('click', () => {
      this.startQrScan();
    });
    document.getElementById('btn-host-stop-scan')?.addEventListener('click', () => {
      this.stopQrScan();
    });

    // Ingreso manual por input
    document.getElementById('btn-host-submit-manual-checkin')?.addEventListener('click', () => {
      const val = (document.getElementById('host-manual-qr-input') as HTMLInputElement)?.value.trim();
      if (!val) {
        notifications.showLegacyToast('⚠️ Ingresa un UID o código de reserva');
        return;
      }
      this.handleQrDecode(val);
    });

    // Delegación única sobre tbody para check-in y botón limpiar filtros
    tbody?.addEventListener('click', async (e) => {
      const target = e.target as HTMLElement;
      const clearBtn = target.closest('#btn-host-clear-booking-filters');
      if (clearBtn) {
        this.bookingSearchQuery = '';
        this.bookingFilterPayment = 'all';
        this.bookingFilterCheckin = 'all';
        if (searchInput) searchInput.value = '';
        if (paymentSelect) paymentSelect.value = 'all';
        if (checkinSelect) checkinSelect.value = 'all';
        refreshTbody();
        return;
      }
      const btn = target.closest('.btn-manual-checkin-row') as HTMLElement | null;
      if (!btn) return;
      const uid = btn.getAttribute('data-uid') || '';
      const name = btn.getAttribute('data-name') || '';
      const payStatus = btn.getAttribute('data-payment') || '';
      await this.processCheckinFlow(uid, name, payStatus);
    });
  }

  /* =====================================================================
   * CHECK-IN ATÓMICO E IDEMPOTENTE
   * ===================================================================== */

  private async startQrScan() {
    if (this.qrScanning) {
      await this.stopQrScan();
      return;
    }
    const region = document.getElementById('host-qr-scanner-region');
    if (!region) return;

    try {
      const { Html5Qrcode } = await import('html5-qrcode');
      this.qrScanning = true;
      region.style.display = 'block';
      this.qrScanner = new Html5Qrcode('host-qr-camera-target');

      await this.qrScanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: 240 },
        (decoded: string) => this.handleQrDecode(decoded),
        () => {}
      );
      notifications.showLegacyToast('📷 Escáner activo. Apunta al código QR del asistente.');
    } catch (err) {
      this.qrScanning = false;
      region.style.display = 'none';
      console.warn('[HostAdmin] No se pudo activar la cámara:', err);
      notifications.showLegacyToast('⚠️ Cámara no disponible. Usa el registro manual.');
    }
  }

  private async stopQrScan() {
    try {
      if (this.qrScanner) {
        await this.qrScanner.stop();
      }
    } catch (err) {}
    this.qrScanner = null;
    this.qrScanning = false;
    const region = document.getElementById('host-qr-scanner-region');
    if (region) region.style.display = 'none';
  }

  private async handleQrDecode(rawText: string) {
    const trimmed = rawText.trim();
    const parsedPassport = parsePassportQrPayload(trimmed);
    if (parsedPassport?.kind === 'passport' && parsedPassport.uid) {
      await this.stopQrScan();
      await this.handlePassportQrScan(parsedPassport.uid, parsedPassport.code);
      return;
    }

    let uid = trimmed;
    if (uid.startsWith('CHECKIN:')) {
      uid = uid.replace('CHECKIN:', '');
    }
    await this.stopQrScan();
    await this.processCheckinFlow(uid, 'Asistente', 'paid');
  }

  private async handlePassportQrScan(uid: string, scannedCode: string) {
    const venue = this.activeVenue;
    const user = await DB.getUser(uid);
    if (!user) {
      await RondaDialog.alert({
        title: 'Pasaporte No Encontrado',
        message: `No se encontró un miembro RONDA asociado al código <b>${escapeHtml(scannedCode)}</b>.`,
        icon: '🚫',
        type: 'danger',
        html: true
      });
      return;
    }

    const evalRes = evaluatePassportStatus(user);
    const expectedCode = getPassportCode(user.uid);
    if (evalRes.status !== 'active') {
      await RondaDialog.alert({
        title: 'Pasaporte Inactivo',
        message: `<b>${escapeHtml(user.name || uid)}</b> (${escapeHtml(expectedCode)}) tiene estatus <b>${escapeHtml(evalRes.badgeText)}</b>.<br><br>${escapeHtml(evalRes.benefitDetail)}`,
        icon: '🔒',
        type: 'alert',
        html: true
      });
      return;
    }

    if (!venue || !this.currentUser) {
      await RondaDialog.alert({
        title: 'Pasaporte RONDA Válido',
        message: `✓ <b>${escapeHtml(user.name || uid)}</b> · Código <b>${escapeHtml(expectedCode)}</b><br>${escapeHtml(evalRes.benefitTitle)}`,
        icon: '🎫',
        html: true
      });
      return;
    }

    const benefitType: BenefitRedemption['benefitType'] = evalRes.hasSecondDate ? 'second_date_discount' : 'passport_discount';
    const nightKey = new Date().toISOString().slice(0, 10);
    const redemptionId = `${venue.id}_${user.uid}_${benefitType}_${nightKey}`;

    try {
      const existingSnap = await getDoc(doc(db, 'benefit_redemptions', redemptionId));
      if (existingSnap.exists() && (existingSnap.data() as BenefitRedemption).status === 'used') {
        await RondaDialog.alert({
          title: 'Descuento Ya Aplicado Hoy',
          message: `<b>${escapeHtml(user.name || uid)}</b> (${escapeHtml(expectedCode)}) ya utilizó su beneficio <b>${escapeHtml(evalRes.benefitTitle)}</b> hoy en ${escapeHtml(venue.name)}.`,
          icon: '🚫',
          html: true
        });
        return;
      }
    } catch (err) {
      console.warn('[PassportScan] Error consultando canje previo:', err);
    }

    const confirmRedeem = await RondaDialog.confirm({
      title: '🎫 Pasaporte RONDA Válido (-25%)',
      message: `<b>Miembro:</b> ${escapeHtml(user.name || 'Asistente')}<br><b>Código:</b> ${escapeHtml(expectedCode)}<br><b>Beneficio:</b> ${escapeHtml(evalRes.benefitTitle)}<br><br>¿Confirmas aplicar y registrar el descuento -25% en ${escapeHtml(venue.name)}?`,
      icon: '🎫',
      html: true,
      confirmText: '✓ Aplicar -25% y Registrar',
      cancelText: 'Solo Validar'
    });
    if (!confirmRedeem) return;

    const payload: BenefitRedemption = {
      id: redemptionId,
      venueId: venue.id,
      userId: user.uid,
      benefitType,
      redeemedAt: new Date().toISOString(),
      operatorUid: this.currentUser.uid,
      status: 'used',
      details: `${evalRes.benefitTitle} (${expectedCode})`
    };
    try {
      await setDoc(doc(db, 'benefit_redemptions', redemptionId), payload);
      notifications.showLegacyToast(`✓ -25% aplicado a ${user.name || expectedCode}`);
    } catch (err) {
      console.error('[PassportScan] Error registrando canje:', err);
      notifications.showLegacyToast('❌ No se pudo registrar el canje del pasaporte.');
    }
  }

  private async processCheckinFlow(uid: string, name: string, payStatus: string) {
    // 1. Validar cobro en puerta si tiene pago pendiente
    if (payStatus === 'pending_door') {
      const confirmedPay = await RondaDialog.confirm({
        title: '💵 Cobro Pendiente en Puerta',
        message: `El asistente <b>${escapeHtml(name)}</b> tiene pago pendiente.<br><br>¿Confirmas que recibiste el valor de la boleta ($45.000 COP) vía Nequi o Efectivo?`,
        icon: '💵',
        html: true,
        confirmText: '✓ Pago Recibido y Permitir Ingreso',
        cancelText: '✕ Denegar Ingreso'
      });
      if (!confirmedPay) {
        notifications.showLegacyToast(`❌ Ingreso cancelado para ${name}`);
        return;
      }
      await updateDoc(doc(db, 'users', uid), {
        hasTicket: true,
        paymentPending: false,
        paymentStatus: 'approved',
        checkedIn: true,
        'activeReservation.status': 'checked_in',
        'activeReservation.checkedInAt': new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
    } else {
      await updateDoc(doc(db, 'users', uid), {
        checkedIn: true,
        'activeReservation.status': 'checked_in',
        'activeReservation.checkedInAt': new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
    }

    // 2. Registro idempotente en el evento (mutación transacional con arrayUnion)
    if (this.currentEvent) {
      const eventRef = doc(db, 'events', this.currentEvent.id);
      await updateDoc(eventRef, {
        participants: arrayUnion(uid),
        updatedAt: serverTimestamp()
      });
      this.currentEvent.participants = Array.from(new Set([...(this.currentEvent.participants || []), uid]));
    }

    // 3. Notificación de éxito
    notifications.showLegacyToast(`✅ Ingreso registrado exitosamente: ${name}`);

    // 4. Refrescar la vista actual
    this.renderSectionContent(this.currentSection);
  }

  /* =====================================================================
   * PASO 7: OPERACIÓN EN VIVO (MOTOR MEM-RR V2 & ROTACIÓN DE MESAS)
   * ===================================================================== */

  private playBellSound() {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.bellAudioCtx) this.bellAudioCtx = new AudioCtx();
      const ctx = this.bellAudioCtx;
      if (ctx.state === 'suspended') ctx.resume();

      const now = ctx.currentTime;
      // Campana de bronce afinada con armónicos elegantes (880Hz, 1760Hz, 2640Hz)
      [880, 1760, 2640].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        const initialVol = idx === 0 ? 0.35 : 0.15 / (idx + 1);
        gain.gain.setValueAtTime(initialVol, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.8);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 3.0);
      });
      notifications.showLegacyToast('🔔 Campanazo de sala emitido.');
    } catch (e) {
      console.warn('[HostAdmin] Audio de campana no disponible:', e);
    }
  }

  /**
   * Desbloquea el AudioContext en iOS/Safari reproduciendo un silencio de 0.1s
   * amarrado al primer gesto de interacción del usuario (click en "Abrir Consola").
   * Sin esto, el navegador bloquea la inicialización de AudioContext hasta que
   * haya una interacción directa del usuario.
   */
  public async initAudioContext(): Promise<void> {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      if (this.bellAudioCtx) return;
      this.bellAudioCtx = new AudioCtx();
      const ctx = this.bellAudioCtx;
      if (ctx.state === 'suspended') await ctx.resume();
      // Silencio de 0.1s para desbloquear el contexto de audio
      const buf = ctx.createBuffer(1, ctx.sampleRate * 0.1, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    } catch (e) {
      console.warn('[HostAdmin] No se pudo inicializar AudioContext:', e);
    }
  }

  private toRRProfile(p: any): RRParticipant {
    const orientations = ['M', 'F', 'NB', 'A'] as const;
    return {
      uid: p.uid,
      name: p.name || p.uid,
      gender: p.gender === 'M' || p.gender === 'F' || p.gender === 'NB' ? p.gender : 'NB',
      orientation: orientations.includes(p.orientation) ? p.orientation : 'A',
      age: typeof p.age === 'number' ? p.age : 30,
      interests: Array.isArray(p.interests) ? p.interests : [],
      verified: !!p.isVerified,
      blocked: Array.isArray(p.blockedUids) ? p.blockedUids : []
    };
  }

  public async buildV2Plan(force = false): Promise<any> {
    if (!this.currentEvent) return null;

    // Sin asistentes reales no hay plan: nunca se inyectan participantes
    // ficticios, porque acabarían persistidos como matches en Firestore.
    if (!this.currentEvent.participants || this.currentEvent.participants.length < 2) {
      return null;
    }

    const uids = this.currentEvent.participants.slice().sort().join(',');
    if (!force && this.nightPlan && this.nightPlanFor === uids) return this.nightPlan;

    // Cargar perfiles de participantes
    for (const uid of this.currentEvent.participants) {
      if (!this.participantProfiles[uid]) {
        const u = await DB.getUser(uid);
        if (u) {
          this.participantProfiles[uid] = u;
        } else {
          this.participantProfiles[uid] = {
            uid,
            name: `Asistente ${uid.slice(-4)}`,
            gender: uid.includes('camila') || uid.includes('daniela') || uid.includes('sofia') || uid.includes('lucia') ? 'F' : 'M',
            orientation: 'A',
            age: 28 + (uid.length % 6)
          };
        }
      }
    }

    const profiles = this.currentEvent.participants
      .map(uid => this.participantProfiles[uid])
      .filter(p => !!p);

    if (profiles.length < 2) return null;

    await RRHistory.loadFor(profiles);

    const n = Math.floor(profiles.length / 2);
    const sideA = profiles.slice(0, n).map(p => this.toRRProfile(p));
    const sideB = profiles.slice(n).map(p => this.toRRProfile(p));

    const startRound = this.currentEvent.currentRound || 0;
    const remaining = Math.max(1, 9 - startRound);
    const alreadyMet = new Set(this.playedPairs);

    this.nightPlan = buildNightPlan({
      sideA,
      sideB,
      rounds: remaining,
      history: RRHistory,
      alreadyMet,
      config: { delta: 0 }
    });
    this.nightPlanFor = uids;
    this.nightPlanStartRound = startRound;
    this.currentMetrics = this.nightPlan.metrics;
    return this.nightPlan;
  }

  public async generateNextRoundV2(): Promise<boolean> {
    if (!this.currentEvent) return false;

    const plan = await this.buildV2Plan();
    if (!plan || plan.rounds.length === 0) {
      await RondaDialog.alert({
        title: 'Sala sin asistentes suficientes',
        message: 'Para arrancar una ronda hacen falta al menos <b>2 asistentes reales</b> con check-in registrado en esta noche.<br><br>Registra las entradas desde <b>Reservas &amp; Recepción</b> y vuelve a intentarlo.',
        icon: '👥',
        html: true,
        type: 'danger'
      });
      return false;
    }

    this.currentEvent.currentRound = (this.currentEvent.currentRound || 0) + 1;
    this.currentEvent.status = 'in_progress';
    const r = this.currentEvent.currentRound;
    const idx = r - 1 - this.nightPlanStartRound;
    const roundResult = plan.rounds[idx];

    if (!roundResult) {
      await RondaDialog.alert({
        title: 'Noche Concluida',
        message: `El motor alcanzó las rondas máximas programadas (${r - 1} de 9). Puedes proceder al cierre.`,
        icon: '🔔'
      });
      return true;
    }

    const activeMatches: any[] = [];
    const recordedPairs: { a: RRParticipant; b: RRParticipant }[] = [];
    const resting: { uid: string; name: string; tags?: string[]; linkedinVerified?: boolean }[] = [];

    for (const t of roundResult.tables) {
      if (t.a && t.b) {
        const isRepeat = RRHistory.get(t.a.uid, t.b.uid) !== null;
        const profileA = this.participantProfiles[t.a.uid] || {};
        const profileB = this.participantProfiles[t.b.uid] || {};
        activeMatches.push({
          tableId: t.tableId.toString().padStart(2, '0'),
          p1: {
            uid: t.a.uid,
            name: t.a.name || t.a.uid,
            age: profileA.age,
            tags: profileA.preferredZones || [],
            linkedinVerified: Boolean(profileA.linkedinVerified)
          },
          p2: {
            uid: t.b.uid,
            name: t.b.name || t.b.uid,
            age: profileB.age,
            tags: profileB.preferredZones || [],
            linkedinVerified: Boolean(profileB.linkedinVerified)
          },
          isRepeat
        });
        recordedPairs.push({ a: t.a, b: t.b });
        this.playedPairs.push(pairKey(t.a.uid, t.b.uid));
      } else {
        const restingPerson = t.a || t.b;
        if (restingPerson) {
          const profile = this.participantProfiles[restingPerson.uid] || {};
          resting.push({ uid: restingPerson.uid, name: restingPerson.name || restingPerson.uid, tags: profile.preferredZones || [], linkedinVerified: Boolean(profile.linkedinVerified) });
        }
      }
    }

    this.currentEvent.activeMatches = activeMatches;
    (this.currentEvent as any).resting = resting;
    this.currentEvent.playedPairs = this.playedPairs;
    this.currentEvent.roundEndsAt = Date.now() + 360000; // 6 minutos desde ahora (epoch ms)

    // Mutación transacional: solo actualizar los campos que cambiaron, no el objeto completo
    const eventRef = doc(db, 'events', this.currentEvent.id);
    await updateDoc(eventRef, {
      activeMatches,
      resting,
      playedPairs: this.playedPairs,
      currentRound: this.currentEvent.currentRound,
      status: this.currentEvent.status,
      roundEndsAt: this.currentEvent.roundEndsAt,
      updatedAt: serverTimestamp()
    });
    await RRHistory.recordPairs(recordedPairs);

    // Reiniciar temporizador basado en hora del servidor (resiliente a suspensión del dispositivo)
    this.roundEndsAt = this.currentEvent.roundEndsAt;
    this.timerSeconds = 360;
    this.startRoundTimer();
    this.playBellSound();

    notifications.showLegacyToast(`🔔 ¡Ronda ${r} iniciada! Mesas asignadas y sincronizadas.`);
    return true;
  }

  private startRoundTimer() {
    this.stopRoundTimer();
    this.timerRunning = true;
    // Sincronizar timerSeconds desde roundEndsAt si existe
    if (this.roundEndsAt) {
      const remaining = Math.max(0, Math.floor((this.roundEndsAt - Date.now()) / 1000));
      this.timerSeconds = remaining;
    }
    this.updateTimerDisplay();
    this.timerInterval = setInterval(() => {
      if (this.roundEndsAt) {
        // Calcular tiempo restante basado en timestamp absoluto (resiliente a suspensión)
        const remaining = Math.max(0, Math.floor((this.roundEndsAt - Date.now()) / 1000));
        this.timerSeconds = remaining;
        if (remaining > 0) {
          this.updateTimerGranular();
        } else {
          this.stopRoundTimer();
          this.playBellSound();
          notifications.showLegacyToast('🔔 ¡Tiempo cumplido! Fin de la ronda (6 minutos).');
          this.renderSectionContent('live');
        }
      } else {
        // Fallback: contador local descendente
        if (this.timerSeconds > 0) {
          this.timerSeconds--;
          this.updateTimerGranular();
        } else {
          this.stopRoundTimer();
          this.playBellSound();
          notifications.showLegacyToast('🔔 ¡Tiempo cumplido! Fin de la ronda (6 minutos).');
          this.renderSectionContent('live');
        }
      }
    }, 1000);
  }

  private stopRoundTimer() {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
    this.timerRunning = false;
  }

  private updateTimerDisplay() {
    const el = document.getElementById('host-live-timer-digits');
    if (!el) return;
    const mins = Math.floor(this.timerSeconds / 60).toString().padStart(2, '0');
    const secs = (this.timerSeconds % 60).toString().padStart(2, '0');
    el.textContent = `${mins}:${secs}`;
  }

  /**
   * Actualización granular del temporizador: solo toca el nodo del DOM del
   * cronómetro sin re-renderizar toda la sección en vivo (evita re-flows masivos).
   */
  private updateTimerGranular() {
    const el = document.getElementById('host-live-timer-digits');
    if (!el) return;
    let mins: number, secs: number;
    if (this.roundEndsAt) {
      const remaining = Math.max(0, Math.floor((this.roundEndsAt - Date.now()) / 1000));
      mins = Math.floor(remaining / 60);
      secs = remaining % 60;
    } else {
      mins = Math.floor(this.timerSeconds / 60);
      secs = this.timerSeconds % 60;
    }
    el.textContent = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }

  private async endEventAndMint() {
    if (!this.currentEvent) return;
    const confirmEnd = await RondaDialog.confirm({
      title: 'Finalizar Noche y Procesar Matches',
      message: '¿Estás seguro de finalizar la sesión de Speed Dating?<br><br>Se calcularán los matches mutuos entre los asistentes y se emitirán las pruebas de asistencia.',
      icon: '🍸',
      html: true,
      confirmText: '✓ Finalizar Noche',
      cancelText: '✕ Continuar en Sala'
    });

    if (confirmEnd) {
      this.stopRoundTimer();
      this.currentEvent.status = 'finished';
      // Mutación transacional: solo actualizar estado y timestamp, no el objeto completo
      const eventRef = doc(db, 'events', this.currentEvent.id);
      await updateDoc(eventRef, {
        status: this.currentEvent.status,
        updatedAt: serverTimestamp()
      });
      await DB.confirmarSala(this.currentEvent.id, this.currentEvent.participants);
      notifications.showLegacyToast('✨ Noche finalizada con éxito. Matches calculados.');
      this.renderSectionContent('live');
    }
  }

  private renderLiveSection(stage: HTMLElement) {
    const event = this.currentEvent;
    if (!event) {
      stage.innerHTML = `
        <div style="max-width:760px; margin:48px auto; padding:36px 28px; text-align:center; background:#160F1D; border:1px dashed var(--linea); border-radius:16px;">
          <h2 style="font-family:'Bodoni Moda',serif; color:var(--papel);">No hay una noche activa</h2>
          <p style="color:var(--humo);">Cuando una noche de este local esté aprobada o en curso, la operación aparecerá aquí.</p>
        </div>
      `;
      return;
    }
    const currentRound = event?.currentRound || 0;
    const isLive = currentRound > 0 && event?.status !== 'finished';
    const matches = event?.activeMatches || [];
    const resting = (event as any)?.resting || [];
    const m = this.currentMetrics;

    // Calcular tiempo restante desde roundEndsAt (server-side time) si está disponible
    let mins: number, secs: number;
    if (this.roundEndsAt) {
      const remaining = Math.max(0, Math.floor((this.roundEndsAt - Date.now()) / 1000));
      mins = Math.floor(remaining / 60);
      secs = remaining % 60;
    } else {
      mins = Math.floor(this.timerSeconds / 60);
      secs = this.timerSeconds % 60;
    }
    const minsStr = mins.toString().padStart(2, '0');
    const secsStr = secs.toString().padStart(2, '0');

    stage.innerHTML = `
      <div style="max-width:1400px; margin:0 auto; display:flex; flex-direction:column; gap:24px;">
        
        <!-- Tablero de Mando Central: Temporizador & Control de Rondas -->
        <div style="background:#160F1D; border:1px solid ${isLive ? 'var(--luz)' : 'var(--linea)'}; border-radius:18px; padding:26px 30px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:20px;">
          
          <div>
            <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
              <span style="font-family:var(--font-mono); font-size:10px; color:var(--luz); letter-spacing:0.12em; text-transform:uppercase; font-weight:700;">
                CONTROL DE SALA EN VIVO · MOTOR MEM-RR V2
              </span>
              <span style="background:${isLive ? 'rgba(121,211,172,0.15)' : 'rgba(240,168,48,0.15)'}; color:${isLive ? '#79D3AC' : 'var(--luz)'}; font-family:var(--font-mono); font-size:10px; font-weight:700; padding:2px 8px; border-radius:999px;">
                ${isLive ? `● RONDA ${currentRound} DE 9` : 'EN ESPERA DE INICIO'}
              </span>
            </div>
            <h2 style="font-family:'Bodoni Moda',serif; font-size:26px; color:var(--papel); margin:0;">
              ${escapeHtml(event?.dayDate || event?.name || 'Fecha por confirmar')}
            </h2>
            <div style="font-size:11.5px; color:var(--humo); font-family:var(--font-mono); margin-top:2px;">
              Sincronización sincrónica activa con ${event?.participants?.length ?? 0} asistentes
            </div>
          </div>

          <!-- Display del Temporizador de 6 Minutos -->
          <div style="display:flex; align-items:center; gap:20px; background:rgba(10,7,14,0.7); border:1px solid rgba(240,168,48,0.3); border-radius:14px; padding:12px 24px;">
            <div style="text-align:center;">
              <div style="font-family:var(--font-mono); font-size:9.5px; color:var(--humo); text-transform:uppercase; letter-spacing:0.1em;">Tiempo de Ronda</div>
              <div id="host-live-timer-digits" style="font-family:var(--font-mono); font-size:38px; font-weight:700; color:${this.timerRunning ? 'var(--luz)' : 'var(--papel)'}; letter-spacing:0.04em;">
                ${minsStr}:${secsStr}
              </div>
            </div>

            <button id="btn-live-bell-manual" class="btn" style="background:rgba(240,168,48,0.15); border:1px solid var(--luz); color:var(--luz); font-size:12px; font-weight:700; padding:10px 14px; border-radius:10px;" title="Tocar campana de sala">
              🔔 Campanazo
            </button>
          </div>

          <!-- Botones de Acción de la Noche -->
          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            <button id="btn-live-next-round" class="btn ambar" style="font-size:13px; font-weight:700; padding:12px 22px;">
              ${currentRound === 0 ? '▶ Arrancar Ronda 1 (6 min)' : `▶ Avanzar a Ronda ${currentRound + 1}`}
            </button>

            ${isLive ? `
              <button id="btn-live-toggle-timer" class="btn" style="background:rgba(243,237,226,0.06); border:1px solid var(--linea); font-size:13px; padding:12px 18px;">
                ${this.timerRunning ? '⏸ Pausar' : '▶ Reanudar'}
              </button>
              <button id="btn-live-end-night" class="btn" style="background:rgba(142,36,58,0.25); border:1px solid var(--vino); color:#ff8ca8; font-size:13px; font-weight:600; padding:12px 18px;">
                ⏹ Finalizar Noche
              </button>
            ` : ''}
          </div>

        </div>

        <!-- Métricas del Motor MEM-RR v2 -->
        ${m ? `
          <div style="background:#160F1D; border:1px solid var(--linea); border-radius:14px; padding:14px 20px; display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:12px;">
            <div>
              <span style="font-family:var(--font-mono); font-size:9.5px; color:var(--humo); text-transform:uppercase;">Cobertura de Sala</span>
              <div style="font-family:var(--font-mono); font-size:18px; font-weight:700; color:#79D3AC;">${m.coveragePct}%</div>
            </div>
            <div>
              <span style="font-family:var(--font-mono); font-size:9.5px; color:var(--humo); text-transform:uppercase;">Caras Nuevas</span>
              <div style="font-family:var(--font-mono); font-size:18px; font-weight:700; color:var(--luz);">${m.freshFaces}</div>
            </div>
            <div>
              <span style="font-family:var(--font-mono); font-size:9.5px; color:var(--humo); text-transform:uppercase;">Repeticiones Históricas</span>
              <div style="font-family:var(--font-mono); font-size:18px; font-weight:700; color:${m.historyRepeats === 0 ? '#79D3AC' : 'var(--vino)'};">${m.historyRepeats}</div>
            </div>
            <div>
              <span style="font-family:var(--font-mono); font-size:9.5px; color:var(--humo); text-transform:uppercase;">Equidad de Barra (Gini)</span>
              <div style="font-family:var(--font-mono); font-size:18px; font-weight:700; color:var(--papel);">${m.restGini?.toFixed(2) || '0.00'}</div>
            </div>
          </div>
        ` : ''}

        <!-- Tablero de Mesas en Vivo -->
        <div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px;">
            <div style="font-family:var(--font-mono); font-size:11px; letter-spacing:0.1em; color:var(--humo); text-transform:uppercase;">
              Distribución de Mesas en Sala (${matches.length} Mesas Activas)
            </div>
            <div style="font-size:11px; color:#79D3AC; font-family:var(--font-mono);">
              ● Sincronizado en tiempo real con /app
            </div>
          </div>

          ${matches.length === 0 ? `
            <div style="background:#160F1D; border:1px dashed var(--linea); border-radius:16px; padding:48px 24px; text-align:center;">
              <span style="font-size:36px; display:block; margin-bottom:12px;">🍸</span>
              <h3 style="font-family:'Bodoni Moda',serif; font-size:22px; color:var(--papel); margin:0 0 6px;">Sala en Espera de la Primera Ronda</h3>
              <p style="color:var(--humo); font-size:13px; max-width:500px; margin:0 auto 20px;">
                Cuando todos los asistentes hayan ingresado por recepción, pulsa <b>"Arrancar Ronda 1"</b> para que el motor MEM-RR asigne las mesas de 2 plazas y notifique a los teléfonos.
              </p>
              <button id="btn-live-start-first" class="btn ambar" style="font-size:13px; font-weight:700; padding:12px 24px;">
                Arrancar Ronda 1 Ahora
              </button>
            </div>
          ` : `
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:16px;">
              ${matches.map(m => `
                <div style="background:#160F1D; border:1px solid ${m.isRepeat ? 'rgba(142,36,58,0.4)' : 'rgba(240,168,48,0.3)'}; border-radius:14px; padding:18px 20px;">
                  <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                    <span style="font-family:var(--font-mono); font-size:13px; font-weight:700; color:var(--luz);">
                      MESA ${m.tableId}
                    </span>
                    <span style="background:${m.isRepeat ? 'rgba(142,36,58,0.2)' : 'rgba(121,211,172,0.15)'}; color:${m.isRepeat ? '#ff8ca8' : '#79D3AC'}; font-family:var(--font-mono); font-size:9.5px; font-weight:700; padding:2px 8px; border-radius:999px;">
                      ${m.isRepeat ? '⚠️ ENCUENTRO PREVIO' : '✓ CARAS NUEVAS'}
                    </span>
                  </div>

                  <div style="display:flex; justify-content:space-between; align-items:center; background:rgba(243,237,226,0.03); border:1px solid rgba(243,237,226,0.06); border-radius:10px; padding:12px 14px; margin-bottom:12px;">
                    <div style="flex:1; text-align:left;">
                      <div style="font-size:9.5px; color:var(--humo); font-family:var(--font-mono);">LADO A</div>
                      <div style="font-weight:700; color:var(--papel); font-size:13px; margin-top:2px;">${escapeHtml(m.p1.name)}</div>
                    </div>
                    
                    <span style="font-family:var(--font-serif); font-size:14px; color:var(--luz); margin:0 8px;">✕</span>

                    <div style="flex:1; text-align:right;">
                      <div style="font-size:9.5px; color:var(--humo); font-family:var(--font-mono);">LADO B</div>
                      <div style="font-weight:700; color:var(--papel); font-size:13px; margin-top:2px;">${escapeHtml(m.p2.name)}</div>
                    </div>
                  </div>

                  <div style="display:flex; justify-content:space-between; align-items:center;">
                    <span style="font-size:10.5px; color:var(--humo); font-family:var(--font-mono);">6 min de conversación</span>
                    <button class="btn btn-report-table-issue" data-table="${m.tableId}" style="background:transparent; border:none; color:var(--humo); font-size:11px; padding:2px 6px; cursor:pointer;" title="Reportar incidencia">
                      ⚠️ Incidencia
                    </button>
                  </div>
                </div>
              `).join('')}
            </div>
          `}
        </div>

        <!-- Silla de Barra / Descanso -->
        ${resting.length > 0 ? `
          <div style="background:#160F1D; border:1px solid var(--linea); border-radius:14px; padding:18px 22px;">
            <div style="font-family:var(--font-mono); font-size:10.5px; color:var(--luz); text-transform:uppercase; font-weight:700; margin-bottom:10px;">
              🍸 Descanso en Barra (${resting.length} Asistentes)
            </div>
            <div style="display:flex; gap:10px; flex-wrap:wrap;">
              ${resting.map((r: any) => `
                <div style="background:rgba(243,237,226,0.04); border:1px solid var(--linea); border-radius:8px; padding:8px 14px; font-size:12px; color:var(--papel); display:flex; align-items:center; gap:8px;">
                  <span>🍸</span>
                  <b>${escapeHtml(r.name)}</b>
                  <span style="font-size:10px; color:var(--humo); font-family:var(--font-mono);">(En barra)</span>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}

      </div>
    `;

    // Listeners de la sección en vivo
    document.getElementById('btn-live-bell-manual')?.addEventListener('click', () => {
      this.playBellSound();
    });

    document.getElementById('btn-live-next-round')?.addEventListener('click', async () => {
      await this.generateNextRoundV2();
      this.renderSectionContent('live');
    });

    document.getElementById('btn-live-start-first')?.addEventListener('click', async () => {
      await this.generateNextRoundV2();
      this.renderSectionContent('live');
    });

    document.getElementById('btn-live-toggle-timer')?.addEventListener('click', () => {
      if (this.timerRunning) {
        this.stopRoundTimer();
      } else {
        this.startRoundTimer();
      }
      this.renderSectionContent('live');
    });

    document.getElementById('btn-live-end-night')?.addEventListener('click', async () => {
      await this.endEventAndMint();
    });

    stage.querySelectorAll('.btn-report-table-issue').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const table = (e.currentTarget as HTMLElement).getAttribute('data-table') || '—';
        const reason = await RondaDialog.prompt({
          title: `Incidencia en Mesa ${table}`,
          message: 'Describe la novedad observada:',
          icon: '⚠️',
          placeholder: 'Ej: Asistente requirió cambio o se retiró anticipadamente',
          confirmText: '✓ Registrar',
          cancelText: '✕ Cancelar'
        });
        if (!reason) return;
        notifications.showLegacyToast(`✓ Incidencia en Mesa ${table} registrada para el reporte final.`);
      });
    });
  }

  private async renderSettlementsSection(stage: HTMLElement) {
    const event = this.currentEvent;
    const venue = this.activeVenue;
    if (!venue || !event) {
      stage.innerHTML = '<div style="padding:32px; text-align:center; color:var(--humo);">Selecciona una noche activa para consultar o enviar su cierre.</div>';
      return;
    }
    const closingId = `${venue.id}_${event.id}`;
    const participantsDefault = this.activeBookings.length || event.participants?.length || 0;
    const drinkPrice = this.getDrinkUnitPriceCop();

    stage.innerHTML = `
      <div class="settlements-wrap" style="display:flex; flex-direction:column; gap:26px;">
        <div style="background:#160F1D; border:1px solid var(--linea); border-radius:16px; padding:26px 28px;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:16px; flex-wrap:wrap;">
            <div>
              <h2 style="font-family:'Bodoni Moda',serif; font-size:24px; color:var(--papel); margin:0 0 4px;">Consumos y Cierre de Noche</h2>
              <p style="color:var(--humo); font-size:13px; margin:0;">Conciliación de bebidas incluidas, rondas adicionales y liquidación de barra.</p>
            </div>
            <div id="st-status-badge" style="display:none; margin-top:8px;">
              <span style="display:inline-flex; align-items:center; gap:6px; padding:6px 12px; background:rgba(121,211,172,0.12); border:1px solid rgba(121,211,172,0.35); color:#79D3AC; font-family:var(--font-mono); font-size:11px; font-weight:700; border-radius:999px;">✓ APROBADO Y CONCILIADO</span>
            </div>
          </div>
        </div>

        <div class="st-layout">
          <form id="settlements-form" style="display:flex; flex-direction:column; gap:16px; background:#160F1D; border:1px solid var(--linea); border-radius:16px; padding:24px;">
            <div style="font-family:var(--font-mono); font-size:10px; letter-spacing:0.12em; color:var(--luz); text-transform:uppercase; font-weight:700;">Líquido de Barra</div>

            <div class="st-field">
              <label style="display:block; font-size:12.5px; color:var(--humo); margin-bottom:6px; font-family:var(--font-mono);">Asistentes confirmados</label>
              <input type="number" id="st-attendees" min="0" value="${participantsDefault}" style="width:100%; background:#0e0a12; border:1px solid var(--linea); color:var(--papel); padding:10px 12px; border-radius:10px; font-size:14px; font-family:var(--font-mono);">
            </div>

            <div class="st-field">
              <label style="display:block; font-size:12.5px; color:var(--humo); margin-bottom:6px; font-family:var(--font-mono);">Bebidas incluidas (copa de bienvenida)</label>
              <div style="display:flex; gap:8px; align-items:center;">
                <input type="number" id="st-included-drinks" min="0" value="${participantsDefault}" style="flex:1; background:#0e0a12; border:1px solid var(--linea); color:var(--papel); padding:10px 12px; border-radius:10px; font-size:14px; font-family:var(--font-mono);">
                <span style="font-size:11px; color:var(--humo); font-family:var(--font-mono);">× ${this.formatCop(drinkPrice)} c/u</span>
              </div>
            </div>
            <div class="st-field">
              <label style="display:block; font-size:12.5px; color:var(--humo); margin-bottom:6px; font-family:var(--font-mono);">Segundas rondas y copas adicionales</label>
              <input type="number" id="st-extra-drinks" min="0" value="0" placeholder="0" style="width:100%; background:#0e0a12; border:1px solid var(--linea); color:var(--papel); padding:10px 12px; border-radius:10px; font-size:14px; font-family:var(--font-mono);">
              <span style="display:block; font-size:11px; color:var(--humo); margin-top:4px; font-family:var(--font-mono);">COP en efectivo / TPV</span>
            </div>

            <div class="st-field">
              <label style="display:block; font-size:12.5px; color:var(--humo); margin-bottom:6px; font-family:var(--font-mono);">Picoteo y tapeo</label>
              <input type="number" id="st-food" min="0" value="0" placeholder="0" style="width:100%; background:#0e0a12; border:1px solid var(--linea); color:var(--papel); padding:10px 12px; border-radius:10px; font-size:14px; font-family:var(--font-mono);">
              <span style="display:block; font-size:11px; color:var(--humo); margin-top:4px; font-family:var(--font-mono);">COP consumo de cocina</span>
            </div>

            <div class="st-field">
              <label style="display:block; font-size:12.5px; color:var(--humo); margin-bottom:6px; font-family:var(--font-mono);">Deducción plataforma / Comisión RONDA</label>
              <input type="number" id="st-commission" min="0" value="0" placeholder="0" style="width:100%; background:#0e0a12; border:1px solid var(--linea); color:var(--papel); padding:10px 12px; border-radius:10px; font-size:14px; font-family:var(--font-mono);">
              <span style="display:block; font-size:11px; color:var(--humo); margin-top:4px; font-family:var(--font-mono);">COP ($0 si no aplica)</span>
            </div>

            <div class="st-form-actions">
              <button type="button" id="st-save-draft" class="btn" style="font-size:12.5px; font-weight:700; padding:12px; border-radius:10px;">💾 Guardar Borrador</button>
              <button type="button" id="st-submit-closing" class="btn ambar" style="font-size:12.5px; font-weight:700; padding:12px; border-radius:10px;">🧾 Enviar Cierre</button>
            </div>
          </form>

          <div class="st-receipt-shell">
            <aside class="st-receipt" aria-label="Recibo de caja RONDA">
              <div class="st-receipt-header">
                <span class="st-receipt-brand">RONDA - CAJA</span>
                <span class="st-receipt-venue">${escapeHtml(venue?.name || 'Local Aliado')}</span>
              </div>
              <div class="st-receipt-date">${escapeHtml(event?.dayDate || event?.name || 'Sin noche programada')}</div>

              <div class="st-receipt-items">
                <div class="st-receipt-row"><span>Bebidas incluidas</span><span id="st-disp-drinks" class="st-receipt-val">0</span></div>
                <div class="st-receipt-row"><span>Segundas rondas</span><span id="st-disp-extra" class="st-receipt-val">$0 COP</span></div>
                <div class="st-receipt-row"><span>Picoteo / tapeo</span><span id="st-disp-food" class="st-receipt-val">$0 COP</span></div>
              </div>

              <hr class="st-receipt-dashed" />

              <div class="st-receipt-items">
                <div class="st-receipt-subtotal"><span>TOTAL DE BARRA</span><span id="st-disp-total" class="st-receipt-val">$0 COP</span></div>
                <div class="st-receipt-row"><span>Comisión RONDA</span><span id="st-disp-comm" class="st-receipt-val">$0 COP</span></div>
              </div>

              <hr class="st-receipt-solid" />

              <div class="st-receipt-net"><span>Neto al Local</span><span id="st-disp-net" class="st-receipt-val">$0 COP</span></div>

              <div class="st-receipt-margin"><span>Margen bruto estimado</span><span id="st-disp-margin" class="st-receipt-val">0 %</span></div>
            </aside>
          </div>
        </div>

        <div id="st-feedback" style="font-size:12px; font-family:var(--font-mono); min-height:20px;"></div>
      </div>
    `;
    // `$` ya antepone '#': pasarle ids sin almohadilla ('##id' es un selector inválido).
    const $ = (id: string) => stage.querySelector<HTMLInputElement>(`#${id}`);
    const badge = document.getElementById('st-status-badge');
    const feedback = document.getElementById('st-feedback')!;

    const readNum = (id: string) => Math.max(0, Number(($(id) as HTMLInputElement)?.value || 0) || 0);
    const disp = (id: string, text: string) => { const el = $(id) as HTMLElement | null; if (el) el.textContent = text; };

    const recalculate = () => {
      const included = readNum('st-included-drinks');
      const extra = readNum('st-extra-drinks');
      const food = readNum('st-food');
      const commission = readNum('st-commission');
      const barTotal = included * drinkPrice + extra + food;
      const netVenue = barTotal - commission;
      const margin = barTotal > 0 ? Math.round((netVenue / barTotal) * 100) : 0;
      disp('st-disp-drinks', String(included));
      disp('st-disp-extra', this.formatCop(extra));
      disp('st-disp-food', this.formatCop(food));
      disp('st-disp-total', this.formatCop(barTotal));
      disp('st-disp-comm', this.formatCop(commission));
      disp('st-disp-net', this.formatCop(netVenue));
      disp('st-disp-margin', `${margin} %`);
    };

    ['st-attendees', 'st-included-drinks', 'st-extra-drinks', 'st-food', 'st-commission'].forEach(id => {
      const el = $(id) as HTMLInputElement | null;
      el?.addEventListener('input', recalculate);
    });
    recalculate();

    const existing = this.venueClosings.find(closing => closing.eventId === event.id) || null;

    if (existing) {
      (document.getElementById('st-attendees') as HTMLInputElement).value = String(toNonNegativeNumber(existing.attendeesCount));
      (document.getElementById('st-included-drinks') as HTMLInputElement).value = String(toNonNegativeNumber(existing.includedDrinksCount));
      (document.getElementById('st-extra-drinks') as HTMLInputElement).value = String(toNonNegativeNumber(existing.extraDrinksCop));
      (document.getElementById('st-food') as HTMLInputElement).value = String(toNonNegativeNumber(existing.foodCop));
      (document.getElementById('st-commission') as HTMLInputElement).value = String(toNonNegativeNumber(existing.rondaCommissionCop));
      recalculate();
    }

    const isLocked = existing?.status === 'submitted' || existing?.status === 'approved' || existing?.status === 'settled';
    if (existing && badge) {
      badge.style.display = '';
      badge.textContent = existing.status === 'approved' || existing.status === 'settled' ? '✓ APROBADO Y CONCILIADO' : '⏳ EN REVISIÓN';
    }

    const setDisabled = (disabled: boolean) => {
      ['st-attendees', 'st-included-drinks', 'st-extra-drinks', 'st-food', 'st-commission'].forEach(id => {
        const el = $(id) as HTMLInputElement | null;
        if (el) el.disabled = disabled;
      });
      const b1 = $('st-save-draft') as HTMLButtonElement | null;
      const b2 = $('st-submit-closing') as HTMLButtonElement | null;
      if (b1) b1.disabled = disabled;
      if (b2) b2.disabled = disabled;
    };
    if (isLocked) setDisabled(true);

    const saveAndClose = async (status: NightClosing['status']) => {
      if (!venue || !event || !this.currentUser) return;
      const attendees = readNum('st-attendees');
      const included = readNum('st-included-drinks');
      const extra = readNum('st-extra-drinks');
      const food = readNum('st-food');
      const commission = readNum('st-commission');
      const barTotal = included * drinkPrice + extra + food;
      const netVenue = barTotal - commission;

      const payload: NightClosing = {
        id: closingId,
        closingId,
        venueId: venue.id,
        eventId: event.id,
        closedAt: new Date().toISOString(),
        operatorUid: this.currentUser.uid,
        attendeesCount: attendees,
        includedDrinksCount: included,
        extraDrinksCop: extra,
        foodCop: food,
        barTotalCop: barTotal,
        rondaCommissionCop: commission,
        netVenueCop: netVenue,
        status
      };

      try {
        await setDoc(doc(db, 'night_closings', closingId), payload);
        notifications.showLegacyToast(status === 'draft' ? '💾 Borrador de cierre guardado.' : '🧾 Cierre enviado a conciliación.');
        if (status === 'submitted') {
          setDisabled(true);
          if (badge) badge.style.display = '';
          feedback.textContent = `Cierre ${status} · night_closings/${closingId}`;
        }
      } catch (err: any) {
        console.error('[Settlements] Error guardando cierre:', err);
        notifications.showLegacyToast('❌ No se pudo guardar el cierre.');
      }
    };

    $('st-save-draft')?.addEventListener('click', () => saveAndClose('draft'));
    $('st-submit-closing')?.addEventListener('click', () => saveAndClose('submitted'));
  }

  private async renderPerksSection(stage: HTMLElement) {
    const venue = this.activeVenue;
    if (!venue) return;
    const event = this.currentEvent;
    const menu = event ? normalizeNightMenu(event.menu) : null;
    const price = event?.price ?? menu?.priceCop ?? this.getDrinkUnitPriceCop();
    const isPending = menu?.pendingProposal?.status === 'pending';

    stage.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:20px;">
        ${menu ? `<div style="background:#160F1D; border:1px solid rgba(240,168,48,0.3); border-radius:16px; padding:24px 26px;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:14px; flex-wrap:wrap; margin-bottom:14px;">
            <div>
              <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:4px;">
                <h2 style="font-family:'Bodoni Moda',serif; font-size:22px; color:var(--papel); margin:0;">🍸 Carta de Bebidas de Cortesía</h2>
                ${buildNightMenuStatusBadgeHtml(menu)}
              </div>
              <p style="color:var(--humo); font-size:12.5px; margin:0;">Cócteles incluidos en la entrada. Cualquier modificación requiere autorización previa del Superadmin.</p>
            </div>
            <button id="btn-perks-edit-carta" class="btn ambar" style="font-size:12px; font-weight:700; padding:10px 18px; border-radius:999px; cursor:pointer; white-space:nowrap; flex-shrink:0;">
              ${isPending ? '✏️ Editar Propuesta Pendiente' : '✏️ Modificar Carta de Cortesía'}
            </button>
          </div>
          ${buildNightMenuHtml(menu, price)}
        </div>` : '<div style="background:#160F1D; border:1px dashed var(--linea); border-radius:16px; padding:24px 26px; color:var(--humo);">No hay una noche activa con carta para este local.</div>'}

        <div style="background:#160F1D; border:1px solid var(--linea); border-radius:16px; padding:26px 28px;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:16px; flex-wrap:wrap; margin-bottom:6px;">
            <div>
              <h2 style="font-family:'Bodoni Moda',serif; font-size:24px; color:var(--papel); margin:0 0 4px;">Beneficios & Cortesías</h2>
              <p style="color:var(--humo); font-size:13px; margin:0;">Validación de canje único de cóctel de bienvenida y descuentos de segunda cita.</p>
            </div>
          </div>

          <div style="display:flex; gap:14px; margin-top:22px; flex-wrap:wrap; align-items:flex-end;">
            <div style="flex:1; min-width:240px; display:flex; flex-direction:column; gap:8px;">
              <label style="font-size:12px; color:var(--humo); font-family:var(--font-mono);">Asistente o código (RND-XXXX)</label>
              <input type="text" id="perks-code" placeholder="Nombre, email o RND-1234" style="width:100%; background:#0e0a12; border:1px solid var(--linea); color:var(--papel); padding:10px 12px; border-radius:10px; font-size:14px; font-family:var(--font-mono);">
            </div>
            <div style="min-width:200px; display:flex; flex-direction:column; gap:8px;">
              <label style="font-size:12px; color:var(--humo); font-family:var(--font-mono);">Tipo de beneficio</label>
              <select id="perks-type" style="width:100%; background:#0e0a12; border:1px solid var(--linea); color:var(--papel); padding:10px 12px; border-radius:10px; font-size:14px; font-family:var(--font-mono);">
                <option value="passport_discount">🎫 Pasaporte RONDA (-25% en Bares)</option>
                <option value="welcome_cocktail">🍸 Cóctel de Bienvenida (canje único)</option>
                <option value="second_date_discount">💎 Bono -25% 2ª Cita</option>
              </select>
            </div>
            <button id="perks-redeem" class="btn ambar" style="font-size:13px; font-weight:700; padding:12px 22px; border-radius:10px; white-space:nowrap; flex-shrink:0;">Canjear Beneficio</button>
          </div>

          <div id="perks-list-wrap" style="margin-top:28px; border-top:1px solid var(--linea); padding-top:18px;">
            <div style="font-family:var(--font-mono); font-size:10px; letter-spacing:0.12em; color:var(--luz); text-transform:uppercase; margin-bottom:12px;">Canjes efectuados esta noche</div>
            <div id="perks-list" style="display:flex; flex-direction:column; gap:8px;">
              <div style="font-size:12px; color:var(--humo); font-family:var(--font-mono); padding:10px 0;">Cargando canjes…</div>
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById('btn-perks-edit-carta')?.addEventListener('click', () => {
      this.openCartaEditor();
    });
    const renderList = () => {
      const list = document.getElementById('perks-list')!;
      const redemptions = this.venueRedemptions.filter(redemption => redemption.status === 'used');
      if (redemptions.length === 0) {
        list.innerHTML = '<div style="font-size:12px; color:var(--humo); font-family:var(--font-mono); padding:10px 0;">Sin canjes registrados.</div>';
        return;
      }
      list.innerHTML = redemptions.map(redemption => {
        const member = this.activeBookings.find(booking => booking.user.uid === redemption.userId)?.user;
        const name = member?.name || redemption.userId;
        const typeLabel = redemption.benefitType === 'welcome_cocktail' ? 'Cóctel de Bienvenida' : 'Bono 10% 2ª Cita';
        const time = redemption.redeemedAt ? new Date(redemption.redeemedAt).toLocaleString('es-CO') : '—';
        return `<div style="display:flex; justify-content:space-between; align-items:center; padding:8px 12px; background:#0e0a12; border:1px solid var(--linea); border-radius:10px; font-size:12.5px; font-family:var(--font-mono);">
          <span style="color:var(--papel);">${escapeHtml(name)}</span>
          <span style="color:var(--humo);">${typeLabel} · ${escapeHtml(time)}</span>
          <span style="color:#79D3AC; font-weight:700;">✓ USADO</span>
        </div>`;
      }).join('');
    };

    document.getElementById('perks-redeem')!.addEventListener('click', async () => {
      const codeInput = document.getElementById('perks-code') as HTMLInputElement;
      const typeInput = document.getElementById('perks-type') as HTMLSelectElement;
      const rawCode = codeInput.value.trim();
      const parsedPassport = parsePassportQrPayload(rawCode);
      const enteredCode = parsedPassport?.kind === 'passport' && parsedPassport.uid ? parsedPassport.uid : rawCode;
      const benefitType = typeInput.value as BenefitRedemption['benefitType'];
      if (!enteredCode) {
        await RondaDialog.alert({ title: 'Código requerido', message: 'Ingresa el nombre, email o código del asistente (ej. RND-1234).', icon: '🍸' });
        return;
      }
      if (!this.currentUser) return;
      const attendee = this.activeBookings.find(({ user, reservation }) =>
        user.uid === enteredCode ||
        user.email?.toLowerCase() === enteredCode.toLowerCase() ||
        reservation.bookingCode?.toLowerCase() === enteredCode.toLowerCase()
      );
      if (!attendee) {
        await RondaDialog.alert({ title: 'Asistente no encontrado', message: 'El código o correo no coincide con una reserva de la noche activa.', icon: '⚠️' });
        return;
      }
      const userId = attendee.user.uid;

      const benefitLabel =
        benefitType === 'welcome_cocktail'
          ? 'Cóctel de Bienvenida'
          : benefitType === 'passport_discount'
            ? 'Pasaporte RONDA (-25%)'
            : 'Bono -25% 2ª Cita';

      // Validación atómica: bloquear canje doble del mismo beneficio para el mismo asistente
      try {
        const already = this.venueRedemptions.some(redemption =>
          redemption.status === 'used' && redemption.userId === userId && redemption.benefitType === benefitType
        );
        if (already) {
          await RondaDialog.alert({
            title: 'Beneficio ya canjeado',
            message: `El asistente <b>${escapeHtml(userId)}</b> ya canjeó el beneficio <b>${benefitLabel}</b> esta noche. No se permite canje doble.`,
            icon: '🚫',
            html: true
          });
          return;
        }
      } catch (e) {
        console.warn('[Perks] Error validando doble canje:', e);
        await RondaDialog.alert({ title: 'Error de validación', message: 'No se pudo verificar el estado del beneficio. Intenta de nuevo.', icon: '⚠️' });
        return;
      }

      // Registrar canje en benefit_redemptions
      const redemptionId = `${venue.id}_${userId}_${benefitType}`;
      const payload: BenefitRedemption = {
        id: redemptionId,
        venueId: venue.id,
        userId,
        benefitType,
        redeemedAt: new Date().toISOString(),
        operatorUid: this.currentUser.uid,
        status: 'used',
        details:
          benefitType === 'welcome_cocktail'
            ? 'Cóctel de bienvenida incluido con la entrada'
            : benefitType === 'passport_discount'
              ? 'Descuento -25% Pasaporte RONDA en bares aliados'
              : '25% de descuento para segunda cita en el bar'
      };
      try {
        await setDoc(doc(db, 'benefit_redemptions', redemptionId), payload);
        codeInput.value = '';
        notifications.showLegacyToast(`✓ Canje registrado: ${userId}`);
      } catch (err: any) {
        console.error('[Perks] Error registrando canje:', err);
        notifications.showLegacyToast('❌ No se pudo registrar el canje.');
      }
    });

    renderList();
  }

  private renderAnalyticsSection(stage: HTMLElement) {
    const event = this.currentEvent;
    const venue = this.activeVenue;
    const eventMetrics = this.venueEvents.map(item => {
      const attendees = item.id === event?.id && !this.venueClosings.some(closing => closing.eventId === item.id)
        ? Math.max(this.getEventAttendees(item), this.activeBookings.length)
        : this.getEventAttendees(item);
      const capacity = this.getEventCapacity(item, venue);
      return {
        event: item,
        attendees,
        capacity,
        occupancy: capacity > 0 ? Math.min(100, Math.round((attendees / capacity) * 100)) : 0
      };
    });
    const eventMetric = eventMetrics.find(metric => metric.event.id === event?.id);
    const attendees = eventMetric?.attendees ?? eventMetrics.reduce((sum, metric) => sum + metric.attendees, 0);
    const capacity = eventMetric?.capacity ?? eventMetrics.reduce((sum, metric) => sum + metric.capacity, 0);
    const occupancy = capacity > 0 ? Math.min(100, Math.round((attendees / capacity) * 100)) : 0;
    const analyticsClosings = this.venueClosings.filter(closing => ['submitted', 'approved', 'settled'].includes(closing.status));
    const attendeesWithClosing = analyticsClosings.reduce((sum, closing) => sum + toNonNegativeNumber(closing.attendeesCount), 0);
    const barTotal = analyticsClosings.reduce((sum, closing) => sum + toNonNegativeNumber(closing.barTotalCop), 0);
    const avgConsumo = attendeesWithClosing > 0 ? Math.round(safeDivide(barTotal, attendeesWithClosing, 0)) : null;

    stage.innerHTML = `
      <div style="background:#160F1D; border:1px solid var(--linea); border-radius:16px; padding:26px 28px;">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:16px; flex-wrap:wrap; margin-bottom:10px;">
          <div>
            <h2 style="font-family:'Bodoni Moda',serif; font-size:24px; color:var(--papel); margin:0 0 4px;">Resultados & Métricas</h2>
            <p style="color:var(--humo); font-size:13px; margin:0;">Ocupación de noches registradas y consumo basado en cierres enviados o conciliados.</p>
          </div>
        </div>

        <div style="display:flex; gap:14px; margin:22px 0;">
          <div class="an-kpi" style="flex:1; background:#0e0a12; border:1px solid var(--linea); border-radius:12px; padding:18px; display:flex; flex-direction:column; gap:6px;">
            <span style="font-family:var(--font-mono); font-size:10px; color:var(--luz); text-transform:uppercase;">Ocupación Efectiva</span>
            <span id="an-occ" style="font-size:30px; font-weight:800; color:var(--papel); font-family:var(--font-mono);">${occupancy} %</span>
            <span style="font-size:12px; color:var(--humo); font-family:var(--font-mono);">${attendees} / ${capacity} plazas${eventMetric ? ' · noche activa' : ''}</span>
          </div>
          <div class="an-kpi" style="flex:1; background:#0e0a12; border:1px solid var(--linea); border-radius:12px; padding:18px; display:flex; flex-direction:column; gap:6px;">
            <span style="font-family:var(--font-mono); font-size:10px; color:var(--luz); text-transform:uppercase;">Consumo Medio / Asistente</span>
            <span id="an-avg" style="font-size:30px; font-weight:800; color:#79D3AC; font-family:var(--font-mono);">${avgConsumo === null ? '$0 COP' : this.formatCop(avgConsumo)}</span>
            <span style="font-size:12px; color:var(--humo); font-family:var(--font-mono);">${avgConsumo === null ? 'Sin cierres con asistentes registrados' : `${attendeesWithClosing} asistentes en ${analyticsClosings.length} cierres`}</span>
          </div>
          <div class="an-kpi" style="flex:1; background:#0e0a12; border:1px solid var(--linea); border-radius:12px; padding:18px; display:flex; flex-direction:column; gap:6px;">
            <span style="font-family:var(--font-mono); font-size:10px; color:var(--luz); text-transform:uppercase;">Ingresos de Barra Registrados</span>
            <span style="font-size:30px; font-weight:800; color:var(--luz); font-family:var(--font-mono);">${this.formatCop(barTotal)}</span>
            <span style="font-size:12px; color:var(--humo); font-family:var(--font-mono);">${analyticsClosings.length} cierres enviados o conciliados</span>
          </div>
        </div>

        <div style="background:#0e0a12; border:1px solid var(--linea); border-radius:12px; padding:18px; margin-bottom:22px;">
          <div style="font-family:var(--font-mono); font-size:10px; color:var(--luz); text-transform:uppercase; margin-bottom:14px;">Ocupación por Noche</div>
          <div id="an-chart" style="display:flex; align-items:flex-end; gap:14px; height:130px; padding-bottom:22px;"></div>
        </div>

        <div style="background:#0e0a12; border:1px solid var(--linea); border-radius:12px; padding:16px; margin-bottom:22px;">
          <div style="font-family:var(--font-mono); font-size:10px; color:var(--luz); text-transform:uppercase; margin-bottom:10px;">Fórmulas Auditables</div>
          <div style="font-size:12.5px; color:var(--humo); font-family:var(--font-mono); line-height:1.8;">
            <div style="margin-bottom:6px;">Ocupación efectiva = (Asistentes reales / Capacidad) × 100</div>
            <div style="margin-bottom:6px;">Consumo medio por asistente = Total Barra / Asistentes reales</div>
            <div>Ingresos de barra = suma de cierres enviados o conciliados</div>
          </div>
        </div>

        <button id="an-export-csv" class="btn ambar" style="font-size:13px; font-weight:700; padding:12px 26px; border-radius:10px;">📥 Exportar Informe CSV</button>
      </div>
    `;

    const chart = document.getElementById('an-chart')!;
    chart.innerHTML = eventMetrics.length ? eventMetrics.map(metric => `
      <div style="display:flex; flex-direction:column; align-items:center; gap:8px;">
        <div style="width:56px; height:${metric.occupancy}%; min-height:${metric.occupancy ? 12 : 0}px; background:linear-gradient(to top, var(--luz), rgba(240,168,48,0.35)); border-radius:6px 6px 0 0; border:1px solid rgba(240,168,48,0.25);"></div>
        <span style="font-family:var(--font-mono); font-size:11px; color:var(--papel); font-weight:700;">${metric.occupancy}%</span>
        <span style="font-family:var(--font-mono); font-size:10px; color:var(--humo);">${escapeHtml(metric.event.dayDate || metric.event.name || metric.event.id)}</span>
      </div>
    `).join('') : '<div style="color:var(--humo); font-size:12px;">Sin noches registradas para mostrar.</div>';

    document.getElementById('an-export-csv')!.addEventListener('click', () => {
      this.exportAnalyticsCsv({
        venue: venue?.name || '',
        date: event?.dayDate || event?.name || '',
        attendees,
        capacity,
        occupancy,
        barTotal,
        avgConsumo: avgConsumo ?? 0
      });
    });
  }

  // =========================================================================
  // PASO 10: FICHA DE "MI LOCAL" Y SINCRONIZACIÓN CON LANDING
  // =========================================================================
  private renderVenueSection(stage: HTMLElement) {
    const venue = this.activeVenue;
    const isPublished = venue?.publicPublished ?? false;
    const draft = venue?.draftContent || {};

    const name = draft.name || venue?.name || '';
    const address = draft.address || venue?.address || '';
    const zone = draft.zone || venue?.zone || '';
    const dressCode = draft.dressCode || venue?.dressCode || '';
    const barDesc = draft.bar_package_description || venue?.description || '';
    const photos: string[] = draft.photos || venue?.photos || [];

    stage.innerHTML = `
      <div class="venue-wrap" style="display:flex; flex-direction:column; gap:26px;">
        <div style="background:#160F1D; border:1px solid var(--linea); border-radius:16px; padding:24px 28px;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:16px; flex-wrap:wrap;">
            <div>
              <div style="font-family:var(--font-mono); font-size:11px; letter-spacing:0.12em; color:var(--luz); text-transform:uppercase; margin-bottom:4px;">
                Identidad & Directorio Público
              </div>
              <h2 style="font-family:'Bodoni Moda',serif; font-size:24px; color:var(--papel); margin:0 0 4px;">
                Ficha de Mi Local
              </h2>
              <p style="color:var(--humo); font-size:13px; margin:0;">
                Configura la información visible para los asistentes en la landing y directorio oficial de RONDA.
              </p>
            </div>
            <div>
              ${isPublished ? `
                <span style="display:inline-flex; align-items:center; gap:6px; padding:6px 14px; background:rgba(121,211,172,0.12); border:1px solid rgba(121,211,172,0.3); color:#79D3AC; border-radius:999px; font-size:11px; font-weight:700; font-family:var(--font-mono);">
                  ✓ PUBLICADO EN LANDING & PARTNERS
                </span>
              ` : `
                <span style="display:inline-flex; align-items:center; gap:6px; padding:6px 14px; background:rgba(240,168,48,0.12); border:1px solid rgba(240,168,48,0.3); color:var(--luz); border-radius:999px; font-size:11px; font-weight:700; font-family:var(--font-mono);">
                  ⏳ BORRADOR EN REVISIÓN
                </span>
              `}
            </div>
          </div>
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(360px, 1fr)); gap:24px; align-items:start;">
          <!-- Formulario de Edición de Ficha -->
          <div style="background:#160F1D; border:1px solid var(--linea); border-radius:16px; padding:24px; display:flex; flex-direction:column; gap:16px;">
            <div style="font-family:var(--font-mono); font-size:11px; letter-spacing:0.1em; color:var(--luz); text-transform:uppercase; font-weight:700;">
              Información del Establecimiento
            </div>

            <div class="field-wrap">
              <label style="display:block; font-size:12px; color:var(--humo); margin-bottom:6px; font-family:var(--font-mono);">Nombre Comercial</label>
              <input type="text" id="venue-edit-name" value="${escapeHtml(name)}"
                style="width:100%; background:#0e0a12; border:1px solid var(--linea); color:var(--papel); padding:10px 14px; border-radius:10px; font-size:14px;">
            </div>

            <div class="field-wrap">
              <label style="display:block; font-size:12px; color:var(--humo); margin-bottom:6px; font-family:var(--font-mono);">Dirección Exacta</label>
              <input type="text" id="venue-edit-address" value="${escapeHtml(address)}"
                style="width:100%; background:#0e0a12; border:1px solid var(--linea); color:var(--papel); padding:10px 14px; border-radius:10px; font-size:14px;">
            </div>

            <div class="field-wrap">
              <label style="display:block; font-size:12px; color:var(--humo); margin-bottom:6px; font-family:var(--font-mono);">Zona de Bogotá</label>
              <input type="text" id="venue-edit-zone" value="${escapeHtml(zone)}"
                style="width:100%; background:#0e0a12; border:1px solid var(--linea); color:var(--papel); padding:10px 14px; border-radius:10px; font-size:14px;">
            </div>

            <div class="field-wrap">
              <label style="display:block; font-size:12px; color:var(--humo); margin-bottom:6px; font-family:var(--font-mono);">Código de Vestimenta (Dress Code)</label>
              <input type="text" id="venue-edit-dresscode" value="${escapeHtml(dressCode)}"
                style="width:100%; background:#0e0a12; border:1px solid var(--linea); color:var(--papel); padding:10px 14px; border-radius:10px; font-size:14px;">
            </div>

            <div class="field-wrap">
              <label style="display:block; font-size:12px; color:var(--humo); margin-bottom:6px; font-family:var(--font-mono);">Especialidad de Coctelería de la Casa</label>
              <textarea id="venue-edit-bardesc" rows="3"
                style="width:100%; background:#0e0a12; border:1px solid var(--linea); color:var(--papel); padding:10px 14px; border-radius:10px; font-size:13px; font-family:inherit;">${escapeHtml(barDesc)}</textarea>
            </div>

            <div style="display:flex; gap:10px; margin-top:8px;">
              <button type="button" id="btn-venue-save-draft" class="btn"
                style="flex:1; padding:12px; font-size:13px; font-weight:600; border-radius:10px;">
                💾 Guardar Borrador
              </button>
              <button type="button" id="btn-venue-request-publish" class="btn ambar"
                style="flex:1; padding:12px; font-size:13px; font-weight:700; border-radius:10px;">
                🚀 Solicitar Publicación
              </button>
            </div>
          </div>

          <!-- Galería y Proyección Visual en Landing -->
          <div style="background:#160F1D; border:1px solid var(--linea); border-radius:16px; padding:24px; display:flex; flex-direction:column; gap:16px;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <div style="font-family:var(--font-mono); font-size:11px; letter-spacing:0.1em; color:var(--luz); text-transform:uppercase; font-weight:700;">
                Galería Fotográfica (${photos.length})
              </div>
              <button type="button" id="btn-venue-preview-modal"
                style="font-size:11px; color:var(--luz); background:transparent; border:none; cursor:pointer; font-family:var(--font-mono); text-decoration:underline;">
                👁️ Vista Previa Landing
              </button>
            </div>

            <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(130px, 1fr)); gap:10px;">
              ${photos.length ? photos.map((url: string) => `
                <div style="aspect-ratio:4/3; border-radius:10px; overflow:hidden; border:1px solid var(--linea); position:relative;">
                  <img src="${escapeHtml(url)}" style="width:100%; height:100%; object-fit:cover;">
                </div>
              `).join('') : '<div style="color:var(--humo); font-size:12px;">Sin fotografías registradas.</div>'}
            </div>

            <div style="margin-top:10px;">
              <label style="display:block; font-size:12px; color:var(--humo); margin-bottom:6px; font-family:var(--font-mono);">
                Añadir URL de Nueva Fotografía
              </label>
              <div style="display:flex; gap:8px;">
                <input type="url" id="venue-new-photo-url" placeholder="https://..."
                  style="flex:1; background:#0e0a12; border:1px solid var(--linea); color:var(--papel); padding:10px 12px; border-radius:10px; font-size:13px; font-family:var(--font-mono);">
                <button type="button" id="btn-add-photo"
                  style="padding:10px 16px; background:rgba(240,168,48,0.15); border:1px solid var(--luz); color:var(--luz); border-radius:10px; font-size:13px; font-weight:700; cursor:pointer;">
                  ➕ Añadir
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById('btn-venue-save-draft')?.addEventListener('click', async () => {
      const updatedDraft = {
        name: (document.getElementById('venue-edit-name') as HTMLInputElement)?.value,
        address: (document.getElementById('venue-edit-address') as HTMLInputElement)?.value,
        zone: (document.getElementById('venue-edit-zone') as HTMLInputElement)?.value,
        dressCode: (document.getElementById('venue-edit-dresscode') as HTMLInputElement)?.value,
        bar_package_description: (document.getElementById('venue-edit-bardesc') as HTMLTextAreaElement)?.value,
        photos
      };

      if (venue) {
        venue.draftContent = updatedDraft;
        await DB.saveVenue(venue);
        notifications.showLegacyToast('✓ Borrador de ficha del local guardado.');
      }
    });

    document.getElementById('btn-venue-request-publish')?.addEventListener('click', async () => {
      const ok = await RondaDialog.confirm({
        title: 'Solicitar Publicación',
        message: '¿Deseas enviar las actualizaciones de la ficha a revisión del equipo central de RONDA?<br><br><small style="color:var(--humo);">Una vez aprobada, se reflejará de inmediato en la landing y partners.</small>',
        html: true,
        confirmText: 'Enviar a Revisión',
        cancelText: 'Cancelar'
      });

      if (ok && venue) {
        venue.publicPublished = false;
        await DB.saveVenue(venue);
        notifications.showLegacyToast('✓ Ficha enviada a revisión del Superadmin.');
        this.renderSectionContent('venue');
      }
    });

    document.getElementById('btn-add-photo')?.addEventListener('click', () => {
      const input = document.getElementById('venue-new-photo-url') as HTMLInputElement;
      const url = (input?.value || '').trim();
      if (url) {
        photos.push(url);
        notifications.showLegacyToast('✓ Fotografía añadida a la galería.');
        this.renderSectionContent('venue');
      }
    });

    document.getElementById('btn-venue-preview-modal')?.addEventListener('click', async () => {
      await RondaDialog.alert({
        title: `Vista Previa: ${name}`,
        message: `
          <div style="border-radius:12px; overflow:hidden; border:1px solid var(--linea); margin-bottom:12px;">
            <img src="${escapeHtml(photos[0] || '')}" style="width:100%; height:160px; object-fit:cover;">
          </div>
          <b>${escapeHtml(name)}</b><br>
          <span style="color:var(--luz); font-size:12px;">📍 ${escapeHtml(zone)} · ${escapeHtml(address)}</span><br><br>
          <p style="font-size:13px; color:var(--humo);">${escapeHtml(barDesc)}</p>
          <div style="font-size:11px; color:var(--papel); font-family:var(--font-mono); background:#0e0a12; padding:8px 12px; border-radius:8px;">
            Código de Vestimenta: ${escapeHtml(dressCode)}
          </div>
        `,
        icon: '👁️',
        html: true
      });
    });
  }

  // =========================================================================
  // PASO 11: EQUIPO, ACCESOS Y SOPORTE
  // =========================================================================
  private renderTeamSection(stage: HTMLElement) {
    const venue = this.activeVenue;
    const linkedUsers = [...this.venueStaff];
    if (this.currentUser && !linkedUsers.some(member => member.uid === this.currentUser?.uid)) {
      linkedUsers.unshift(this.currentUser);
    }
    const staffMembers = [...new Map(linkedUsers.map(member => [member.uid, member])).values()];

    stage.innerHTML = `
      <div class="team-wrap" style="display:flex; flex-direction:column; gap:26px;">
        <div style="background:#160F1D; border:1px solid var(--linea); border-radius:16px; padding:24px 28px;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:16px; flex-wrap:wrap;">
            <div>
              <div style="font-family:var(--font-mono); font-size:11px; letter-spacing:0.12em; color:var(--luz); text-transform:uppercase; margin-bottom:4px;">
                Permisos Delimitados · Seguridad Operativa
              </div>
              <h2 style="font-family:'Bodoni Moda',serif; font-size:24px; color:var(--papel); margin:0 0 4px;">
                Equipo y Accesos del Local
              </h2>
              <p style="color:var(--humo); font-size:13px; margin:0;">
                Consulta las cuentas anfitrión vinculadas a este local. Las cuentas y sus roles son administrados por RONDA.
              </p>
            </div>
            <button type="button" id="btn-add-staff" class="btn ambar"
              style="padding:10px 18px; border-radius:10px; font-size:13px; font-weight:700;">
              ➕ Vincular Anfitrión
            </button>
          </div>
        </div>

        <div style="background:#160F1D; border:1px solid var(--linea); border-radius:16px; padding:24px; display:flex; flex-direction:column; gap:12px;">
          <div style="font-family:var(--font-mono); font-size:11px; letter-spacing:0.1em; color:var(--luz); text-transform:uppercase; font-weight:700; margin-bottom:6px;">
            Personal con Acceso a ${escapeHtml(venue?.name || 'este Local')}
          </div>

          ${staffMembers.length ? staffMembers.map(m => `
            <div style="display:flex; justify-content:space-between; align-items:center; background:#0e0a12; border:1px solid var(--linea); border-radius:12px; padding:14px 18px; flex-wrap:wrap; gap:12px;">
              <div>
                <div style="font-weight:700; color:var(--papel); font-size:14px;">${escapeHtml(m.name || 'Nombre no disponible')}</div>
                <div style="font-size:12px; color:var(--humo); font-family:var(--font-mono); margin-top:2px;">${escapeHtml(m.email || m.uid)}</div>
              </div>
              <div style="display:flex; align-items:center; gap:12px;">
                <span style="padding:6px 14px; background:rgba(240,168,48,0.12); border:1px solid rgba(240,168,48,0.3); color:var(--luz); border-radius:999px; font-size:11px; font-weight:700; font-family:var(--font-mono);">
                  ${escapeHtml(String(m.role || 'SIN ROL').toUpperCase())}
                </span>
              </div>
            </div>
          `).join('') : '<div style="color:var(--humo); font-size:12px;">No hay cuentas de equipo vinculadas a este local.</div>'}
        </div>

        <div style="background:#160F1D; border:1px solid var(--linea); border-radius:16px; padding:24px;">
          <div style="font-family:var(--font-mono); font-size:11px; color:var(--luz); text-transform:uppercase; font-weight:700; margin-bottom:8px;">Acceso del equipo</div>
          <p style="color:var(--humo); font-size:12.5px; margin:0;">
            Solo se pueden vincular cuentas existentes con rol de anfitrión. Las cuentas operativas y sus permisos deben ser asignados por SuperAdmin.
          </p>
        </div>
      </div>
    `;

    document.getElementById('btn-add-staff')?.addEventListener('click', async () => {
      if (!venue || !this.currentUser) return;
      const email = await RondaDialog.prompt({
        title: 'Vincular cuenta anfitrión',
        message: 'Ingresa el correo de una cuenta existente con rol de anfitrión:',
        icon: '👥',
        placeholder: 'nombre@dominio.com',
        confirmText: 'Buscar cuenta',
        cancelText: 'Cancelar'
      });
      if (!email?.trim()) return;

      try {
        const usersQuery = query(collection(db, 'users'), where('email', '==', email.trim().toLowerCase()));
        const usersSnapshot = await getDocs(usersQuery);
        const memberDoc = usersSnapshot.docs.find(docSnap => (docSnap.data() as User).role === 'admin');
        if (!memberDoc) {
          await RondaDialog.alert({
            title: 'Cuenta anfitrión no encontrada',
            message: 'El correo debe pertenecer a una cuenta existente con rol de anfitrión. SuperAdmin puede asignar o corregir el rol.',
            icon: '⚠️'
          });
          return;
        }

        const member = { ...(memberDoc.data() as User), uid: memberDoc.id };
        if ((venue.staffUids || []).includes(member.uid)) {
          await RondaDialog.alert({ title: 'Cuenta ya vinculada', message: 'Esta cuenta ya pertenece al equipo del local.', icon: 'ℹ️' });
          return;
        }
        const confirmed = await RondaDialog.confirm({
          title: 'Confirmar vínculo',
          message: `¿Vincular a <b>${escapeHtml(member.name || member.email || member.uid)}</b> con <b>${escapeHtml(venue.name)}</b>?`,
          icon: '👥',
          html: true,
          confirmText: 'Vincular cuenta',
          cancelText: 'Cancelar'
        });
        if (!confirmed) return;

        venue.staffUids = [...(venue.staffUids || []), member.uid];
        await DB.saveVenue(venue);
        this.venueStaff = [...this.venueStaff, member];
        notifications.showLegacyToast('✓ Cuenta anfitrión vinculada al local.');
        this.renderSectionContent('team');
      } catch (error) {
        console.error('[HostAdmin] No se pudo vincular la cuenta anfitrión:', error);
        await RondaDialog.alert({ title: 'No se pudo vincular', message: 'Ocurrió un error al guardar el equipo del local.', icon: '⚠️' });
      }
    });
  }

  // =========================================================================
  // PASO 11.2: SOPORTE OPERATIVO RONDA
  // =========================================================================
  private renderSupportSection(stage: HTMLElement) {
    const venue = this.activeVenue;
    const venueName = venue?.name || 'Sin local asignado';

    stage.innerHTML = `
      <div class="support-wrap" style="display:flex; flex-direction:column; gap:26px;">
        <div style="background:#160F1D; border:1px solid var(--linea); border-radius:16px; padding:24px 28px;">
          <div style="font-family:var(--font-mono); font-size:11px; letter-spacing:0.12em; color:var(--luz); text-transform:uppercase; margin-bottom:4px;">
            Canal Directo · Asistencia 24/7
          </div>
          <h2 style="font-family:'Bodoni Moda',serif; font-size:24px; color:var(--papel); margin:0 0 4px;">
            Soporte Operativo RONDA
          </h2>
          <p style="color:var(--humo); font-size:13px; margin:0;">
            Reporta incidencias técnicas, dudas de comanda o contacta a la mesa de operaciones central.
          </p>
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(320px, 1fr)); gap:24px; align-items:start;">
          <!-- Canal Rojo WhatsApp Directo -->
          <div style="background:#1A111F; border:1px solid rgba(240,168,48,0.3); border-radius:16px; padding:26px; display:flex; flex-direction:column; gap:16px;">
            <div style="font-family:var(--font-mono); font-size:11px; letter-spacing:0.1em; color:var(--luz); text-transform:uppercase; font-weight:700;">
              🚨 Línea Roja Operativa (Urgencias en Sala)
            </div>
            <p style="font-size:13px; color:var(--papel); line-height:1.6; margin:0;">
              Si tienes un inconveniente crítico en medio del evento (asistente extraviado, falla de audio, requerimiento de seguridad), contacta de inmediato al despachador de guardia.
            </p>
            <a href="https://wa.me/573026543854?text=${encodeURIComponent(`Hola equipo central RONDA, soy anfitrión en ${venueName} y solicito soporte operativo para el evento de hoy.`)}"
              target="_blank" rel="noopener noreferrer"
              style="display:inline-flex; align-items:center; justify-content:center; gap:8px; padding:14px; background:#25D366; color:#110A15; border-radius:10px; font-weight:700; text-decoration:none; font-size:14px;">
              💬 WhatsApp Guardia Directa RONDA
            </a>
          </div>

          <!-- Formulario de Ticket a Central -->
          <div style="background:#160F1D; border:1px solid var(--linea); border-radius:16px; padding:26px; display:flex; flex-direction:column; gap:16px;">
            <div style="font-family:var(--font-mono); font-size:11px; letter-spacing:0.1em; color:var(--luz); text-transform:uppercase; font-weight:700;">
              Crear Ticket Administrativo o Técnico
            </div>

            <div class="field-wrap">
              <label style="display:block; font-size:12px; color:var(--humo); margin-bottom:6px; font-family:var(--font-mono);">Tipo de Asunto</label>
              <select id="ticket-type-select"
                style="width:100%; background:#0e0a12; border:1px solid var(--linea); color:var(--papel); padding:10px 14px; border-radius:10px; font-size:13px; font-family:var(--font-mono);">
                <option value="urgent_event_night">⚡ Urgencia Noche de Evento</option>
                <option value="settlement_issue">🧾 Duda de Liquidación / Comanda</option>
                <option value="tech_issue">💻 Falla de Plataforma / Escáner QR</option>
                <option value="general_inquiry">❓ Consulta General</option>
              </select>
            </div>

            <div class="field-wrap">
              <label style="display:block; font-size:12px; color:var(--humo); margin-bottom:6px; font-family:var(--font-mono);">Prioridad</label>
              <select id="ticket-priority-select"
                style="width:100%; background:#0e0a12; border:1px solid var(--linea); color:var(--papel); padding:10px 14px; border-radius:10px; font-size:13px; font-family:var(--font-mono);">
                <option value="P3">P3 · Baja</option>
                <option value="P2">P2 · Media</option>
                <option value="P1">P1 · Alta</option>
                <option value="P0">P0 · Crítica</option>
              </select>
            </div>

            <div class="field-wrap">
              <label style="display:block; font-size:12px; color:var(--humo); margin-bottom:6px; font-family:var(--font-mono);">Mensaje Detallado</label>
              <textarea id="ticket-message" rows="4" placeholder="Describe brevemente la novedad..."
                style="width:100%; background:#0e0a12; border:1px solid var(--linea); color:var(--papel); padding:10px 14px; border-radius:10px; font-size:13px; font-family:inherit;"></textarea>
            </div>

            <div class="field-wrap">
              <label style="display:block; font-size:12px; color:var(--humo); margin-bottom:6px; font-family:var(--font-mono);">Ruta de Contexto (opcional)</label>
              <input id="ticket-context-route" type="text" placeholder="ej. /admin/settlements"
                style="width:100%; background:#0e0a12; border:1px solid var(--linea); color:var(--papel); padding:10px 14px; border-radius:10px; font-size:13px; font-family:var(--font-mono);" maxlength="120"/>
            </div>

            <div class="field-wrap">
              <label style="display:block; font-size:12px; color:var(--humo); margin-bottom:6px; font-family:var(--font-mono);">Código de Evento (opcional)</label>
              <input id="ticket-event-code" type="text" placeholder="ej. EVT-2026-001"
                style="width:100%; background:#0e0a12; border:1px solid var(--linea); color:var(--papel); padding:10px 14px; border-radius:10px; font-size:13px; font-family:var(--font-mono);" maxlength="40"/>
            </div>

            <button type="button" id="btn-submit-ticket" class="btn ambar"
              style="padding:12px; border-radius:10px; font-size:13px; font-weight:700;">
              📨 Enviar Ticket a Operaciones
            </button>

            <div id="ticket-status" style="font-size:12px; font-family:var(--font-mono); min-height:18px;"></div>
            <div id="ticket-confirm" style="font-size:13px; color:var(--luz); font-family:var(--font-mono); margin-top:8px; display:none;">
              <span id="ticket-doc-id"></span>
            </div>
          </div>

          <!-- Lista de tickets abiertos -->
          <div style="background:#160F1D; border:1px solid var(--linea); border-radius:16px; padding:22px 26px; display:flex; flex-direction:column; gap:12px;">
            <div style="font-family:var(--font-mono); font-size:11px; letter-spacing:0.1em; color:var(--luz); text-transform:uppercase; font-weight:700;">
              Tickets Abiertos
            </div>
            <div style="display:flex; gap:8px; align-items:center; margin-bottom:4px;">
              <label style="font-size:12px; color:var(--humo); font-family:var(--font-mono); margin:0;">Filtrar por prioridad:</label>
              <select id="ticket-filter-priority" style="font-size:12px; padding:4px 8px; border-radius:8px; border:1px solid var(--linea); background:#0e0a12; color:var(--papel);">
                <option value="all">Todos</option>
                <option value="P0">P0 · Crítica</option>
                <option value="P1">P1 · Alta</option>
                <option value="P2">P2 · Media</option>
                <option value="P3">P3 · Baja</option>
              </select>
            </div>
            <div id="ticket-list" style="font-size:13px; color:var(--papel); font-family:var(--font-mono); max-height:260px; overflow-y:auto; border-top:1px solid var(--linea); padding-top:10px;">Cargando tickets…</div>
          </div>
        </div>
      </div>
    `;

    const btnSubmit = document.getElementById('btn-submit-ticket') as HTMLButtonElement | null;
    const typeSelect = document.getElementById('ticket-type-select') as HTMLSelectElement | null;
    const prioritySelect = document.getElementById('ticket-priority-select') as HTMLSelectElement | null;
    const msgArea = document.getElementById('ticket-message') as HTMLTextAreaElement | null;
    const ctxInput = document.getElementById('ticket-context-route') as HTMLInputElement | null;
    const evtInput = document.getElementById('ticket-event-code') as HTMLInputElement | null;
    const statusEl = document.getElementById('ticket-status') as HTMLDivElement | null;
    const confirmEl = document.getElementById('ticket-confirm') as HTMLDivElement | null;
    const docIdEl = document.getElementById('ticket-doc-id') as HTMLSpanElement | null;
    const listEl = document.getElementById('ticket-list') as HTMLDivElement | null;
    const filterSel = document.getElementById('ticket-filter-priority') as HTMLSelectElement | null;

    let state: 'idle' | 'submitting' | 'success' | 'error' = 'idle';

    function setStatus(kind: 'idle' | 'success' | 'error', text: string) {
      if (!statusEl) return;
      statusEl.textContent = text;
      statusEl.style.color = kind === 'success' ? 'var(--luz)' : (kind === 'error' ? '#ff6b6b' : 'var(--humo)');
      if (confirmEl) confirmEl.style.display = kind === 'success' ? 'block' : 'none';
      if (kind === 'idle' && docIdEl) docIdEl.textContent = '';
    }

    function setSubmitting(submitting: boolean) {
      state = submitting ? 'submitting' : 'idle';
      if (btnSubmit) {
        btnSubmit.disabled = submitting;
        btnSubmit.textContent = submitting ? 'Enviando…' : '📨 Enviar Ticket a Operaciones';
      }
      if (!submitting) setStatus('idle', '');
    }

    async function renderTicketList() {
      if (!listEl) return;
      try {
        const tickets = await DB.getSupportTickets();
        const openTickets = tickets.filter((t: any) => t.status === 'OPEN' || t.status === 'open');
        const prio = filterSel?.value || 'all';
        const filtered = prio === 'all' ? openTickets : openTickets.filter((t: any) => t.priority === prio);
        const order: Record<string, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };
        filtered.sort((a: any, b: any) => (order[a.priority ?? 'P3'] ?? 9) - (order[b.priority ?? 'P3'] ?? 9));
        const envLabel = (import.meta as any).env?.VITE_ENV === 'production' ? 'PROD' : 'TEST';
        if (filtered.length === 0) { listEl.innerHTML = '<div style="color:var(--humo); padding:8px 0;">Sin tickets abiertos.</div>'; return; }
        listEl.innerHTML = filtered.map((t: any) => {
          const badge = t.priority === 'P0' ? '🔴' : t.priority === 'P1' ? '🟠' : t.priority === 'P2' ? '🟡' : '⚪';
          return `<div style="padding:6px 0; border-bottom:1px solid rgba(255,255,255,0.06); font-size:12px;">${badge} <strong>#${String(t.id).slice(-6)}</strong> [${envLabel}] ${t.priority || 'P3'} · ${escapeHtml(String(t.topic || t.category || 'general_inquiry'))} · ${t.createdByUid || ''}</div>`;
        }).join('');
      } catch { listEl.innerHTML = '<div style="color:#ff6b6b; padding:8px 0;">No se pudieron cargar los tickets.</div>'; }
    }

    if (filterSel) filterSel.addEventListener('change', renderTicketList);
    renderTicketList();

    btnSubmit?.addEventListener('click', async () => {
      if (state === 'submitting') return;
      if (!venue) {
        await RondaDialog.alert({ title: 'Local no disponible', message: 'Asigna un local antes de crear el ticket.', icon: '⚠️' });
        return;
      }
      const msg = (msgArea?.value || '').trim();
      if (!msg) { setStatus('error', 'Describe la novedad antes de enviar el ticket.'); return; }

      setSubmitting(true); setStatus('idle', '');
      try {
        const docId = await DB.createSupportTicket({
          topic: (typeSelect?.value || 'general_inquiry') as any,
          priority: (prioritySelect?.value || 'P3') as any,
          message: msg,
          createdByUid: this.currentUser?.uid || '',
          venueId: venue.id,
          contextRoute: ctxInput?.value?.trim() || undefined,
          eventCode: evtInput?.value?.trim() || undefined
        });
        state = 'success'; setSubmitting(false);
        setStatus('success', 'Ticket creado correctamente.');
        if (docIdEl) docIdEl.textContent = `Ref: ${envPrefix()}${docId}`;
        if (confirmEl) confirmEl.style.display = 'block';
        if (msgArea) msgArea.value = ''; if (ctxInput) ctxInput.value = ''; if (evtInput) evtInput.value = ''; if (prioritySelect) prioritySelect.value = 'P3';
        renderTicketList();
      } catch (e: any) { setSubmitting(false); setStatus('error', e?.message || 'Error al crear el ticket.'); }
    });

    function envPrefix(): string { return (import.meta as any).env?.VITE_ENV === 'production' ? 'PROD-' : 'TEST-'; }
  }

  private makeSlug(text: string): string {
    return String(text || '')
      .toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'noche';
  }

  private async promptNewDraftNight() {
    const venue = this.activeVenue;
    if (!venue) {
      await RondaDialog.alert({ title: 'Sin local asignado', message: 'No hay un local activo para proponer la noche.', icon: '⚠️', type: 'danger' });
      return;
    }
    const existing = document.getElementById('ha-propose-night-modal');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'ha-propose-night-modal';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:10500;display:flex;align-items:center;justify-content:center;background:rgba(10,7,14,.88);backdrop-filter:blur(8px);padding:24px;';
    overlay.innerHTML = `
      <form id="ha-propose-night-form" style="background:#1a1120;border:1px solid rgba(240,168,48,.35);border-radius:24px;padding:24px 26px;max-width:480px;width:100%;box-sizing:border-box;color-scheme:dark;box-shadow:0 30px 70px rgba(0,0,0,.85);display:flex;flex-direction:column;gap:16px;">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:4px;"><span style="font-size:20px;">📅</span><h3 style="font-family:var(--font-display,'Bodoni Moda',serif);font-size:18px;color:var(--papel,#f3ede2);margin:0;">Proponer Nueva Noche</h3></div>
        <p style="font-size:12.5px;color:var(--humo,#a89bb0);margin:0 0 16px;line-height:1.45;">Los datos se enviarán al equipo central de RONDA para su aprobación.</p>
        <label style="display:block;margin-bottom:6px;font-size:11px;font-family:var(--font-mono,monospace);color:var(--humo,#a89bb0);text-transform:uppercase;">Nombre del Evento</label>
        <input id="ha-pnn-name" type="text" placeholder="Speed Dating · Viernes de Salsa" required style="width:100%;box-sizing:border-box;color-scheme:dark;padding:10px 12px;border-radius:10px;border:1px solid var(--linea,rgba(243,237,226,0.12));background:#0e0a12;color:var(--papel,#f3ede2);font-size:13px;font-family:inherit;">
        <label style="display:block;margin-bottom:6px;font-size:11px;font-family:var(--font-mono,monospace);color:var(--humo,#a89bb0);text-transform:uppercase;">Fecha y Hora</label>
        <input id="ha-pnn-date" type="datetime-local" required style="width:100%;box-sizing:border-box;color-scheme:dark;padding:10px 12px;border-radius:10px;border:1px solid var(--linea,rgba(243,237,226,0.12));background:#0e0a12;color:var(--papel,#f3ede2);font-size:13px;font-family:inherit;">
        <div style="display:grid;grid-template-columns:104px minmax(0,1fr);gap:12px;align-items:end;">
          <div style="min-width:0;"><label style="display:block;margin-bottom:6px;font-size:11px;font-family:var(--font-mono,monospace);color:var(--humo,#a89bb0);text-transform:uppercase;">Mesas</label><input id="ha-pnn-tables" type="number" min="1" value="${venue.tablesCount || 12}" style="width:100%;box-sizing:border-box;color-scheme:dark;padding:10px 12px;border-radius:10px;border:1px solid var(--linea,rgba(243,237,226,0.12));background:#0e0a12;color:var(--papel,#f3ede2);font-size:13px;font-family:inherit;"></div>
          <div style="min-width:0;"><label style="display:block;margin-bottom:6px;font-size:11px;font-family:var(--font-mono,monospace);color:var(--humo,#a89bb0);text-transform:uppercase;">Notas para central (opcional)</label><input id="ha-pnn-notes" type="text" placeholder="Ej. aforo reducido, DJ invitado…" style="width:100%;box-sizing:border-box;color-scheme:dark;padding:10px 12px;border-radius:10px;border:1px solid var(--linea,rgba(243,237,226,0.12));background:#0e0a12;color:var(--papel,#f3ede2);font-size:13px;font-family:inherit;"></div>
        </div>
        <div id="ha-pnn-err" style="display:none;font-size:11.5px;color:#f87171;margin-top:2px;"></div>
        <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:8px;">
          <button type="button" id="ha-pnn-cancel" style="padding:10px 18px;font-size:13px;border-radius:10px;background:rgba(255,255,255,0.06);color:var(--humo,#a89bb0);border:1px solid var(--linea,rgba(243,237,226,0.14));cursor:pointer;font-weight:700;">✕ Cancelar</button>
          <button type="submit" id="ha-pnn-save" style="padding:10px 22px;font-size:13px;font-weight:700;border-radius:10px;background:var(--ambar,#f0a830);color:#0e0a12;border:none;cursor:pointer;">✓ Enviar Propuesta</button>
        </div>
      </form>
    `;
    document.body.appendChild(overlay);

    const form = document.getElementById('ha-propose-night-form') as HTMLFormElement;
    const nameInput = document.getElementById('ha-pnn-name') as HTMLInputElement;
    const dateInput = document.getElementById('ha-pnn-date') as HTMLInputElement;
    const tablesInput = document.getElementById('ha-pnn-tables') as HTMLInputElement;
    const notesInput = document.getElementById('ha-pnn-notes') as HTMLInputElement;
    const errEl = document.getElementById('ha-pnn-err') as HTMLDivElement;
    const cancelBtn = document.getElementById('ha-pnn-cancel') as HTMLButtonElement;

    const cleanup = () => { document.removeEventListener('keydown', onKeyDown); overlay.remove(); };
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); cleanup(); } };
    document.addEventListener('keydown', onKeyDown);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) cleanup(); });
    cancelBtn.addEventListener('click', () => cleanup());

    form.addEventListener('submit', async (e) => {
      e.preventDefault(); errEl.style.display = 'none';
      if (!venue) { errEl.textContent = 'No hay un local activo asignado.'; errEl.style.display = 'block'; nameInput.focus(); return; }
      const name = nameInput.value.trim();
      if (!name) { errEl.textContent = 'El nombre del evento es requerido.'; errEl.style.display = 'block'; nameInput.focus(); return; }
      const dateValue = dateInput.value;
      if (!dateValue) { errEl.textContent = 'La fecha y hora son requeridas.'; errEl.style.display = 'block'; dateInput.focus(); return; }
      const dateParsed = new Date(dateValue);
      if (isNaN(dateParsed.getTime())) { errEl.textContent = 'La fecha indicada no es válida.'; errEl.style.display = 'block'; dateInput.focus(); return; }
      const tables = Math.max(1, parseInt(tablesInput.value, 10) || 1);
      const notes = notesInput.value.trim();
      const slug = this.makeSlug(name);
      const now = new Date().toISOString();
      const dayDateReadable = formatDateTime(dateParsed);

      const eventDoc: RondaEvent = {
        id: `rnd-${slug}-${Date.now().toString(36)}`,
        venueId: venue.id,
        venueName: venue.name,
        name,
        dayDate: dayDateReadable,
        scheduledAt: dateParsed.toISOString(),
        tables,
        tablesCount: tables,
        capacity: tables * 2,
        status: 'pending_approval',
        proposedBy: this.currentUser?.uid || this.currentUser?.email || 'host',
        proposedByName: this.currentUser?.name || venue.name,
        proposedAt: now,
        proposalNotes: notes || undefined
      } as RondaEvent;

      try {
        await DB.saveEvent(eventDoc);
        try { await DB.logAudit({ actor_uid: this.currentUser?.uid || 'host-admin', actor_type: 'host', entity_type: 'event', entity_id: eventDoc.id, action: 'night_proposed', new_state: { id: eventDoc.id, status: 'pending_approval', name, venueId: venue.id, scheduledAt: eventDoc.scheduledAt }, timestamp: now }); } catch (auditErr) { console.warn('[DB] Error writing audit log for night proposal:', auditErr); }
        notifications.showLegacyToast('✓ Propuesta enviada al equipo central de RONDA.');
        cleanup();
        const stage = document.getElementById('host-stage');
        if (stage) await this.renderNightsSection(stage);
      } catch (err: any) {
        console.error('[HostAdmin] Error guardando propuesta de noche:', err);
        errEl.textContent = 'No se pudo enviar la propuesta. Intenta nuevamente.';
        errEl.style.display = 'block';
      }
    });
  }

  /**
   * Despliega la carta de la noche (cócteles de cortesía + precio acordado) y
   * permite ajustar el precio de la consumición incluida.
   *
   * La carta vive en `event.menu` y el precio en `event.price`: ambos se
   * persisten en Firestore. Antes esta acción mostraba una lista fija con
   * markup que el diálogo escapaba (se veían las etiquetas `<br>`/`<b>`) y no
   * guardaba nada.
   */
  private async promptMenuCarta() {
    const event = this.currentEvent;
    if (!event) {
      await RondaDialog.alert({
        title: 'Sin noche activa',
        message: 'No hay una noche cargada para este local. Vuelve a abrir la consola.',
        icon: '⚠️',
        type: 'danger'
      });
      return;
    }

    const menu = normalizeNightMenu(event.menu);
    const price = event.price ?? menu.priceCop ?? this.getDrinkUnitPriceCop();
    const isPending = menu.pendingProposal?.status === 'pending';

    const wantsEdit = await RondaDialog.confirm({
      title: 'Carta de la Noche',
      message: buildNightMenuHtml(menu, price),
      icon: '🍸',
      html: true,
      confirmText: isPending ? '✏️ Editar Propuesta' : '✏️ Modificar Carta',
      cancelText: '✓ Cerrar'
    });
    if (!wantsEdit) return;

    openNightMenuEditorModal({
      event,
      requestedBy: this.currentUser?.email || this.currentUser?.uid || 'bar-admin',
      requestedByName: this.currentUser?.name || this.activeVenue?.name || undefined,
      onSubmitted: async (updatedEvent) => {
        this.currentEvent = updatedEvent;
        notifications.showLegacyToast('⏳ Propuesta de carta enviada al Superadmin para autorización.');
        this.renderSectionContent(this.currentSection);
      }
    });
  }

  private openCartaEditor() {
    const event = this.currentEvent;
    if (!event) {
      void RondaDialog.alert({
        title: 'Sin noche activa',
        message: 'No hay una noche cargada para este local. Vuelve a abrir la consola.',
        icon: '⚠️',
        type: 'danger'
      });
      return;
    }

    openNightMenuEditorModal({
      event,
      requestedBy: this.currentUser?.email || this.currentUser?.uid || 'bar-admin',
      requestedByName: this.currentUser?.name || this.activeVenue?.name || undefined,
      onSubmitted: async (updatedEvent) => {
        this.currentEvent = updatedEvent;
        notifications.showLegacyToast('⏳ Propuesta de carta enviada al Superadmin para autorización.');
        this.renderSectionContent(this.currentSection);
      }
    });
  }

  private formatCop(n: unknown): string {
    return formatCopSafe(n);
  }

  /** Sanitización contra inyección de fórmulas en CSV (CSV Injection). */
  private sanitizeCsvCell(value: unknown): string {
    const s = String(value == null ? '' : value);
    if (/^[=+\-@]/.test(s)) return "'" + s;
    return s;
  }

  private escapeCsvCell(value: unknown): string {
    const s = this.sanitizeCsvCell(value);
    if (/[",\n\r]/.test(s)) return '"' + String(s).replace(/"/g, '""') + '"';
    return s;
  }

  private exportAnalyticsCsv(data: {
    venue: string;
    date: string;
    attendees: number;
    capacity: number;
    occupancy: number;
    barTotal: number;
    avgConsumo: number;
  }) {
    const rows: string[][] = [
      ['RONDA - Informe de Resultados de Noche'],
      [],
      ['Local', 'Fecha', 'Asistentes', 'Capacidad', 'Ocupación Efectiva (%)', 'Total Barra (COP)', 'Consumo Medio por Asistente (COP)'],
      [data.venue, data.date, String(data.attendees), String(data.capacity), String(data.occupancy), String(data.barTotal), String(data.avgConsumo)],
      [],
      ['Fórmulas auditables:', 'Ocupación efectiva = (Asistentes reales / Capacidad) × 100', 'Consumo medio = Total Barra / Asistentes reales', 'Total Barra = suma de cierres enviados o conciliados', '', '', '']
    ];
    const csv = rows.map(r => r.map(c => this.escapeCsvCell(c)).join(',')).join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ronda-reporte-${(this.activeVenue?.id || 'local')}-${(this.currentEvent?.id || 'evento')}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    notifications.showLegacyToast('✓ Informe CSV exportado.');
  }
}

export const HostAdmin = new HostAdminController();
