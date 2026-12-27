/**
 * src/panels/acquisition-panel.ts
 * Dashboard de Adquisición — Métricas reales para SuperAdmin.
 * Muestra datos reales de Firestore con permisos validados por Security Rules.
 */
import type { Unsubscribe } from 'firebase/firestore';
import { DB } from '../db.js';
import { escapeHtml } from '../utils.js';
import { formatCop } from '../utils/number-format.js';
import type { SuperAdminPanel } from './context.js';

interface AcquisitionMetrics {
  leadsTotales: number;
  leadsPorFuente: Record<string, number>;
  perfilesVerificados: number;
  pagosConfirmados: number;
  fundadoresAsistentes: number;
  conversionPorEtapa: { etapa: string; total: number; conversion: number }[];
  conversionPorCampaña: { nombre: string; leads: number; conversion: number }[];
  rendimientoPorEmbajador: { nombre: string; codigo: string; leads: number; verificados: number; compras: number; asistencias: number }[];
  cac: number | null;
  tasaAsistencia: number;
  referidosEfectivos: number;
}

export class AcquisitionPanel implements SuperAdminPanel {
  private stage: HTMLElement | null = null;
  private unsub: Unsubscribe | null = null;
  private recentLeads: any[] = [];
  private metrics: AcquisitionMetrics = {
    leadsTotales: 0,
    leadsPorFuente: {},
    perfilesVerificados: 0,
    pagosConfirmados: 0,
    fundadoresAsistentes: 0,
    conversionPorEtapa: [],
    conversionPorCampaña: [],
    rendimientoPorEmbajador: [],
    cac: null,
    tasaAsistencia: 0,
    referidosEfectivos: 0,
  };

  async render(stage: HTMLElement): Promise<void> {
    this.stage = stage;
    stage.innerHTML = this.shell();
    await this.refresh();
  }

  async refresh(): Promise<void> {
    try {
      await this.loadMetrics();
      this.updateView();
    } catch (err) {
      console.error('[AcquisitionPanel] Error cargando métricas:', err);
      if (this.stage) {
        this.stage.innerHTML = this.errorState();
      }
    }
  }

  private async loadMetrics(): Promise<void> {
    try {
      const leadsSnap = await DB.getLeadsForAcquisition();
      const leads = leadsSnap.docs.map((d: any) => ({ id: d.id, ...(d.data() as any) }));
      this.recentLeads = [...leads]
        .sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .slice(0, 50);

      this.metrics.leadsTotales = leads.length;

      const porFuente: Record<string, number> = {};
      leads.forEach((lead: any) => {
        const source = lead.utm_source || lead.utmSource || lead.source || 'desconocida';
        porFuente[source] = (porFuente[source] || 0) + 1;
      });
      this.metrics.leadsPorFuente = porFuente;

      this.metrics.perfilesVerificados = leads.filter(
        (l: any) => l.verificationStatus === 'verified' || l.isVerified === true
      ).length;

      this.metrics.pagosConfirmados = leads.filter(
        (l: any) => l.paymentStatus === 'confirmed' || l.paymentStatus === 'approved'
      ).length;

      this.metrics.fundadoresAsistentes = leads.filter(
        (l: any) => l.attendanceStatus === 'attended' || l.isFoundingMember === true
      ).length;

      const total = this.metrics.leadsTotales || 1;
      const etapas = [
        { etapa: 'Visitantes', campo: 'utm_source' },
        { etapa: 'Leads Creados', campo: 'status' },
        { etapa: 'Perfiles Verificados', campo: 'isVerified' },
        { etapa: 'Invitados', campo: 'invitationStatus' },
        { etapa: 'Pagos Confirmados', campo: 'paymentStatus' },
        { etapa: 'Tickets Emitidos', campo: 'hasTicket' },
        { etapa: 'Asistentes', campo: 'attendanceStatus' },
      ];

      this.metrics.conversionPorEtapa = etapas.map((e) => {
        const count = leads.filter((l: any) => l[e.campo] !== undefined && l[e.campo] !== null && l[e.campo] !== '').length;
        return {
          etapa: e.etapa,
          total: count,
          conversion: Math.round((count / total) * 1000) / 10,
        };
      });

      const porCampana: Record<string, { leads: number; conversion: number }> = {};
      leads.forEach((lead: any) => {
        const campana = lead.utm_campaign || 'sin campaña';
        if (!porCampana[campana]) {
          porCampana[campana] = { leads: 0, conversion: 0 };
        }
        porCampana[campana].leads++;
      });

      this.metrics.conversionPorCampaña = Object.entries(porCampana).map(([nombre, datos]) => ({
        nombre,
        leads: datos.leads,
        conversion: Math.round((datos.leads / total) * 1000) / 10,
      }));

      const porEmbajador: Record<string, { nombre: string; codigo: string; leads: number; verificados: number; compras: number; asistencias: number }> = {};
      leads.forEach((lead: any) => {
        const embajador = lead.referred_by || 'sin embajador';
        if (!porEmbajador[embajador]) {
          porEmbajador[embajador] = { nombre: embajador, codigo: embajador, leads: 0, verificados: 0, compras: 0, asistencias: 0 };
        }
        porEmbajador[embajador].leads++;
        if (lead.verificationStatus === 'verified') porEmbajador[embajador].verificados++;
        if (lead.paymentStatus === 'confirmed') porEmbajador[embajador].compras++;
        if (lead.attendanceStatus === 'attended') porEmbajador[embajador].asistencias++;
      });

      this.metrics.rendimientoPorEmbajador = Object.values(porEmbajador);

      const gastoMarketing = leads.filter((l: any) => l.marketingSpendCAC).reduce(
        (acc: number, l: any) => acc + (Number(l.marketingSpendCAC) || 0),
        0
      );
      const pagosConfirmados = this.metrics.pagosConfirmados || 1;
      this.metrics.cac = gastoMarketing > 0 ? Math.round(gastoMarketing / pagosConfirmados) : null;

      const ticketsEmitidos = leads.filter((l: any) => l.hasTicket === true).length;
      this.metrics.tasaAsistencia = ticketsEmitidos > 0
        ? Math.round((this.metrics.fundadoresAsistentes / ticketsEmitidos) * 1000) / 10
        : 0;

      this.metrics.referidosEfectivos = leads.filter(
        (l: any) => l.referred_by && l.attendanceStatus === 'attended'
      ).length;
    } catch (err) {
      console.error('[AcquisitionPanel] Error en loadMetrics:', err);
      throw err;
    }
  }

