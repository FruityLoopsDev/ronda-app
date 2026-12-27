import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  connectAuthEmulator,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
} from 'firebase/auth';
import {
  getFirestore,
  connectFirestoreEmulator,
  doc,
  getDoc,
} from 'firebase/firestore';

const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyA55U4CwLAv5tlNPGvO-OkRBB0qJHbTNKQ',
  authDomain: 'ronda-uno.firebaseapp.com',
  projectId: 'ronda-uno',
  storageBucket: 'ronda-uno.firebasestorage.app',
  messagingSenderId: '391712707230',
  appId: '1:391712707230:web:3a5461ef25e71c4dc6e18f',
  measurementId: 'G-RH65BSDMP5',
};

export const ALLOWED_STUDIO_ROLES = ['superadmin', 'admin', 'sales'];

export const ROLE_LABELS = {
  superadmin: 'SuperAdmin',
  admin: 'Anfitrión / Admin',
  sales: 'Comercial (Sales)',
  network: 'Red de Aliados',
  client: 'Cliente',
};

function detectEmulatorMode() {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const rawParam = (params.get('emulator') || '').trim().toLowerCase();

  if (rawParam === 'false' || rawParam === '0') {
    sessionStorage.setItem('ronda_use_emulator', 'false');
    return false;
  }
  if (rawParam.startsWith('t') || rawParam === '1') {
    sessionStorage.setItem('ronda_use_emulator', 'true');
    return true;
  }

  const host = window.location.hostname;
  const isLocal = host === 'localhost' || host === '127.0.0.1';
  const stored = sessionStorage.getItem('ronda_use_emulator');
  if (stored === 'true') return true;
  if (stored === 'false') return false;

  const envFlag = import.meta.env?.VITE_USE_FIREBASE_EMULATOR === 'true';
  return Boolean(envFlag || isLocal);
}

export function setEmulatorMode(enabled) {
  if (typeof window === 'undefined') return;
  sessionStorage.setItem('ronda_use_emulator', enabled ? 'true' : 'false');
  const nextUrl = `${window.location.pathname}?emulator=${enabled ? 'true' : 'false'}`;
  window.location.assign(nextUrl);
}

const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const isEmulatorMode = detectEmulatorMode();

if (isEmulatorMode && typeof window !== 'undefined') {
  const emuHost = window.location.hostname === '127.0.0.1' ? '127.0.0.1' : 'localhost';
  try {
    connectFirestoreEmulator(db, emuHost, 8081);
    connectAuthEmulator(auth, `http://${emuHost}:9099`, { disableWarnings: true });
  } catch (err) {
    console.warn('[MailStudioAuth] Emuladores ya conectados o no disponibles:', err);
  }
}

export function getRolePermissions(role) {
  const normalized = String(role || 'client').toLowerCase();
  const isSuperAdmin = normalized === 'superadmin';
  const isStaff = ALLOWED_STUDIO_ROLES.includes(normalized);
  return {
    role: normalized,
    isAllowed: isStaff,
    isSuperAdmin,
    canManageSettings: isSuperAdmin,
    canManageAliases: isSuperAdmin,
    canSendBatch: isSuperAdmin,
    canCompose: isStaff,
  };
}

export function getFriendlyAuthErrorMessage(err) {
  const code = String(err?.code || '');
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
    return 'Correo o contraseña incorrectos. Verifica tus credenciales.';
  }
  if (code === 'auth/user-not-found') {
    return 'No existe una cuenta registrada con este correo electrónico.';
  }
  if (code === 'auth/invalid-email') {
    return 'El formato del correo electrónico no es válido.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Demasiados intentos fallidos. Espera unos minutos o restablece tu contraseña.';
  }
  if (code === 'auth/network-request-failed' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return 'Sin conexión a internet. Verifica tu red e intenta nuevamente.';
  }
  return err?.message || 'No se pudo iniciar sesión. Intenta nuevamente.';
}

async function resolveUserProfileAndRole(firebaseUser) {
  let claimsRole = null;
  try {
    const tokenResult = await firebaseUser.getIdTokenResult();
    claimsRole = tokenResult?.claims?.role || null;
  } catch (err) {
    console.warn('[MailStudioAuth] No se pudieron leer custom claims:', err);
  }

  let profileData = null;
  try {
    const snap = await getDoc(doc(db, 'users', firebaseUser.uid));
    if (snap.exists()) {
      profileData = snap.data();
    }
  } catch (err) {
    console.warn('[MailStudioAuth] No se pudo leer perfil en Firestore:', err);
  }

  // Prioridad: custom claim verificado en servidor -> campo role en Firestore -> 'client'.
  const effectiveRole = String(claimsRole || profileData?.role || 'client').toLowerCase();
  const permissions = getRolePermissions(effectiveRole);

  return {
    uid: firebaseUser.uid,
    email: firebaseUser.email || profileData?.email || '',
    name: profileData?.name || firebaseUser.displayName || firebaseUser.email || 'Staff RONDA',
    role: effectiveRole,
    roleLabel: ROLE_LABELS[effectiveRole] || effectiveRole.toUpperCase(),
    emailVerified: Boolean(firebaseUser.emailVerified),
    permissions,
  };
}

export function subscribeAuthSession(onSessionChange) {
  return onAuthStateChanged(auth, async (firebaseUser) => {
    if (!firebaseUser) {
      onSessionChange({ status: 'unauthenticated', user: null });
      return;
    }

    try {
      const sessionUser = await resolveUserProfileAndRole(firebaseUser);
      if (!sessionUser.permissions.isAllowed) {
        onSessionChange({ status: 'denied', user: sessionUser });
        return;
      }
      onSessionChange({ status: 'authenticated', user: sessionUser });
    } catch (err) {
      console.error('[MailStudioAuth] Error resolviendo sesión:', err);
      onSessionChange({
        status: 'denied',
        user: {
          uid: firebaseUser.uid,
          email: firebaseUser.email || '',
          name: firebaseUser.displayName || 'Usuario',
          role: 'client',
          roleLabel: 'Cliente',
          permissions: getRolePermissions('client'),
        },
      });
    }
  });
}

export async function signInWithEmail(email, password) {
  const cleanEmail = String(email || '').trim();
  if (!cleanEmail || !password) {
    throw new Error('Ingresa tu correo y contraseña.');
  }
  await signInWithEmailAndPassword(auth, cleanEmail, password);
}

export async function resetPassword(email) {
  const cleanEmail = String(email || '').trim();
  if (!cleanEmail) {
    throw new Error('Ingresa tu correo electrónico para enviarte el enlace de recuperación.');
  }
  await sendPasswordResetEmail(auth, cleanEmail);
}

export async function signOutStudio() {
  await signOut(auth);
}
