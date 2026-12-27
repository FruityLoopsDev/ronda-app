/**
 * src/entry-footer.ts
 * Entry mínimo para páginas públicas estáticas (landing, partners, invest).
 * Hidrata los ganchos [data-ronda-version/copyright/madein] desde src/version.ts
 * sin destruir el layout propio ni los contadores de visitas.
 */
import { hydrateRondaFooter } from './footer.js';
import { initRondaCookieBanner } from './cookie-consent.js';

function initPublicFooterAndCookies(): void {
  hydrateRondaFooter(document);
  if (!window.location.pathname.includes('invest')) {
    initRondaCookieBanner();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initPublicFooterAndCookies);
} else {
  initPublicFooterAndCookies();
}