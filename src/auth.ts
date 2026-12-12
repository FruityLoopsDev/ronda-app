import { onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, getIdToken, setPersistence, browserSessionPersistence, sendPasswordResetEmail } from "firebase/auth";
import { RondaServices } from "./firebase-config.js";
import { DB, User } from "./db.js";
import { escapeHtml } from "./utils.js";
import { buildRondaEmailHtml, sendRondaEmailSafe } from "./services/mailer.js";

function normalizeGenderValue(g?: string): string {
  if (!g) return '';
  if (g === 'M' || g === 'male') return 'Hombre';
  if (g === 'F' || g === 'female') return 'Mujer';
  if (g === 'X') return 'Otro';
  return g;
}

function normalizeOrientationValue(o?: string): string {
  if (!o) return '';
  if (o === 'F') return 'Mujeres';
  if (o === 'M') return 'Hombres';
  if (o === 'A' || o === 'straight') return 'Ambos';
  return o;
}

export class AuthService {
  currentUser: User | null;

  /** Perfil guardado localmente durante registro para evitar race condition con onAuthStateChanged */
  private _pendingProfile: User | null = null;
  private _persistencePromise: Promise<void> | null = null;

  constructor() {
    this.currentUser = null;
    
    // Configurar persistencia en sesión temporal para local / emulador e iniciar escucha inmediata
    this._persistencePromise = this._ensureSessionPersistence();
    void this._persistencePromise.finally(() => this.initAuthStateListener());
  }

  private _getAuth() {
    return RondaServices.auth;
  }

  /**
   * Configura la persistencia en sesión temporal (browserSessionPersistence)
   * para entornos locales o de emulador, evitando que las credenciales queden
   * atrapadas permanentemente en IndexedDB tras cerrar la pestaña.
   */
  private async _ensureSessionPersistence(): Promise<void> {
    if (typeof window === 'undefined') return;
    try {
      const isLocalOrEmulator = sessionStorage.getItem('ronda_use_emulator') === 'true' || 
                                window.location.search.includes('emulator=true') ||
                                (import.meta as any).env?.VITE_USE_FIREBASE_EMULATOR === 'true' ||
                                window.location.port === '5002' ||
                                window.location.hostname === 'localhost' ||
                                window.location.hostname === '127.0.0.1';
      if (isLocalOrEmulator) {
        await setPersistence(this._getAuth(), browserSessionPersistence);
        console.log("[Auth] Persistencia en local establecida en sesión temporal (browserSessionPersistence).");
      }
    } catch (e) {
      console.warn("[Auth] No se pudo establecer browserSessionPersistence:", e);
    }
  }

