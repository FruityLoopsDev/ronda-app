const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const dbTs = read('src/db.ts');
const nightMenuTs = read('src/night-menu.ts');
const hostAdminTs = read('src/host-admin.ts');
const barTs = read('src/bar.ts');
const superadminTs = read('src/superadmin.ts');
const clientTs = read('src/client.ts');

// 1. Tipos y serialización segura en db.ts
assert.match(dbTs, /export interface NightMenuProposal\b/, 'db.ts debe definir NightMenuProposal');
assert.match(dbTs, /pendingProposal\?:\s*NightMenuProposal\s*\|\s*null;/, 'NightMenu debe incluir pendingProposal');
assert.match(dbTs, /JSON\.parse\(JSON\.stringify\(event\)\)/, 'saveEvent debe limpiar undefined antes de setDoc');

// 2. Modelo y editor en night-menu.ts
assert.match(nightMenuTs, /export function openNightMenuEditorModal\(/, 'night-menu.ts debe exportar openNightMenuEditorModal');
assert.match(nightMenuTs, /export function buildNightMenuStatusBadgeHtml\(/, 'night-menu.ts debe exportar buildNightMenuStatusBadgeHtml');
assert.match(nightMenuTs, /Carta Aprobada por Superadmin/, 'buildNightMenuHtml debe mostrar banner de carta aprobada');
assert.match(nightMenuTs, /✅ APROBADA/, 'buildNightMenuStatusBadgeHtml debe mostrar badge APROBADA');
assert.match(nightMenuTs, /status:\s*'pending'/, 'openNightMenuEditorModal debe guardar propuesta en estado pending');
assert.match(nightMenuTs, /pendingProposal:\s*proposal/, 'openNightMenuEditorModal debe escribir en menu.pendingProposal sin pisar cocktails activos');

// 3. Panel /admin (host-admin.ts) y consola bar.ts
assert.match(hostAdminTs, /openNightMenuEditorModal\(/, 'host-admin.ts debe abrir openNightMenuEditorModal');
assert.match(hostAdminTs, /buildNightMenuStatusBadgeHtml\(/, 'host-admin.ts debe mostrar badge de estado (Aprobada/Pendiente/Rechazada)');
assert.match(hostAdminTs, /Actualización de carta aprobada por Superadmin/, 'host-admin.ts Resumen debe mostrar mensaje cuando la carta fue aprobada');
assert.match(hostAdminTs, /id="btn-summary-edit-carta-inline"/, 'host-admin.ts Resumen debe incluir acceso directo para editar carta');
assert.match(hostAdminTs, /id="btn-perks-edit-carta"/, 'host-admin.ts Beneficios & Barra debe permitir editar la carta de cortesía');
assert.match(barTs, /openNightMenuEditorModal\(/, 'bar.ts debe abrir openNightMenuEditorModal');

// 4. Autorización Superadmin (superadmin.ts)
assert.match(superadminTs, /renderPendingMenuProposalsHtml\(/, 'superadmin.ts debe renderizar solicitudes y aprobaciones de carta');
assert.match(superadminTs, /reviewedMenuEvents/, 'superadmin.ts debe listar cartas aprobadas/rechazadas además de pendientes');
assert.match(superadminTs, /buildNightMenuStatusBadgeHtml\(/, 'superadmin.ts debe mostrar el badge APROBADA en cartas autorizadas');
assert.match(superadminTs, /attachPendingMenuListeners\(/, 'superadmin.ts debe enlazar botones de autorizar/rechazar');
assert.match(superadminTs, /id="sa-goto-events"/, 'superadmin.ts Resumen debe incluir acceso directo a Cartas de Cortesía & Noches');
assert.match(superadminTs, /status:\s*'approved'/, 'superadmin.ts debe marcar la propuesta aprobada');
assert.match(superadminTs, /status:\s*'rejected'/, 'superadmin.ts debe permitir rechazar con motivo');

// 5. Sincronización hacia cliente (client.ts)
assert.match(clientTs, /dbEvt\.menu\?\.cocktails/, 'client.ts debe reflejar la carta autorizada en drinkOptions');

console.log('OK: contrato de Carta de Cortesía + autorización Superadmin verificado.');
