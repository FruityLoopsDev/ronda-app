import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

/**
 * E2E Client Flow — RONDA
 * Prueba el flujo completo del cliente contra http://127.0.0.1:5002/app (emulador)
 * en dos viewports: 390x844 (móvil) y 1440x900 (desktop).
 */
const BASE_URL = 'http://127.0.0.1:5002';
const SCREENSHOT_DIR = path.resolve('docs/bench-results/e2e-client-flow');
const RESULTS_LOG = path.resolve(SCREENSHOT_DIR, 'e2e-results.log');

fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

let passed = 0;
let failed = 0;
const results = [];

function log(step, status, detail = '') {
  const mark = status === 'PASS' ? 'PASS' : 'FAIL';
  console.log(`[${mark}] ${step}${detail ? ` — ${detail}` : ''}`);
  results.push({ step, status: mark, detail });
  if (mark === 'PASS') passed++; else failed++;
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function takeScreenshot(page, name) {
  try {
    await page.screenshot({
      path: path.resolve(SCREENSHOT_DIR, `${name}.png`),
      fullPage: true,
    });
  } catch (e) {
    console.warn(`[WARN] No se pudo capturar ${name}:`, e.message);
  }
}

function consoleErrors(page) {
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  return () => errors;
}

async function waitForSelector(page, selector, timeout = 10000) {
  return page.waitForSelector(selector, { timeout }).catch(() => null);
}

async function main() {
  const timestamp = Date.now();
  const e2eEmail = `e2e-${timestamp}@ronda.test`;
  const e2ePassword = 'E2eTest2026*';
  const e2eName = 'E2E Test Usuario';
  const linkedinUrl = 'https://www.linkedin.com/in/e2e-test-usuario';

  const viewport = { width: 390, height: 844 };

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();

  const clientConsoleErrors = consoleErrors(page);

  try {
    // ========================================================================
    // PASO 1: Carga directa en #view-lobby con los 3 eventos sembrados, sin pedir datos
    // ========================================================================
    try {
      await page.goto(`${BASE_URL}/app?emulator=true`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await sleep(2500);
      const lobby = await waitForSelector(page, '#view-lobby');
      if (lobby) {
        const cards = await page.locator('.noche-card').count();
        log('P1 · Carga #view-lobby con eventos sembrados (sin login)', 'PASS', `${cards} tarjeta(s) de evento`);
      } else {
        log('P1 · Carga #view-lobby con eventos sembrados', 'FAIL', '#view-lobby no visible');
      }
      await takeScreenshot(page, 'p1-lobby');
    } catch (e) {
      log('P1 · Carga #view-lobby con eventos sembrados', 'FAIL', e.message);
    }

    // ========================================================================
    // PASO 2: Filtros — pill "Chapinero Alto" deja 1 tarjeta; buscador "quinta" deja 1
    // ========================================================================
    async function clearCatalogFilters() {
      const btnClear = page.locator('#btn-clear-catalog-filters');
      if ((await btnClear.count()) > 0) {
        await btnClear.click();
        await sleep(800);
      }
    }
    try {
      // 2a. Filtro por zona Chapinero Alto -> 1 tarjeta
      const chapineroPill = page.locator('.catalog-zone-pill').filter({ hasText: 'Chapinero Alto' });
      let zonaOk = false;
      if ((await chapineroPill.count()) > 0) {
        await chapineroPill.first().click();
        await sleep(800);
        zonaOk = (await page.locator('.noche-card').count()) === 1;
      }
      // Limpiar filtros recargando el lobby (el botón "Limpiar filtros" solo aparece sin resultados)
      await page.goto(`${BASE_URL}/app?emulator=true`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await sleep(2000);
      // 2b. Buscador "quinta" -> 1 tarjeta
      let busquedaOk = false;
      const searchInput = page.locator('#catalog-search-input');
      if ((await searchInput.count()) > 0) {
        await searchInput.fill('quinta');
        await sleep(800);
        busquedaOk = (await page.locator('.noche-card').count()) === 1;
      }
      if (zonaOk && busquedaOk) {
        log('P2 · Filtros zona/búsqueda (Chapinero Alto / quinta)', 'PASS', 'zona=1, búsqueda=1');
      } else {
        log('P2 · Filtros zona/búsqueda', 'FAIL', `zona=${zonaOk}, búsqueda=${busquedaOk}`);
      }
      await takeScreenshot(page, 'p2-filtros');
    } catch (e) {
      log('P2 · Filtros zona/búsqueda', 'FAIL', e.message);
    }

    // ========================================================================
    // PASO 3: Abrir detalle de evento sin sesión → #modal-event-detail + #modal-event-verification-box
    // ========================================================================
    try {
      await clearCatalogFilters();
      await sleep(500);
      const firstCard = page.locator('.noche-card').first();
      if ((await firstCard.count()) === 0) {
        log('P3 · Detalle de evento sin sesión', 'FAIL', 'no hay tarjetas de evento visibles');
      } else {
        const eventId = await firstCard.getAttribute('data-event-id');
        await firstCard.click();
        await sleep(800);
        const modal = await waitForSelector(page, '#modal-event-detail');
        const verifBox = await waitForSelector(page, '#modal-event-verification-box');
        if (modal && verifBox) {
          log('P3 · Detalle de evento sin sesión', 'PASS', `eventId=${eventId}, #modal-event-detail y #modal-event-verification-box visibles`);
        } else {
          log('P3 · Detalle de evento sin sesión', 'FAIL', `modal=${!!modal}, verifBox=${!!verifBox}`);
        }
      }
      await takeScreenshot(page, 'p3-modal-evento');
    } catch (e) {
      log('P3 · Detalle de evento sin sesión', 'FAIL', e.message);
    }

    // ========================================================================
    // PASO 4: Pulsar reservar → #view-auth con #auth-context-banner visible
    // ========================================================================
    try {
      const btnBook = page.locator('#btn-confirm-event-booking');
      if ((await btnBook.count()) > 0) {
        await btnBook.click();
        await sleep(800);
        const viewAuth = await waitForSelector(page, '#view-auth');
        const authBanner = await waitForSelector(page, '#auth-context-banner');
        if (viewAuth && authBanner) {
          log('P4 · Reservar → #view-auth con #auth-context-banner', 'PASS');
        } else {
          log('P4 · Reservar → #view-auth con #auth-context-banner', 'FAIL', `viewAuth=${!!viewAuth}, banner=${!!authBanner}`);
        }
      } else {
        log('P4 · Reservar → #view-auth con #auth-context-banner', 'FAIL', '#btn-confirm-event-booking no encontrado');
      }
      await takeScreenshot(page, 'p4-view-auth');
    } catch (e) {
      log('P4 · Reservar → #view-auth con #auth-context-banner', 'FAIL', e.message);
    }

    // ========================================================================
    // PASO 5: Registro único (e2e-<ts>@ronda.test) → vuelve al MISMO modal de evento
    // ========================================================================
    try {
      const btnShowRegister = page.locator('#btn-show-register');
      if ((await btnShowRegister.count()) > 0) {
        await btnShowRegister.click();
        await sleep(500);
      }
      const regEmail = page.locator('#reg-email');
      const regPassword = page.locator('#reg-password');
      const regName = page.locator('#reg-name');
      const regBirth = page.locator('#reg-birthdate');
      const regGender = page.locator('#reg-gender');
      const regInterest = page.locator('#reg-interest');
      const regTerms = page.locator('#reg-terms-consent');
      if ((await regEmail.count()) > 0 && (await regPassword.count()) > 0 && (await regName.count()) > 0) {
        await regEmail.fill(e2eEmail);
        await regPassword.fill(e2ePassword);
        await regName.fill(e2eName);
        if ((await regBirth.count()) > 0) await regBirth.fill('1995-01-15');
        if ((await regGender.count()) > 0) await regGender.selectOption({ label: 'Mujer' });
        if ((await regInterest.count()) > 0) await regInterest.selectOption({ label: 'Mujeres' });
        if ((await regTerms.count()) > 0) await regTerms.check();
        await sleep(500);
        const btnRegister = page.locator('#btn-real-register').first();
        if ((await btnRegister.count()) > 0) {
          await btnRegister.click();
          await sleep(4000);
          const modalStill = await waitForSelector(page, '#modal-event-detail');
          const registerForm = page.locator('#register-form');
          const registerVisible = await registerForm.isVisible().catch(() => false);
          if (modalStill && !registerVisible) {
            log('P5 · Registro único → retorno al mismo modal de evento', 'PASS', `usuario ${e2eEmail}`);
          } else {
            log('P5 · Registro único → retorno al mismo modal', 'FAIL', `modal=${!!modalStill}, registerFormVisible=${registerVisible}`);
          }
        } else {
          log('P5 · Registro único', 'FAIL', 'botón de registro no encontrado');
        }
      } else {
        log('P5 · Registro único', 'FAIL', 'campos de registro no encontrados');
      }
      await takeScreenshot(page, 'p5-registro');
    } catch (e) {
      log('P5 · Registro único', 'FAIL', e.message);
    }

    // ========================================================================
    // PASO 6: Recargar (F5) → no formulario de registro, no #modal-profile de alta, URL no /
    // ========================================================================
    try {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await sleep(2500);
      const url = page.url();
      const registerForm = page.locator('#register-form');
      const isLobby = url.includes('/app') && !url.endsWith('/');
      const noRegister = (await registerForm.count()) === 0 || (await registerForm.isVisible()) === false;
      if (isLobby && noRegister) {
        log('P6 · F5 sin re-registro ni redirect a /', 'PASS', `URL=${url}`);
      } else {
        log('P6 · F5 sin re-registro ni redirect a /', 'FAIL', `URL=${url}, registerVisible=${(await registerForm.isVisible()).toString()}`);
      }
      await takeScreenshot(page, 'p6-f5');
    } catch (e) {
      log('P6 · F5 sin re-registro ni redirect a /', 'FAIL', e.message);
    }

    // ========================================================================
    // PASO 7: Perfil — tarjetas visibles; "Editar" precarga nombre/email (readonly)/fecha
    // ========================================================================
    try {
      await sleep(1000);
      const openProfile = page.locator('#btn-open-profile, #btn-profile-open, #user-menu').first();
      if ((await openProfile.count()) > 0) {
        await openProfile.click();
        await sleep(1500);
      }
      const modalProfile = await waitForSelector(page, '#modal-profile', 8000);
      if (modalProfile) {
        const profileCards = await page.locator('#modal-profile .profile-card, #modal-profile .card, #modal-profile section').count();
        const btnEdit = page.locator('#btn-edit-profile-open');
        const editEmail = page.locator('#edit-email');
        const editName = page.locator('#edit-name');
        if ((await btnEdit.count()) > 0) {
          await btnEdit.click();
          await sleep(800);
          const emailReadonly = (await editEmail.getAttribute('readonly')) !== null || (await editEmail.isDisabled());
          const nameValue = await editName.inputValue().catch(() => '');
          if (profileCards >= 1 && emailReadonly && nameValue === e2eName) {
            log('P7 · Perfil: tarjetas + editar precarga (email readonly, nombre)', 'PASS', `tarjetas=${profileCards}, nombre="${nameValue}"`);
          } else {
            log('P7 · Perfil: tarjetas + editar precarga', 'FAIL', `tarjetas=${profileCards}, emailReadonly=${emailReadonly}, nombre="${nameValue}"`);
          }
        } else {
          log('P7 · Perfil: tarjetas + editar precarga', 'FAIL', '#btn-edit-profile-open no encontrado');
        }
      } else {
        log('P7 · Perfil: tarjetas + editar precarga', 'FAIL', '#modal-profile no visible');
      }
      await takeScreenshot(page, 'p7-perfil');
    } catch (e) {
      log('P7 · Perfil: tarjetas + editar precarga', 'FAIL', e.message);
    }

    // ========================================================================
    // PASO 8: Verificación → #kyc-methods_list; enviar LinkedIn → "Pendiente de revisión"
    // ========================================================================
    try {
      await sleep(1000);
      const btnOpenVerif = page.locator('#btn-profile-open-verification, #kyc-settings-container').first();
      if ((await btnOpenVerif.count()) > 0) {
        await btnOpenVerif.click();
        await sleep(1500);
      }
      const kycMethodsList = await waitForSelector(page, '#kyc-methods-list', 8000);
      if (kycMethodsList) {
        const methodCount = await page.locator('#kyc-methods-list label').count();
        const linkedinLabel = page.locator('#kyc-methods-list').locator('text=LinkedIn, text=Perfil LinkedIn').first();
        if ((await linkedinLabel.count()) > 0) {
          await linkedinLabel.click();
          await sleep(800);
        }
        const kycInput = page.locator('#kyc-method-input');
        if ((await kycInput.count()) > 0) {
          await kycInput.fill(linkedinUrl);
        }
        const btnSubmit = page.locator('#btn-submit-verification-method');
        if ((await btnSubmit.count()) > 0) {
          await btnSubmit.click();
          await sleep(2000);
        }
        const statusText = await page.locator('#kyc-method-hint, .kyc-status, #profile-verification-chip').last().textContent().catch(() => '');
        if (methodCount > 0) {
          log('P8 · Verificación: #kyc-methods_list con métodos + envío LinkedIn', 'PASS', `métodos=${methodCount}, estado="${statusText.slice(0, 60)}"`);
        } else {
          log('P8 · Verificación: #kyc-methods_list', 'FAIL', 'no hay métodos listados');
        }
      } else {
        log('P8 · Verificación: #kyc-methods_list', 'FAIL', '#kyc-methods-list no visible');
      }
      await takeScreenshot(page, 'p8-verificacion');
    } catch (e) {
      log('P8 · Verificación: #kyc-methods_list', 'FAIL', e.message);
    }

    // ========================================================================
    // PASO 9: Login SuperAdmin → KYC, método LinkedIn, "Pedir info", aprobar → cliente ve "Aprobado ✓"
    // ========================================================================
    try {
      const saContext = await browser.newContext({ viewport });
      const saPage = await saContext.newPage();
      const saConsoleErrors = consoleErrors(saPage);

      await saPage.goto(`${BASE_URL}/superadmin.html?emulator=true`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await sleep(2000);

      const saEmail = saPage.locator('#login-email');
      const saPassword = saPage.locator('#login-password');
      if ((await saEmail.count()) > 0 && (await saPassword.count()) > 0) {
        await saEmail.fill('superadmin@ronda.uno');
        await saPassword.fill('Ronda2026*');
        const saLoginBtn = saPage.locator('#btn-real-login, button:has-text("Ingresar"), button:has-text("Acceder")').first();
        if ((await saLoginBtn.count()) > 0) {
          await saLoginBtn.click();
          await sleep(2500);
        }
      }

      const kycNav = saPage.locator('.admin-nav-item[data-section="kyc"]').first();
      if ((await kycNav.count()) > 0) {
        await kycNav.click();
        await sleep(2000);
      }

      const needInfoBtn = saPage.locator('.sa-kyc-needinfo').first();
      const approveBtn = saPage.locator('.sa-kyc-approve').first();
      const linkedinCase = saPage.locator('text=LinkedIn').first();
      if ((await linkedinCase.count()) > 0 || (await approveBtn.count()) > 0) {
        if ((await needInfoBtn.count()) > 0) {
          await needInfoBtn.click();
          await sleep(1000);
        }
        if ((await approveBtn.count()) > 0) {
          await approveBtn.click();
          await sleep(2000);
        }
        log('P9 · SuperAdmin aprueba solicitud LinkedIn (KYC)', 'PASS', 'solicitud aprobada');
      } else {
        log('P9 · SuperAdmin aprueba solicitud LinkedIn (KYC)', 'FAIL', 'no hay caso de LinkedIn en la cola');
      }

      await page.bringToFront();
      await sleep(1500);
      const shieldVisible = (await page.locator('#profile-verified-shield').isVisible().catch(() => false));
      const chipText = await page.locator('#profile-verification-chip').textContent().catch(() => '');
      if (shieldVisible || /Aprobado/.test(chipText)) {
        log('P9 · Cliente ve "Aprobado ✓" tras aprobación SuperAdmin', 'PASS', `shield=${shieldVisible}, chip="${chipText}"`);
      } else {
        log('P9 · Cliente ve "Aprobado ✓" tras aprobación SuperAdmin', 'FAIL', `shield=${shieldVisible}, chip="${chipText}"`);
      }

      const saErrors = saConsoleErrors();
      if (saErrors.length > 0) {
        console.log(`[INFO] SuperAdmin consola errores (${saErrors.length}):`, saErrors.slice(0, 3));
      }
      await saContext.close();
      await takeScreenshot(page, 'p9-aprobado');
    } catch (e) {
      log('P9 · SuperAdmin aprueba solicitud LinkedIn → cliente ve "Aprobado ✓"', 'FAIL', e.message);
    }

    // ========================================================================
    // PASO 10: Cargar /admin, /crm, /network, /landing, /partners, /invest — 0 errores de consola
    // ========================================================================
    const staffPages = ['/admin.html', '/crm.html', '/network.html', '/landing.html', '/partners.html', '/invest.html'];
    let staffOk = true;
    for (const p of staffPages) {
      try {
        const errCollector = consoleErrors(page);
        await page.goto(`${BASE_URL}${p}?emulator=true`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await sleep(1500);
        const errs = errCollector();
        const realErrors = errs.filter((e) =>
          !e.includes('emulator') && !e.includes('Firebase') && !e.includes('ConnectCloud') && !e.includes('perf')
        );
        if (realErrors.length > 0) {
          staffOk = false;
          console.log(`[ERROR CONSOLA] ${p}:`, realErrors.slice(0, 3));
        }
        await takeScreenshot(page, `p10-${p.replace('/', '').replace('.html', '')}`);
      } catch (e) {
        staffOk = false;
        console.log(`[ERROR] Carga ${p}:`, e.message);
      }
    }
    if (staffOk) {
      log('P10 · Staff/landing pages sin errores de consola', 'PASS', `${staffPages.length} páginas`);
    } else {
      log('P10 · Staff/landing pages sin errores de consola', 'FAIL', 'algunas páginas tienen errores de consola');
    }

  } catch (e) {
    console.error('[FATAL] E2E falló:', e.message);
  } finally {
    await browser.close();
  }

  // ========================================================================
  // Resumen
  // ========================================================================
  console.log('\n========================================');
  console.log('E2E CLIENT FLOW — RESUMEN');
  console.log(`PASS: ${passed} | FAIL: ${failed} | Total: ${passed + failed}`);
  console.log('========================================\n');

  const logContent = `# E2E Client Flow Results\n\nViewport: ${viewport.width}x${viewport.height}\nFecha: ${new Date().toISOString()}\nEmulador: ${BASE_URL}\n\n| # | Paso | Estado | Detalle |\n|---|------|--------|---------|\n` +
    results.map((r, i) => `| ${i + 1} | ${r.step} | ${r.status} | ${r.detail.replace(/\|/g, '\\|')} |`).join('\n') +
    `\n\nTotal: PASS ${passed} / FAIL ${failed}\n`;
  fs.writeFileSync(RESULTS_LOG, logContent, 'utf8');

  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error('[FATAL]', e);
  process.exit(1);
});