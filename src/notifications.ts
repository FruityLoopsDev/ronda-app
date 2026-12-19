import { db, auth, messaging } from './firebase-config';
import { collection, query, orderBy, limit, onSnapshot, updateDoc, doc, getDoc, addDoc, writeBatch, Timestamp, setDoc } from 'firebase/firestore';
import { getToken } from 'firebase/messaging';
import { escapeHtml } from './utils.js';

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  type: 'match' | 'reservation' | 'system' | 'alert';
  read: boolean;
  actionUrl?: string;
  createdAt: Timestamp;
}

class NotificationSystem {
  private panel: HTMLElement | null = null;
  private badge: HTMLElement | null = null;
  private list: HTMLElement | null = null;
  private container: HTMLElement | null = null;
  
  private notifications: AppNotification[] = [];
  private unsubscribe: (() => void) | null = null;
  private reminderTimer: number | null = null;

  init() {
    this.panel = document.getElementById('notification-panel');
    this.badge = document.getElementById('notification-badge');
    this.list = document.getElementById('notification-list');
    this.container = document.getElementById('toast-container');

    // Cerrar panel al hacer clic fuera
    document.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (this.panel?.classList.contains('active')) {
        if (!this.panel.contains(target) && !target.closest('#btn-notifications')) {
          this.panel.classList.remove('active');
          this.panel.style.display = 'none';
        }
      }
    });

    // Escuchar cambios de auth
    auth.onAuthStateChanged((user) => {
      if (user) {
        this.subscribeToNotifications(user.uid);
        this.requestPushPermission(user.uid);
      } else {
        if (this.unsubscribe) this.unsubscribe();
        this.notifications = [];
        this.updateUI();
      }
    });
  }

  private async requestPushPermission(uid: string) {
    if (!messaging || !('Notification' in window)) return;

    try {
      const permission = await Notification.requestPermission();
      if (permission === 'granted') {
        const swReg = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
        const currentToken = await getToken(messaging, { 
          serviceWorkerRegistration: swReg
        });
        
        if (currentToken) {
          await setDoc(doc(db, 'users', uid, 'pushTokens', currentToken), {
            token: currentToken,
            createdAt: Timestamp.now(),
            device: navigator.userAgent
          });
        }
      }
    } catch (error) {
      console.warn('Error configuring Push Notifications', error);
    }
  }

  togglePanel() {
    this.ensureBellPanel();
    if (!this.panel) return;
    this.panel.classList.toggle('active');
    this.panel.style.display = this.panel.classList.contains('active') ? 'flex' : 'none';
  }

  refreshUI() {
    this.ensureBellPanel();
    this.updateUI();
  }

  private ensureBellPanel() {
    this.badge = document.getElementById('notification-badge');
    if (this.panel?.isConnected && this.list?.isConnected) return;

    const existing = document.getElementById('notification-panel');
    if (existing) {
      this.panel = existing;
      this.list = document.getElementById('notification-list');
      return;
    }

    if (!document.body) return;
    const panel = document.createElement('div');
    panel.id = 'notification-panel';
    panel.style.cssText = 'display:none;flex-direction:column;position:fixed;top:64px;right:16px;width:min(340px,calc(100vw - 32px));max-height:420px;background:#16101c;border:1px solid rgba(240,168,48,0.35);border-radius:16px;box-shadow:0 20px 50px rgba(0,0,0,0.8);z-index:9999;overflow:hidden;';
    panel.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 14px;border-bottom:1px solid rgba(243,237,226,0.1);background:rgba(240,168,48,0.06);">
        <b style="font-family:var(--font-mono);font-size:11px;color:var(--luz,#f0a830);text-transform:uppercase;letter-spacing:0.08em;">🔔 Notificaciones (últimas 3)</b>
        <button type="button" id="btn-notif-mark-all" style="background:transparent;border:none;color:var(--humo,#a89bb0);font-size:10.5px;font-family:var(--font-mono);cursor:pointer;text-decoration:underline;padding:0;">Marcar leídas</button>
      </div>
      <div id="notification-list" style="display:flex;flex-direction:column;gap:8px;padding:12px;overflow-y:auto;"></div>
    `;
    document.body.appendChild(panel);
    document.getElementById('btn-notif-mark-all')?.addEventListener('click', (e) => {
      e.stopPropagation();
      void this.markAllRead();
    });
    this.panel = panel;
    this.list = document.getElementById('notification-list');
  }

  private subscribeToNotifications(uid: string) {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
    const q = query(
      collection(db, 'users', uid, 'notifications'),
      orderBy('createdAt', 'desc'),
      limit(10)
    );
    
    this.unsubscribe = onSnapshot(q, (snapshot) => {
      snapshot.docChanges().forEach((change) => {
        if (change.type === 'added') {
          const data = change.doc.data() as AppNotification;
          if (!data.read && data.createdAt?.toMillis && Date.now() - data.createdAt.toMillis() < 10000) {
            this.showToast(data, false);
          }
        }
      });

      this.notifications = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as AppNotification));
      this.updateUI();
    }, (error) => {
      console.warn('No se pudo suscribir a notificaciones:', error.message);
    });
  }

  private updateUI() {
    this.ensureBellPanel();
    if (!this.badge || !this.list) return;

    const latestThree = this.notifications.slice(0, 3);
    const unreadCount = latestThree.filter(n => !n.read).length;
    
    // Update Badge
    if (unreadCount > 0) {
      this.badge.style.display = 'flex';
      this.badge.textContent = unreadCount.toString();
    } else {
      this.badge.style.display = 'none';
    }

    // Update List (solamente las últimas 3)
    if (latestThree.length === 0) {
      this.list.innerHTML = '<div class="notif-empty" style="text-align:center;color:var(--humo,#a89bb0);font-size:12px;padding:18px 8px;">No hay notificaciones recientes</div>';
      return;
    }

    this.list.innerHTML = latestThree.map(n => `
      <div class="notif-item ${n.read ? '' : 'unread'}" data-notif-id="${escapeHtml(n.id)}" data-action-url="${escapeHtml(n.actionUrl || '')}" style="display:flex;gap:10px;align-items:flex-start;padding:10px 11px;border-radius:11px;cursor:pointer;background:${n.read ? 'rgba(243,237,226,0.03)' : 'rgba(240,168,48,0.1)'};border:1px solid ${n.read ? 'rgba(243,237,226,0.08)' : 'rgba(240,168,48,0.35)'};">
        <div class="notif-icon" style="font-size:16px;line-height:1.2;">${this.getIconForType(n.type)}</div>
        <div class="notif-content" style="min-width:0;flex:1;">
          <h5 style="margin:0 0 2px;font-size:12px;color:var(--papel,#f3ede2);font-weight:700;">${escapeHtml(n.title)}</h5>
          <p style="margin:0 0 4px;font-size:11px;color:var(--humo,#c7bdce);line-height:1.35;">${escapeHtml(n.body)}</p>
          <span class="notif-time" style="font-size:9.5px;color:var(--luz,#f0a830);font-family:var(--font-mono);">${this.formatTime(n.createdAt)}</span>
        </div>
      </div>
    `).join('');

    this.list.querySelectorAll('.notif-item').forEach((item) => {
      item.addEventListener('click', () => {
        const el = item as HTMLElement;
        void this.handleNotifClick(el.dataset.notifId || '', el.dataset.actionUrl || '');
      });
    });
  }

  async handleNotifClick(id: string, actionUrl: string) {
    const user = auth.currentUser;
    if (!user) return;
    
    // Mark as read
    await updateDoc(doc(db, 'users', user.uid, 'notifications', id), { read: true });
    
    if (this.panel?.classList.contains('active')) {
      this.panel.classList.remove('active');
      this.panel.style.display = 'none';
    }
    if (actionUrl && actionUrl !== 'undefined') {
      if (actionUrl === '/client') {
        window.dispatchEvent(new CustomEvent('view:switch', { detail: 'view-client' }));
      }
    }
  }

  async markAllRead() {
    const user = auth.currentUser;
    if (!user) return;

    const unread = this.notifications.filter(n => !n.read);
    if (unread.length === 0) return;

    const batch = writeBatch(db);
    unread.forEach(n => {
      batch.update(doc(db, 'users', user.uid, 'notifications', n.id), { read: true });
    });
    await batch.commit();
  }

  /**
   * Contenedor de toasts con autocuración.
   *
   * `init()` solo se invoca en la app principal; en los portales (admin, crm,
   * superadmin, network) nadie lo llamaba y `container` quedaba en null, así que
   * TODOS los avisos de esas consolas se descartaban en silencio.
   */
  private ensureContainer(): HTMLElement | null {
    if (this.container?.isConnected) return this.container;

    this.container = document.getElementById('toast-container');
    if (this.container) return this.container;

    if (!document.body) return null;
    const created = document.createElement('div');
    created.id = 'toast-container';
    document.body.appendChild(created);
    this.container = created;
    return created;
  }

  showToast(
    notif: AppNotification | { title: string, body: string, type: 'match' | 'reservation' | 'system' | 'alert' },
    persist: boolean = true
  ) {
    if (persist && auth.currentUser) {
      void addDoc(collection(db, 'users', auth.currentUser.uid, 'notifications'), {
        title: notif.title,
        body: notif.body,
        type: notif.type || 'system',
        read: false,
        createdAt: Timestamp.now()
      }).catch((err) => {
        console.warn('[Notifications] No se pudo guardar en Campanita:', err);
      });
    }

    const container = this.ensureContainer();
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast-v2 ${notif.type}`;

    // El cuerpo puede incluir datos del usuario (nombre, email): se escapa.
    toast.innerHTML = `
      <div class="toast-icon">${this.getIconForType(notif.type)}</div>
      <div class="toast-text">
        <h4>${escapeHtml(notif.title)}</h4>
        <p>${escapeHtml(notif.body)}</p>
      </div>
      <button class="toast-close">&times;</button>
    `;

    container.appendChild(toast);
    
    // Animar entrada
    requestAnimationFrame(() => toast.classList.add('show'));

    // Cerrar
    const closeBtn = toast.querySelector('.toast-close');
    const closeToast = () => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 400);
    };
    closeBtn?.addEventListener('click', closeToast);
    
    // Auto-close after 5s
    setTimeout(closeToast, 5000);
  }

  // Compatibilidad con el viejo showToast(string)
  showLegacyToast(message: string) {
    this.showToast({
      title: 'Notificación',
      body: message,
      type: 'system'
    });
  }

  private toBogotaDateKey(date: Date): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Bogota',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(date);
  }

  private parseEventStartDate(res: any, fallbackIso?: string): Date | null {
    const rawIso = res?.startIso || fallbackIso;
    if (rawIso) {
      const parsed = new Date(rawIso);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }

    const label = String(res?.dayDate || '').trim();
    if (!label) return null;
    if (/^hoy\b/i.test(label)) return new Date();
    if (/^mañana\b/i.test(label)) {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      return d;
    }

    const months: Record<string, number> = {
      ene: 0, enero: 0, feb: 1, febrero: 1, mar: 2, marzo: 2, abr: 3, abril: 3,
      may: 4, mayo: 4, jun: 5, junio: 5, jul: 6, julio: 6, ago: 7, agosto: 7,
      sep: 8, sept: 8, septiembre: 8, oct: 9, octubre: 9, nov: 10, noviembre: 10,
      dic: 11, diciembre: 11
    };
    const m = label.toLowerCase().match(/(\d{1,2})\s*(?:de\s*)?([a-záéíóú]+)(?:\s*(?:de\s*)?(\d{4}))?/i);
    if (m) {
      const day = Number(m[1]);
      const month = months[m[2]];
      const year = m[3] ? Number(m[3]) : new Date().getFullYear();
      if (month !== undefined && day >= 1 && day <= 31) {
        return new Date(year, month, day, 20, 0, 0);
      }
    }
    return null;
  }

  private async showBrowserNotification(title: string, body: string, tag: string): Promise<void> {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      let perm = Notification.permission;
      if (perm === 'default') {
        perm = await Notification.requestPermission();
      }
      if (perm !== 'granted') return;

      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration().catch(() => null);
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(title, {
            body,
            icon: '/favicon.ico',
            tag,
            data: { url: '/app' }
          });
          return;
        }
      }
      new Notification(title, { body, icon: '/favicon.ico', tag });
    } catch (err) {
      console.warn('[Notifications] No se pudo mostrar notificación del navegador:', err);
    }
  }

  /**
   * Evalúa la reserva activa y dispara recordatorios (1 día antes y el mismo día)
   * tanto en la Campanita (Firestore users/{uid}/notifications) como en el navegador.
   */
  async syncEventReminders(uid: string, res: any, fallbackStartIso?: string): Promise<void> {
    if (!uid || !res || !res.eventId) return;
    if (res.status === 'cancelled') return;

    const eventDate = this.parseEventStartDate(res, fallbackStartIso);
    if (!eventDate) return;

    const todayKey = this.toBogotaDateKey(new Date());
    const eventKey = this.toBogotaDateKey(eventDate);
    const todayUtc = Date.parse(`${todayKey}T00:00:00Z`);
    const eventUtc = Date.parse(`${eventKey}T00:00:00Z`);
    const diffDays = Math.round((eventUtc - todayUtc) / 86400000);

    const venue = res.venueName || 'tu bar aliado';
    const table = res.tableNumber ? ` · Mesa ${res.tableNumber}` : '';

    let reminderKind: 'day_before' | 'same_day' | null = null;
    let title = '';
    let body = '';

    if (diffDays === 1) {
      reminderKind = 'day_before';
      title = '📅 Mañana es tu noche RONDA';
      body = `Nos vemos mañana en ${venue}${table}. Llega 15 min antes para tu check-in y cóctel de bienvenida.`;
    } else if (diffDays === 0) {
      reminderKind = 'same_day';
      title = '🍸 ¡Hoy es tu noche RONDA!';
      body = `Tu cita en ${venue}${table} es hoy. Ten listo tu Pase de Abordaje en la app para el check-in en puerta.`;
    }

    if (reminderKind) {
      const reminderId = `reminder_${res.eventId}_${reminderKind}`;
      const localKey = `ronda_notif_sent_${uid}_${reminderId}`;
      const alreadyLocal = localStorage.getItem(localKey) === '1';

      if (!alreadyLocal) {
        try {
          const notifRef = doc(db, 'users', uid, 'notifications', reminderId);
          const existing = await getDoc(notifRef);
          if (!existing.exists()) {
            await setDoc(notifRef, {
              title,
              body,
              type: 'reservation',
              read: false,
              actionUrl: '/client',
              eventId: res.eventId,
              reminderKind,
              createdAt: Timestamp.now()
            });
            await this.showBrowserNotification(title, body, reminderId);
          }
          localStorage.setItem(localKey, '1');
        } catch (err) {
          console.warn('[Notifications] Error registrando recordatorio de evento:', err);
        }
      }
    }

    // Re-evaluar automáticamente cuando cambie de día o al llegar el día previo
    if (this.reminderTimer) {
      clearTimeout(this.reminderTimer);
      this.reminderTimer = null;
    }
    if (diffDays >= 1) {
      const msUntilNextCheck = Math.min(6 * 3600000, Math.max(60000, eventUtc - Date.now() - 86400000));
      this.reminderTimer = window.setTimeout(() => {
        void this.syncEventReminders(uid, res, fallbackStartIso);
      }, msUntilNextCheck);
    }
  }

  private getIconForType(type: string) {
    switch (type) {
      case 'match': return '✨';
      case 'reservation': return '📅';
      case 'alert': return '⚠️';
      default: return '🔔';
    }
  }

  private formatTime(timestamp: Timestamp) {
    if (!timestamp) return '';
    const date = timestamp.toDate();
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    
    if (diff < 60000) return 'Hace un momento';
    if (diff < 3600000) return `Hace ${Math.floor(diff/60000)} min`;
    if (diff < 86400000) return `Hace ${Math.floor(diff/3600000)} h`;
    return date.toLocaleDateString();
  }
}

const notifications = new NotificationSystem();

// Expose to window for inline onclick handlers
(window as any).Notifications = notifications;

export default notifications;
