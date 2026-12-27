import { DB } from './db.js';
import { Auth } from './auth.js';

import { downloadICSFile, escapeHtml } from './utils.js';
import { matchesSearchQuery, normalizeFilterText } from './utils/panel-filters.js';
import { sanitizeCocktailPhotoUrl } from './night-menu.js';
import { RondaDialog } from './dialog.js';
import { Payment } from './payment.js';
import { buildRondaEmailHtml, sendRondaEmailSafe } from './services/mailer.js';
import { isWompiEnabled, generateNequiReference, CONCIERGE_WHATSAPP } from './config/payment.js';
import { PrivacyPolicy } from './privacy-policy.js';
import notifications from './notifications.js';
import QRCode from 'qrcode';
import {
  VERIFICATION_METHOD_CATALOG,
  DEFAULT_OPERATOR_VERIFICATION_POLICY,
  loadOperatorVerificationPolicy,
  evaluateEventAdmission,
  getRequirementLabel,
  getCanonicalVerificationState,
  type VerificationPolicy
} from './verification-config.js';
// client.ts: Lógica del Cliente, Eventos, Carta de Tragos Bartender/Sommelier, Chat Temporal Seguro con Autodestrucción Misión Imposible

export interface DrinkOption {
  id: string;
  name: string;
  desc: string;
  type: 'cocktail' | 'wine' | 'mocktail';
  tag: string;
  img: string;
  emoji?: string;
}

export interface RondaEvent {
  id: string;
  name?: string;
  zone?: string;
  venueName: string;
  venueAddress: string;
  mapsUrl: string;
  dayDate: string;
  startIso: string;
  endIso: string;
  timeRange: string;
  roundsInfo: string;
  ageRange: string;
  drinkMenuTitle: string;
  drinkOptions: DrinkOption[];
  cocktailIncluded: string;
  cocktailDesc: string;
  cocktailImg: string;
  hostTips: string[];
  price: number;
  priceFormatted: string;
  priceSub: string;
  status: 'escaso' | 'ok' | 'lleno';
  statusLabel: string;
  chipClass: string;
  balanceTag: string;
  balancePercent1: number;
  balancePercent2: number;
  registeredText: string;
  neededText: string;
  tableNumber: string;
  tablesCount?: number;
  bookingCode: string;
  verificationPolicy?: VerificationPolicy;
}

export let RONDA_EVENTS: RondaEvent[] = [];

class ClientAppService {
  currentEvent: any = null;
  selectedEvent: RondaEvent | null = null;
  selectedDrink: DrinkOption | null = null;
  unsubscribe: any = null;
  unsubscribeLive: any = null;
  unsubscribeUser: (() => void) | null = null;
  private subscribedUserUid: string | null = null;
  subscribedEventId: string | null = null;
  timerInterval: any = null;
  countdownInterval: any = null;
  private roundEndsAt: number = 0;
  private lastUpdateTime: number = 0;
  chatMessages: { id: string; sender: 'me' | 'partner'; text: string; time: string; timestamp: number }[] = [];
  activeChatId: string | null = null;
  activeChatPartnerUid: string | null = null;
  activeChatPartnerName: string = '';
  chatUnsub: (() => void) | null = null;
  chatReadyPromise: Promise<void> | null = null;
  eventsLoaded = false;
  eventsLoading = false;
  private eventsPromise: Promise<void> | null = null;
  operatorPolicy: VerificationPolicy = DEFAULT_OPERATOR_VERIFICATION_POLICY;
  filterZone = 'all';
  filterStatus: 'all' | 'available' | 'waitlist' = 'all';
  searchQuery = '';
  private activeResBannerTimer: number | null = null;
  private activeResBannerHidden = false;

  getMyCurrentMatch(user: any = Auth.currentUser) {
    if (!this.currentEvent?.activeMatches || !user) return null;
    return this.currentEvent.activeMatches.find((m: any) => m.p1.uid === user.uid || m.p2.uid === user.uid) || null;
  }

  constructor() {
    addEventListener('auth:login', (e: any) => {
      if (e.detail?.uid) {
        this.subscribeToCurrentUser(e.detail);
      }
      if (e.detail.role === 'client') {
        this.initClientDashboard(e.detail);
      }
    });
    
    addEventListener('auth:logout', () => {
      if (this.unsubscribe) this.unsubscribe();
      if (this.unsubscribeLive) this.unsubscribeLive();
      if (this.unsubscribeUser) {
        this.unsubscribeUser();
        this.unsubscribeUser = null;
        this.subscribedUserUid = null;
      }
      if (this.chatUnsub) {
        this.chatUnsub();
        this.chatUnsub = null;
      }
      this.activeChatId = null;
      this.stopTimer();
      this.stopCountdown();
      this.selectedEvent = null;
      this.activeResBannerHidden = false;
      if (this.activeResBannerTimer) {
        clearTimeout(this.activeResBannerTimer);
        this.activeResBannerTimer = null;
      }
    });

    this.setupModalListeners();
  }

  renderFinishedView() {
    // Stub: renderizado de vista de noche finalizada
  }

  renderRestingView(user: any) {
    // Stub: renderizado de vista de descanso en barra
  }

  setupModalListeners() {
    document.getElementById('btn-event-detail-close')?.addEventListener('click', () => {
      this.closeEventModal();
    });

    document.getElementById('btn-continue-exploring-events')?.addEventListener('click', () => {
      this.closeEventModal();
    });

    // Filtros interactivos del catálogo de eventos
    const searchInput = document.getElementById('catalog-search-input') as HTMLInputElement | null;
    searchInput?.addEventListener('input', () => {
      this.searchQuery = searchInput.value.trim().toLowerCase();
      this.renderDiscoveryFeed();
    });

    const statusSelect = document.getElementById('catalog-filter-status') as HTMLSelectElement | null;
    statusSelect?.addEventListener('change', () => {
      this.filterStatus = (statusSelect.value as 'all' | 'available' | 'waitlist') || 'all';
      this.renderDiscoveryFeed();
    });

    document.querySelectorAll('.catalog-zone-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        const zone = pill.getAttribute('data-zone') || 'all';
        this.filterZone = zone;
        document.querySelectorAll('.catalog-zone-pill').forEach((p) => {
          p.className = p.getAttribute('data-zone') === zone
            ? 'chip ambar catalog-zone-pill'
            : 'chip gris catalog-zone-pill';
        });
        this.renderDiscoveryFeed();
      });
    });

    document.getElementById('btn-manage-reservations-close')?.addEventListener('click', () => {
      this.closeManageReservationsModal();
    });

    document.getElementById('btn-confirm-event-booking')?.addEventListener('click', async () => {
      await this.confirmBooking();
    });

    document.getElementById('btn-client-back-feed')?.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('view:switch', { detail: 'view-lobby' }));
    });

    document.getElementById('btn-temporal-chat-close')?.addEventListener('click', () => {
      if (this.chatUnsub) {
        this.chatUnsub();
        this.chatUnsub = null;
      }
      this.activeChatId = null;
      const modal = document.getElementById('modal-temporal-chat');
      if (modal) modal.classList.remove('active');
    });

    // Botón de votación - previene doble voto
let hasVotedThisRound = false;

