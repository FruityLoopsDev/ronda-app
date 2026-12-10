/**
 * landing-waitlist-panel.ts — Módulo independiente "Lista de Espera Landing"
 * para el panel SuperAdmin.
 *
 * Gestiona la colección `landing_waitlist` de Firestore (entrantes de la
 * landing page), completamente separada de la colección `waitlist` de eventos.
 * Proporciona vista en tiempo real, filtros por zona/estado, cambio de estado,
 * exportación CSV y eliminación de registros.
 */
import type { Unsubscribe } from 'firebase/firestore';
import { DB } from '../db.js';
import type { LandingWaitlistEntry } from '../db.js';
import { RondaDialog } from '../dialog.js';
import { escapeHtml } from '../utils.js';
import type { SuperAdminPanel } from './context.js';

type LandingWaitlistStatus = NonNullable<LandingWaitlistEntry['status']>;

const STATUS_LABELS: Record<LandingWaitlistStatus, string> = {
  waiting: 'En espera',
  notified: 'Notificado',
  converted: 'Convertido',
  archived: 'Archivado',
};

const STATUS_STYLES: Record<LandingWaitlistStatus, { color: string; bg: string; border: string }> = {
  waiting: { color: '#F0A830', bg: 'rgba(240,168,48,0.12)', border: 'rgba(240,168,48,0.35)' },
  notified: { color: '#60a5fa', bg: 'rgba(96,165,250,0.12)', border: 'rgba(96,165,250,0.35)' },
  converted: { color: '#79D3AC', bg: 'rgba(121,211,172,0.12)', border: 'rgba(121,211,172,0.35)' },
  archived: { color: '#9ca3af', bg: 'rgba(156,163,175,0.12)', border: 'rgba(156,163,175,0.3)' },
};

function normalizeZone(raw?: string): string {
  const z = (raw || '').trim();
  return z || 'Sin zona especificada';
}

  async render(stage: HTMLElement): Promise<void> {
    this.stage = stage;
    this.loading = true;
    stage.innerHTML = this.shell();
    this.bindControls();
    this.startRealtime();
  }

  async refresh(): Promise<void> {
    const fresh = await DB.getLandingWaitlistEntries();
    this.entries = fresh;
    this.loading = false;
    this.updateView();
  }

  destroy(): void {
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    this.stage = null;
  }

  private startRealtime(): void {
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    this.unsub = DB.subscribeToLandingWaitlistEntries(
      (entries) => {
        this.entries = entries;
        this.loading = false;
        this.updateView();
      },
      (err) => {
        this.loading = false;
        const tbody = document.getElementById('lw-tbody');
        if (tbody) {
          tbody.innerHTML = `<tr><td colspan="6" style="padding:20px; color:#ff8ca8; font-size:12px;">⚠️ Error cargando landing waitlist en tiempo real: ${escapeHtml(err.message)}</td></tr>`;
        }
      }
    );
  }