  private shell(): string {
    return `<div class="sa-module-grid">
      <div style="grid-column: 1 / -1; display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px; margin-bottom: 20px;">
        <div class="sa-kpi-card">
          <div style="font-size:10px; font-family:var(--font-mono); text-transform:uppercase; color:var(--humo); margin-bottom:4px;">Leads Totales</div>
          <div style="font-size:28px; font-weight:700; color:var(--papel); font-family:var(--font-display);" id="acq-leads-totales">0</div>
        </div>
        <div class="sa-kpi-card">
          <div style="font-size:10px; font-family:var(--font-mono); text-transform:uppercase; color:var(--humo); margin-bottom:4px;">Perfiles Verificados</div>
          <div style="font-size:28px; font-weight:700; color:#79D3AC; font-family:var(--font-display);" id="acq-perfiles-verificados">0</div>
        </div>
        <div class="sa-kpi-card">
          <div style="font-size:10px; font-family:var(--font-mono); text-transform:uppercase; color:var(--humo); margin-bottom:4px;">Pagos Confirmados</div>
          <div style="font-size:28px; font-weight:700; color:var(--luz); font-family:var(--font-display);" id="acq-pagos-confirmados">0</div>
        </div>
        <div class="sa-kpi-card">
          <div style="font-size:10px; font-family:var(--font-mono); text-transform:uppercase; color:var(--humo); margin-bottom:4px;">Fundadores Asistentes</div>
          <div style="font-size:28px; font-weight:700; color:#F08CA8; font-family:var(--font-display);" id="acq-fundadores-asistentes">0</div>
        </div>
        <div class="sa-kpi-card">
          <div style="font-size:10px; font-family:var(--font-mono); text-transform:uppercase; color:var(--humo); margin-bottom:4px;">Tasa de Asistencia</div>
          <div style="font-size:28px; font-weight:700; color:var(--humo); font-family:var(--font-display);" id="acq-tasa-asistencia">0%</div>
        </div>
      </div>

      <section class="sa-panel-card" style="grid-column: 1 / -1; padding:18px 20px; margin-bottom:20px;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:12px;">
          <h4 style="font-family:var(--font-display); font-size:16px; color:var(--papel); margin:0;">Leads por Fuente</h4>
          <a href="/crm" style="font-size:11px; font-family:var(--font-mono); color:var(--luz); text-decoration:none;">Abrir CRM Comercial →</a>
        </div>
        <div id="acq-leads-fuente" style="display:flex; flex-wrap:wrap; gap:14px; font-size:12px;"></div>
      </section>

      <section class="sa-panel-card" style="grid-column: 1 / -1; padding:0; overflow:hidden;">
        <div style="padding:16px 20px; border-bottom:1px solid var(--linea); display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
          <div>
            <h4 style="font-family:var(--font-display); font-size:16px; color:var(--papel); margin:0;">Leads B2B Recientes (Bares y Gastrobares)</h4>
            <span id="acq-b2b-count" style="font-size:11px; color:var(--humo); font-family:var(--font-mono);">Cargando postulaciones…</span>
          </div>
        </div>
        <div style="overflow-x:auto;">
          <table style="width:100%; border-collapse:collapse; text-align:left;">
            <thead>
              <tr style="border-bottom:1px solid var(--linea); background:rgba(243,237,226,0.02);">
                <th style="padding:11px 16px; font-size:10.5px; font-family:var(--font-mono); color:var(--humo);">ESTABLECIMIENTO</th>
                <th style="padding:11px 16px; font-size:10.5px; font-family:var(--font-mono); color:var(--humo);">ZONA</th>
                <th style="padding:11px 16px; font-size:10.5px; font-family:var(--font-mono); color:var(--humo);">WHATSAPP</th>
                <th style="padding:11px 16px; font-size:10.5px; font-family:var(--font-mono); color:var(--humo);">FUENTE</th>
                <th style="padding:11px 16px; font-size:10.5px; font-family:var(--font-mono); color:var(--humo);">ESTADO</th>
                <th style="padding:11px 16px; font-size:10.5px; font-family:var(--font-mono); color:var(--humo);">NOTAS & FECHA</th>
              </tr>
            </thead>
            <tbody id="acq-b2b-tbody">
              <tr><td colspan="6" style="padding:20px; color:var(--humo); font-size:12px;">Cargando leads B2B…</td></tr>
            </tbody>
          </table>
        </div>
      </section>
</div>`;
  }

