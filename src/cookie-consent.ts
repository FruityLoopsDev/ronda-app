/**
 * src/cookie-consent.ts
 * Banner discreto de consentimiento de cookies (Ley 1581 de 2012) compartido
 * entre landing.html, partners.html e index.html.
 */

const COOKIE_KEY = 'ronda_cookie_consent_v1';
const STYLE_ID = 'ronda-cookie-consent-styles';
const BANNER_ID = 'cookie-banner';
const PRIVACY_MODAL_ID = 'modal-legal-privacidad';

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    #${BANNER_ID} {
      position: fixed; bottom: 16px; left: 16px; z-index: 50000;
      display: none; flex-direction: column; gap: 10px;
      background: #0e0a12; border: 1px solid rgba(240,168,48,0.35);
      border-radius: 14px; padding: 16px 18px; margin: 0;
      color: #f3ede2; font-family: var(--font-body, system-ui, sans-serif);
      width: min(420px, calc(100vw - 32px)); box-shadow: 0 10px 40px rgba(0,0,0,0.6);
      box-sizing: border-box;
    }
    #${BANNER_ID} .cookie-title {
      font-size: 15px; font-weight: 800; letter-spacing: 0.06em;
      color: var(--luz, #f0a830); margin: 0;
    }
    #${BANNER_ID} .cookie-msg {
      font-size: 12.5px; line-height: 1.5; color: #dcd4c4; margin: 0;
    }
    #${BANNER_ID} .cookie-msg a {
      color: var(--luz-brillo, #ffbe4d); text-decoration: underline;
    }
    #${BANNER_ID} .cookie-actions {
      display: flex; gap: 10px; justify-content: flex-end; margin-top: 6px;
    }
    #${BANNER_ID} .cookie-btn {
      flex: 1; border: none; border-radius: 10px; padding: 10px 14px;
      font-size: 12.5px; font-weight: 800; cursor: pointer; font-family: inherit;
    }
    #${BANNER_ID} .cookie-btn-accept { background: var(--luz, #f0a830); color: #1a1020; }
    #${BANNER_ID} .cookie-btn-essential {
      background: rgba(255,255,255,0.06); color: #f3ede2;
      border: 1px solid rgba(243,237,226,0.25);
    }
    #${BANNER_ID}.consent-given { display: none !important; }
    #${PRIVACY_MODAL_ID}.ronda-cookie-fallback-modal {
      display: none; position: fixed; inset: 0; z-index: 60000;
      background: rgba(14,10,18,0.85); backdrop-filter: blur(6px);
      align-items: center; justify-content: center; padding: 16px;
    }
    #${PRIVACY_MODAL_ID}.ronda-cookie-fallback-modal .modal-card {
      background: #16101b; border: 1px solid rgba(240,168,48,0.3);
      border-radius: 16px; padding: 22px; max-width: 520px; width: 100%;
      color: #f3ede2; font-family: var(--font-body, system-ui, sans-serif);
      font-size: 13px; line-height: 1.6;
    }
    #${PRIVACY_MODAL_ID}.ronda-cookie-fallback-modal h3 {
      margin: 0 0 12px; color: var(--luz, #f0a830); font-size: 17px;
    }
    #${PRIVACY_MODAL_ID}.ronda-cookie-fallback-modal .btn-privacy-close {
      margin-top: 12px; border: none; border-radius: 10px; padding: 9px 18px;
      background: var(--luz, #f0a830); color: #1a1020; font-weight: 800; cursor: pointer;
    }
  `;
  document.head.appendChild(style);
}

function ensurePrivacyModal(): HTMLElement {
  const existing = document.getElementById(PRIVACY_MODAL_ID);
  if (existing) return existing;

  const modal = document.createElement('div');
  modal.id = PRIVACY_MODAL_ID;
  modal.className = 'ronda-cookie-fallback-modal';
  modal.innerHTML = `
    <div class="modal-card">
      <h3>🔒 Política de Privacidad</h3>
      <p>En cumplimiento de la <strong>Ley 1581 de 2012</strong> (Habeas Data), RONDA trata tus datos personales únicamente para gestionar tu participación, reservas y acceso en plataforma.</p>
      <p>Puedes ejercer tus derechos de consulta, corrección, supresión y revocación escribiendo a <strong>hola@ronda.uno</strong> o <strong>legal@ronda.uno</strong>.</p>
      <p>El consentimiento de cookies se registra en tu navegador (<code>${COOKIE_KEY}</code>).</p>
      <button type="button" class="btn-privacy-close">Entendido</button>
    </div>
  `;
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.style.display = 'none';
  });
  modal.querySelector('.btn-privacy-close')?.addEventListener('click', () => {
    modal.style.display = 'none';
  });
  document.body.appendChild(modal);
  return modal;
}

export function hasAcceptedAllCookies(): boolean {
  try {
    const raw = localStorage.getItem(COOKIE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return parsed?.type === 'all';
  } catch {
    return false;
  }
}

function dispatchAnalyticsEnabled(at: string): void {
  window.dispatchEvent(new CustomEvent('ronda:analytics-enabled', {
    detail: { consent: 'all', at }
  }));
}

export function initRondaCookieBanner(): void {
  ensureStyles();

  let banner = document.getElementById(BANNER_ID);
  if (!banner) {
    banner = document.createElement('div');
    banner.id = BANNER_ID;
    banner.setAttribute('role', 'dialog');
    banner.setAttribute('aria-modal', 'true');
    banner.setAttribute('aria-label', 'Cookies y Privacidad');
    banner.innerHTML = `
      <h3 class="cookie-title">🍪 Cookies y privacidad</h3>
      <p class="cookie-msg">
        Usamos cookies propias y de terceros para analizar el tráfico y mejorar tu experiencia.
        Puedes aceptar todas o solo las esenciales. Consulta nuestra
        <a href="#legal-privacidad" class="cookie-privacy-link">Política de Privacidad (Ley 1581 de 2012)</a>.
      </p>
      <div class="cookie-actions">
        <button id="cookie-btn-essential" type="button" class="cookie-btn cookie-btn-essential">Solo esenciales</button>
        <button id="cookie-btn-accept" type="button" class="cookie-btn cookie-btn-accept">Aceptar todas</button>
      </div>
    `;
    document.body.appendChild(banner);

    const privacyLink = banner.querySelector('.cookie-privacy-link');
    privacyLink?.addEventListener('click', (e) => {
      e.preventDefault();
      const modal = ensurePrivacyModal();
      modal.style.display = 'flex';
    });

    const save = (type: 'all' | 'essential') => {
      const at = new Date().toISOString();
      try {
        localStorage.setItem(COOKIE_KEY, JSON.stringify({ type, at }));
      } catch {
        // Ignorar errores de almacenamiento en modo privado estricto
      }
      banner!.classList.add('consent-given');
      if (type === 'all') dispatchAnalyticsEnabled(at);
    };

    banner.querySelector('#cookie-btn-essential')?.addEventListener('click', () => save('essential'));
    banner.querySelector('#cookie-btn-accept')?.addEventListener('click', () => save('all'));
  }

  let consent: { type?: string; at?: string } | null = null;
  try {
    consent = JSON.parse(localStorage.getItem(COOKIE_KEY) || 'null');
  } catch {
    consent = null;
  }

  if (consent && consent.type) {
    banner.classList.add('consent-given');
    if (consent.type === 'all') {
      dispatchAnalyticsEnabled(consent.at || new Date().toISOString());
    }
  } else {
    banner.style.display = 'flex';
  }
}
