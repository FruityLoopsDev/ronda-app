// night-menu.ts: Carta de la Noche de RONDA
//
// Modelo único de la carta (cócteles de cortesía + precio de la consumición)
// y su render HTML para los diálogos del anfitrión y de la barra.
//
// Regla: este módulo produce HTML propio y escapa TODOS los valores dinámicos
// con `escapeHtml`, porque los diálogos lo insertan con `html: true`.

import { DB, type NightMenu, type NightMenuCocktail, type NightMenuProposal, type RondaEvent } from './db.js';
import { escapeHtml } from './utils.js';
import { formatCop } from './utils/number-format.js';

/** Carta por defecto de la alianza mientras el local no configure la suya. */
export const DEFAULT_NIGHT_COCKTAILS: NightMenuCocktail[] = [
  { name: 'Penicillin Ahumado', ingredients: 'Whisky escocés, jengibre, miel, limón', emoji: '🍸', photoUrl: undefined },
  { name: 'Caronte Sour', ingredients: 'Pisco acholado, infusión botánica, angostura', emoji: '🍸', photoUrl: undefined }
];

export const DEFAULT_DRINK_PRICE_COP = 45000;

// Emojis de coctelería para selector rápido
export const COCKTAIL_EMOJI_PRESETS = ['🍸', '🥃', '🍹', '🍷', '🥂', '🍾', '🍋', '🌿', '🔥', '🫧', '🧊', '🫖'];

/** Recorta y valida un emoji: máximo 8 chars, debe ser un emoji válido o fallback. */
function sanitizeCocktailEmoji(raw: unknown): string {
  if (typeof raw !== 'string') return '🍸';
  const trimmed = raw.trim();
  // Los emojis suelen tener 1-2 chars en longitud de código, pero aceptamos hasta 8 por seguridad
  if (trimmed.length === 0 || trimmed.length > 8) return '🍸';
  // Verificar que sea un emoji válido (código Unicode en rangos de emoji)
  const codePoints = [...trimmed].map(c => c.codePointAt(0));
  const first = codePoints[0];
  // Rangos de emoji principales: 0x1F300-0x1F5FF, 0x1F600-0x1F64F, 0x1F680-0x1F6FF, etc.
  const isEmoji = typeof first === 'number' && (
    (first >= 0x1F300 && first <= 0x1FAFF) ||
    (first >= 0x2600 && first <= 0x27BF)
  );
  if (!isEmoji) return '🍸';
  return trimmed;
}

/** Valida y sanitiza una URL de foto de cóctel.
 *  Allowlist: data:image/(jpeg|png|webp);base64,... o https://...
 *  Longitud máxima: 80,000 caracteres. */
export function sanitizeCocktailPhotoUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const url = raw.trim();
  if (url.length === 0 || url.length > 80000) return undefined;
  // Patrones permitidos
  const dataPattern = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
  const httpsPattern = /^https:\/\/[^\s"'<>]+$/;
  if (dataPattern.test(url) || httpsPattern.test(url)) return url;
  // Rechazar javascript:, data:image/svg+xml, etc.
  if (url.startsWith('javascript:') || url.startsWith('data:image/svg+xml')) return undefined;
  return undefined;
}

/** Comprime una imagen subida a Canvas y devuelve data URL JPEG.
 *  Máx. 320×320px, calidad 0.78. Si el resultado supera 65,000 chars,
 *  re-comprime con calidad 0.62. */
