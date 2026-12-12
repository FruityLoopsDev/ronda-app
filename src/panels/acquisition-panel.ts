/**
 * src/panels/acquisition-panel.ts
 * Dashboard de Adquisición — Métricas reales para SuperAdmin.
 * Muestra datos reales de Firestore con permisos validados por Security Rules.
 */
import type { Unsubscribe } from 'firebase/firestore';
import { DB } from '../db.js';
import { escapeHtml } from '../utils.js';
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
      const leads = leadsSnap.docs.map((d: any) => d.data());

      this.metrics.leadsTotales = leads.length;

      const porFuente: Record<string, number> = {};
      leads.forEach((lead: any) => {
        const source = lead.utm_source || 'desconocida';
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
`;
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
      const cacText = this.metrics.cac !== null ? `$${this.metrics.cac.toLocaleString('es-CO')}` : 'No hay datos de inversión';
      elCAC.innerHTML = `
        <div style="margin-bottom:8px;"><span style="color:var(--humo);">CAC:</span> <b style="color:var(--papel);">${cacText}</b></div>
        <div style="margin-bottom:6px;"><span style="color:var(--humo);">Referidos Efectivos:</span> <b style="color:var(--papel);">${this.metrics.referidosEfectivos}</b></div>
      `;
    }

    const elFuente = this.stage.querySelector('#acq-leads-fuente');
    if (elFuente) {
      elFuente.innerHTML = Object.entries(this.metrics.leadsPorFuente)
        .map(([fuente, count]) => `<div style="margin-bottom:6px;"><span style="color:var(--humo);">${escapeHtml(fuente)}:</span> <b style="color:var(--papel);">${count}</b></div>`)
        .join('') || '<div style="color:#9ca3af;">Sin datos</div>';
    }
  }
}