  private errorState(): string {
    return `
      <div style="padding: 40px; text-align: center; color: #ff8ca8;">
        <div style="font-size:32px; margin-bottom:12px;">⚠️</div>
        <div style="font-size:14px; font-weight:600; color:var(--papel);">No se pudieron cargar las métricas de adquisición</div>
        <div style="font-size:11px; color:var(--humo); margin-top:8px;">Verifique permisos de Firestore y conexión al emulador/producción.</div>
      </div>
    `;
  }

  private updateView(): void {
    if (!this.stage) return;

    const elLeads = this.stage.querySelector('#acq-leads-totales');
    const elPerfiles = this.stage.querySelector('#acq-perfiles-verificados');
    const elPagos = this.stage.querySelector('#acq-pagos-confirmados');
    const elAsistentes = this.stage.querySelector('#acq-fundadores-asistentes');
    const elTasa = this.stage.querySelector('#acq-tasa-asistencia');

    if (elLeads) elLeads.textContent = String(this.metrics.leadsTotales);
    if (elPerfiles) elPerfiles.textContent = String(this.metrics.perfilesVerificados);
    if (elPagos) elPagos.textContent = String(this.metrics.pagosConfirmados);
    if (elAsistentes) elAsistentes.textContent = String(this.metrics.fundadoresAsistentes);
    if (elTasa) elTasa.textContent = `${this.metrics.tasaAsistencia}%`;

    const elEtapa = this.stage.querySelector('#acq-conversion-etapa');
    if (elEtapa) {
      elEtapa.innerHTML = this.metrics.conversionPorEtapa
        .map((e) => `<div style="margin-bottom:6px;"><span style="color:var(--humo);">${e.etapa}:</span> <b style="color:var(--papel);">${e.total}</b> (${e.conversion}%)</div>`)
        .join('') || '<div style="color:#9ca3af;">Sin datos</div>';
    }

    const elCampana = this.stage.querySelector('#acq-conversion-campana');
    if (elCampana) {
      elCampana.innerHTML = this.metrics.conversionPorCampaña
        .map((c) => `<div style="margin-bottom:6px;"><span style="color:var(--humo);">${escapeHtml(c.nombre)}:</span> <b style="color:var(--papel);">${c.leads}</b> leads (${c.conversion}%)</div>`)
        .join('') || '<div style="color:#9ca3af;">Sin datos</div>';
    }

    const elEmbajador = this.stage.querySelector('#acq-rendimiento-embajador');
    if (elEmbajador) {
      elEmbajador.innerHTML = this.metrics.rendimientoPorEmbajador
        .map((a) => `<div style="margin-bottom:6px;"><span style="color:var(--humo);">${escapeHtml(a.nombre)}:</span> <b style="color:var(--papel);">${a.leads}</b> leads, ${a.verificados} verif., ${a.compras} pagos, ${a.asistencias} asist.</div>`)
        .join('') || '<div style="color:#9ca3af;">Sin datos</div>';
    }

    const elCAC = this.stage.querySelector('#acq-cac-referidos');
    if (elCAC) {
      const cacText = this.metrics.cac !== null ? formatCop(this.metrics.cac, { suffix: false }) : 'No hay datos de inversión';
      elCAC.innerHTML = `
        <div style="margin-bottom:8px;"><span style="color:var(--humo);">CAC:</span> <b style="color:var(--papel);">${cacText}</b></div>
        <div style="margin-bottom:6px;"><span style="color:var(--humo);">Referidos Efectivos:</span> <b style="color:var(--papel);">${this.metrics.referidosEfectivos}</b></div>
      `;
    }

    const elFuente = this.stage.querySelector('#acq-leads-fuente');
    if (elFuente) {
      elFuente.innerHTML = Object.entries(this.metrics.leadsPorFuente)
        .map(([fuente, count]) => `<div style="padding:6px 12px; border:1px solid var(--linea); border-radius:999px;"><span style="color:var(--humo);">${escapeHtml(fuente)}:</span> <b style="color:var(--papel);">${count}</b></div>`)
        .join('') || '<div style="color:#9ca3af;">Sin datos</div>';
    }

    const elB2bCount = this.stage.querySelector('#acq-b2b-count');
    if (elB2bCount) {
      elB2bCount.textContent = `${this.recentLeads.length} registro(s) recientes en colección leads`;
    }

    const elB2bTbody = this.stage.querySelector('#acq-b2b-tbody');
    if (elB2bTbody) {
      if (this.recentLeads.length === 0) {
        elB2bTbody.innerHTML = '<tr><td colspan="6" style="padding:20px; color:var(--humo); font-size:12px;">No hay leads B2B registrados aún.</td></tr>';
      } else {
        elB2bTbody.innerHTML = this.recentLeads.map((l: any) => {
          const digits = String(l.phone || '').replace(/\D/g, '');
          const waPhone = digits.startsWith('57') ? digits : (digits.length === 10 && digits.startsWith('3') ? `57${digits}` : digits);
          const phoneHtml = waPhone
            ? `<a href="https://wa.me/${escapeHtml(waPhone)}" target="_blank" rel="noopener" style="color:#79D3AC; text-decoration:none;">${escapeHtml(String(l.phone || ''))}</a>`
            : '<span style="color:var(--humo);">—</span>';
          const dateStr = l.createdAt ? new Date(l.createdAt).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) : '—';
          return `
            <tr style="border-bottom:1px solid rgba(243,237,226,0.06);">
              <td style="padding:12px 16px; font-size:12.5px; font-weight:600; color:var(--papel);">${escapeHtml(String(l.name || 'Sin nombre'))}</td>
              <td style="padding:12px 16px; font-size:12px; color:var(--papel);">${escapeHtml(String(l.zone || '—'))}</td>
              <td style="padding:12px 16px; font-size:12px; font-family:var(--font-mono);">${phoneHtml}</td>
              <td style="padding:12px 16px; font-size:11.5px; color:var(--humo);">${escapeHtml(String(l.source || l.utmSource || l.utm_source || '—'))}</td>
              <td style="padding:12px 16px; font-size:11px; font-family:var(--font-mono); color:var(--luz);">${escapeHtml(String(l.status || 'lead'))}</td>
              <td style="padding:12px 16px; font-size:11.5px; color:var(--humo);">${escapeHtml(String(l.notes || '—'))}<div style="font-size:10px; font-family:var(--font-mono); opacity:0.75; margin-top:2px;">${escapeHtml(dateStr)}</div></td>
            </tr>
          `;
        }).join('');
      }
    }
  }
}