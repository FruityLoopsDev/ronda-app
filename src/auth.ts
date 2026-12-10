import { onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, getIdToken, setPersistence, browserSessionPersistence, sendPasswordResetEmail } from "firebase/auth";
import { RondaServices } from "./firebase-config.js";
import { DB, User } from "./db.js";

export class AuthService {
  currentUser: User | null;

  /** Perfil guardado localmente durante registro para evitar race condition con onAuthStateChanged */
  private _pendingProfile: User | null = null;
  /** Evita que el listener aprovisione un perfil incompleto durante el alta. */
  private _registrationInProgress = false;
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

        // Durante el alta, registerWithEmail se encarga de guardar el perfil completo.
        // No aprovisionar un perfil básico en paralelo mientras se calcula founderNumber.
        if (this._registrationInProgress) {
          console.log("[Auth] Registro en curso; se difiere el procesamiento del listener.");
          return;
        }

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
        
        // Blindaje permanente para cuentas staff maestras (SuperAdmin)
        const isMasterSuperAdmin = firebaseUser.email === 'cesar@ronda.uno' || firebaseUser.uid === 'hVX2RL2xJhRFurJJsAgdyVIaDT53';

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
            name: isMasterSuperAdmin ? 'César Dela Croix' : (firebaseUser.displayName || ''),
            email: firebaseUser.email || '',
            role: isMasterSuperAdmin ? 'superadmin' : 'client',
            trustTier: isMasterSuperAdmin ? 3 : 0,
            // Usar valores por defecto en lugar de cadenas vacías para evitar que el onboarding
            // se muestre indefinidamente para perfiles recién creados sin datos de género/orientación.
            gender: isMasterSuperAdmin ? 'male' : ((firebaseUser as any).customClaims?.gender || 'No especificado'),
            orientation: isMasterSuperAdmin ? 'straight' : ((firebaseUser as any).customClaims?.orientation || 'No especificado')
          } as User;
          
          // Persistir el perfil inicial únicamente si Firestore confirmó que el documento no existe.
          // Timeout/error es estado desconocido: nunca sobrescribir un perfil existente con campos vacíos.
          if (!profileReadFailed) {
            void DB.saveUser(userProfile).catch(e => console.warn('[Auth] Error guardando perfil inicial:', e));
          }
        } else if (isMasterSuperAdmin && userProfile.role !== 'superadmin') {
          // Auto-reparación permanente: elevar cuenta staff maestra si su rol fue degradado
          console.log("[Auth] Restaurando rol superadmin para cuenta maestra...");
          userProfile.role = 'superadmin';
          userProfile.email = 'cesar@ronda.uno';
          if (!userProfile.name) userProfile.name = 'César Dela Croix';
          void DB.saveUser(userProfile).catch(e => console.warn('[Auth] Error elevando superadmin en segundo plano:', e));
        }
        
        this.currentUser = userProfile;
        
        if (profileReadFailed) {
          // Evitar pedir de nuevo los datos durante una indisponibilidad temporal de Firestore.
          window.dispatchEvent(new CustomEvent('auth:login', { detail: userProfile }));
        } else if (userProfile.role === 'client' && (!userProfile.name || !userProfile.gender || !userProfile.orientation || !userProfile.birthDate || !userProfile.age || userProfile.age < 18)) {
          console.log("[Auth] Perfil incompleto para cliente. Mostrando modal...");
          window.dispatchEvent(new CustomEvent('auth:needsProfile', { detail: userProfile }));
        } else {
          window.dispatchEvent(new CustomEvent('auth:login', { detail: userProfile }));
        }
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
      this._registrationInProgress = true;
      if (this._persistencePromise) await this._persistencePromise;
      const userCredential = await createUserWithEmailAndPassword(this._getAuth(), email, password);
      const uid = userCredential.user.uid;

      const newProfile: User = {
        ...profileData,
        uid: uid,
        role: 'client',
        name: profileData.name || 'Anónimo',
        birthDate: profileData.birthDate || '',
        zodiacSign: profileData.zodiacSign || '',
        age: profileData.age || 0,
        gender: profileData.gender || '',
        orientation: profileData.orientation || '',
        email: email,
        isVerified: false,
        stats: {
          roundsPlayed: 0,
          venuesVisited: 0,
          matchesCount: 0
        }
      };

      // ── Club Fundador 100 ──
      // Los primeros 100 usuarios registrados reciben la insignia de fundador.
      try {
        const usersCount = await DB.countUsers();
        if (usersCount < 100) {
          newProfile.isFoundingMember = true;
          newProfile.founderNumber = usersCount + 1;
        }
      } catch (e) {
        console.warn('[Auth] No se pudo evaluar membresía fundadora:', e);
      }

      // Guardar localmente ANTES de Firestore para ganarle a onAuthStateChanged
      this._pendingProfile = newProfile;
      this.currentUser = newProfile;

      await DB.saveUser(newProfile);
      this._registrationInProgress = false;
      console.log("[Auth] Registro y perfil creados exitosamente.");

      // Si onAuthStateChanged ya se disparó y consumió _pendingProfile, bien.
      // Si no, emitimos auth:login explícitamente.
      if (this._pendingProfile) {
        this._pendingProfile = null;
        window.dispatchEvent(new CustomEvent('auth:login', { detail: newProfile }));
      }

      return newProfile;
    } catch (error: any) {
      this._registrationInProgress = false;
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
