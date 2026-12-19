const TOP_START = '<!-- RONDA_TOP_BANNER_START -->';
const TOP_END = '<!-- RONDA_TOP_BANNER_END -->';
const BOTTOM_START = '<!-- RONDA_BOTTOM_BANNER_START -->';
const BOTTOM_END = '<!-- RONDA_BOTTOM_BANNER_END -->';

function escapeAttr(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function isValidBannerUrl(url) {
  const clean = String(url || '').trim();
  if (!clean) return false;
  return /^https?:\/\/.+/i.test(clean) || /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(clean);
}

function buildBannerBlock(position, url, alt = 'Banner RONDA') {
  const startMarker = position === 'top' ? TOP_START : BOTTOM_START;
  const endMarker = position === 'top' ? TOP_END : BOTTOM_END;
  const paddingStyle = position === 'top' ? 'padding:16px 16px 8px 16px;' : 'padding:8px 16px 16px 16px;';
  const safeUrl = escapeAttr(url.trim());
  const safeAlt = escapeAttr(alt.trim() || 'Banner RONDA');

  return `${startMarker}
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;margin:0 auto;">
    <tr>
      <td align="center" style="${paddingStyle}">
        <img src="${safeUrl}" alt="${safeAlt}" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;outline:none;text-decoration:none;border-radius:12px;" />
      </td>
    </tr>
  </table>
  ${endMarker}`;
}

function stripMarkedBlock(html, startMarker, endMarker) {
  const escapedStart = startMarker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedEnd = endMarker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`\\s*${escapedStart}[\\s\\S]*?${escapedEnd}\\s*`, 'g');
  return String(html || '').replace(regex, '\n');
}

function extractMarkedUrl(html, startMarker, endMarker) {
  const escapedStart = startMarker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedEnd = endMarker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`${escapedStart}([\\s\\S]*?)${escapedEnd}`);
  const match = regex.exec(String(html || ''));
  if (!match) return { url: '', alt: '' };

  const srcMatch = /src="([^"]*)"/i.exec(match[1]);
  const altMatch = /alt="([^"]*)"/i.exec(match[1]);
  return {
    url: srcMatch ? srcMatch[1].replace(/&amp;/g, '&') : '',
    alt: altMatch ? altMatch[1].replace(/&amp;/g, '&') : '',
  };
}

/**
 * Extrae la configuración actual de banners superior/inferior desde el HTML de la plantilla.
 */
export function extractEmailBanners(html) {
  const top = extractMarkedUrl(html, TOP_START, TOP_END);
  const bottom = extractMarkedUrl(html, BOTTOM_START, BOTTOM_END);

  let mode = 'none';
  if (top.url && bottom.url) mode = 'both';
  else if (top.url) mode = 'top';
  else if (bottom.url) mode = 'bottom';

  return {
    mode,
    topUrl: top.url,
    topAlt: top.alt || 'Banner superior RONDA',
    bottomUrl: bottom.url,
    bottomAlt: bottom.alt || 'Banner inferior RONDA',
  };
}

/**
 * Inserta, actualiza o elimina de forma idempotente los bloques de banner superior/inferior en el HTML.
 */
export function injectEmailBanners(
  html,
  { mode = 'none', topUrl = '', topAlt = '', bottomUrl = '', bottomAlt = '' }
) {
  let nextHtml = stripMarkedBlock(html, TOP_START, TOP_END);
  nextHtml = stripMarkedBlock(nextHtml, BOTTOM_START, BOTTOM_END);

  const includeTop = (mode === 'top' || mode === 'both') && isValidBannerUrl(topUrl);
  const includeBottom = (mode === 'bottom' || mode === 'both') && isValidBannerUrl(bottomUrl);

  if (includeTop) {
    const topBlock = buildBannerBlock('top', topUrl, topAlt || 'Banner superior RONDA');
    if (/<body[^>]*>/i.test(nextHtml)) {
      nextHtml = nextHtml.replace(/(<body[^>]*>)/i, `$1\n  ${topBlock}`);
    } else {
      nextHtml = `${topBlock}\n${nextHtml}`;
    }
  }

  if (includeBottom) {
    const bottomBlock = buildBannerBlock('bottom', bottomUrl, bottomAlt || 'Banner inferior RONDA');
    if (/<\/body>/i.test(nextHtml)) {
      nextHtml = nextHtml.replace(/(<\/body>)/i, `  ${bottomBlock}\n$1`);
    } else {
      nextHtml = `${nextHtml}\n${bottomBlock}`;
    }
  }

  return nextHtml.trim();
}