document.getElementById('btn-chat-send')?.addEventListener('click', () => {
      this.handleSendChatMessage();
    });

    document.getElementById('input-chat-msg')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        this.handleSendChatMessage();
      }
    });

    document.getElementById('btn-chat-plan-2nd-date')?.addEventListener('click', async () => {
      const user = Auth.currentUser;
      const venueName = user?.postEventState?.venueName || 'CARONTE Cocktail Bar';
      
      const confirmed = await RondaDialog.confirm({
        title: 'Coordinar 2ª Cita con -25%',
        message: `¿Deseas activar tu reserva especial de 2ª Cita en ${venueName} con -25% de descuento en carta para este Viernes a las 20:30?`,
        icon: '🍸',
        confirmText: '✓ Activar Reserva Especial',
        cancelText: '✕ Pensarlo Más Tarde'
      });

      if (confirmed && user && user.postEventState) {
        user.postEventState.secondDateBooking = {
          venueName,
          date: 'Próximo Fin de Semana',
          time: '20:30',
          discountCode: 'RONDA-2DATE-25',
          status: 'confirmed'
        };

        const confirmationText = `🎉 ¡Segunda cita confirmada por RONDA! Tenemos reservada nuestra mesa para 2 en ${venueName} con -25% de descuento el Viernes a las 20:30. ¡Nos vemos allá! 🍸`;
        if (this.activeChatId) {
          try {
            await DB.sendChatMessage(this.activeChatId, user.uid, confirmationText);
          } catch (err) {
            console.warn('[Chat] No se pudo enviar confirmación al chat compartido:', err);
          }
        }
        await DB.updateUserProfile(user.uid, { postEventState: user.postEventState });

        this.renderChatStream();
        this.showToast('🍸 ¡Segunda cita agendada con éxito!');
        
        if (this.chatUnsub) {
          this.chatUnsub();
          this.chatUnsub = null;
        }
        this.activeChatId = null;
        document.getElementById('modal-temporal-chat')?.classList.remove('active');
        this.renderClientView();
      }
    });
  }

  openManageReservationsModal() {
    this.renderManageReservationsModal();
    const modal = document.getElementById('modal-manage-reservations');
    if (modal) modal.classList.add('active');
  }

  closeManageReservationsModal() {
    const modal = document.getElementById('modal-manage-reservations');
    if (modal) modal.classList.remove('active');
  }

  renderManageReservationsModal() {
    const container = document.getElementById('manage-reservations-content');
    if (!container) return;

    const user = Auth.currentUser;
    if (!user) {
      container.innerHTML = `<p style="text-align: center; color: var(--humo); font-size: 13px;">Inicia sesión para ver tus reservas.</p>`;
      return;
    }

    const res = user.activeReservation;
    const waitlist = user.activeWaitlist;

    let html = '';

    if (res) {
      html += `
        <div style="margin-bottom: 20px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <p style="font-size: 11px; font-family: var(--font-mono); color: var(--luz); text-transform: uppercase; font-weight: 700; margin: 0; letter-spacing: 0.08em;">
              🎟️ RESERVA PRÓXIMA ACTIVA
            </p>
            <span class="chip ${res.status === 'checked_in' ? 'verde' : 'ambar'}" style="font-size: 9.5px; padding: 2px 8px;">
              ${res.status === 'checked_in' ? 'En Barra' : 'Confirmada'}
            </span>
          </div>

          <div style="background: rgba(243,237,226,.05); border: 1px solid var(--linea); border-radius: 16px; padding: 16px; margin-bottom: 14px;">
            <h4 style="font-family: var(--font-display); font-size: 20px; color: var(--papel); margin: 0 0 4px;">${res.venueName}</h4>
            <p style="font-family: var(--font-mono); font-size: 11px; color: var(--luz); margin: 0 0 8px;">${res.dayDate}</p>
            <p style="font-size: 11.5px; color: var(--humo); margin: 0 0 12px;">📍 ${res.venueAddress}</p>
            
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; font-size: 11.5px; margin-bottom: 14px; background: rgba(0,0,0,0.25); padding: 10px 12px; border-radius: 10px;">
              <div><span style="color: var(--humo);">Mesa:</span> <b style="color: var(--papel);">${res.tableNumber}</b></div>
              <div><span style="color: var(--humo);">Código:</span> <b style="color: var(--luz);">${res.bookingCode}</b></div>
            </div>

            <!-- Acciones de Gestión -->
            <div style="display: flex; flex-direction: column; gap: 8px;">
              <button id="btn-mgr-view-ticket" class="btn ambar" style="font-size: 12px; font-weight: 700; padding: 10px; display: flex; align-items: center; justify-content: center; gap: 6px;">
                🎟️ Ver Pasaporte QR / Ticket
              </button>
              
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
                <a href="${res.mapsUrl || '#'}" target="_blank" class="btn" style="text-decoration: none; text-align: center; font-size: 11px; padding: 9px; background: rgba(243,237,226,.06); border-color: var(--linea);">
                  📍 Maps / Waze
                </a>
                <button id="btn-mgr-calendar" class="btn" style="font-size: 11px; padding: 9px; background: rgba(243,237,226,.06); border-color: var(--linea);">
                  📅 Calendario
                </button>
              </div>

              <!-- Cambiar Sala / Fecha -->
              <div id="box-change-venue" style="margin-top: 6px; border-top: 1px dashed var(--linea); padding-top: 10px;">
                <label style="font-size: 11px; color: var(--humo); font-family: var(--font-mono); display: block; margin-bottom: 6px;">🔄 Cambiar de Sala o Fecha (Sin costo):</label>
                <div style="display: flex; gap: 8px;">
                  <select id="select-change-event" class="ronda-input-premium" style="margin-bottom: 0; font-size: 11.5px; padding: 8px 10px; flex: 1;">
                    ${RONDA_EVENTS.filter(e => e.id !== res.eventId && e.status !== 'lleno').map(e => `
                      <option value="${e.id}">${e.venueName} (${e.dayDate.split('·')[0].trim()})</option>
                    `).join('')}
                  </select>
                  <button id="btn-submit-change-event" class="btn" style="font-size: 11px; padding: 8px 12px; font-weight: 700; border-color: var(--luz); color: var(--luz); white-space: nowrap;">
                    Cambiar
                  </button>
                </div>
              </div>

              <!-- Cancelar Reserva -->
              <button id="btn-mgr-cancel-res" class="btn" style="font-size: 11px; color: #f08ca8; background: rgba(155,39,72,.12); border-color: var(--vino); padding: 9px; margin-top: 4px; font-weight: 600;">
                ❌ Cancelar Reserva (Sin Strike)
              </button>
            </div>
          </div>
        </div>
      `;
    } else if (waitlist) {
      html += `
        <div style="background: rgba(240,168,48,.08); border: 1px dashed rgba(240,168,48,.35); border-radius: 16px; padding: 16px; margin-bottom: 16px; text-align: center;">
          <div style="font-size: 32px; margin-bottom: 6px;">⏳</div>
          <h4 style="font-family: var(--font-display); font-size: 18px; margin: 0 0 4px; color: var(--papel);">${waitlist.venueName}</h4>
          <span class="chip ambar" style="font-size: 10px; margin-bottom: 10px;">Turno #${waitlist.position} en Lista de Espera</span>
          <p style="font-size: 12px; color: var(--humo); line-height: 1.4; margin: 8px 0 14px;">Te notificaremos en cuanto se abra una mesa en la sala.</p>
          <button id="btn-mgr-leave-wl" class="btn" style="font-size: 11px; color: var(--humo); border-color: var(--linea); padding: 8px 14px;">
            Salir de la Lista
          </button>
        </div>
      `;
    } else {
      html += `
        <div style="text-align: center; padding: 30px 16px; background: rgba(243,237,226,.04); border-radius: 16px; border: 1px solid var(--linea); margin-bottom: 16px;">
          <div style="font-size: 36px; margin-bottom: 8px;">🎟️</div>
          <h4 style="font-family: var(--font-display); font-size: 20px; margin: 0 0 6px; color: var(--papel);">No tienes reservas activas</h4>
          <p style="font-size: 12px; color: var(--humo); margin: 0 0 18px; line-height: 1.45;">
            Explora las noches de speed dating programadas de esta semana en Bogotá.
          </p>
          <button id="btn-mgr-go-discovery" class="btn ambar" style="font-size: 12px; font-weight: 700; padding: 12px 20px;">
            Explorar Cartelera de Eventos
          </button>
        </div>
      `;
    }

    // Historial de Citas Pasadas
    const pastList = (user as any).reservationsHistory || [];
    html += `
      <div style="border-top: 1px solid var(--linea); padding-top: 14px; margin-top: 14px;">
        <p style="font-size: 11px; font-family: var(--font-mono); color: var(--humo); text-transform: uppercase; font-weight: 700; margin: 0 0 10px; letter-spacing: 0.08em;">
          🏛️ HISTORIAL DE CITAS PASADAS
        </p>
        ${pastList.length === 0 ? `
          <p style="font-size: 11.5px; color: var(--humo); font-style: italic; margin: 0;">
            Aún no has participado en citas anteriores. Tu historial se construirá con tus asistencias en sala.
          </p>
        ` : pastList.map((past: any) => `
          <div style="background: rgba(243,237,226,.03); border: 1px solid var(--linea); border-radius: 12px; padding: 12px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <div>
              <b style="font-size: 12px; color: var(--papel); display: block;">${past.venueName}</b>
              <span style="font-size: 10.5px; color: var(--humo);">${past.dayDate} · Mesa ${past.tableNumber}</span>
            </div>
            <span class="chip verde" style="font-size: 9px; padding: 2px 6px;">Completada</span>
          </div>
        `).join('')}
      </div>
    `;

    container.innerHTML = html;

    document.getElementById('btn-mgr-view-ticket')?.addEventListener('click', () => {
      this.closeManageReservationsModal();
      window.dispatchEvent(new CustomEvent('view:switch', { detail: 'view-client' }));
      this.renderClientView();
    });

    document.getElementById('btn-mgr-calendar')?.addEventListener('click', () => {
      if (!res) return;
      const start = new Date(Date.now() + 86400000);
      const end = new Date(start.getTime() + 105 * 60000);
      downloadICSFile(
        `Cita RONDA en ${res.venueName}`,
        `Tu reserva confirmada (${res.bookingCode}). Mesa de salida: ${res.tableNumber}. Cóctel: ${res.cocktailName}.`,
        res.venueAddress,
        start,
        end
      );
      this.showToast('📅 Archivo de calendario descargado');
    });

    document.getElementById('btn-submit-change-event')?.addEventListener('click', async () => {
      const select = document.getElementById('select-change-event') as HTMLSelectElement;
      if (!select || !select.value) return;
      const newEvt = RONDA_EVENTS.find(e => e.id === select.value);
      if (!newEvt) return;

      const confirmed = await RondaDialog.confirm({
        title: 'Cambiar de Sala o Fecha',
        message: `¿Deseas transferir tu reserva a ${newEvt.venueName} (${newEvt.dayDate}) sin ningún costo adicional?`,
        icon: '🔄',
        confirmText: '✓ Transferir Reserva',
        cancelText: '✕ Mantener Actual'
      });

      if (confirmed) {
        user.activeEventId = newEvt.id;
        user.activeReservation = {
          eventId: newEvt.id,
          venueName: newEvt.venueName,
          venueAddress: newEvt.venueAddress,
          mapsUrl: newEvt.mapsUrl,
          dayDate: newEvt.dayDate,
          tableNumber: newEvt.tableNumber,
          cocktailName: newEvt.cocktailIncluded,
          cocktailDesc: newEvt.cocktailDesc,
          cocktailImg: newEvt.cocktailImg,
          bookingCode: newEvt.bookingCode,
          priceFormatted: newEvt.priceFormatted,
          hostTips: newEvt.hostTips,
          status: 'confirmed'
        };
        await DB.updateUserProfile(user.uid, { activeEventId: user.activeEventId, activeReservation: user.activeReservation });
        this.showToast(`¡Reserva cambiada con éxito a ${newEvt.venueName}!`);
        this.renderManageReservationsModal();
        this.renderDiscoveryFeed();
      }
    });

    document.getElementById('btn-mgr-cancel-res')?.addEventListener('click', async () => {
      const confirmed = await RondaDialog.confirm({
        title: 'Cancelar Reserva',
        message: '¿Estás seguro de cancelar tu reserva? Tu cupo se liberará para la lista de espera y tu crédito quedará guardado 100% para tu siguiente cita sin ningún strike.',
        icon: '⚠️',
        type: 'danger',
        confirmText: '✓ Cancelar Reserva',
        cancelText: '✕ No Cancelar'
      });

      if (confirmed) {
        delete user.activeReservation;
        delete user.activeEventId;
        await DB.updateUserProfile(user.uid, { activeReservation: null, activeEventId: null });
        this.showToast('Reserva cancelada. Crédito disponible para tu siguiente cita.');
        this.renderManageReservationsModal();
        this.renderDiscoveryFeed();
      }
    });

    document.getElementById('btn-mgr-leave-wl')?.addEventListener('click', async () => {
      delete user.activeWaitlist;
      await DB.updateUserProfile(user.uid, { activeWaitlist: null });
      this.showToast('Has salido de la lista de espera.');
      this.renderManageReservationsModal();
      this.renderDiscoveryFeed();
    });

    document.getElementById('btn-mgr-go-discovery')?.addEventListener('click', () => {
      this.closeManageReservationsModal();
      window.dispatchEvent(new CustomEvent('view:switch', { detail: 'view-lobby' }));
    });
  }

  async ensureEventsLoaded(force = false): Promise<void> {
    if (this.eventsLoaded && !force) return;
    if (this.eventsPromise && !force) return this.eventsPromise;
    this.eventsLoading = true;
    this.eventsPromise = (async () => {
      try {
        const [, policy] = await Promise.all([
          this.loadEvents(),
          loadOperatorVerificationPolicy(force)
        ]);
        this.operatorPolicy = policy;
        this.eventsLoaded = true;
      } finally {
        this.eventsLoading = false;
        this.eventsPromise = null;
      }
    })();
    return this.eventsPromise;
  }

  async init() {
    await this.ensureEventsLoaded();
    const user = Auth.currentUser;
    if (user) {
      this.initClientDashboard(user);
    } else {
      this.renderDiscoveryFeed();
    }
  }

  async loadEvents() {
    try {
      const dynamicEvents = await DB.getUpcomingEvents();
      if (dynamicEvents && dynamicEvents.length > 0) {
        dynamicEvents.forEach(dbEvt => {
          const menuCocktails = Array.isArray(dbEvt.menu?.cocktails) && dbEvt.menu.cocktails.length > 0
            ? dbEvt.menu.cocktails
            : null;
          const mappedMenuOptions: DrinkOption[] | null = menuCocktails
            ? menuCocktails.map((c: any, idx: number) => ({
                id: `menu-opt-${idx}`,
                name: String(c.name || 'Cóctel de Cortesía'),
                desc: String(c.ingredients || 'Bebida de cortesía confirmada para la sala.'),
                type: /sin alcohol|mocktail|cero/i.test(`${c.name || ''} ${c.ingredients || ''}`) ? 'mocktail' : 'cocktail',
                tag: 'Cortesía',
                emoji: c.emoji || '🍸',
                img: sanitizeCocktailPhotoUrl(c.photoUrl) || '/assets/coctel-negroni.svg'
              }))
            : null;

          const participantsCount = Array.isArray(dbEvt.participants) ? dbEvt.participants.length : 0;
          const tablesCount = Number(dbEvt.tables || dbEvt.tablesCount || 10);
          const capacity = Number(dbEvt.capacity || tablesCount * 2);
          const remaining = Math.max(0, capacity - participantsCount);
          const isFull = dbEvt.status === 'lleno' || (capacity > 0 && remaining === 0);
          const isScarce = !isFull && remaining <= 6;
          const computedStatus: 'escaso' | 'ok' | 'lleno' = isFull ? 'lleno' : (isScarce ? 'escaso' : 'ok');
          const pct1 = capacity > 0 ? Math.min(100, Math.max(18, Math.round((participantsCount / capacity) * 100))) : 50;

          const existing = RONDA_EVENTS.find(e => e.id === dbEvt.id);
          if (existing) {
            Object.assign(existing, dbEvt);
            existing.status = computedStatus;
            existing.statusLabel = isFull ? 'Lista de espera' : (isScarce ? `Últimos ${remaining} cupos` : 'Cupos disponibles');
            existing.chipClass = isFull ? 'gris' : (isScarce ? 'ambar' : 'verde');
            if (mappedMenuOptions) {
              existing.drinkOptions = mappedMenuOptions;
              existing.cocktailIncluded = mappedMenuOptions[0].name;
              existing.cocktailDesc = mappedMenuOptions[0].desc;
            }
            if (typeof dbEvt.price === 'number' && dbEvt.price > 0) {
              existing.priceFormatted = `$${dbEvt.price.toLocaleString('es-CO')}`;
            }
          } else {
            const fallbackOptions: DrinkOption[] = [{
              id: 'opt-generic',
              name: 'Cóctel de la Casa',
              desc: 'Bebida premium seleccionada por el bartender.',
              type: 'cocktail',
              tag: 'Firma',
              img: '/assets/coctel-negroni.svg'
            }];
            const drinkOptions = mappedMenuOptions || fallbackOptions;
            const zoneLabel = dbEvt.zone || 'Zona G · Bogotá';
            RONDA_EVENTS.push({
              ...dbEvt,
              zone: zoneLabel,
              venueName: dbEvt.venueName || dbEvt.name || 'Local Aliado RONDA',
              venueAddress: dbEvt.venueAddress || `${zoneLabel} (ubicación exacta confirmada en tu pase)`,
              mapsUrl: dbEvt.mapsUrl || 'https://maps.google.com/?q=Bogota+Zona+G',
              dayDate: dbEvt.dayDate || 'Próxima Noche · 20:00',
              timeRange: dbEvt.timeRange || '20:00 a 21:45',
              roundsInfo: dbEvt.roundsInfo || `${tablesCount} mesas · 9 citas de 6 min`,
              ageRange: dbEvt.ageRange || '25–38 años',
              drinkMenuTitle: '🍸 CARTA DE AUTOR INCLUIDA',
              drinkOptions,
              cocktailIncluded: drinkOptions[0].name,
              cocktailDesc: drinkOptions[0].desc,
              cocktailImg: '/assets/coctel-negroni.svg',
              hostTips: Array.isArray(dbEvt.hostTips) && dbEvt.hostTips.length > 0
                ? dbEvt.hostTips
                : ['👔 Dress Code: Casual elegante.', '⏰ Llegada: 15 minutos antes de las 20:00.'],
              price: Number(dbEvt.price || 55000),
              priceFormatted: `$${Number(dbEvt.price || 55000).toLocaleString('es-CO')}`,
              priceSub: isFull ? 'Lista de espera prioritaria' : `${remaining} cupos disponibles`,
              status: computedStatus,
              statusLabel: isFull ? 'Lista de espera' : (isScarce ? `Últimos ${remaining} cupos` : 'Cupos disponibles'),
              chipClass: isFull ? 'gris' : (isScarce ? 'ambar' : 'verde'),
              balanceTag: 'Equilibrio 1:1 activo',
              balancePercent1: pct1,
              balancePercent2: 100 - pct1,
              registeredText: `${participantsCount} confirmados`,
              neededText: isFull ? 'Aforo completo' : `${remaining} cupos libres`,
              tableNumber: '01',
              tablesCount,
              bookingCode: `#RND-${String(dbEvt.id).slice(-4).toUpperCase()}`
            } as unknown as RondaEvent);
          }
        });
      }
    } catch (err) {
      console.error("Error loading events", err);
    }
  }

  subscribeToActiveEvent(user: any) {
    const eventId = user?.activeEventId || user?.activeReservation?.eventId;
    if (!eventId) return;
    // Blindaje Día del Evento: sin check-in válido no se activa la suscripción en vivo (rondas en vivo).
    const res = user?.activeReservation;
    if (res && !this.hasValidCheckIn(res, user)) return;
    
    // Si el eventId cambió, desuscribir el listener anterior
    if (this.subscribedEventId !== eventId && this.unsubscribeLive) {
      this.unsubscribeLive();
    }
    
    // Guarda el eventId subscribed
    this.subscribedEventId = eventId;
    
    console.log("[Client] Suscribiéndose en vivo al evento:", eventId);
    this.unsubscribeLive = DB.subscribeToEvent(eventId, (data) => {
      this.currentEvent = data;
      this.renderClientView();
    });
  }

  subscribeToCurrentUser(user: any) {
    const uid = user?.uid;
    if (!uid) return;
    if (this.subscribedUserUid === uid && this.unsubscribeUser) return;

    if (this.unsubscribeUser) {
      this.unsubscribeUser();
      this.unsubscribeUser = null;
    }

    this.subscribedUserUid = uid;
    this.unsubscribeUser = DB.subscribeToUser(uid, (freshUser) => {
      const prev = Auth.currentUser;
      const wasPending = Boolean(prev?.paymentPending);
      const wasCheckedIn = this.hasValidCheckIn(prev?.activeReservation, prev);
      const isNowApproved = !freshUser.paymentPending && Boolean(freshUser.hasTicket) && freshUser.paymentStatus === 'approved';
      const isNowRejected = !freshUser.paymentPending && freshUser.paymentStatus === 'rejected';
      const isNowCheckedIn = this.hasValidCheckIn(freshUser.activeReservation, freshUser);

      if (Auth.currentUser && Auth.currentUser.uid === uid) {
        Object.assign(Auth.currentUser, freshUser);
      } else {
        Auth.currentUser = freshUser;
      }

      if (wasPending && isNowApproved) {
        this.showToast('✅ ¡Tu pago Nequi fue aprobado! Tu cupo está confirmado.');
      } else if (wasPending && isNowRejected) {
        const reason = freshUser.paymentRejectionReason ? ` (${freshUser.paymentRejectionReason})` : '';
        this.showToast(`⚠️ Tu comprobante Nequi fue rechazado${reason}. Reenvía tu comprobante.`);
      }

      if (!wasCheckedIn && isNowCheckedIn) {
        this.showToast('✅ ¡Check-in validado en puerta! Tu pasaporte y acceso a sala están activos.');
        this.subscribeToActiveEvent(Auth.currentUser);
      }

      this.renderOnboardingPassport(Auth.currentUser);
      this.renderDiscoveryFeed();

      if (Auth.currentUser?.activeReservation && !Auth.currentUser?.postEventState) {
        void notifications.syncEventReminders(
          uid,
          Auth.currentUser.activeReservation,
          this.currentEvent?.startIso
        );
      }

      const clientView = document.getElementById('view-client');
      if (clientView?.classList.contains('on')) {
        this.renderClientView();
      }

      window.dispatchEvent(new CustomEvent('user:updated', { detail: Auth.currentUser }));
    }, (err) => {
      console.warn('[Client] Error en suscripción en tiempo real del usuario:', err);
    });
  }

  async initClientDashboard(user: any) {
    console.log("Iniciando Dashboard Cliente...", user);
    this.subscribeToCurrentUser(user);

    if (user?.postEventState && !user.satisfactionFeedback) {
      const evKey = `ronda_verdict_prompted_${user.uid}_${user.postEventState.eventId || 'last'}`;
      if (!sessionStorage.getItem(evKey)) {
        sessionStorage.setItem(evKey, '1');
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent('satisfaction:open'));
        }, 600);
      }
    }
    
    const resStatusEl = document.getElementById('client-reservation-status');
    if (resStatusEl) {
      resStatusEl.style.display = user.postEventState ? 'none' : 'inline-flex';
    }

    if (user.postEventState) {
      this.renderClientView();
      return;
    }
    const res = user.activeReservation;
    if (res) {
      void notifications.syncEventReminders(user.uid, res, this.currentEvent?.startIso);
    }
    // Blindaje Día del Evento: sin check-in válido no se habilitan rondas en vivo ni votación.
    if (res && !this.hasValidCheckIn(res, user)) {
      this.renderCheckInPendingView(res);
      return;
    }
    if (res || user.activeEventId) {
      this.renderClientView();
      this.subscribeToActiveEvent(user);
      return;
    }
    
    // Sincronizar roundEndsAt al iniciar si el evento ya está en progreso
    if (this.currentEvent?.roundEndsAt && this.currentEvent.roundEndsAt > Date.now()) {
      this.roundEndsAt = this.currentEvent.roundEndsAt;
    }

    if (user.activeWaitlist) {
      this.renderWaitlistView(user.activeWaitlist);
      return;
    }

    this.renderDiscoveryFeed();
  }

  renderOnboardingPassport(user: any) {
    const container = document.getElementById('onboarding-passport-container');
    if (!container) return;

    // Visitante anónimo: no mostrar banners ni pedir datos durante la exploración
    if (!user) {
      container.innerHTML = '';
      container.style.display = 'none';
      return;
    }

    const verif = getCanonicalVerificationState(user);
    if (verif.state === 'approved') {
      container.innerHTML = '';
      container.style.display = 'none';
      return;
    }

    container.style.display = 'block';
    container.innerHTML = `
      <div class="passport-status-card">
        <div class="passport-status-body">
          <div class="passport-status-head">
            <b style="font-size: 13px; color: var(--papel);">Hola, ${escapeHtml((user.name || 'Invitado').split(' ')[0])}</b>
            <span class="chip ${verif.chipClass} passport-status-chip">🛡️ ${escapeHtml(verif.label)}</span>
          </div>
          <span class="passport-status-desc">
            ${escapeHtml(verif.description)}
          </span>
        </div>
        <div class="passport-status-actions">
          <button type="button" id="btn-passport-open-profile" class="btn" style="border-color: var(--linea);">
            Perfil
          </button>
          <button type="button" id="btn-passport-m3" class="btn ambar" style="font-weight: 700;">
            ${verif.state === 'pending' ? 'Estado ⏳' : 'Verificación ▶'}
          </button>
        </div>
      </div>
    `;
    document.getElementById('btn-passport-open-profile')?.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('view:switch', { detail: 'view-profile' }));
    });

    document.getElementById('btn-passport-m3')?.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('verification:open'));
    });
  }

  private setLobbyCatalogChromeVisible(visible: boolean) {
    const header = document.querySelector('#view-lobby .cab-pant') as HTMLElement | null;
    const filters = document.getElementById('catalog-filters-bar');
    if (header) header.style.display = visible ? 'flex' : 'none';
    if (filters) filters.style.display = visible ? 'flex' : 'none';
  }

  renderDiscoveryFeed() {
    const feed = document.getElementById('discovery-feed');
    if (!feed) return;

    let html = '';
    const user = Auth.currentUser;

    this.renderOnboardingPassport(user);

    if (user?.postEventState && !user.postEventState.isRevealed) {
      this.setLobbyCatalogChromeVisible(false);
      feed.innerHTML = `
        <div style="text-align: center; padding: 40px 20px; background: rgba(14,9,18,0.7); border: 1px solid var(--linea); border-radius: 16px; margin-top: 20px;">
          <span style="font-size: 48px; display: block; margin-bottom: 16px;">⏳</span>
          <h2 style="font-family: var(--font-display); font-size: 22px; color: var(--papel); margin: 0 0 8px;">Cartelera Bloqueada</h2>
          <p style="font-size: 13px; color: var(--humo); line-height: 1.5; margin: 0 0 24px;">
            La cartelera de próximos eventos se desbloqueará una vez abras tu sobre de afinidades.
          </p>
          <button id="btn-go-to-envelope" class="btn ambar" style="padding: 12px 24px; font-weight: 700; border-radius: 999px; width: 100%;">
            💌 Ir a mi sobre (10:00 AM)
          </button>
        </div>
      `;
      document.getElementById('btn-go-to-envelope')?.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('view:switch', { detail: 'view-client' }));
      });
      return;
    }

    const hasActivePostEventChats = Boolean(
      user?.postEventState?.isRevealed &&
      Array.isArray(user.postEventState.matches) &&
      user.postEventState.matches.length > 0 &&
      (!user.postEventState.chatExpiresAtIso || new Date(user.postEventState.chatExpiresAtIso).getTime() > Date.now())
    );

    if (hasActivePostEventChats && user?.postEventState) {
      this.setLobbyCatalogChromeVisible(false);
      const mCount = user.postEventState.matches.length;
      feed.innerHTML = `
        <div style="text-align: center; padding: 36px 20px; background: rgba(14,9,18,0.75); border: 1px solid rgba(240,168,48,0.35); border-radius: 18px; margin-top: 16px;">
          <span style="font-size: 44px; display: block; margin-bottom: 14px;">💌</span>
          <span class="chip ambar" style="font-size: 10px; padding: 3px 10px; margin-bottom: 10px; display: inline-block;">CHAT ACTIVO (48H)</span>
          <h2 style="font-family: var(--font-display); font-size: 22px; color: var(--papel); margin: 0 0 8px;">
            ${mCount === 1 ? 'Tienes 1 Match Mutuo activo' : `Tienes ${mCount} Matches Mutuos activos`}
          </h2>
          <p style="font-size: 13px; color: var(--humo); line-height: 1.5; margin: 0 auto 22px; max-width: 320px;">
            La cartelera de próximos eventos permanece oculta mientras tus conversaciones de <b>${escapeHtml(user.postEventState.venueName || 'Noche RONDA')}</b> estén activas.
          </p>
          <button id="btn-feed-open-day-after" class="btn ambar" style="padding: 12px 24px; font-weight: 700; border-radius: 999px; width: 100%; max-width: 320px;">
            💬 Ir a mis Chats y Matches
          </button>
        </div>
      `;
      document.getElementById('btn-feed-open-day-after')?.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('view:switch', { detail: 'view-client' }));
      });
      return;
    }

    this.setLobbyCatalogChromeVisible(true);

    const hasActiveBooking = Boolean(user?.activeReservation);
    if (user?.uid) {
      this.subscribeToCurrentUser(user);
    }

    // Manejo de estados de sala: descanso o finalizada
    if (this.currentEvent?.status === 'finished') {
      // Renderizar vista de "Noche Finalizada" - detener timer
      this.stopTimer();
      this.stopCountdown();
      this.renderFinishedView();
      return;
    }

    if (this.currentEvent?.status === 'in_progress' && this.currentEvent.resting && this.currentEvent.resting.includes(user?.uid)) {
      // Renderizar tarjeta de "Descanso en Barra" - timer sincronizado a roundEndsAt
      this.renderRestingView(user);
      return;
    }

    const paymentPending = Boolean(user?.paymentPending && !user?.hasTicket);

    if (paymentPending && user?.paymentReference) {
      html += `
        <div class="feed-status-card is-pending">
          <div class="feed-status-header">
            <span class="kicker">⏳ Pago Nequi en verificación manual</span>
            <b class="title">Referencia: ${escapeHtml(user.paymentReference || '')}</b>
            <span class="subtitle">Tu cupo queda reservado mientras validamos tu transferencia.</span>
          </div>
          <div class="feed-status-actions">
            <button id="btn-feed-resubmit-nequi" class="btn ambar">Reenviar comprobante</button>
            <button id="btn-feed-wa-nequi" class="btn">Soporte WhatsApp</button>
          </div>
        </div>
      `;
    }

    if (hasActiveBooking && !this.activeResBannerHidden) {
      const r = user!.activeReservation!;
      html += `
        <div id="feed-active-res-banner" class="feed-status-card is-confirmed feed-status-card--compact" style="transition: opacity 0.35s ease, transform 0.35s ease;">
          <div class="feed-status-header">
            <span class="kicker">🎟️ RESERVA CONFIRMADA</span>
            <b class="title">${escapeHtml(r.venueName)}</b>
            <span class="subtitle">${escapeHtml(r.dayDate.split('·')[0].trim())} · Mesa ${escapeHtml(r.tableNumber)}</span>
          </div>
          <div class="feed-status-actions">
            <button id="btn-feed-manage-res" class="btn ambar">Gestionar</button>
          </div>
        </div>
      `;
      if (!this.activeResBannerTimer) {
        this.activeResBannerTimer = window.setTimeout(() => {
          this.activeResBannerHidden = true;
          this.activeResBannerTimer = null;
          const bannerEl = document.getElementById('feed-active-res-banner');
          if (bannerEl) {
            bannerEl.style.opacity = '0';
            bannerEl.style.transform = 'translateY(-6px)';
            setTimeout(() => bannerEl.remove(), 350);
          }
        }, 30000);
      }
    }

    const countChip = document.getElementById('catalog-count-chip');

    if (!this.eventsLoaded && !this.eventsLoading) {
      void this.ensureEventsLoaded().then(() => this.renderDiscoveryFeed());
    }

    if (this.eventsLoading && RONDA_EVENTS.length === 0) {
      if (countChip) countChip.textContent = 'Cargando cartelera…';
      feed.innerHTML = `
        <div style="background: rgba(22,15,29,0.7); border: 1px solid var(--linea); border-radius: 18px; padding: 36px 24px; text-align: center; margin: 12px 0;">
          <span style="font-size: 28px; display: block; margin-bottom: 10px;">⏳</span>
          <b style="font-family: var(--font-display); font-size: 18px; color: var(--papel); display: block; margin-bottom: 4px;">Consultando noches disponibles…</b>
          <span style="font-size: 12px; color: var(--humo);">Sincronizando disponibilidad en tiempo real con bares aliados.</span>
        </div>
      `;
      return;
    }

    const filteredEvents = RONDA_EVENTS.filter((evt) => {
      if (this.filterZone !== 'all') {
        const z = normalizeFilterText(`${evt.zone || ''} ${evt.venueAddress || ''} ${evt.venueName || ''}`);
        if (!z.includes(normalizeFilterText(this.filterZone))) return false;
      }
      if (this.filterStatus === 'available' && evt.status === 'lleno') return false;
      if (this.filterStatus === 'waitlist' && evt.status !== 'lleno') return false;
      return matchesSearchQuery(
        [evt.venueName, evt.name, evt.zone, evt.dayDate, evt.ageRange],
        this.searchQuery
      );
    });

    if (countChip) {
      countChip.textContent = RONDA_EVENTS.length === 0
        ? 'Próximas aperturas'
        : `${filteredEvents.length} ${filteredEvents.length === 1 ? 'noche' : 'noches'}`;
    }

    if (RONDA_EVENTS.length === 0) {
      html += `
        <div style="background: rgba(22,15,29,0.7); border: 1px dashed var(--linea); border-radius: 18px; padding: 40px 24px; text-align: center; margin: 12px 0;">
          <span style="font-size: 38px; display: block; margin-bottom: 12px;">🥂</span>
          <h3 style="font-family: var(--font-display); font-size: 22px; color: var(--papel); margin: 0 0 8px;">Convocatorias en Preparación</h3>
          <p style="font-size: 13px; color: var(--humo); line-height: 1.5; margin: 0 auto 20px; max-width: 340px;">
            Estamos confirmando las próximas fechas en nuestra red de gastrobares aliados de Bogotá. Puedes crear tu cuenta o activar alertas cuando quieras.
          </p>
          ${user ? `
            <button type="button" id="btn-empty-feed-profile" class="btn ambar" style="font-size: 12px; font-weight: 700; padding: 12px 24px; width: auto;">
              👤 Ver mi Perfil
            </button>
          ` : `
            <button type="button" id="btn-empty-feed-register" class="btn ambar" style="font-size: 12px; font-weight: 700; padding: 12px 24px; width: auto;">
              ✨ Crear Cuenta para Notificación Prioritaria
            </button>
          `}
        </div>
      `;
    } else if (filteredEvents.length === 0) {
      html += `
        <div style="background: rgba(22,15,29,0.7); border: 1px dashed var(--linea); border-radius: 16px; padding: 28px 20px; text-align: center; margin: 12px 0;">
          <b style="font-family: var(--font-display); font-size: 18px; color: var(--papel); display: block; margin-bottom: 6px;">Sin eventos para este filtro</b>
          <p style="font-size: 12px; color: var(--humo); margin: 0 0 14px;">Prueba otra zona o limpia la búsqueda para ver todas las noches disponibles.</p>
          <button type="button" id="btn-clear-catalog-filters" class="btn" style="font-size: 11.5px; padding: 8px 16px; width: auto; border-color: var(--luz); color: var(--luz);">
            Limpiar filtros
          </button>
        </div>
      `;
    }

    filteredEvents.forEach((evt) => {
      const isThisBooked = user?.activeReservation?.eventId === evt.id;
      const admission = evaluateEventAdmission(user, evt, this.operatorPolicy);
      const reqTag = admission.policy.requirement === 'required_before_booking'
        ? '🛡️ Requiere verificación previa'
        : admission.policy.requirement === 'at_door'
          ? '🪪 Validación en puerta o perfil'
          : '✨ Reserva directa';

      const balanceHtml = evt.status !== 'lleno' ? `
        <div class="barra-balance">
          <i style="width:${evt.balancePercent1}%;background:${evt.status === 'ok' ? 'var(--botella)' : 'var(--luz)'}"></i>
          <i style="width:${evt.balancePercent2}%;background:rgba(243,237,226,.22)"></i>
        </div>
        <div class="leyenda">
          <span>${escapeHtml(evt.registeredText)}</span>
          <span>${escapeHtml(hasActiveBooking ? 'Reserva activa' : evt.neededText)}</span>
        </div>
      ` : `
        <div style="background: rgba(243,237,226,.05); border-radius: 8px; padding: 6px 10px; margin-top: 8px; font-size: 11px; color: var(--humo); font-family: var(--font-mono); display: flex; justify-content: space-between;">
          <span>⏳ Lista de espera activa</span>
          <span style="color: var(--luz);">Prioridad de acceso</span>
        </div>
      `;

      const statusBadge = hasActiveBooking
        ? `<span class="chip ${isThisBooked ? 'verde' : 'ambar'}">${isThisBooked ? '✓ Tu Reserva' : 'Reservado'}</span>`
        : `<span class="chip ${evt.chipClass}">${escapeHtml(evt.statusLabel)}</span>`;
      const priceSubLabel = hasActiveBooking
        ? (isThisBooked ? 'Cupo confirmado' : 'Ya tienes una reserva')
        : evt.priceSub;

      html += `
        <article class="noche-card ${evt.status}" data-event-id="${escapeHtml(evt.id)}" style="cursor: pointer;">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 2px;">
            <div class="dia" style="margin: 0;">${escapeHtml(evt.dayDate)}</div>
            ${evt.zone ? `<span style="font-family: var(--font-mono); font-size: 10px; color: var(--humo);">📍 ${escapeHtml(evt.zone)}</span>` : ''}
          </div>
          <div class="local">${escapeHtml(evt.venueName)}</div>
          <div class="detalle">${escapeHtml(evt.roundsInfo)} · ${escapeHtml(evt.ageRange)}</div>
          
          <div style="font-family: var(--font-mono); font-size: 10px; color: var(--luz); margin-top: 6px;">${reqTag}</div>
          ${balanceHtml}
          <div class="linea-precio">
            <div class="precio">
              ${escapeHtml(evt.priceFormatted)}
              <small>${escapeHtml(priceSubLabel)}</small>
            </div>
            ${statusBadge}
          </div>
        </article>
      `;
    });

    feed.innerHTML = html;

    document.getElementById('btn-feed-open-day-after')?.addEventListener('click', (e) => {
      e.stopPropagation();
      window.dispatchEvent(new CustomEvent('view:switch', { detail: 'view-client' }));
    });

    document.getElementById('btn-feed-manage-res')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openManageReservationsModal();
    });

    document.getElementById('btn-feed-wa-nequi')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const ref = user?.paymentReference || '';
      const venue = user?.activeReservation?.venueName || 'evento RONDA';
      const msg = encodeURIComponent(`Hola equipo RONDA, envié mi comprobante Nequi (Ref: ${ref}) para ${venue} y deseo confirmar el estado de mi reserva.`);
      window.open(`https://wa.me/${CONCIERGE_WHATSAPP}?text=${msg}`, '_blank', 'noopener,noreferrer');
    });

    document.getElementById('btn-feed-resubmit-nequi')?.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!user) return;
      const evtId = user.activeEventId || user.activeReservation?.eventId || '';
      const evtMatch = RONDA_EVENTS.find((ev) => ev.id === evtId);
      const venueName = user.activeReservation?.venueName || evtMatch?.venueName || 'RONDA';
      const amountCop = Math.max(1, Number(evtMatch?.price ?? 55000));
      const res = await Payment.openNequiProofCheckout({
        eventId: evtId || 'ronda-event',
        venueName,
        amountInCents: Math.round(amountCop * 100),
        user,
        reference: user.paymentReference || generateNequiReference()
      });
      if (!res?.confirmed) return;
      try {
        const review = await DB.submitNequiPaymentReview({
          uid: user.uid,
          userName: user.name || '',
          userEmail: user.email || '',
          userPhone: user.phoneNumber || '',
          eventId: evtId || 'ronda-event',
          venueName,
          amountCop,
          reference: res.reference,
          proofImage: res.proofImageBase64,
          activeReservation: user.activeReservation ?? null,
          ocrSummary: res.ocrSummary
        });
        user.paymentReviewId = review.reviewId;
        user.paymentReference = res.reference;
        user.paymentSubmittedAt = res.submittedAt;
        if (user.email) {
          void sendRondaEmailSafe({
            to: user.email,
            subject: `Comprobante Nequi recibido — ${venueName}`,
            html: buildRondaEmailHtml(
              'Comprobante Nequi recibido',
              `<p>Hola <strong>${escapeHtml(user.name || 'Miembro RONDA')}</strong>, recibimos tu nuevo comprobante para <strong>${escapeHtml(venueName)}</strong>.</p>
               <p><strong>Referencia:</strong> ${escapeHtml(res.reference)}<br />
                  <strong>Monto:</strong> $${amountCop.toLocaleString('es-CO')} COP</p>
               <p>Nuestro equipo lo validará pronto y te notificaremos apenas quede confirmado tu cupo.</p>`
            )
          });
        }
        this.showToast('Nuevo comprobante Nequi enviado para verificación.');
        this.renderDiscoveryFeed();
      } catch (err: any) {
        await RondaDialog.alert({
          title: 'Error al reenviar comprobante',
          message: err?.message || 'No se pudo actualizar el comprobante.',
          icon: '⚠️',
          type: 'danger'
        });
      }
    });

    document.getElementById('btn-empty-feed-profile')?.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('view:switch', { detail: 'view-profile' }));
    });

    document.getElementById('btn-empty-feed-register')?.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('auth:require', { detail: { type: 'explore', mode: 'register' } }));
    });

    document.getElementById('btn-clear-catalog-filters')?.addEventListener('click', () => {
      this.filterZone = 'all';
      this.filterStatus = 'all';
      this.searchQuery = '';
      const sInput = document.getElementById('catalog-search-input') as HTMLInputElement | null;
      if (sInput) sInput.value = '';
      const stSel = document.getElementById('catalog-filter-status') as HTMLSelectElement | null;
      if (stSel) stSel.value = 'all';
      document.querySelectorAll('.catalog-zone-pill').forEach((p) => {
        p.className = p.getAttribute('data-zone') === 'all' ? 'chip ambar catalog-zone-pill' : 'chip gris catalog-zone-pill';
      });
      this.renderDiscoveryFeed();
    });

    feed.querySelectorAll('.noche-card').forEach((card) => {
      card.addEventListener('click', (e) => {
        const target = (e.currentTarget as HTMLElement).getAttribute('data-event-id');
        if (target) {
          this.openEventModal(target);
        }
      });
    });
  }

  openEventModal(eventId: string, preselectedDrinkId?: string) {
    const user = Auth.currentUser;
    const event = RONDA_EVENTS.find(e => e.id === eventId);
    if (!event) return;

    this.selectedEvent = event;
    this.selectedDrink = (preselectedDrinkId && event.drinkOptions.find(d => d.id === preselectedDrinkId)) || event.drinkOptions[0];

    const modal = document.getElementById('modal-event-detail');
    if (!modal) return;

    const elDate = document.getElementById('modal-event-date');
    const elVenue = document.getElementById('modal-event-venue');
    const elAddress = document.getElementById('modal-event-address');
    const elMapsLink = document.getElementById('modal-event-maps-link') as HTMLAnchorElement;
    const elRounds = document.getElementById('modal-event-rounds');
    const elAge = document.getElementById('modal-event-age');
    const elTime = document.getElementById('modal-event-time');
    const elBadge = document.getElementById('modal-event-status-badge');
    const elBalanceTag = document.getElementById('modal-event-balance-tag');
    const elBarFill = document.getElementById('modal-event-bar-fill');
    const elBarEmpty = document.getElementById('modal-event-bar-empty');
    const elReg = document.getElementById('modal-event-registered');
    const elNeed = document.getElementById('modal-event-needed');
    const elDrinkMenuTitle = document.getElementById('modal-event-drink-menu-title');
    const elDrinkList = document.getElementById('modal-event-drink-list');
    const elHostTips = document.getElementById('modal-event-host-tips');
    const elPrice = document.getElementById('modal-event-price');
    const elPriceSub = document.getElementById('modal-event-price-sub');
    const btnBook = document.getElementById('btn-confirm-event-booking') as HTMLButtonElement;

    if (elDate) elDate.textContent = event.dayDate;
    if (elVenue) elVenue.textContent = event.venueName;
    if (elAddress) elAddress.textContent = `📍 ${event.venueAddress}`;
    if (elMapsLink) {
      elMapsLink.href = event.mapsUrl;
      elMapsLink.target = '_blank';
    }
    if (elRounds) elRounds.textContent = event.roundsInfo;
    if (elAge) elAge.textContent = event.ageRange;
    if (elTime) elTime.textContent = event.timeRange;

    if (elBadge) {
      elBadge.textContent = event.statusLabel;
      elBadge.className = `chip ${event.chipClass}`;
    }

    if (elBalanceTag) elBalanceTag.textContent = event.balanceTag;
    if (elBarFill) {
      elBarFill.style.width = `${event.balancePercent1}%`;
      elBarFill.style.background = event.status === 'ok' ? 'var(--botella)' : 'var(--luz)';
    }
    if (elBarEmpty) elBarEmpty.style.width = `${event.balancePercent2}%`;
    if (elReg) elReg.textContent = event.registeredText;
    if (elNeed) elNeed.textContent = event.neededText;
    
    if (elDrinkMenuTitle) {
      elDrinkMenuTitle.textContent = event.drinkMenuTitle;
    }

    // Renderizar las opciones sugeridas por el Bartender o Sommelier
    if (elDrinkList) {
      const selectedId = this.selectedDrink?.id || event.drinkOptions[0]?.id;
      elDrinkList.innerHTML = event.drinkOptions.map((opt) => `
        <label style="display: flex; align-items: center; gap: 12px; background: rgba(0,0,0,0.25); border: 1px solid ${opt.id === selectedId ? 'var(--luz)' : 'var(--linea)'}; border-radius: 12px; padding: 10px 12px; cursor: pointer;" class="drink-option-label" data-drink-id="${escapeHtml(opt.id)}">
          <input type="radio" name="event-drink-choice" value="${escapeHtml(opt.id)}" ${opt.id === selectedId ? 'checked' : ''} style="accent-color: var(--luz); width: 16px; height: 16px;">
          <img src="${opt.img}" alt="${escapeHtml(opt.name)}" style="width: 38px; height: 46px; object-fit: contain; flex-shrink: 0;">
          <div style="flex: 1;">
            <div style="display: flex; justify-content: space-between; align-items: baseline;">
              <b style="font-size: 12px; color: var(--papel);">${escapeHtml(opt.name)}</b>
              <span class="chip ${opt.type === 'mocktail' ? 'verde' : 'ambar'}" style="font-size: 8px; padding: 1px 6px;">${escapeHtml(opt.tag)}</span>
            </div>
            <p style="font-size: 10.5px; color: var(--humo); margin: 2px 0 0; line-height: 1.3;">${escapeHtml(opt.desc)}</p>
          </div>
        </label>
      `).join('');

      elDrinkList.querySelectorAll('input[name="event-drink-choice"]').forEach((radio) => {
        radio.addEventListener('change', (e) => {
          const chosenId = (e.target as HTMLInputElement).value;
          this.selectedDrink = event.drinkOptions.find(d => d.id === chosenId) || event.drinkOptions[0];
          
          elDrinkList.querySelectorAll('.drink-option-label').forEach((lbl) => {
            if (lbl.getAttribute('data-drink-id') === chosenId) {
              (lbl as HTMLElement).style.borderColor = 'var(--luz)';
            } else {
              (lbl as HTMLElement).style.borderColor = 'var(--linea)';
            }
          });
        });
      });
    }

    if (elHostTips) {
      elHostTips.innerHTML = event.hostTips.map(tip => `
        <li style="margin-bottom: 6px; color: var(--humo); font-size: 11.5px; line-height: 1.4;">${tip}</li>
      `).join('');
    }

    if (elPrice) {
      elPrice.innerHTML = `${event.priceFormatted} <small style="display: inline; font-size: 11px; color: var(--humo);">COP</small>`;
    }
    if (elPriceSub) elPriceSub.textContent = event.priceSub;

    // Evaluar reglas de negocio y política de verificación configurada por el operador para ESTE evento
    const admission = evaluateEventAdmission(user, event, this.operatorPolicy);
    const elVerifChip = document.getElementById('modal-event-user-verif-chip');
    const elVerifRule = document.getElementById('modal-event-verif-rule');
    const elVerifMethods = document.getElementById('modal-event-verif-methods');

    if (elVerifChip) {
      if (!user) {
        elVerifChip.textContent = 'Visitante';
        elVerifChip.className = 'chip gris';
      } else {
        elVerifChip.textContent = admission.userVerification.label;
        elVerifChip.className = `chip ${admission.userVerification.chipClass}`;
      }
    }
    if (elVerifRule) {
      elVerifRule.textContent = getRequirementLabel(admission.policy.requirement);
    }
    if (elVerifMethods) {
      const methodsList = admission.policy.allowedMethods
        .map((m) => `${VERIFICATION_METHOD_CATALOG[m]?.icon || '•'} ${VERIFICATION_METHOD_CATALOG[m]?.shortLabel || m}`)
        .join(' · ');
      elVerifMethods.textContent = admission.message
        ? `${admission.message} (${methodsList})`
        : `Métodos aceptados: ${methodsList}`;
    }

    const isThisBooked = user?.activeReservation?.eventId === event.id;
    const hasOtherBooking = Boolean(user?.activeReservation && !isThisBooked);

    if (btnBook) {
      if (isThisBooked) {
        btnBook.innerHTML = `✓ Ver mi Pase / Gestionar Reserva`;
        btnBook.className = 'btn ambar';
      } else if (hasOtherBooking) {
        btnBook.innerHTML = `🔄 Gestionar mi reserva actual para cambiar a esta fecha`;
        btnBook.className = 'btn';
      } else if (!user) {
        btnBook.innerHTML = event.status === 'lleno'
          ? `🔐 Iniciar sesión para Lista de Espera`
          : `🔐 Iniciar sesión o registrarme para reservar (${event.priceFormatted})`;
        btnBook.className = 'btn ambar';
      } else if (!admission.canBook) {
        btnBook.innerHTML = admission.userVerification.state === 'pending'
          ? `⏳ Ver estado de mi verificación pendiente`
          : `🛡️ Completar verificación para reservar este evento`;
        btnBook.className = 'btn ambar';
      } else if (event.status === 'lleno') {
        btnBook.innerHTML = `⏳ Unirme a Lista de Espera (Prioridad)`;
        btnBook.className = 'btn ambar';
      } else {
        btnBook.innerHTML = `🎟️ Reservar y Elegir Trago (${event.priceFormatted} COP)`;
        btnBook.className = 'btn ambar';
      }
      btnBook.disabled = false;
    }

    modal.classList.add('active');
  }

  closeEventModal() {
    const modal = document.getElementById('modal-event-detail');
    if (modal) modal.classList.remove('active');
  }

  private resolveStartingTableNumber(evt: RondaEvent, uid: string): string {
    const totalTables = Math.max(1, Number(evt.tablesCount || 10));
    const seed = `${evt.id}:${uid}`;
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
      hash = ((hash * 31) + seed.charCodeAt(i)) >>> 0;
    }
    const tableIdx = (hash % totalTables) + 1;
    return String(tableIdx).padStart(2, '0');
  }

  async confirmBooking() {
    if (!this.selectedEvent) return;
    const evt = this.selectedEvent;
    const drink = this.selectedDrink || evt.drinkOptions[0];
    const user = Auth.currentUser;

    // 1. Visitante anónimo -> autenticar conservando exactamente este evento y trago elegido
    if (!user) {
      this.closeEventModal();
      window.dispatchEvent(
        new CustomEvent('auth:require', {
          detail: {
            type: 'book_event',
            eventId: evt.id,
            drinkId: drink?.id,
            eventTitle: evt.venueName,
            mode: 'login'
          }
        })
      );
      return;
    }

    // 2. Ya tiene esta reserva o tiene otra reserva activa
    if (user.activeReservation?.eventId === evt.id || user.activeReservation) {
      this.closeEventModal();
      this.openManageReservationsModal();
      return;
    }

    // 3. Reglas de verificación configuradas por el operador para este evento
    const admission = evaluateEventAdmission(user, evt, this.operatorPolicy);
    if (!admission.canBook) {
      this.closeEventModal();
      window.dispatchEvent(
        new CustomEvent('verification:open', {
          detail: {
            eventId: evt.id,
            drinkId: drink?.id,
            allowedMethods: admission.policy.allowedMethods,
            notice: admission.message
          }
        })
      );
      return;
    }

    // 4. Perfil legado sin nombre o edad verificable -> abrir editor único de perfil
    if (!user.name || user.name === 'Invitado RONDA' || (user.age !== undefined && user.age > 0 && user.age < 18)) {
      this.closeEventModal();
      const { Profile } = await import('./profile.js');
      Profile.openEditModal();
      this.showToast('Confirma tu nombre y fecha de nacimiento una sola vez para emitir tu pase.');
      return;
    }

    const btn = document.getElementById('btn-confirm-event-booking') as HTMLButtonElement;

    if (evt.status === 'lleno') {
      if (btn) { btn.textContent = 'Anotándote en lista...'; btn.disabled = true; }
      try {
        user.activeWaitlist = {
          eventId: evt.id,
          venueName: evt.venueName,
          dayDate: evt.dayDate,
          position: 2,
          joinedAt: new Date().toISOString(),
          status: 'waiting'
        };
        await DB.updateUserProfile(user.uid, { activeWaitlist: user.activeWaitlist });
        this.closeEventModal();
        this.showToast(`¡Anotado en la lista de espera para ${evt.venueName}!`);
        window.dispatchEvent(new CustomEvent('view:switch', { detail: 'view-client' }));
        this.renderWaitlistView(user.activeWaitlist);
      } catch (err: any) {
        await RondaDialog.alert({
          title: 'Error de Registro',
          message: 'No se pudo completar la solicitud: ' + err.message,
          icon: '⚠️',
          type: 'danger'
        });
      } finally {
        if (btn) { btn.textContent = '⏳ Unirme a Lista de Espera'; btn.disabled = false; }
      }
      return;
    }

    if (btn) {
      btn.textContent = 'Preparando pago...';
      btn.disabled = true;
    }

    try {
      // Si el usuario no tiene ticket ni pago pendiente, iniciar flujo de pago Wompi
      if (!user.hasTicket && !user.paymentPending) {
        if (!isWompiEnabled()) {
          // FLUJO NEQUI MANUAL (Wompi desactivado temporalmente; reversible con VITE_PAYMENT_MODE='wompi')
          const amountCop = Math.max(1, Number((evt as any).price ?? 55000));
          const nequiResult = await Payment.openNequiProofCheckout({
            eventId: evt.id,
            venueName: evt.venueName,
            amountInCents: Math.round(amountCop * 100),
            user,
            reference: generateNequiReference()
          });
          if (!nequiResult?.confirmed) {
            if (btn) {
              btn.textContent = `🎟️ Reservar y Elegir Trago`;
              btn.disabled = false;
            }
            return;
          }
          user.activeEventId = evt.id;
          delete user.activeWaitlist;
          user.paymentPending = true;
          user.paymentMethod = 'nequi';
          user.paymentReference = nequiResult.reference;
          user.paymentSubmittedAt = nequiResult.submittedAt;
          user.activeReservation = {
            eventId: evt.id,
            venueName: evt.venueName,
            venueAddress: evt.venueAddress,
            mapsUrl: evt.mapsUrl,
            dayDate: evt.dayDate,
            startIso: evt.startIso,
            tableNumber: this.resolveStartingTableNumber(evt, user.uid),
            cocktailName: drink.name,
            cocktailDesc: drink.desc,
            cocktailImg: drink.img,
            bookingCode: evt.bookingCode,
            priceFormatted: evt.priceFormatted,
            hostTips: evt.hostTips,
            status: 'confirmed' as const
          };
          const review = await DB.submitNequiPaymentReview({
            uid: user.uid,
            userName: user.name || '',
            userEmail: user.email || '',
            userPhone: user.phoneNumber || '',
            eventId: evt.id,
            venueName: evt.venueName,
            amountCop,
            reference: nequiResult.reference,
            proofImage: nequiResult.proofImageBase64,
            activeReservation: user.activeReservation
          });
          user.paymentReviewId = review.reviewId;
          if (user.email) {
            void sendRondaEmailSafe({
              to: user.email,
              subject: `Cupo reservado (en verificación) — ${evt.venueName}`,
              html: buildRondaEmailHtml(
                'Tu comprobante Nequi está en revisión',
                `<p>Hola <strong>${escapeHtml(user.name || 'Miembro RONDA')}</strong>, reservamos tu cupo en <strong>${escapeHtml(evt.venueName)}</strong> mientras validamos tu transferencia Nequi.</p>
                 <p><strong>Referencia:</strong> ${escapeHtml(nequiResult.reference)}<br />
                    <strong>Monto:</strong> $${amountCop.toLocaleString('es-CO')} COP<br />
                    <strong>Fecha:</strong> ${escapeHtml(evt.dayDate || '')}<br />
                    <strong>Trago elegido:</strong> ${escapeHtml(drink.name)}</p>`
              )
            });
          }
          this.closeEventModal();
          this.showToast(`Comprobante Nequi enviado. Tu cupo queda reservado mientras validamos tu transferencia.`);
          window.dispatchEvent(new CustomEvent('view:switch', { detail: 'view-client' }));
          this.renderClientView();
          this.renderDiscoveryFeed();
          return;
        }
        // 1. Pedir al backend que cree la intención de pago (monto y referencia desde el servidor)
        const intent = await Payment.createPaymentIntent(evt.id, evt.venueName, user);

        if (!intent.checkoutReady || intent.status === 'ERROR') {
          throw new Error(intent.error || 'No se pudo iniciar el proceso de pago.');
        }

        // 2. Abrir el checkout de Wompi con los datos del backend
        const paymentSuccess = await Payment.openCheckout({
          eventId: evt.id,
          venueName: evt.venueName,
          amountInCents: intent.amountInCents,
          reference: intent.reference,
          publicKey: intent.publicKey || '',
          signature: intent.signature || { integrity: '' },
          user: user,
          onStatusChange: (status) => {
            if (btn) btn.textContent = `Pago en proceso: ${status}`;
          },
          onError: (err) => {
            if (btn) {
              btn.textContent = `🎟️ Reservar y Elegir Trago`;
              btn.disabled = false;
            }
            throw err;
          }
        });

        if (!paymentSuccess) {
          if (btn) {
            btn.textContent = `🎟️ Reservar y Elegir Trago`;
            btn.disabled = false;
          }
          return;
        }

        // 3. Consultar el estado real desde el backend (no confiar en el callback del widget)
        const status = await Payment.checkPaymentStatus(intent.reference);

        if (status.status === 'APPROVED' || status.status === 'COMPLETED') {
          // Pago aprobado por el servidor: confirmar la reserva
          user.activeEventId = evt.id;
          delete user.activeWaitlist;
          user.activeReservation = {
            eventId: evt.id,
            venueName: evt.venueName,
            venueAddress: evt.venueAddress,
            mapsUrl: evt.mapsUrl,
            dayDate: evt.dayDate,
            startIso: evt.startIso,
            tableNumber: this.resolveStartingTableNumber(evt, user.uid),
            cocktailName: drink.name,
            cocktailDesc: drink.desc,
            cocktailImg: drink.img,
            bookingCode: evt.bookingCode,
            priceFormatted: evt.priceFormatted,
            hostTips: evt.hostTips,
            status: 'confirmed' as const
          };

          await DB.updateUserProfile(user.uid, {
            activeEventId: user.activeEventId,
            activeWaitlist: null,
            activeReservation: user.activeReservation,
            hasTicket: true,
            paymentPending: false,
            paymentMethod: 'wompi'
          });
          if (user.email) {
            void sendRondaEmailSafe({
              to: user.email,
              subject: `Reserva confirmada — ${evt.venueName}`,
              html: buildRondaEmailHtml(
                '¡Tu reserva está confirmada!',
                `<p>Hola <strong>${escapeHtml(user.name || 'Miembro RONDA')}</strong>, tu pago fue aprobado y tu cupo está confirmado.</p>
                 <p><strong>Lugar:</strong> ${escapeHtml(evt.venueName)}<br />
                    <strong>Dirección:</strong> ${escapeHtml(evt.venueAddress || '')}<br />
                    <strong>Fecha:</strong> ${escapeHtml(evt.dayDate || '')}<br />
                    <strong>Código de reserva:</strong> ${escapeHtml(evt.bookingCode || '')}<br />
                    <strong>Trago de bienvenida:</strong> ${escapeHtml(drink.name)}</p>`
              )
            });
          }
          this.closeEventModal();

          this.showToast(`¡Pago aprobado! Reserva confirmada en ${evt.venueName} con ${drink.name}.`);

          window.dispatchEvent(new CustomEvent('view:switch', { detail: 'view-client' }));
          this.renderClientView();
          this.renderDiscoveryFeed();
        } else if (status.status === 'PENDING') {
          // Pago pendiente: mostrar pantalla de espera, el webhook lo confirmará después
          user.activeEventId = evt.id;
          delete user.activeWaitlist;
          user.paymentPending = true;
          user.paymentMethod = 'wompi';

          await DB.updateUserProfile(user.uid, {
            activeEventId: user.activeEventId,
            activeWaitlist: null,
            paymentPending: true,
            paymentMethod: 'wompi'
          });
          this.closeEventModal();

          this.showToast(`Pago en proceso para ${evt.venueName}. Te notificaremos cuando se confirme.`);

          window.dispatchEvent(new CustomEvent('view:switch', { detail: 'view-client' }));
          this.renderClientView();
          this.renderDiscoveryFeed();
        } else {
          // Pago rechazado, error o voided: no confirmar reserva
          if (btn) {
            btn.textContent = `🎟️ Reservar y Elegir Trago`;
            btn.disabled = false;
          }
          await RondaDialog.alert({
            title: 'Pago no completado',
            message: `El pago no pudo completarse (estado: ${status.status}). Puedes intentarlo nuevamente.`,
            icon: '⚠️',
            type: 'danger'
          });
          return;
        }
      } else {
        // Ya tiene ticket o pago pendiente: crear reserva sin nuevo pago
        user.activeEventId = evt.id;
        delete user.activeWaitlist;
        user.activeReservation = {
          eventId: evt.id,
          venueName: evt.venueName,
          venueAddress: evt.venueAddress,
          mapsUrl: evt.mapsUrl,
          dayDate: evt.dayDate,
          startIso: evt.startIso,
          tableNumber: this.resolveStartingTableNumber(evt, user.uid),
          cocktailName: drink.name,
          cocktailDesc: drink.desc,
          cocktailImg: drink.img,
          bookingCode: evt.bookingCode,
          priceFormatted: evt.priceFormatted,
          hostTips: evt.hostTips,
          status: 'confirmed'
        };

        await DB.updateUserProfile(user.uid, {
          activeEventId: user.activeEventId,
          activeWaitlist: null,
          activeReservation: user.activeReservation,
          ...(user.paymentPending ? { paymentPending: true, paymentMethod: user.paymentMethod || 'nequi' } : {})
        });
        this.closeEventModal();

        this.showToast(user.paymentPending
          ? `Reserva pendiente de pago en ${evt.venueName}.`
          : `¡Reserva confirmada en ${evt.venueName} con ${drink.name}!`);

        window.dispatchEvent(new CustomEvent('view:switch', { detail: 'view-client' }));
        this.renderClientView();
        this.renderDiscoveryFeed();
      }
    } catch (err: any) {
      console.error('Error al confirmar reserva:', err);
      if (btn) {
        btn.textContent = `🎟️ Reservar y Elegir Trago`;
        btn.disabled = false;
      }
      await RondaDialog.alert({
        title: 'Error en Reserva',
        message: 'Hubo un error al procesar tu reserva: ' + err.message,
        icon: '⚠️',
        type: 'danger'
      });
    } finally {
      if (btn) {
        btn.textContent = `🎟️ Reservar y Elegir Trago`;
        btn.disabled = false;
      }
    }
  }

  renderWaitlistView(waitlist: any) {
    const container = document.getElementById('client-content');
    if (!container) return;

    container.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center; margin: 0 0 16px;">
        <h3 style="font-family: var(--font-display); font-size: 26px; font-weight: 700; color: var(--papel); margin: 0;">Lista de Espera</h3>
        <span class="chip ambar">Turno #${waitlist.position}</span>
      </div>

      <div class="auth-card" style="text-align: center; padding: 26px 20px;">
        <div style="font-size: 40px; margin-bottom: 8px;">⏳</div>
        <h4 style="font-family: var(--font-display); font-size: 22px; margin: 0 0 6px; color: var(--papel);">${waitlist.venueName}</h4>
        <p style="font-size: 11.5px; color: var(--luz); font-family: var(--font-mono); margin: 0 0 14px;">${waitlist.dayDate}</p>
        
        <p style="font-size: 12.5px; color: var(--humo); line-height: 1.45; margin: 0 0 18px;">
          Estás en la <b>posición #${waitlist.position}</b>. Te avisaremos por notificación en cuanto se equilibre la sala o se libere una mesa.
        </p>

        <div style="display: flex; flex-direction: column; gap: 10px;">
          <button id="btn-leave-waitlist" class="btn" style="font-size: 11.5px; color: var(--humo); border-color: var(--linea); padding: 10px;">
            Salir de la Lista de Espera
          </button>
        </div>
      </div>
    `;

    document.getElementById('btn-leave-waitlist')?.addEventListener('click', async () => {
      const user = Auth.currentUser;
      if (!user) return;
      delete user.activeWaitlist;
      await DB.updateUserProfile(user.uid, { activeWaitlist: null });
      this.showToast('Has salido de la lista de espera.');
      window.dispatchEvent(new CustomEvent('view:switch', { detail: 'view-lobby' }));
      this.renderDiscoveryFeed();
    });
  }

  triggerSafeWord() {
    console.warn("¡Safe-word activado! Notificando a seguridad y anfitrión...");
    RondaDialog.alert({
      title: 'Asistencia en Camino',
      message: 'Hemos notificado discretamente al anfitrión de sala con tu palabra clave de seguridad. Un miembro del equipo se acercará a tu mesa de inmediato.',
      icon: '🛡️'
    });
  }

  startTimer(durationSeconds: number) {
    this.stopTimer();
    let timeLeft = durationSeconds;
    const totalDuration = durationSeconds;
    const el = document.getElementById('match-timer');
    const progress = document.getElementById('match-timer-progress');
    const alertBox = document.getElementById('match-transition-alert');
    const tableGrid = document.getElementById('match-table-grid');
    const tableLegend = document.getElementById('match-table-legend');
    

    this.timerInterval = setInterval(() => {
      if (timeLeft <= 0) {
        this.stopTimer();
        if (el) {
          el.innerText = "00:00";
          el.style.color = "var(--vino)";
        }
        if (progress) {
          progress.style.width = "0%";
          progress.style.background = "var(--vino)";
        }
        
        // Simular sonido de campana
        this.showToast('🔔 ¡Campana! Tienes 2 minutos para rotar a la mesa 12.');
        
        // Pasar a estado de rotación (iniciar un contador de 2 min)
        setTimeout(() => this.startRotationTimer(120), 2000);

      } else {
        if(el) {
          const mins = Math.floor(timeLeft / 60);
          const secs = timeLeft % 60;
          el.innerText = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
          
          if (progress) {
            const pct = (timeLeft / totalDuration) * 100;
            progress.style.width = `${pct}%`;
          }

          if (timeLeft <= 30) {
            el.style.color = "var(--vino)";
            if (progress) progress.style.background = "var(--vino)";
            
            // Mostrar los avisos de rotación
            if (alertBox) alertBox.style.display = 'flex';
            if (tableGrid) tableGrid.style.display = 'grid';
            if (tableLegend) tableLegend.style.display = 'block';
          } else {
            el.style.color = "var(--papel)";
            if (progress) progress.style.background = "var(--luz)";
          }
        }
        timeLeft--;
      }
    }, 1000);
  }

  startRotationTimer(durationSeconds: number) {
    this.stopTimer();
    let timeLeft = durationSeconds;
    const el = document.getElementById('match-timer');
    const progress = document.getElementById('match-timer-progress');
    const alertBox = document.getElementById('match-transition-alert');
    
    if (alertBox) {
      alertBox.innerHTML = `
        <span style="font-size: 14px;">⏳</span>
        <p style="font-size: 12px; color: var(--luz); margin: 0; line-height: 1.4;">
          Tiempo de rotación.<br>Dirígete a la <b>mesa 12</b>.
        </p>
      `;
    }

    this.timerInterval = setInterval(async () => {
      if (timeLeft <= 0) {
        this.stopTimer();
        this.showToast('🔔 ¡Nueva ronda! Toma asiento.');
        
        // Notificar rotación
        if (this.currentEvent && this.currentEvent.activeMatches) {
          this.currentEvent.currentRound = (this.currentEvent.currentRound || 1) + 1;
          this.renderClientView();
        }
      } else {
        if(el) {
          const mins = Math.floor(timeLeft / 60);
          const secs = timeLeft % 60;
          el.innerText = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
          el.style.color = "var(--luz)";
          
          if (progress) {
            const pct = (timeLeft / 120) * 100;
            progress.style.width = `${pct}%`;
            progress.style.background = "var(--luz)";
          }
        }
        timeLeft--;
      }
    }, 1000);
  }

  stopTimer() {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
  }

  stopCountdown() {
    if (this.countdownInterval) {
      clearInterval(this.countdownInterval);
      this.countdownInterval = null;
    }
  }


  // ========================================================================
  // Blindaje Día del Evento / Día Después
  // ========================================================================

  private hasValidCheckIn(res: any, user?: any): boolean {
    return Boolean(res?.checkedInAt || res?.status === 'checked_in' || user?.checkedIn === true);
  }

  private getVoteCutoffIso(eventDay?: string): string | null {
    if (!eventDay) return null;
    try {
      const parts = new Intl.DateTimeFormat('es-CO', {
        timeZone: 'America/Bogota',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).formatToParts(new Date());
      const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
      const cutoff = new Date(get('year'), get('month') - 1, get('day') + 1, 10, 0, 0, 0);
      return cutoff.toISOString();
    } catch {
      return null;
    }
  }

  private isVoteCutoffPassed(eventDay?: string): boolean {
    const cutoff = this.getVoteCutoffIso(eventDay);
    if (!cutoff) return false;
    return Date.now() > new Date(cutoff).getTime();
  }

  renderCheckInPendingView(res: any) {
    const container = document.getElementById('client-content');
    if (!container) return;
    container.innerHTML = `
      <style>
        @keyframes rondaPulse { 0%{box-shadow:0 0 0 0 rgba(240,168,48,.45)} 70%{box-shadow:0 0 0 16px rgba(240,168,48,0)} 100%{box-shadow:0 0 0 0 rgba(240,168,48,0)} }
        .ci-step{display:flex;gap:12px;align-items:flex-start;text-align:left}
        .ci-num{flex:0 0 24px;height:24px;border-radius:50%;background:rgba(240,168,48,.15);border:1px solid rgba(240,168,48,.5);color:#f0a830;font:600 11px var(--font-mono);display:flex;align-items:center;justify-content:center}
      </style>
      <div style="position:relative;overflow:hidden;background:radial-gradient(120% 80% at 50% 0%,rgba(240,168,48,0.18),rgba(22,15,29,0.9) 60%);border:1px solid rgba(240,168,48,0.4);border-radius:24px;padding:36px 20px 24px;text-align:center;margin-top:20px;box-shadow:0 20px 50px rgba(0,0,0,.45);">
        <div style="width:84px;height:84px;margin:0 auto 18px;border-radius:50%;background:rgba(240,168,48,.12);border:1px solid rgba(240,168,48,.5);display:flex;align-items:center;justify-content:center;font-size:38px;animation:rondaPulse 2.2s infinite;">🪪</div>
        <span style="display:inline-flex;align-items:center;gap:6px;font:600 10px var(--font-mono);letter-spacing:.12em;text-transform:uppercase;color:#f0a830;background:rgba(240,168,48,.12);border:1px solid rgba(240,168,48,.35);padding:5px 12px;border-radius:999px;margin-bottom:14px;"><i style="width:6px;height:6px;border-radius:50%;background:#f0a830;display:inline-block"></i>Check-in pendiente</span>
        <h3 style="font-family:var(--font-display);font-size:26px;line-height:1.15;color:var(--papel);margin:0 0 10px;">Casi listo, falta tu entrada</h3>
        <p style="font-size:13px;color:var(--humo);line-height:1.6;margin:0 auto 22px;max-width:310px;">Para acceder a las rondas en vivo y a la votación, el anfitrión debe registrar tu check-in.</p>

        <div style="background:rgba(22,15,29,0.75);border:1px solid var(--linea);border-radius:16px;padding:16px;margin:0 auto 14px;max-width:340px;text-align:left;">
          <p style="font-size:10px;letter-spacing:.14em;color:var(--humo);margin:0 0 8px;font-family:var(--font-mono);text-transform:uppercase;">Tu reserva</p>
          <p style="font-family:var(--font-display);font-size:18px;color:var(--papel);margin:0 0 4px;">${res?.venueName || '—'}</p>
          <p style="font-size:12px;color:var(--humo);margin:0 0 12px;">${res?.dayDate || ''} · Mesa ${res?.tableNumber || '—'}</p>
          <div style="display:flex;justify-content:space-between;align-items:center;background:rgba(240,168,48,.08);border:1px dashed rgba(240,168,48,.45);border-radius:12px;padding:10px 14px;">
            <span style="font:10px var(--font-mono);letter-spacing:.12em;color:var(--humo);text-transform:uppercase;">Código</span>
            <span style="font:700 16px var(--font-mono);letter-spacing:.08em;color:#f0a830;">${res?.bookingCode || '—'}</span>
          </div>
        </div>

        <div style="max-width:340px;margin:0 auto;display:flex;flex-direction:column;gap:12px;padding:6px 4px 0;">
          <div class="ci-step"><span class="ci-num">1</span><span style="font-size:12px;color:var(--humo);line-height:1.5;">Pasa por la entrada del local.</span></div>
          <div class="ci-step"><span class="ci-num">2</span><span style="font-size:12px;color:var(--humo);line-height:1.5;">Muestra tu QR o dicta tu código al anfitrión.</span></div>
          <div class="ci-step"><span class="ci-num">3</span><span style="font-size:12px;color:var(--humo);line-height:1.5;">Listo: se habilitan las rondas y la votación.</span></div>
        </div>
      </div>
    `;

  }

  async handleVote(targetUid: string, isYes: boolean) {
    const myUid = Auth.currentUser?.uid;
    const eventId = this.currentEvent?.id;
    // Corte de votación: 10:00 AM (America/Bogota) del día siguiente al evento.
    if (this.isVoteCutoffPassed(this.currentEvent?.dayDate)) {
      this.showToast('Votación cerrada: ya no se aceptan votos tras las 10:00 AM del día siguiente.');
      return;
    }
    if (!myUid || !targetUid || !eventId) {
      console.warn('No hay sesión o evento activo para registrar voto.');
      return;
    }
    
    try {
      await DB.pushLike(eventId, myUid, targetUid, isYes);
      this.showToast(isYes ? '¡Preferencia mutua guardada! 😉' : 'Voto registrado.');

      const btnYes = document.getElementById('btn-vote-yes') as HTMLButtonElement;
      const btnNo = document.getElementById('btn-vote-no') as HTMLButtonElement;
      if (btnYes) btnYes.disabled = true;
      if (btnNo) btnNo.disabled = true;
    } catch (e) {
      console.error("Error guardando voto:", e);
      await RondaDialog.alert({
        title: 'Error de Voto',
        message: 'No se pudo registrar tu preferencia.',
        icon: '⚠️'
      });
    }
  }

  // Experiencia "El Día Después": Revelación de Matches a las 10:00 AM
  renderDayAfterMatchesView(postState: any) {
    const container = document.getElementById('client-content');
    if (!container) return;

    const user = Auth.currentUser;
    if (!user) return;

    this.stopCountdown();

    const isRevealed = postState.isRevealed;
    const isLetterBurned = postState.isLetterBurned;

    container.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center; margin: 0 0 16px;">
        <h3 style="font-family: var(--font-display); font-size: 26px; font-weight: 700; color: var(--papel); margin: 0;">El Día Después</h3>
        <span class="chip ${isRevealed ? 'verde' : 'ambar'}">${isLetterBurned ? 'Chat Activo (48h)' : (isRevealed ? 'Correspondencia Abierta' : '10:00 AM')}</span>
      </div>

      <!-- SOBRE CERRADO CON SELLO DE LACRE ROJO -->
      <div id="envelope-section" style="${isRevealed ? 'display: none;' : 'display: block;'}">
        <div style="text-align: center; margin-bottom: 18px;">
          <span style="font-size: 11px; font-family: var(--font-mono); color: var(--luz); text-transform: uppercase; letter-spacing: 0.12em; font-weight: 700;">
            ⏳ REVELACIÓN DE AFINIDADES MUTUAS
          </span>
          <h2 id="countdown-reveal" style="font-family: var(--font-mono); font-size: 36px; font-weight: 800; color: var(--papel); margin: 6px 0; font-variant-numeric: tabular-nums;">
            04h : 18m : 32s
          </h2>
          <p style="font-size: 12px; color: var(--humo); margin: 0; line-height: 1.45; max-width: 320px; margin: 0 auto;">
            El anfitrión ha sellado los resultados de anoche en <b>${postState.venueName}</b>. Toca el sello de cera para descubrir si hubo match.
          </p>
        </div>

        <div class="envelope-wrapper">
          <div class="vintage-envelope">
            <div id="envelope-flap" class="envelope-flap"></div>
            <div id="wax-seal-btn" class="wax-seal" title="Toca para romper el sello y abrir correspondencia">
              <span class="wax-seal-inner">R</span>
            </div>
            <div class="envelope-pocket"></div>
          </div>
        </div>

        <button id="btn-open-letter" class="btn ambar" style="width: 100%; font-size: 12.5px; font-weight: 700; padding: 12px; display: flex; align-items: center; justify-content: center; gap: 8px;">
          ✨ Romper Sello de Cera (Abrir Correspondencia)
        </button>
      </div>

      <!-- CARTA ANTIGUA DESPLEGADA O CHAT ACTIVO -->
      <div id="letter-parchment" class="vintage-letter-parchment ${isRevealed ? 'revealed' : ''}" style="${isLetterBurned ? 'background: #180f20; border-color: rgba(240,168,48,0.4); color: var(--papel);' : ''}">
        <div style="text-align: center; border-bottom: 1px dashed ${isLetterBurned ? 'var(--linea)' : 'rgba(26,18,11,0.25)'}; padding-bottom: 12px; margin-bottom: 16px;">
          <p style="font-family: var(--font-display); font-size: 20px; font-weight: 800; letter-spacing: 0.2em; color: ${isLetterBurned ? 'var(--luz)' : '#1a120b'}; margin: 0 0 3px;">R O N D A</p>
          <span style="font-family: var(--font-mono); font-size: 10px; text-transform: uppercase; color: ${isLetterBurned ? 'var(--humo)' : '#54463a'}; letter-spacing: 0.1em; font-weight: 600;">Correspondencia Confidencial · 10:00 AM</span>
        </div>

        <p style="font-family: var(--font-display); font-style: italic; font-size: 14.5px; color: ${isLetterBurned ? 'var(--papel)' : '#2b1c18'}; margin: 0 0 14px; line-height: 1.5;">
          Apreciado/a <b>${escapeHtml(user.name || 'Invitado/a')}</b>, tras el cruce de votaciones anoche en <b>${escapeHtml(postState.venueName || '')}</b>, nos complace presentarte tu correspondencia de afinidad mutua:
        </p>

        <!-- Match Card Destacado -->
        ${(postState.matches || []).map((m: any) => `
          <div style="background: ${isLetterBurned ? 'rgba(243,237,226,.04)' : 'rgba(240,168,48,0.12)'}; border: 1.5px solid ${isLetterBurned ? 'var(--linea)' : '#b8891e'}; border-radius: 14px; padding: 14px 16px; margin-bottom: 16px; box-shadow: 0 4px 14px rgba(0,0,0,0.06);">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; margin-bottom: 6px;">
              <div style="min-width: 0;">
                <b style="font-family: var(--font-display); font-size: 18px; color: ${isLetterBurned ? 'var(--papel)' : '#1a120b'};">${escapeHtml(m.name)} (${escapeHtml(m.age)})</b>
                <span style="font-size: 11px; color: ${isLetterBurned ? 'var(--humo)' : '#4a3b2e'}; display: block; font-family: var(--font-mono); font-weight: 600; margin-top: 2px;">${escapeHtml(m.profession)} · ${escapeHtml(m.zone)}</span>
                <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px;">
                  <span class="chip verde" style="font-size: 9px; padding: 3px 8px; display: inline-flex; align-items: center; gap: 4px; ${isLetterBurned ? '' : 'background: #e1efe7; border: 1px solid #2e6b54; color: #194736; font-weight: 700;'}">💼 LinkedIn Verificado</span>
                  <span class="chip gris" style="font-size: 9px; padding: 3px 8px; display: inline-flex; align-items: center; gap: 4px; ${isLetterBurned ? '' : 'background: rgba(26,18,11,0.08); border: 1px solid rgba(26,18,11,0.28); color: #2b1c18; font-weight: 700;'}">🔒 Contacto Privado</span>
                </div>
              </div>
              <span class="chip verde" style="font-size: 9.5px; padding: 4px 9px; background: #1e5642; color: #fff; font-weight: 700; white-space: nowrap; flex-shrink: 0;">Match Mutuo ✓</span>
            </div>

            <p style="font-size: 12px; color: ${isLetterBurned ? 'var(--papel)' : '#2b1c18'}; margin: 8px 0 12px; line-height: 1.45; font-style: italic;">
              "${escapeHtml(m.icebreakerSummary || '')}"
            </p>

            ${postState.secondDateBooking ? `
              <div style="background: ${isLetterBurned ? 'rgba(46,107,84,0.15)' : '#e1efe7'}; border: 1px solid ${isLetterBurned ? 'var(--botella)' : '#2e6b54'}; border-radius: 10px; padding: 8px 12px; margin-bottom: 10px; font-size: 11px; color: ${isLetterBurned ? '#79D3AC' : '#194736'}; text-align: center; font-weight: 600;">
                🍸 <b>2ª Cita Agendada (-25%)</b>: ${escapeHtml(postState.secondDateBooking.date)} · ${escapeHtml(postState.secondDateBooking.time)} en ${escapeHtml(postState.secondDateBooking.venueName)}
              </div>
            ` : ''}

            <div style="display: flex; flex-direction: column; gap: 8px;">
              <button type="button" class="btn ambar js-open-match-chat" data-partner-uid="${escapeHtml(m.uid || m.id || '')}" data-partner-name="${escapeHtml(m.name || 'tu Match')}" style="font-size: 12px; font-weight: 700; padding: 12px; border-radius: 10px; display: flex; align-items: center; justify-content: center; gap: 6px; box-shadow: 0 4px 14px rgba(240,168,48,0.35);">
                ${isLetterBurned ? '💬 Continuar Chat Temporal (48h)' : '💌 Abrir Mensaje Confidencial y Coordinar 2ª Cita'}
              </button>
            </div>
          </div>
        `).join('')}

        <div style="border-top: 1px dashed ${isLetterBurned ? 'var(--linea)' : 'rgba(26,18,11,0.25)'}; padding-top: 12px; margin-top: 16px; text-align: right;">
          <p style="font-family: var(--font-display); font-size: 13.5px; font-style: italic; margin: 0; color: ${isLetterBurned ? 'var(--humo)' : '#3d2b1f'};">
            Afectuosamente,<br>
            <b>El Anfitrión de Sala</b><br>
            <small style="font-family: var(--font-mono); font-size: 10px; color: ${isLetterBurned ? 'var(--humo)' : '#5c4c3d'};">RONDA System · Bogotá</small>
          </p>
        </div>

        ${Auth.currentUser?.satisfactionFeedback ? '' : `
        <button id="btn-open-satisfaction" class="btn" style="width: 100%; margin-top: 14px; font-size: 11.5px; font-weight: 700; padding: 11px; border: 1px dashed ${isLetterBurned ? 'rgba(240,168,48,0.4)' : 'rgba(168,108,14,0.6)'}; background: ${isLetterBurned ? 'rgba(240,168,48,0.06)' : 'rgba(240,168,48,0.16)'}; color: ${isLetterBurned ? 'var(--luz)' : '#5c3a06'}; display: flex; align-items: center; justify-content: center; gap: 8px;">
          🥂 ¿Cómo vibró tu noche? Sellar veredicto
        </button>
        `}

        ${(!postState.matches || postState.matches.length === 0) ? `
        <button id="btn-done-matches" class="btn ambar" style="width: 100%; margin-top: 10px; font-size: 12px; font-weight: 700; padding: 12px;">
          Explorar Próxima Cartelera de Eventos
        </button>
        ` : ''}
      </div>
    `;

    document.getElementById('btn-open-satisfaction')?.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('satisfaction:open'));
    });

    // Conectar TODOS los botones de match (soporta 1 o múltiples matches)
    container.querySelectorAll('.js-open-match-chat').forEach((btn) => {
      btn.addEventListener('click', () => {
        const el = btn as HTMLElement;
        const partnerUid = el.dataset.partnerUid || '';
        const partnerName = el.dataset.partnerName || 'tu Match';
        if (isLetterBurned) {
          void this.openTemporalChat(partnerName, partnerUid);
        } else {
          this.triggerMissionImpossibleAutodestruction(partnerName, partnerUid);
        }
      });
    });

    if (!isRevealed) {
      let secondsLeft = 4 * 3600 + 18 * 60 + 32;
      const elCount = document.getElementById('countdown-reveal');
      this.countdownInterval = setInterval(() => {
        if (secondsLeft <= 0) {
          this.stopCountdown();
          this.triggerOpenLetterAnimation(postState);
        } else {
          secondsLeft--;
          const hrs = Math.floor(secondsLeft / 3600);
          const mins = Math.floor((secondsLeft % 3600) / 60);
          const secs = secondsLeft % 60;
          if (elCount) {
            elCount.textContent = `${hrs.toString().padStart(2, '0')}h : ${mins.toString().padStart(2, '0')}m : ${secs.toString().padStart(2, '0')}s`;
          }
        }
      }, 1000);

      document.getElementById('wax-seal-btn')?.addEventListener('click', () => {
        this.triggerOpenLetterAnimation(postState);
      });

      document.getElementById('btn-open-letter')?.addEventListener('click', () => {
        this.triggerOpenLetterAnimation(postState);
      });
    }

    document.getElementById('btn-done-matches')?.addEventListener('click', async () => {
      const history = Array.isArray(user.reservationsHistory) ? [...user.reservationsHistory] : [];
      if (user.activeReservation && !history.some((h: any) => h.eventId === user.activeReservation?.eventId)) {
        history.unshift({ ...user.activeReservation, status: 'completed' } as any);
      }
      user.reservationsHistory = history;
      delete user.postEventState;
      delete user.activeReservation;
      delete user.activeEventId;
      await DB.updateUserProfile(user.uid, {
        reservationsHistory: history,
        postEventState: null,
        activeReservation: null,
        activeEventId: null
      });
      window.dispatchEvent(new CustomEvent('view:switch', { detail: 'view-lobby' }));
      this.renderDiscoveryFeed();
    });
  }

  triggerOpenLetterAnimation(postState: any) {
    const waxSeal = document.getElementById('wax-seal-btn');
    const flap = document.getElementById('envelope-flap');
    const letter = document.getElementById('letter-parchment');
    const envelopeSection = document.getElementById('envelope-section');

    if (waxSeal) waxSeal.classList.add('cracking');

    setTimeout(() => {
      if (flap) flap.classList.add('open');
    }, 350);

    setTimeout(async () => {
      if (envelopeSection) envelopeSection.style.display = 'none';
      if (letter) {
        letter.classList.add('revealed');
      }

      const user = Auth.currentUser;
      if (user && user.postEventState) {
        user.postEventState.isRevealed = true;
        await DB.updateUserProfile(user.uid, { postEventState: user.postEventState });
      }

      this.showToast('💌 ¡Correspondencia abierta! Has tenido match mutuo ✨');
    }, 700);
  }

  // Protocolo de Autodestrucción Misión Imposible
  triggerMissionImpossibleAutodestruction(partnerName: string, partnerUid: string = '') {
    const letter = document.getElementById('letter-parchment');
    if (!letter) return;

    letter.classList.add('mission-burn-active');
    this.showToast('🔥 Este mensaje se autodestruirá en 5 segundos...');

    setTimeout(async () => {
      letter.style.display = 'none';
      const user = Auth.currentUser;
      if (user && user.postEventState) {
        user.postEventState.isLetterBurned = true;
        if (!user.postEventState.chatExpiresAtIso) {
          user.postEventState.chatExpiresAtIso = new Date(Date.now() + 48 * 3600000).toISOString();
        }
        await DB.updateUserProfile(user.uid, { postEventState: user.postEventState });
      }
      await this.openTemporalChat(partnerName, partnerUid);
    }, 4500);
  }

  // Apertura y Gestión del Chat Temporal Seguro (48 Horas) en tiempo real vía /chats/{chatId}/messages
  async openTemporalChat(partnerName: string, partnerUid: string = '') {
    const modal = document.getElementById('modal-temporal-chat');
    if (!modal) return;

    const user = Auth.currentUser;
    if (!user) return;

    if (this.chatUnsub) {
      this.chatUnsub();
      this.chatUnsub = null;
    }

    const matchesList: any[] = Array.isArray(user.postEventState?.matches) ? user.postEventState.matches : [];
    const matchedByName = matchesList.find((m: any) => m?.name === partnerName);
    const firstMatch: any = matchesList[0];
    const resolvedPartnerUid = partnerUid || matchedByName?.uid || matchedByName?.id || firstMatch?.uid || firstMatch?.id || '';
    this.activeChatPartnerUid = resolvedPartnerUid;
    this.activeChatPartnerName = partnerName;

    const elPartnerName = document.getElementById('chat-partner-name');
    if (elPartnerName) elPartnerName.textContent = partnerName;

    this.activeChatId = null;
    this.chatMessages = [];
    this.renderChatStream();
    modal.classList.add('active');

    let expireTime = user.postEventState?.chatExpiresAtIso
      ? new Date(user.postEventState.chatExpiresAtIso).getTime()
      : Date.now() + 48 * 3600000;

    if (resolvedPartnerUid) {
      const eventId = user.postEventState?.eventId || user.activeEventId || 'ronda';
      const initChannel = async () => {
        try {
          const { chatId, chatExpiresAtMs } = await DB.ensureMatchChat(
            eventId,
            user.uid,
            resolvedPartnerUid,
            expireTime
          );
          this.activeChatId = chatId;
          expireTime = chatExpiresAtMs;

          this.chatUnsub = DB.subscribeToChatMessages(
            chatId,
            (rawMessages) => {
              this.chatMessages = rawMessages.map((m) => {
                const d = new Date(m.timestamp);
                const time = `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
                return {
                  id: m.id,
                  sender: m.senderId === user.uid ? 'me' : 'partner',
                  text: m.text,
                  time,
                  timestamp: m.timestamp
                };
              });
              this.renderChatStream();
            },
            () => {
              this.showToast('⚠️ No se pudo sincronizar el chat (verifica que la ventana de 48h siga activa).');
            }
          );
        } catch (err) {
          console.error('[Chat] Error inicializando canal compartido:', err);
          this.activeChatId = null;
          this.showToast('⚠️ Error conectando el chat temporal.');
        }
      };
      this.chatReadyPromise = initChannel();
      await this.chatReadyPromise;
    } else {
      this.chatReadyPromise = null;
      this.activeChatId = null;
    }

    // Sincronizar temporizador de 48h
    if (this.countdownInterval) clearInterval(this.countdownInterval);
    const updateBadge = () => {
      const remaining = expireTime - Date.now();
      const badge = document.getElementById('chat-timer-badge');
      if (!badge) return;
      if (remaining <= 0) {
        if (this.countdownInterval) clearInterval(this.countdownInterval);
        badge.textContent = '⏳ Expirado';
      } else {
        const h = Math.floor(remaining / 3600000);
        const m = Math.floor((remaining % 3600000) / 60000);
        badge.textContent = `⏳ Expira en: ${h}h ${m}m`;
      }
    };
    updateBadge();
    this.countdownInterval = setInterval(updateBadge, 60000);
  }

  renderChatStream() {
    const stream = document.getElementById('chat-stream');
    if (!stream) return;

    if (this.chatMessages.length === 0) {
      stream.innerHTML = `
        <div style="text-align: center; color: var(--humo); font-size: 12px; padding: 28px 16px; opacity: 0.85;">
          ✨ Canal seguro activo por 48h. Rompe el hielo y coordinen su segunda cita.
        </div>
      `;
      return;
    }

    stream.innerHTML = this.chatMessages.map(msg => `
      <div class="chat-msg ${msg.sender === 'me' ? 'me' : 'partner'}">
        ${escapeHtml(msg.text)}
        <span class="chat-msg-time">${escapeHtml(msg.time)}</span>
      </div>
    `).join('');

    stream.scrollTop = stream.scrollHeight;
  }

  async handleSendChatMessage() {
    const input = document.getElementById('input-chat-msg') as HTMLInputElement;
    const warning = document.getElementById('chat-security-warning');
    const sendBtn = document.getElementById('btn-chat-send') as HTMLButtonElement | null;
    if (!input) return;

    const text = input.value.trim();
    if (!text) return;

    // Filtro estricto anti-contacto mediante PrivacyPolicy (Teléfonos, WhatsApp, @handle, redes, direcciones)
    const check = PrivacyPolicy.detectProhibitedContact(text);

    if (check.prohibited) {
      if (warning) {
        warning.style.display = 'block';
        setTimeout(() => { warning.style.display = 'none'; }, 4000);
      }
      RondaDialog.alert({
        title: 'Violación de Privacidad',
        message: '⚠️ ' + (check.reason || 'Está estrictamente prohibido compartir números de teléfono, WhatsApp, redes sociales o direcciones en este chat.') + ' El sistema protege tu privacidad y la de la otra persona. Coordinen su segunda cita únicamente en locales asociados.',
        icon: '🛡️',
        type: 'danger'
      });
      return;
    }

    if (warning) warning.style.display = 'none';

    const user = Auth.currentUser;
    if (!user) return;

    if (this.chatReadyPromise) {
      await this.chatReadyPromise;
    }
    if (!this.activeChatId && this.activeChatPartnerUid) {
      try {
        const eventId = user.postEventState?.eventId || user.activeEventId || 'ronda';
        const { chatId } = await DB.ensureMatchChat(eventId, user.uid, this.activeChatPartnerUid);
        this.activeChatId = chatId;
      } catch (err) {
        console.error('[Chat] Reintento ensureMatchChat falló:', err);
      }
    }
    if (!this.activeChatId) {
      this.showToast('⚠️ Canal de chat no disponible. Cierra y vuelve a abrir la conversación.');
      return;
    }

    input.value = '';
    if (sendBtn) sendBtn.disabled = true;

    try {
      await DB.sendChatMessage(this.activeChatId, user.uid, text);
    } catch (err: any) {
      console.error('[Chat] Error enviando mensaje:', err);
      input.value = text;
      await RondaDialog.alert({
        title: 'No se pudo enviar el mensaje',
        message: err?.code === 'permission-denied'
          ? 'El mensaje fue bloqueado por reglas de privacidad o el chat de 48h ya expiró.'
          : 'Ocurrió un error al enviar el mensaje. Intenta de nuevo.',
        icon: '⚠️',
        type: 'danger'
      });
    } finally {
      if (sendBtn) sendBtn.disabled = false;
      input.focus();
    }
  }

  renderClientView() {
    const container = document.getElementById('client-content');
    if (!container) return;

    const user = Auth.currentUser;
    if (!user) return;

    const backBtn = document.getElementById('btn-client-back-feed');
    if (backBtn) {
      if (user.postEventState && !user.postEventState.isRevealed) {
        backBtn.style.display = 'none';
      } else {
        backBtn.style.display = 'inline-flex';
      }
    }

    const resStatusEl = document.getElementById('client-reservation-status');
    if (resStatusEl) {
      resStatusEl.style.display = user.postEventState ? 'none' : 'inline-flex';
    }

    if (user.postEventState) {
      this.renderDayAfterMatchesView(user.postEventState);
      return;
    }

    const res = user.activeReservation;
    if (!res) {
      container.innerHTML = `
        <div style="background: rgba(22,15,29,0.7); border: 1px solid var(--linea); border-radius: 18px; padding: 36px 20px; text-align: center; margin-top: 20px;">
          <span style="font-size: 38px; display: block; margin-bottom: 12px;">🍸</span>
          <h3 style="font-family: var(--font-display); font-size: 22px; color: var(--papel); margin: 0 0 8px;">Sin Convocatoria Activa en Sala</h3>
          <p style="font-size: 13px; color: var(--humo); line-height: 1.5; margin: 0 auto 20px; max-width: 320px;">
            Aún no tienes una mesa confirmada para esta noche. Explora las próximas noches exclusivas o comunícate con Concierge para tu asignación de mesa.
          </p>
          <a href="/" id="btn-client-go-home" class="btn ambar" style="display: inline-flex; padding: 12px 24px; font-weight: 700; text-decoration: none; font-size: 12px;">
            Ver Próximas Noches
          </a>
        </div>
      `;
      document.getElementById('btn-client-go-home')?.addEventListener('click', (e) => {
        e.preventDefault();
        window.location.href = '/';
      });
      return;
    }

    if (!this.hasValidCheckIn(res, user)) {
      this.renderCheckInPendingView(res);
      return;
    }

    const match = this.getMyCurrentMatch(user);

    if (match) {
      const partner = match.p1.uid === user.uid ? match.p2 : match.p1;
      const partnerUser: any = partner as any;
      const partnerTags = (partnerUser.tags && partnerUser.tags.length > 0)
        ? partnerUser.tags
        : (partnerUser.preferredZones && partnerUser.preferredZones.length > 0)
          ? partnerUser.preferredZones.map((z: string) => `ZONA: ${z.toUpperCase()}`)
          : ['CONVERSACIÓN', 'COCTELERÍA DE AUTOR', 'AFINIDAD'];
      
      container.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px;">
          <span style="font-family: var(--font-mono); font-size: 11.5px; color: var(--luz); text-transform: uppercase; letter-spacing: 0.14em; font-weight: 700;">
            RONDA ${this.currentEvent?.currentRound || 1} DE 9
          </span>
          <span style="font-family: var(--font-mono); font-size: 10px; color: var(--papel); background: rgba(240,168,48,0.15); border: 1px solid rgba(240,168,48,0.4); padding: 4px 10px; border-radius: 999px; font-weight: 700;">
            EN MARCHA
          </span>
        </div>

        <div style="text-align: center; margin-bottom: 20px;">
          <h1 id="match-timer" style="font-family: var(--font-mono); font-size: 56px; color: var(--papel); margin: 0; font-weight: 800; font-variant-numeric: tabular-nums; line-height: 1;">05:00</h1>
          <div style="width: 100%; height: 3px; background: rgba(243,237,226,0.1); border-radius: 2px; margin-top: 14px; overflow: hidden; position: relative;">
             <div id="match-timer-progress" style="position: absolute; left: 0; top: 0; height: 100%; width: 50%; background: var(--luz); transition: width 1s linear;"></div>
          </div>
        </div>
        
        <div style="background: rgba(14,9,18,0.7); border: 1px solid rgba(243,237,226,0.1); border-radius: 16px; padding: 20px 16px; margin-bottom: 16px; text-align: center;">
          <h4 style="font-family: var(--font-display); font-size: 32px; color: var(--papel); margin: 0 0 4px; font-weight: 700;">${partner.name.split(' ')[0]}</h4>
          <span class="chip verde" style="font-size: 9.5px; padding: 2px 8px; margin-bottom: 8px; display: inline-flex; align-items: center; gap: 4px;">💼 LinkedIn Verificado</span>
          <p style="font-size: 13px; color: var(--humo); font-family: var(--font-body); margin: 0 0 16px;">${partner.age || '29'} años - mesa ${match.tableId}</p>
          
          <div style="display: flex; flex-direction: column; gap: 8px; align-items: center; margin-bottom: 20px;">
            ${partnerTags.map((tag: string) => `<span style="font-family: var(--font-mono); font-size: 10px; color: var(--humo); background: rgba(243,237,226,0.06); border: 1px solid rgba(243,237,226,0.12); padding: 6px 14px; border-radius: 999px; letter-spacing: 0.08em; text-transform: uppercase;">${tag}</span>`).join('')}
          </div>
        </div>

        <div style="display: flex; gap: 12px; margin-bottom: 12px;">
          <button id="btn-vote-no" class="btn" style="flex: 1; border-color: rgba(243,237,226,0.15); color: var(--papel); background: rgba(243,237,226,0.03); font-size: 14px; font-weight: 700; padding: 14px; border-radius: 12px;" data-target="${partner.uid}">No</button>
          <button id="btn-vote-yes" class="btn" style="flex: 1; border: none; background: #2e6b54; color: #fff; font-size: 14px; font-weight: 700; padding: 14px; border-radius: 12px;" data-target="${partner.uid}">Sí</button>
        </div>
        
        <p style="font-size: 10.5px; color: var(--humo); font-family: var(--font-mono); text-align: center; margin: 0 0 18px; line-height: 1.4;">
          Tu respuesta es privada. Solo se<br>revela si es mutua.
        </p>

        <!-- Dynamic Transition Alert Box (Hidden by default, shown when time is low) -->
        <div id="match-transition-alert" style="display: none; background: rgba(240,168,48,0.08); border: 1px solid rgba(240,168,48,0.3); border-radius: 12px; padding: 12px 14px; margin-bottom: 16px; display: flex; gap: 10px; align-items: flex-start;">
          <span style="font-size: 14px;">🔔</span>
          <p style="font-size: 12px; color: var(--luz); margin: 0; line-height: 1.4;">
            Al sonar la campana pasas a la<br><b>mesa 12</b>. Tienes 2 minutos.
          </p>
        </div>

        <!-- Table Grid (Hidden by default, shown during transition) -->
        <div id="match-table-grid" style="display: none; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 12px;">
          ${[1,2,3,4,5,6,7,8,9,10,11,12].map(num => {
            const isCurrent = num === parseInt(match.tableId);
            const isNext = num === 12;
            const style = isCurrent ? 'background: var(--luz); color: #1a1020; border: 1px solid var(--luz); font-weight: 800;' : (isNext ? 'background: transparent; color: var(--luz); border: 1px dashed var(--luz);' : 'background: rgba(243,237,226,0.03); color: var(--humo); border: 1px solid rgba(243,237,226,0.1);');
            return `<div style="aspect-ratio: 1; display: flex; align-items: center; justify-content: center; font-family: var(--font-mono); font-size: 11px; border-radius: 10px; ${style}">${num.toString().padStart(2, '0')}</div>`;
          }).join('')}
        </div>
        <p id="match-table-legend" style="display: none; font-size: 9px; color: var(--humo); font-family: var(--font-mono); text-align: center; text-transform: uppercase; letter-spacing: 0.08em; margin: 0 0 16px;">
          Tu mesa ahora · próxima mesa · barra libre
        </p>

        <button id="btn-safeword" class="btn" style="border: 1px dashed var(--vino); color: #f08ca8; background: transparent; width: 100%; font-weight: 700; font-size: 10.5px; padding: 12px; border-radius: 999px;">⚠️ Solicitar Asistencia Discreta</button>
      `;
      setTimeout(() => this.startTimer(300), 100);
    } else {
      const isCheckedIn = res.status === 'checked_in';

      const checkInBanner = isCheckedIn ? `
        <div style="background: rgba(46,107,84,0.18); border: 1px solid var(--botella); border-radius: 14px; padding: 12px 14px; margin-bottom: 16px; text-align: center;">
          <b style="color: #79D3AC; font-size: 12.5px; display: block;">🍸 Trago Canjeado · ¡Estás en Barra!</b>
          <span style="font-size: 11px; color: var(--humo);">Prepárate para la 1ª campanada y toma asiento en la <b>Mesa ${res.tableNumber}</b></span>
        </div>
      ` : '';

      container.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin: 0 0 16px;">
          <h3 style="font-family: var(--font-display); font-size: 26px; font-weight: 700; color: var(--papel); margin: 0; letter-spacing: -0.01em;">Tu reserva</h3>
          <span style="font-family: var(--font-mono); font-size: 11px; color: var(--luz); background: rgba(240,168,48,0.12); border: 1px solid rgba(240,168,48,0.35); padding: 4px 10px; border-radius: 999px; font-weight: 700; letter-spacing: 0.04em;">${res.bookingCode}</span>
        </div>

        ${checkInBanner}
        
        <div class="ticket-flip-container" id="ticket-flip-card">
          <div class="ticket-flip-inner">
            <!-- FRONT: Original Ticket -->
            <div class="ticket-flip-front">
              <div class="reserva-pass">
                <div class="reserva-pass-notch-left"></div>
                <div class="reserva-pass-notch-right"></div>
      
                <div style="text-align: center; margin-bottom: 14px;">
                  <p style="font-family: var(--font-display); font-size: 22px; font-weight: 800; letter-spacing: 0.22em; margin: 0 0 3px; color: #17101d;">R O N D A</p>
                  <p style="font-family: var(--font-mono); font-size: 10px; letter-spacing: 0.12em; text-transform: uppercase; color: #73675a; margin: 0;">${res.dayDate}</p>
                </div>
                
                <div style="font-size: 12px; margin-bottom: 6px; display: flex; justify-content: space-between; gap: 8px; align-items: baseline;">
                  <span style="color: #73675a; font-family: var(--font-mono); font-size: 11px;">Local</span>
                  <b style="color: #17101d; font-family: var(--font-display); font-size: 14.5px;">${res.venueName}</b>
                </div>
                <div style="font-size: 11.5px; display: flex; justify-content: space-between; gap: 8px; align-items: baseline;">
                  <span style="color: #73675a; font-family: var(--font-mono); font-size: 11px;">Dirección</span>
                  <a href="${res.mapsUrl || '#'}" target="_blank" style="color: #1b4332; text-decoration: underline; font-family: var(--font-mono); font-size: 11px; font-weight: 600; display: inline-flex; align-items: center; gap: 3px;">
                    📍 ${res.venueAddress}
                  </a>
                </div>
                
                <div class="reserva-pass-divider"></div>
                
                <div style="text-align: center; margin: 8px 0 14px;">
                  <p style="font-family: var(--font-display); font-size: 48px; font-weight: 800; color: #17101d; margin: 0; line-height: 0.95;">${res.tableNumber}</p>
                  <p style="font-family: var(--font-mono); font-size: 10px; text-transform: uppercase; color: #73675a; letter-spacing: 0.16em; margin: 4px 0 0;">Tu mesa de salida</p>
                </div>
                
                <!-- Trago Elegido con Imagen Sin Fondo -->
                <div style="background: rgba(46,107,84,0.1); border: 1px solid rgba(46,107,84,0.25); border-radius: 14px; padding: 12px 14px; margin-bottom: 16px; display: flex; align-items: center; gap: 12px;">
                  <img src="${res.cocktailImg || '/assets/coctel-negroni.svg'}" alt="${res.cocktailName}" style="width: 48px; height: 56px; object-fit: contain; flex-shrink: 0;">
                  <div>
                    <p style="font-size: 11.5px; color: var(--botella); font-weight: 700; margin: 0 0 2px;">🍸 Trago Elegido Incluido</p>
                    <b style="font-size: 12px; color: #17101d; display: block;">${res.cocktailName}</b>
                    <span style="font-size: 10px; color: #555; line-height: 1.3; display: block; margin-top: 2px;">${res.cocktailDesc || ''}</span>
                  </div>
                </div>
      
                ${!isCheckedIn ? `
                  <div id="qr-client" aria-label="Código de acceso" style="margin: 0 auto 10px; width: 136px; height: 136px; display: grid; grid-template-columns: repeat(11, 1fr); gap: 2.5px; padding: 8px; background: #fff; border-radius: 8px; box-shadow: 0 4px 14px rgba(0,0,0,0.08);"></div>
                  <p style="font-family: var(--font-mono); font-size: 10.5px; text-align: center; color: #73675a; margin: 6px 0 0; letter-spacing: 0.04em;">Enséñalo en barra al llegar para tu cóctel</p>
                ` : `
                  <div style="background: rgba(46,107,84,0.12); border: 1.5px dashed var(--botella); border-radius: 12px; padding: 14px; text-align: center; margin: 8px 0 4px;">
                    <span style="font-size: 24px; display: block; margin-bottom: 2px;">🍸</span>
                    <b style="color: var(--botella); font-family: var(--font-display); font-size: 15px; display: block;">Trago Canjeado</b>
                    <span style="font-size: 11px; color: var(--humo); font-family: var(--font-mono);">Acceso a sala validado · Asiento: Mesa ${res.tableNumber}</span>
                  </div>
                `}
              </div>
            </div>

            <!-- BACK: NFT Card -->
            <div class="ticket-flip-back">
              <img src="/assets/img/founder-welcome-bg.jpg" class="nft-image-layer" alt="Pasaporte" style="object-fit: cover; width: 100%; height: 100%;">
              <div class="nft-overlay">
                <h4 style="font-family: var(--font-display); font-size: 20px; color: #ffd778; margin: 0 0 4px;">RONDA Passport</h4>
                <span style="font-size: 11px; font-family: var(--font-mono); color: var(--papel); display: block; margin-bottom: 6px;">Edición Exclusiva · ${res.cocktailName}</span>
                <span class="chip ambar" style="font-size: 9px; padding: 2px 6px;">${res.venueName}</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Acciones Post-Reserva -->
        <div style="display: flex; flex-direction: column; gap: 8px; margin-top: 18px;">
          ${!isCheckedIn ? `
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
              <a href="${res.mapsUrl || '#'}" target="_blank" class="btn" style="text-decoration: none; text-align: center; background: rgba(243,237,226,.06); border-color: var(--linea); font-size: 11.5px; padding: 10px; display: flex; align-items: center; justify-content: center; gap: 4px;">
                📍 Maps / Waze
              </a>
              
              <button id="btn-add-calendar" class="btn" style="background: rgba(243,237,226,.06); border-color: var(--linea); font-size: 11.5px; padding: 10px; display: flex; align-items: center; justify-content: center; gap: 4px;">
                📅 Calendario
              </button>
            </div>

            <button id="btn-open-manage-from-ticket" class="btn" style="background: rgba(243,237,226,.06); border-color: var(--linea); font-size: 12px; padding: 11px; display: flex; align-items: center; justify-content: center; gap: 6px;">
              ⚙️ Gestionar / Cambiar Sala o Cancelar
            </button>
          ` : ''}

        </div>

        ${!isCheckedIn ? `
          <div class="aviso" style="margin-top: 18px; font-size: 11.5px; padding: 12px 14px; border-radius: 14px;">
            ⚠️ <b>Compromiso RONDA:</b> No aparecer sin avisar: pierdes la entrada y <b>1 strike</b>.
          </div>
        ` : ''}
      `;

      if (!isCheckedIn) {
        this.renderQRCode('qr-client');
      }

      document.getElementById('ticket-flip-card')?.addEventListener('click', function() {
        this.classList.toggle('flipped');
      });

      document.getElementById('btn-open-manage-from-ticket')?.addEventListener('click', () => {
        this.openManageReservationsModal();
      });

      document.getElementById('btn-add-calendar')?.addEventListener('click', () => {
        const start = new Date(Date.now() + 86400000);
        const end = new Date(start.getTime() + 105 * 60000);
        downloadICSFile(
          `Cita RONDA en ${res.venueName}`,
          `Tu reserva confirmada (${res.bookingCode}). Mesa de salida: ${res.tableNumber}. Incluye: ${res.cocktailName}.`,
          res.venueAddress,
          start,
          end
        );
        this.showToast('📅 Archivo de calendario descargado');
      });

    }

    const safeWordBtn = document.getElementById('btn-safeword');
    if (safeWordBtn) {
      safeWordBtn.addEventListener('click', () => this.triggerSafeWord());
    }

    const btnVoteYes = document.getElementById('btn-vote-yes');
    const btnVoteNo = document.getElementById('btn-vote-no');
    const btnVoteYesEl = document.getElementById('btn-vote-yes');
    const btnVoteNoEl = document.getElementById('btn-vote-no');
    if (btnVoteYesEl && btnVoteNoEl) {
      const btnVoteYes = btnVoteYesEl as HTMLButtonElement;
      const btnVoteNo = btnVoteNoEl as HTMLButtonElement;
      btnVoteYes.addEventListener('click', () => this.handleVote(btnVoteYes.getAttribute('data-target') || '', true));
      btnVoteNo.addEventListener('click', () => this.handleVote(btnVoteNo.getAttribute('data-target') || '', false));
      // Corte de votación: deshabilitar emisión tras las 10:00 AM (Bogotá) del día siguiente.
      if (this.isVoteCutoffPassed(this.currentEvent?.dayDate)) {
        btnVoteYes.disabled = true;
        btnVoteNo.disabled = true;
        const alertEl = document.getElementById('match-transition-alert');
        if (alertEl) {
          alertEl.style.display = 'flex';
          alertEl.innerHTML =
            '<span style="font-size:14px;">🔔</span><p style="font-size:12px;color:var(--luz);margin:0;">Votación cerrada: corte a las 10:00 AM del día siguiente superado.</p>';
        }
      }
    }
  }

  async renderQRCode(elementId: string) {
    const qr = document.getElementById(elementId);
    if (!qr) return;
    qr.innerHTML = '';
    const user = Auth.currentUser;
    const uid = user ? user.uid : 'guest';
    
    try {
      const canvas = document.createElement('canvas');
      await QRCode.toCanvas(canvas, `CHECKIN:${uid}`, {
        width: 140,
        margin: 1,
        color: {
          dark: '#000000',
          light: '#ffffff'
        }
      });
      canvas.style.borderRadius = '8px';
      qr.appendChild(canvas);
    } catch (err) {
      console.error('Error generating QR', err);
    }
  }

  showToast(message: string) {
    notifications.showLegacyToast(message);
  }
}

export const ClientApp = new ClientAppService();
