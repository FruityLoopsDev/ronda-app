#!/usr/bin/env node
/**
 * scripts/check-repo-hygiene.cjs
 * Valida la integridad del working tree antes de cerrar una tarea o hacer commit:
 * 1. Bloquea archivos fuente con restos de error de shell ("fatal: path ...") o conflictos Git.
 * 2. Bloquea archivos temporales huérfanos (*.tmp, *.test, tsc_err.txt, tsc_out.txt).
 * 3. Alerta si se acumulan > 8 archivos de código sin commitear.
 */
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');

function git(cmd) {
  try {
    return execSync(cmd, { cwd: rootDir, stdio: ['ignore', 'pipe', 'pipe'] }).toString().replace(/\s+$/, '');
  } catch {
    return '';
  }
}

const statusRaw = git('git status --porcelain');
const lines = statusRaw ? statusRaw.split(/\r?\n/).filter(Boolean) : [];

const tempFiles = [];
const corruptedFiles = [];
const dirtyCodeFiles = [];

const TEMP_PATTERNS = [/\.tmp$/i, /\.test$/i, /(^|\/)tsc_err\.txt$/i, /(^|\/)tsc_out\.txt$/i];
const CORRUPT_PATTERNS = [/^fatal:\s+path\s+'/m, /^<{7}\s/m, /^={7}$/m, /^>{7}\s/m];

for (const line of lines) {
  const file = line.replace(/^[ MADRCU?!]{1,2}\s+/, '').replace(/^"|"$/g, '').trim();
  if (!file || file.startsWith('graphify-out/')) continue;

  if (TEMP_PATTERNS.some((rx) => rx.test(file))) {
    tempFiles.push(file);
    continue;
  }

  const fullPath = path.join(rootDir, file);
  if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile() && /\.(ts|tsx|js|cjs|mjs|html|css|rules)$/i.test(file)) {
    dirtyCodeFiles.push(file);
    const content = fs.readFileSync(fullPath, 'utf8');
    if (CORRUPT_PATTERNS.some((rx) => rx.test(content))) {
      corruptedFiles.push(file);
    }
  }
}

let hasError = false;

if (corruptedFiles.length > 0) {
  hasError = true;
  console.error('❌ [hygiene] Archivos corruptos (error de redirección o conflicto Git):');
  corruptedFiles.forEach((f) => console.error(`   - ${f}`));
}

if (tempFiles.length > 0) {
  hasError = true;
  console.error('❌ [hygiene] Archivos temporales huérfanos detectados:');
  tempFiles.forEach((f) => console.error(`   - ${f}`));
}

if (dirtyCodeFiles.length > 8) {
  console.warn(`⚠️ [hygiene] Hay ${dirtyCodeFiles.length} archivos de código sin commitear (> 8). Recomendado: commitear por hito antes de seguir.`);
}

if (hasError) {
  process.exit(1);
}

console.log(`✅ [hygiene] OK (${dirtyCodeFiles.length} archivo(s) de código modificados, 0 corruptos, 0 temporales).`);