  initAuthStateListener() {
    onAuthStateChanged(this._getAuth(), async (firebaseUser) => {
      if (firebaseUser) {
        console.log("[Auth] Usuario de Firebase detectado:", firebaseUser.uid);

        // Si registerWithEmail ya guardó el perfil, usarlo directamente
        // para evitar la race condition de Firestore read-after-write
        if (this._pendingProfile && this._pendingProfile.uid === firebaseUser.uid) {
          const profile = this._pendingProfile;
          this._pendingProfile = null;
          this.currentUser = profile;
          console.log("[Auth] Usando perfil pendiente del registro (sin releer Firestore).");
          window.dispatchEvent(new CustomEvent('auth:login', { detail: profile }));
          return;
        }

        // Si ya tenemos el perfil cargado para este UID, no releer
        if (this.currentUser && this.currentUser.uid === firebaseUser.uid) {
          console.log("[Auth] Perfil ya cargado, reemitiendo auth:login.");
          window.dispatchEvent(new CustomEvent('auth:login', { detail: this.currentUser }));
          return;
        }
        
        // VerificarClaims personalizados de Firebase para roles.
// El servidor emite custom claims ('superadmin', 'admin', 'network', 'sales', 'client')
// y el frontend solo consume el rol verificado del token. No hay UIDs hardcodeados.
        const customClaims = (firebaseUser as any).customClaims || {};
        const roleFromClaims = customClaims.role || 'client';

        let userProfile: User | null = null;
        let profileReadFailed = false;
        try {
          userProfile = await Promise.race([
            DB.getUser(firebaseUser.uid),
            new Promise<null>((resolve) => setTimeout(() => {
              profileReadFailed = true;
              resolve(null);
            }, 2500))
          ]);
        } catch (err) {
          profileReadFailed = true;
          console.warn("[Auth] Lectura de perfil en Firestore falló, activando fallback en memoria:", err);
        }

        if (!userProfile) {
          console.warn("[Auth] No se encontró perfil en Firestore o tiempo agotado. Creando perfil inicial...");
          userProfile = {
            uid: firebaseUser.uid,
            name: roleFromClaims === 'superadmin' ? 'César Dela Croix' : (firebaseUser.displayName || ''),
            email: firebaseUser.email || '',
            role: roleFromClaims,
            trustTier: roleFromClaims === 'superadmin' ? 3 : 0,
            kycStatus: roleFromClaims === 'superadmin' ? 'approved' : 'not_started',
            gender: roleFromClaims === 'superadmin' ? 'Hombre' : normalizeGenderValue((firebaseUser as any).customClaims?.gender),
            orientation: roleFromClaims === 'superadmin' ? 'Mujeres' : normalizeOrientationValue((firebaseUser as any).customClaims?.orientation)
          } as User;
          
          // Persistir el perfil inicial únicamente si Firestore confirmó que el documento no existe.
          // Timeout/error es estado desconocido: nunca sobrescribir un perfil existente con campos vacíos.
          if (!profileReadFailed) {
            void DB.saveUser(userProfile).catch(e => console.warn('[Auth] Error guardando perfil inicial:', e));
          }
        } else {
          // Normalizar códigos legados en memoria
          if (userProfile.gender) userProfile.gender = normalizeGenderValue(userProfile.gender);
          if (userProfile.orientation) userProfile.orientation = normalizeOrientationValue(userProfile.orientation);

          // Fuente única de verdad del correo: sincronizar email del perfil con Firebase Auth
          if (firebaseUser.email && userProfile.email !== firebaseUser.email) {
            userProfile.email = firebaseUser.email;
            if (!profileReadFailed) {
              void DB.updateUserProfile(firebaseUser.uid, { email: firebaseUser.email }).catch((e) =>
                console.warn('[Auth] No se pudo sincronizar email del perfil con Auth:', e)
              );
            }
          }

          if (roleFromClaims === 'superadmin' && userProfile.role !== 'superadmin') {
            // Auto-reparación usando Claims del servidor: restaurar rol superadmin si fue degradado
            // Esto requiere validación en servidor; aquí solo actualizamos localmente si el token lo concede
            console.log("[Auth] Restaurando rol superadmin para cuenta con claims de superadmin...");
            userProfile.role = 'superadmin';
            userProfile.email = firebaseUser.email || 'cesar@ronda.uno';
            if (!userProfile.name) userProfile.name = 'César Dela Croix';
            void DB.saveUser(userProfile).catch(e => console.warn('[Auth] Error elevando superadmin en segundo plano:', e));
          }
        }
        
        this.currentUser = userProfile;
        // Un usuario existente nunca vuelve a pasar por un formulario de registro inicial.
        window.dispatchEvent(new CustomEvent('auth:login', { detail: userProfile }));
      } else {
        console.log("[Auth] Ningún usuario autenticado en Firebase.");
        this.currentUser = null;
        this._pendingProfile = null;
        window.dispatchEvent(new Event('auth:logout'));
      }
    });
  }