async function compressCocktailPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async (readerEvent) => {
      const image = new Image();
      image.onload = () => {
        const canvas = document.createElement('canvas');
        let width = image.width;
        let height = image.height;

        // Redimensionar a máximo 320×320 manteniendo aspecto
        if (width > height) {
          if (width > 320) {
            height = Math.round((height * 320) / width);
            width = 320;
          }
        } else {
          if (height > 320) {
            width = Math.round((width * 320) / height);
            height = 320;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('No se pudo obtener contexto 2D del canvas'));
        ctx.drawImage(image, 0, 0, width, height);
        let dataUrl = canvas.toDataURL('image/jpeg', 0.78);

        // Verificar longitud; si excede 65,000 chars, re-comprimir con calidad menor
        if (dataUrl.length > 65000) {
          canvas.width = width;
          canvas.height = height;
          ctx.drawImage(image, 0, 0, width, height);
          dataUrl = canvas.toDataURL('image/jpeg', 0.62);
        }
        resolve(dataUrl);
      };
      image.onerror = reject;
      image.src = readerEvent.target?.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function sanitizeCocktails(list: unknown): NightMenuCocktail[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((c): c is NightMenuCocktail => !!c && typeof c.name === 'string' && c.name.trim().length > 0)
    .map((c) => {
      const emoji = sanitizeCocktailEmoji(c.emoji);
      const photoUrl = sanitizeCocktailPhotoUrl(c.photoUrl);
      const ingredients = typeof c.ingredients === 'string' ? c.ingredients.trim() : '';
      return ingredients ? { name: c.name.trim(), emoji, ingredients, photoUrl } : { name: c.name.trim(), emoji, photoUrl };
    });
}

function normalizeProposal(raw: NightMenuProposal | undefined | null): NightMenuProposal | null {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.status !== 'pending' && raw.status !== 'approved' && raw.status !== 'rejected') return null;
  const cocktails = sanitizeCocktails(raw.cocktails);
  if (cocktails.length === 0) return null;
  const out: NightMenuProposal = {
    status: raw.status,
    cocktails,
    requestedAt: typeof raw.requestedAt === 'string' ? raw.requestedAt : new Date().toISOString(),
    requestedBy: typeof raw.requestedBy === 'string' ? raw.requestedBy : ''
  };
  if (typeof raw.priceCop === 'number' && raw.priceCop > 0) out.priceCop = raw.priceCop;
  if (typeof raw.notes === 'string' && raw.notes.trim()) out.notes = raw.notes.trim();
  if (typeof raw.requestedByName === 'string' && raw.requestedByName.trim()) out.requestedByName = raw.requestedByName.trim();
  if (typeof raw.reviewedAt === 'string') out.reviewedAt = raw.reviewedAt;
  if (typeof raw.reviewedBy === 'string') out.reviewedBy = raw.reviewedBy;
  if (typeof raw.rejectedReason === 'string' && raw.rejectedReason.trim()) out.rejectedReason = raw.rejectedReason.trim();
  return out;
}

/**
 * Normaliza lo que venga de Firestore (posiblemente ausente o corrupto) a una
 * carta utilizable. Nunca lanza: la UI de sala debe poder abrir siempre.
 */
export function normalizeNightMenu(raw: NightMenu | undefined | null): NightMenu {
  const cocktails = sanitizeCocktails(raw?.cocktails);
  const out: NightMenu = {
    cocktails: cocktails.length > 0 ? cocktails : DEFAULT_NIGHT_COCKTAILS.map((c) => ({ ...c }))
  };
  if (typeof raw?.priceCop === 'number' && raw.priceCop > 0) out.priceCop = raw.priceCop;
  if (typeof raw?.updatedAt === 'string') out.updatedAt = raw.updatedAt;
  if (typeof raw?.updatedBy === 'string') out.updatedBy = raw.updatedBy;
  const proposal = normalizeProposal(raw?.pendingProposal);
  if (proposal) out.pendingProposal = proposal;
  return out;
}

/**
 * Construye la ficha visual de la carta para `RondaDialog({ html: true })`.
 *
 * Se usa una lista real (una fila por cóctel) en lugar de concatenar `<br>` y
 * `<b>`, que es lo que producía el desbordamiento y la lectura incómoda.
 */
export function buildNightMenuHtml(menu: NightMenu | undefined | null, priceCop?: number): string {
  const normalized = normalizeNightMenu(menu);
  const price = priceCop ?? normalized.priceCop ?? DEFAULT_DRINK_PRICE_COP;
  const proposal = normalized.pendingProposal;

  const proposalBanner =
    proposal?.status === 'pending'
      ? `
      <div style="margin-bottom:12px;padding:10px 12px;border-radius:10px;background:rgba(240,168,48,.12);border:1px solid rgba(240,168,48,.45);text-align:left;">
        <div style="color:var(--luz,#f0a830);font-size:11.5px;font-weight:700;margin-bottom:4px;">⏳ Modificación pendiente de autorización (Superadmin)</div>
        <div style="color:var(--papel,#f3ede2);font-size:11.5px;line-height:1.45;">
          Propuesta: ${proposal.cocktails.map((c) => `<strong>${escapeHtml(c.name)}</strong>`).join(' · ')}
          ${typeof proposal.priceCop === 'number' && proposal.priceCop !== price ? ` · ${formatCop(proposal.priceCop)}` : ''}
        </div>
        ${proposal.notes ? `<div style="color:var(--humo,#8c8378);font-size:11px;margin-top:3px;">Nota: "${escapeHtml(proposal.notes)}"</div>` : ''}
      </div>`
      : proposal?.status === 'approved'
        ? `
      <div style="margin-bottom:12px;padding:10px 12px;border-radius:10px;background:rgba(121,211,172,.12);border:1px solid rgba(121,211,172,.45);text-align:left;">
        <div style="color:#79D3AC;font-size:11.5px;font-weight:700;margin-bottom:2px;">✅ Carta Aprobada por Superadmin</div>
        <div style="color:var(--papel,#f3ede2);font-size:11px;line-height:1.4;">
          Actualización autorizada y activa en sala${proposal.reviewedAt ? ` · ${escapeHtml(new Date(proposal.reviewedAt).toLocaleString('es-CO'))}` : ''}${proposal.reviewedBy ? ` · por ${escapeHtml(proposal.reviewedBy)}` : ''}
        </div>
      </div>`
      : proposal?.status === 'rejected'
        ? `
      <div style="margin-bottom:12px;padding:10px 12px;border-radius:10px;background:rgba(239,68,68,.12);border:1px solid rgba(239,68,68,.4);text-align:left;">
        <div style="color:#f87171;font-size:11.5px;font-weight:700;margin-bottom:3px;">✕ Última propuesta rechazada por Superadmin</div>
        <div style="color:var(--papel,#f3ede2);font-size:11px;line-height:1.4;">${escapeHtml(proposal.rejectedReason || 'Sin motivo especificado.')}</div>
      </div>`
        : '';

  const rows = normalized.cocktails
    .map(
      (cocktail, index) => `
        <li style="display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-bottom:1px dashed rgba(243,237,226,.12);text-align:left;list-style:none;">
          <span style="flex:0 0 20px;height:20px;border-radius:50%;background:rgba(240,168,48,.14);border:1px solid rgba(240,168,48,.35);color:var(--luz,#f0a830);font-family:var(--font-mono,'JetBrains Mono',monospace);font-size:10.5px;font-weight:700;line-height:20px;text-align:center;">${index + 1}</span>
          <span style="min-width:0;">
            <span style="display:block;color:var(--papel,#f3ede2);font-size:13.5px;font-weight:700;line-height:1.3;">${escapeHtml(cocktail.name)}</span>
            ${cocktail.ingredients
              ? `<span style="display:block;margin-top:2px;color:var(--humo,#8c8378);font-size:11.5px;line-height:1.45;">${escapeHtml(cocktail.ingredients)}</span>`
              : ''}
          </span>
        </li>`
    )
    .join('');

  return `
    <div style="text-align:left;">
      ${proposalBanner}
      <p style="margin:0 0 12px;color:var(--humo,#8c8378);font-size:12px;line-height:1.5;">
        Cócteles de cortesía confirmados para la sala:
      </p>
      <ul style="margin:0;padding:0;border-top:1px solid rgba(243,237,226,.08);">${rows}</ul>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:14px;padding:10px 12px;border-radius:10px;background:rgba(240,168,48,.08);border:1px solid rgba(240,168,48,.25);">
        <span style="color:var(--humo,#8c8378);font-size:11px;font-family:var(--font-mono,'JetBrains Mono',monospace);text-transform:uppercase;letter-spacing:.08em;">Consumición incluida</span>
        <strong style="color:var(--luz,#f0a830);font-size:13.5px;font-family:var(--font-mono,'JetBrains Mono',monospace;white-space:nowrap;">${formatCop(price)}</strong>
      </div>
    </div>`;
}

/** Chip reutilizable del estado de autorización de la carta (Aprobada / Pendiente / Rechazada). */
export function buildNightMenuStatusBadgeHtml(menu: NightMenu | undefined | null): string {
  const status = normalizeNightMenu(menu).pendingProposal?.status;
  if (status === 'approved') {
    return `<span style="display:inline-flex;align-items:center;gap:4px;font-size:10px;font-family:var(--font-mono,'JetBrains Mono',monospace);background:rgba(121,211,172,0.14);color:#79D3AC;border:1px solid rgba(121,211,172,0.45);padding:3px 9px;border-radius:999px;font-weight:700;white-space:nowrap;">✅ APROBADA</span>`;
  }
  if (status === 'pending') {
    return `<span style="display:inline-flex;align-items:center;gap:4px;font-size:10px;font-family:var(--font-mono,'JetBrains Mono',monospace);background:rgba(240,168,48,0.15);color:var(--luz,#f0a830);border:1px solid rgba(240,168,48,0.45);padding:3px 9px;border-radius:999px;font-weight:700;white-space:nowrap;">⏳ PENDIENTE</span>`;
  }
  if (status === 'rejected') {
    return `<span style="display:inline-flex;align-items:center;gap:4px;font-size:10px;font-family:var(--font-mono,'JetBrains Mono',monospace);background:rgba(239,68,68,0.14);color:#f87171;border:1px solid rgba(239,68,68,0.45);padding:3px 9px;border-radius:999px;font-weight:700;white-space:nowrap;">✕ RECHAZADA</span>`;
  }
  return '';
}

export interface NightMenuEditorOptions {
  event: RondaEvent;
  requestedBy: string;
  requestedByName?: string;
  onSubmitted?: (updatedEvent: RondaEvent) => void | Promise<void>;
}

/**
 * Abre un modal dedicado para que el bar proponga cambios en la carta de
 * bebidas de cortesía (y opcionalmente en el precio de consumición).
 *
 * La modificación NO altera la carta activa en sala: se guarda en
 * `event.menu.pendingProposal` con estado `'pending'` hasta que Superadmin la autorice.
 */
export function openNightMenuEditorModal(options: NightMenuEditorOptions): void {
  const { event, requestedBy, requestedByName, onSubmitted } = options;
  const normalized = normalizeNightMenu(event.menu);
  const currentPrice = event.price ?? normalized.priceCop ?? DEFAULT_DRINK_PRICE_COP;

  // Si ya hay una propuesta pendiente o rechazada, pre-cargarla para facilitar correcciones.
  const baseCocktails: NightMenuCocktail[] =
    normalized.pendingProposal && (normalized.pendingProposal.status === 'pending' || normalized.pendingProposal.status === 'rejected')
      ? normalized.pendingProposal.cocktails.map((c) => ({ ...c }))
      : normalized.cocktails.map((c) => ({ ...c }));

  const initialPrice = normalized.pendingProposal?.priceCop ?? currentPrice;
  const initialNotes = normalized.pendingProposal?.notes ?? '';

  document.getElementById('ronda-night-menu-editor-overlay')?.remove();

  const overlay = document.createElement('div');
  overlay.id = 'ronda-night-menu-editor-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:10200;display:flex;align-items:center;justify-content:center;background:rgba(10,7,14,.88);backdrop-filter:blur(8px);padding:16px;font-family:var(--font-body,"Space Grotesk",sans-serif);';

  const renderDrinkRow = (cocktail: NightMenuCocktail, idx: number, canDelete: boolean) => `
    <div class="ronda-menu-drink-row" data-photo-url="${escapeHtml(cocktail.photoUrl || '')}" style="background:rgba(243,237,226,.03);border:1px solid var(--linea,rgba(243,237,226,.12));border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span style="font-size:11px;font-family:var(--font-mono,'JetBrains Mono',monospace);color:var(--luz,#f0a830);text-transform:uppercase;font-weight:700;">Bebida #${idx + 1}</span>
        ${canDelete ? `<button type="button" class="ronda-menu-remove-drink" data-idx="${idx}" style="background:none;border:none;color:#f87171;font-size:11px;cursor:pointer;padding:2px 6px;">✕ Quitar</button>` : ''}
      </div>
      <div style="display:flex;gap:8px;align-items:center;">
        <input type="text" class="emoji-input" value="${escapeHtml(cocktail.emoji || '🍸')}" maxlength="8" title="Emoji de bebida" style="width:46px;text-align:center;box-sizing:border-box;padding:9px 4px;border:1px solid var(--linea,rgba(243,237,226,.15));border-radius:10px;background:#0e0a12;color:var(--papel,#f3ede2);font-size:16px;" />
        <input type="text" class="ronda-menu-name-input" value="${escapeHtml(cocktail.name)}" placeholder="Nombre del cóctel o bebida (ej. Penicillin Ahumado)" maxlength="80" style="flex:1;box-sizing:border-box;padding:9px 12px;border:1px solid var(--linea,rgba(243,237,226,.15));border-radius:10px;background:#0e0a12;color:var(--papel,#f3ede2);font-size:13px;" />
      </div>
      <input type="text" class="ronda-menu-ing-input" value="${escapeHtml(cocktail.ingredients || '')}" placeholder="Ingredientes / notas (ej. Whisky escocés, jengibre, miel, limón)" maxlength="160" style="width:100%;box-sizing:border-box;padding:9px 12px;border:1px solid var(--linea,rgba(243,237,226,.15));border-radius:10px;background:#0e0a12;color:var(--papel,#f3ede2);font-size:12.5px;" />
      <input type="file" class="ronda-menu-photo-input" accept="image/*" style="display:none;" />
    </div>
  `;

  overlay.innerHTML = `
    <div style="max-width:520px;width:100%;background:#1a1120;border:1px solid rgba(240,168,48,.35);border-radius:24px;box-shadow:0 30px 70px rgba(0,0,0,.85);padding:24px 22px 22px;text-align:left;overflow:auto;max-height:90dvh;box-sizing:border-box;color:var(--papel,#f3ede2);">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
        <div style="display:flex;align-items:center;gap:10px;">
          <div style="width:42px;height:42px;border-radius:50%;background:rgba(240,168,48,.12);border:1.5px solid rgba(240,168,48,.4);display:flex;align-items:center;justify-content:center;font-size:20px;">🍸</div>
          <div>
            <h3 style="font-family:var(--font-display,'Bodoni Moda',serif);font-size:19px;font-weight:700;color:var(--papel,#f3ede2);margin:0;">Modificar Carta de Cortesía</h3>
            <div style="font-size:11px;color:var(--luz,#f0a830);font-family:var(--font-mono,'JetBrains Mono',monospace);margin-top:2px;">Requiere autorización del Superadmin</div>
          </div>
        </div>
        <button type="button" id="ronda-menu-editor-x" style="background:none;border:none;color:var(--humo,#8c8378);font-size:22px;cursor:pointer;line-height:1;" title="Cerrar">✕</button>
      </div>

      <form id="ronda-menu-editor-form" style="display:flex;flex-direction:column;gap:12px;">
        <div id="ronda-menu-drinks-list" style="display:flex;flex-direction:column;gap:10px;"></div>

        <button type="button" id="ronda-menu-add-drink" style="align-self:flex-start;background:rgba(240,168,48,.1);border:1px dashed rgba(240,168,48,.45);color:var(--luz,#f0a830);font-size:12px;font-weight:700;padding:7px 14px;border-radius:999px;cursor:pointer;">
          + Agregar bebida de cortesía
        </button>

        <div style="display:grid;grid-template-columns:1fr;gap:10px;margin-top:4px;">
          <label style="display:flex;flex-direction:column;gap:5px;font-size:11px;color:var(--humo,#8c8378);font-family:var(--font-mono,'JetBrains Mono',monospace);text-transform:uppercase;">
            Precio de Consumición Incluida (COP)
            <input id="ronda-menu-price-input" type="number" min="1000" step="1000" value="${initialPrice}" style="width:100%;box-sizing:border-box;padding:9px 12px;border:1px solid var(--linea,rgba(243,237,226,.15));border-radius:10px;background:#0e0a12;color:var(--papel,#f3ede2);font-size:13px;" />
          </label>

          <label style="display:flex;flex-direction:column;gap:5px;font-size:11px;color:var(--humo,#8c8378);font-family:var(--font-mono,'JetBrains Mono',monospace);text-transform:uppercase;">
            Motivo / Nota para Superadmin
            <input id="ronda-menu-notes-input" type="text" value="${escapeHtml(initialNotes)}" placeholder="Ej. Agotado pisco acholado, reemplazo por gin botánico" maxlength="200" style="width:100%;box-sizing:border-box;padding:9px 12px;border:1px solid var(--linea,rgba(243,237,226,.15));border-radius:10px;background:#0e0a12;color:var(--papel,#f3ede2);font-size:13px;" />
          </label>
        </div>

        <div style="padding:10px 12px;background:rgba(240,168,48,.08);border-left:3px solid var(--luz,#f0a830);border-radius:6px;font-size:11.5px;color:var(--papel,#f3ede2);line-height:1.45;">
          ℹ️ La sala seguirá mostrando la carta vigente hasta que el Superadmin apruebe esta solicitud.
        </div>

        <p id="ronda-menu-editor-error" style="display:none;margin:0;font-size:12px;color:#EF4444;line-height:1.4;"></p>

        <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:8px;">
          <button type="button" id="ronda-menu-cancel-btn" class="btn" style="padding:10px 18px;font-size:12px;border:1px solid var(--linea,rgba(243,237,226,.15));color:var(--humo,#8c8378);background:transparent;border-radius:999px;cursor:pointer;">✕ Cancelar</button>
          <button type="submit" id="ronda-menu-submit-btn" class="btn ambar" style="padding:10px 22px;font-size:12px;font-weight:700;border:none;border-radius:999px;cursor:pointer;background:var(--luz,#f0a830);color:#14101a;">🚀 Enviar a Autorización</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(overlay);

  const listEl = document.getElementById('ronda-menu-drinks-list')!;
  const addBtn = document.getElementById('ronda-menu-add-drink') as HTMLButtonElement | null;
  const errorEl = document.getElementById('ronda-menu-editor-error') as HTMLElement | null;
  const submitBtn = document.getElementById('ronda-menu-submit-btn') as HTMLButtonElement | null;

  let drafts: NightMenuCocktail[] = baseCocktails.length > 0 ? baseCocktails : [{ name: '', ingredients: '' }];

  const syncDraftsFromDom = () => {
    const rows = Array.from(listEl.querySelectorAll('.ronda-menu-drink-row')) as HTMLElement[];
    if (rows.length === 0) return;
    drafts = rows.map((row) => {
      const name = (row.querySelector('.ronda-menu-name-input') as HTMLInputElement | null)?.value || '';
      const emoji = (row.querySelector('.emoji-input') as HTMLInputElement | null)?.value || '';
      const photoInput = row.querySelector('.ronda-menu-photo-input') as HTMLInputElement | null;
      const imgEl = row.querySelector('span img') as HTMLImageElement | null;
      const existingPhoto = row.dataset.photoUrl || imgEl?.src || undefined;
      const photoUrl = photoInput?.files && photoInput.files.length > 0 ? undefined : existingPhoto;
      const ingredients = (row.querySelector('.ronda-menu-ing-input') as HTMLInputElement | null)?.value || '';
      return { name, emoji, photoUrl, ingredients };
    });
  };

  const renderRows = () => {
    listEl.innerHTML = drafts.map((d, i) => renderDrinkRow(d, i, drafts.length > 1)).join('');
    if (addBtn) addBtn.style.display = drafts.length >= 6 ? 'none' : 'inline-block';

    listEl.querySelectorAll('.ronda-menu-remove-drink').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncDraftsFromDom();
        const idx = Number((btn as HTMLElement).getAttribute('data-idx'));
        if (drafts.length > 1 && Number.isInteger(idx)) {
          drafts.splice(idx, 1);
          renderRows();
        }
      });
    });
  };

  renderRows();

  addBtn?.addEventListener('click', () => {
    syncDraftsFromDom();
    if (drafts.length < 6) {
      drafts.push({ name: '', ingredients: '' });
      renderRows();
    }
  });

  const closeModal = () => overlay.remove();
  document.getElementById('ronda-menu-editor-x')?.addEventListener('click', closeModal);
  document.getElementById('ronda-menu-cancel-btn')?.addEventListener('click', closeModal);
  overlay.addEventListener('click', (e) => {
    if ((e.target as HTMLElement) === overlay) closeModal();
  });

  const form = document.getElementById('ronda-menu-editor-form') as HTMLFormElement | null;
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (errorEl) {
      errorEl.style.display = 'none';
      errorEl.textContent = '';
    }

    syncDraftsFromDom();
    const cleanedCocktails: NightMenuCocktail[] = drafts
      .map((c) => {
        const name = c.name.trim();
        const emoji = sanitizeCocktailEmoji(c.emoji);
        const photoUrl = sanitizeCocktailPhotoUrl(c.photoUrl);
        const ingredients = (c.ingredients || '').trim();
        return ingredients ? { name, emoji, ingredients, photoUrl } : { name, emoji, photoUrl };
      })
      .filter((c) => c.name.length > 0);

    if (cleanedCocktails.length === 0) {
      if (errorEl) {
        errorEl.textContent = 'Ingresa al menos una bebida de cortesía con nombre válido.';
        errorEl.style.display = 'block';
      }
      return;
    }

    const priceRaw = (document.getElementById('ronda-menu-price-input') as HTMLInputElement | null)?.value || '';
    const parsedPrice = parseInt(priceRaw.replace(/[^\d]/g, ''), 10);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      if (errorEl) {
        errorEl.textContent = 'Ingresa un precio de consumición válido mayor a cero (ej. 45000).';
        errorEl.style.display = 'block';
      }
      return;
    }

    const notes = ((document.getElementById('ronda-menu-notes-input') as HTMLInputElement | null)?.value || '').trim();

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Enviando...';
    }

    try {
      const proposal: NightMenuProposal = {
        status: 'pending',
        cocktails: cleanedCocktails,
        priceCop: parsedPrice,
        ...(notes ? { notes } : {}),
        requestedAt: new Date().toISOString(),
        requestedBy,
        ...(requestedByName ? { requestedByName } : {})
      };

      const updatedMenu: NightMenu = {
        ...normalized,
        pendingProposal: proposal
      };

      const updatedEvent: RondaEvent = {
        ...event,
        menu: updatedMenu
      };

      await DB.saveEvent(updatedEvent);
      closeModal();
      if (onSubmitted) await onSubmitted(updatedEvent);
    } catch (err) {
      console.error('[NightMenu] Error enviando propuesta de carta:', err);
      if (errorEl) {
        errorEl.textContent = 'No se pudo enviar la solicitud. Revisa tu conexión e intenta de nuevo.';
        errorEl.style.display = 'block';
      }
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = '🚀 Enviar a Autorización';
      }
    }
  });
}