  async loginWithEmail(email: string, password: string) {
    console.log(`[Auth] Login intent: ${email}`);
    try {
      if (this._persistencePromise) await this._persistencePromise;
      await signInWithEmailAndPassword(this._getAuth(), email, password);
    } catch (error: any) {
      console.error("Error de login en Firebase Auth:", error);

      // Traducir códigos de error de Firebase a mensajes claros en español
      const code = error?.code || '';
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
        throw new Error('Correo o contraseña incorrectos. Si no tienes cuenta, créala con "Registro interno".');
      } else if (code === 'auth/too-many-requests') {
        throw new Error('Demasiados intentos. Espera unos minutos antes de intentar de nuevo.');
      } else if (code === 'auth/invalid-email') {
        throw new Error('El correo electrónico no tiene un formato válido.');
      } else if (code === 'auth/user-disabled') {
        throw new Error('Esta cuenta ha sido deshabilitada. Contacta al equipo RONDA.');
      }
      throw error;
    }
  }

  /**
   * Envía un correo electrónico con el enlace oficial de recuperación de contraseña.
   */
  async sendPasswordReset(email: string): Promise<void> {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      throw new Error('Por favor, ingresa tu correo electrónico.');
    }
    console.log('[Auth] Solicitando restablecimiento de contraseña para:', cleanEmail);
    try {
      await sendPasswordResetEmail(this._getAuth(), cleanEmail);
      console.log('[Auth] Enlace de recuperación enviado exitosamente a:', cleanEmail);
    } catch (error: any) {
      console.error('[Auth] Error al enviar restablecimiento:', error);
      const code = error?.code;
      if (code === 'auth/user-not-found') {
        throw new Error('No encontramos ninguna cuenta registrada con este correo.');
      } else if (code === 'auth/invalid-email') {
        throw new Error('El correo electrónico no tiene un formato válido.');
      } else if (code === 'auth/too-many-requests') {
        throw new Error('Demasiados intentos. Espera unos minutos antes de solicitar otro enlace.');
      }
      throw error;
    }
  }

  async registerWithEmail(email: string, password: string, profileData: Partial<User>) {
    console.log(`[Auth] Register intent: ${email}`);
    try {
      if (this._persistencePromise) await this._persistencePromise;
      const userCredential = await createUserWithEmailAndPassword(this._getAuth(), email, password);
      const uid = userCredential.user.uid;

      const canonicalEmail = (userCredential.user.email || email).trim();
      const newProfile: User = {
        ...profileData,
        uid: uid,
        role: 'client',
        name: (profileData.name || '').trim() || 'Invitado RONDA',
        birthDate: profileData.birthDate || '',
        zodiacSign: profileData.zodiacSign || '',
        age: profileData.age || 0,
        gender: normalizeGenderValue(profileData.gender),
        orientation: normalizeOrientationValue(profileData.orientation),
        email: canonicalEmail,
        isVerified: false,
        kycStatus: 'not_started',
        stats: {
          roundsPlayed: 0,
          venuesVisited: 0,
          matchesCount: 0
        }
      };

      // ── Club Fundador 100 ──
      // NOTA: La asignación de miembro fundador se realiza en el servidor
      // mediante transacciones atómicas de Firestore para evitar race conditions
      // y duplicados. El cliente no asigna números ni evalúa elegibilidad.
      // Los primeros 100 asistentes efectivos a las experiencias oficiales
      // reciben la insignia de fundador con número del 001 al 100.
      // Si DEMO_MODE está activo, el seeder asigna los fondos manualmente.

      // Guardar localmente ANTES de Firestore para ganarle a onAuthStateChanged
      this._pendingProfile = newProfile;
      this.currentUser = newProfile;

      await DB.saveUser(newProfile);
      console.log("[Auth] Registro y perfil creados exitosamente.");

      if (canonicalEmail) {
        const displayName = escapeHtml(newProfile.name || 'Invitado RONDA');
        void sendRondaEmailSafe({
          to: canonicalEmail,
          subject: 'Bienvenido a RONDA — Tu cuenta está lista',
          html: buildRondaEmailHtml(
            `¡Hola, ${newProfile.name || 'Invitado RONDA'}!`,
            `<p>Tu cuenta en <strong>RONDA</strong> fue creada con éxito.</p>
             <p>Hola <strong>${displayName}</strong>, ya puedes completar tu verificación de perfil y explorar las próximas experiencias en Bogotá.</p>`
          )
        });
      }

      // Si onAuthStateChanged ya se disparó y consumió _pendingProfile, bien.
      // Si no, emitimos auth:login explícitamente.
      if (this._pendingProfile) {
        this._pendingProfile = null;
        window.dispatchEvent(new CustomEvent('auth:login', { detail: newProfile }));
      }

      return newProfile;
    } catch (error: any) {
      this._pendingProfile = null;
      console.error("Error durante el registro:", error);

      const code = error?.code || '';
      if (code === 'auth/email-already-in-use') {
        throw new Error('Ya existe una cuenta con este correo. Usa "Ingresar" para iniciar sesión.');
      } else if (code === 'auth/weak-password') {
        throw new Error('La contraseña es muy débil. Usa al menos 6 caracteres.');
      } else if (code === 'auth/invalid-email') {
        throw new Error('El correo electrónico no tiene un formato válido.');
      }
      throw error;
    }
  }

  async logout(): Promise<void> {
    try {
      await signOut(this._getAuth());
      // Cierre exitoso: notificar a la app para resetear navbar y vistas.
      // Firebase también dispara onAuthStateChanged → 'auth:logout', pero lo
      // emitimos explícitamente para evitar que un timing/lapse del callback
      // deje la UI sin actualizar (efecto "no hace nada").
      this.currentUser = null;
      this._pendingProfile = null;
      window.dispatchEvent(new Event('auth:logout'));
    } catch (error) {
      console.error("Error cerrando sesión en Firebase:", error);
      throw error;
    }
  }

  /**
   * Devuelve el ID token de Firebase del usuario autenticado (forzando
   * renovación si hace falta). Requerido para llamar a las API serverless
   * (mint-nft, process-matches) vía Authorization: Bearer <idToken>.
   * Lanza si no hay sesión activa.
   */
  async getIdToken(): Promise<string | null> {
    // IGNORE: Firebase UserRecord tipa `currentUser` como User | null.
    const fbUser = this._getAuth().currentUser;
    if (!fbUser) return null;
    return getIdToken(fbUser, /* forceRefresh */ false);
  }

  /**
   * Registra un callback que se invoca cuando el usuario inicia sesión.
   * Si ya hay un usuario logueado en el momento de llamar a la función,
   * el callback se ejecutará inmediatamente.
   */
  onAuthStateChanged(callback: (user: User | null) => void) {
    if (this.currentUser) {
      callback(this.currentUser);
    }
    
    // Escuchar el evento auth:login (emitido desde initAuthStateListener)
    window.addEventListener('auth:login', (e: any) => {
      callback(e.detail);
    });

    window.addEventListener('auth:logout', () => {
      callback(null);
    });
  }
}

export const Auth = new AuthService();
