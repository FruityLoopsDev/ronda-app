# RONDA System — Dossier Legal Consolidado para NotebookLM (Fuente Única)

> **Uso:** Sube este archivo como fuente principal del proyecto RONDA en NotebookLM junto con las leyes colombianas oficiales (Ley 1581/2012, Decreto 1377/2013 o Decreto 1074/2015, Guía Biométrica SIC, Ley 1480/2011, Decreto 587/2016 y Ley 2300/2023).
> **Versión:** 2026-12-v2.4 · **Generado:** 2026-12-06
> **Estado de biometría en producción:** `kycEnabledForRealUsers: false` (bloqueado para usuarios reales hasta concepto de abogado colombiano colegiado).

---

## PARTE 1 — PAQUETE DE PRE-REVISIÓN LEGAL PARA ABOGADO
(Origen: `docs/PAQUETE_PRE_REVISION_LEGAL_ABOGADO.md`)
# Paquete de Pre-Revisión Legal para Abogado Colombiano — RONDA System

> **Propósito:** Documento de trabajo preparado para revisión jurídica puntual (1–2 horas) bajo **Ley 1581 de 2012**, **Decreto 1377 de 2013** (Decreto 1074 de 2015), **Ley 2300 de 2023**, **Ley 1480 de 2011** y doctrina de la **SIC**.  
> **Estado Técnico Actual:** `kycEnabledForRealUsers: false` en [`src/firebase-config.ts`](../src/firebase-config.ts). La captura biométrica en producción permanece bloqueada para usuarios reales hasta contar con visto bueno jurídico firmado.  
> **Versión de Documentos y Consentimientos:** `2026-12-v2.4` (vigencia propuesta: `02/12/2026`).

---

## 1. Resumen Ejecutivo (1 Página)

- **Qué hace RONDA:** Plataforma web (SPA) y eventos presenciales curados de conversación rotativa (*speed dating*) en gastrobares aliados de Bogotá D.C. para mayores de 18 años.
- **Infraestructura y Costo Cero Storage:** Opera sobre Firebase Spark (Authentication, Cloud Firestore y Firebase Hosting) + funciones *serverless* en Vercel + pasarela Wompi S.A.S. / Nequi. **No utiliza Cloud Storage**.
- **Cómo funciona la verificación biométrica (cuando sea habilitada):**
  1. **Facultativa y separada:** El registro de cuenta usa una casilla independiente (`#reg-terms-consent`). La verificación facial usa otra casilla desmarcada por defecto (`#kyc-biometric-consent`) que explica el carácter facultativo (Art. 6 Ley 1581) y la alternativa presencial en puerta. El código bloquea la cámara si no está marcada.
  2. **Procesamiento local en RAM:** La comparación entre selfie (con prueba de vida por parpadeo) y foto frontal del documento de identidad se ejecuta en el navegador del dispositivo del titular. **No se guardan vectores/descriptores biométricos en servidores.** Si la validación local aprueba, no se sube ninguna fotografía ni dato OCR a Firestore.
  3. **Escalación excepcional y purga:** Solo tras 2 intentos locales fallidos se remite a `kycReviews` en Firestore un paquete JPEG acotado (≤ 350 KB por imagen, ≤ 700 KB total) y OCR ≤ 500 caracteres. Únicamente el rol `superadmin` puede leer y resolver el caso (`sales`, `admin` de bares y `network` están bloqueados por reglas y en `verify-kyc.js`). Al aprobar o rechazar, una transacción atómica ejecuta `deleteField()` sobre imágenes, OCR, métricas faciales y PII del caso, conservando solo auditoría mínima sin biometría (`status`, `reviewedBy`, `reviewedAt`, `consentAcceptedAt`, `consentVersion`). Casos pendientes > 30 días se purgan en barrido automático al cargar la consola SuperAdmin.
- **Autoservicio de Supresión:** En Perfil → «Darse de baja y suprimir mis datos», se eliminan `users/{uid}`, sus subcolecciones (`encounters`, `notifications`, `pushTokens`), cachés locales del navegador y la credencial en Firebase Auth (`deleteUser`), permitiendo además purgar eventuales `kycReviews` huérfanos.

---

## 2. Mapa Real de Datos, Consentimientos y Documentos Auditados

| Elemento | Ubicación en Repositorio | Qué Quedó Verificado |
|---|---|---|
| **Política de Tratamiento de Datos (Texto Íntegro)** | [`docs/POLITICA_TRATAMIENTO_DATOS_LEY_1581.md`](./POLITICA_TRATAMIENTO_DATOS_LEY_1581.md) | Principios Art. 4, datos generales y sensibles, alternativa presencial, prueba de autorización Art. 8, encargados/transmisión internacional Art. 26, área PQRS, Consultas (10+5d, Art. 14), Reclamos/Supresión (5d subsanación, 2d leyenda, 2d traslado, 15+8d, Art. 15), vigencia `02/12/2026`. |
| **Términos y Condiciones** | [`docs/TERMINOS_Y_CONDICIONES.md`](./TERMINOS_Y_CONDICIONES.md) | Mayoría de edad, carácter facultativo de biometría, alternativa en puerta, no-show vs Ley 1480/reversión de pago Art. 51, baja de cuenta y PQRS. |
| **Textos in-app y Casillas Opt-In** | [`index.html`](../index.html), [`landing.html`](../landing.html), [`partners.html`](../partners.html), [`invest.html`](../invest.html), [`src/footer.ts`](../src/footer.ts) | Casillas desmarcadas por defecto en registro, lista de espera (app y landing), leads B2B (`partners.html` y `landing.html`), biometría (`#kyc-biometric-consent`) y switches de privacidad/WhatsApp en Ajustes (`index.html`, `src/profile.ts`). Enlaces legales apuntan a `/app#legal-terminos` y `/app#legal-privacidad`. |
| **Registro de Prueba de Autorización** | [`src/db.ts`](../src/db.ts), [`src/app.ts`](../src/app.ts), [`src/views/auth-view.ts`](../src/views/auth-view.ts), [`src/verification.ts`](../src/verification.ts), [`src/views/profile-modal.ts`](../src/views/profile-modal.ts) | Persiste `legalConsents` (`termsAcceptedAt`, `termsVersion`, `biometricAcceptedAt`, `biometricVersion`) en `users/{uid}` y `consentAcceptedAt`/`consentVersion` en `waitlist`, `leads` y `kycReviews` (`2026-12-v2.4`). |
| **Reglas de Seguridad y Purga** | [`firestore.rules`](../firestore.rules), [`src/kyc-review-decision.js`](../src/kyc-review-decision.js), [`src/panels/kyc-panel.ts`](../src/panels/kyc-panel.ts), [`functions-vercel/api/verify-kyc.js`](../functions-vercel/api/verify-kyc.js) | `kycReviews` legible/editable solo por `superadmin`; purga transaccional de fotos/PII al decidir (incluyendo huérfanos tras baja de cuenta) + barrido > 30 días en consola SuperAdmin. |
| **Exclusión de Herramienta de Prueba** | [`vite.config.ts`](../vite.config.ts) | `test/face-verify.html` queda excluido del build de producción (`dist/`). |

---

## 3. Preguntas Puntuales para Decisión y Firma del Abogado (Checklist de Sesión)

1. **Identificación del Responsable (Art. 13 num. 1 Decreto 1377):** Completar en Política y Términos la razón social (o persona natural comerciante), NIT/C.C. y dirección física de notificación judicial en Bogotá D.C.
2. **RNBD ante la SIC (Decreto 090 de 2018):** Confirmar si por umbral de activos (< 100.000 UVT) el Responsable está exento de inscripción en el Registro Nacional de Bases de Datos y documentar esa constancia.
3. **Proporcionalidad Biométrica y Alternativa Presencial (Art. 6 Ley 1581 / Art. 6 Decreto 1377):** Validar que la exhibición visual del documento en puerta del bar aliado constituye una alternativa real, equivalente y no discriminatoria para quien decline la biometría digital, antes de cambiar `kycEnabledForRealUsers` a `true`.
4. **Transmisión Internacional de Datos (Art. 26 Ley 1581 / Art. 25 Decreto 1377):** Validar suficiencia de los DPAs estándar de **Google LLC** (Firebase), **Vercel Inc.** y **Meta Platforms, Inc.** (WhatsApp Cloud API), o si conviene reforzar cláusulas de transmisión.
5. **Política Anti No-Show, Retracto y Reversión de Pago (Ley 1480 de 2011):** Revisar la redacción de la Sección 4 de Términos (pérdida de cupo con < 24h vs reprogramación ≥ 24h, excepción al derecho de retracto para eventos con fecha determinada y procedimiento de reversión de pago Art. 51 / Decreto 587 de 2016).
6. **Retención Tributaria / Contable vs Supresión (Art. 11 Decreto 1377):** Definir el plazo exacto de retención bloqueada para registros transaccionales (`transactions`, `night_closings`, soportes DIAN/comerciales) cuando un cliente solicite supresión de su cuenta.
7. **Manual Interno de Seguridad y Oficial de Protección de Datos (Art. 17 lit. k Ley 1581):** Emitir o aprobar el Manual Interno de Políticas de Seguridad (incluyendo protocolo de reporte de incidentes ante la SIC dentro de los 15 días hábiles) y formalizar la designación del responsable interno antes de emitir el concepto de habilitación.

---

## 4. Registro de Hallazgos Corregidos en el Loop de Pre-Auditoría

Durante las iteraciones previas con auditor independiente se detectaron y corrigieron **11 brechas técnicas y documentales**:
1. Flujo real activo de `src/app.ts` ahora valida `#reg-terms-consent` y persiste `legalConsents` (habilitado en `CLIENT_ALLOWED_USER_FIELDS`).
2. `DB.deleteUserAccount` ahora llama realmente a `deleteUser(RondaServices.auth.currentUser)`, limpia subcolecciones (`encounters`, `notifications`, `pushTokens`) y cachés locales/IndexedDB, manejando explícitamente `auth/requires-recent-login`.
3. `applyKycDecision` permite rechazar y purgar casos `kycReviews` huérfanos cuando `users/{uid}` ya fue eliminado.
4. Eliminado el intento de escritura cliente de `isVerified: true` / `kycStatus: 'approved'` al guardar perfil (que chocaba con `firestore.rules`).
5. Eliminada la asignación sintética de cargos falsos y de `this.isVerified = true` al validar URL de LinkedIn.
6. Agregado barrido de expiración > 30 días en `KycPanel`, restringido `functions-vercel/api/verify-kyc.js` exclusivamente a `superadmin` con purga de campos sin borrar traza de consentimiento, y eliminado el archivo huérfano `src/kyc-review.ts`.
7. Añadidas casillas opt-in Ley 1581 en formularios de waitlist y leads B2B (`index.html`, `landing.html`, `partners.html`, `firestore.rules`), corregido teléfono placeholder `573000000000`, hecho LinkedIn opcional en `landing.html`, y desmarcados por defecto los switches de estadísticas y avisos WhatsApp en Ajustes (`index.html`, `src/profile.ts`).
8. `#btn-save-profile` ya no inicia bloqueado si el usuario declina biometría, y `test/face-verify.html` quedó excluido del build de producción (`vite.config.ts`).
9. Enlaces legales corregidos de `/#legal-...` a `/app#legal-...` en landings/footer, retiradas llamadas innecesarias a `api.github.com` y `flagcdn.com`, y alineada la descripción del chat temporal (48h en UI / máx. 72h en reglas).
10. Completados requisitos formales del Art. 13 Decreto 1377 y Arts. 14–15 Ley 1581 en Política, Términos y modales (área responsable, fecha exacta de vigencia, traslado en 2 días hábiles, subsanación en 5 días, leyenda en 2 días).
11. Documentada tabla completa de encargados, terceros tecnológicos y transmisiones internacionales en Política §5.

---

## PARTE 2 — POLÍTICA DE TRATAMIENTO DE DATOS PERSONALES (LEY 1581 DE 2012)
(Origen: `docs/POLITICA_TRATAMIENTO_DATOS_LEY_1581.md`)
# Política de Tratamiento de Datos Personales (Habeas Data — Ley 1581 de 2012)

> **Versión:** `2026-12-v2.4` · **Fecha de entrada en vigencia:** `02 de diciembre de 2026`  
> **Responsable del Tratamiento:** RONDA System — `[COMPLETAR POR ABOGADO: Razón Social o Nombre Completo de Persona Natural Comerciante / NIT o C.C.]`  
> **Domicilio:** Bogotá D.C., República de Colombia · `[COMPLETAR POR ABOGADO: Dirección física de notificación judicial]`  
> **Área Responsable de Peticiones, Consultas y Reclamos (Art. 13 num. 4 Decreto 1377 de 2013):** Área / Oficial de Protección de Datos Personales de RONDA System  
> **Canales Oficiales de Atención Habeas Data:** `legal@ronda.uno` / `soporte@ronda.uno` · Línea WhatsApp Oficial: `+57 302 654 3854`  
> **Marco Normativo:** Constitución Política de Colombia (Art. 15), Ley Estatutaria 1581 de 2012, Decreto Reglamentario 1377 de 2013 (compilado en el Decreto Único 1074 de 2015, Cap. 25 y 26), Ley 2300 de 2023 y Título V de la Circular Única de la Superintendencia de Industria y Comercio (SIC).

---

## 1. Principios Rectores del Tratamiento
En RONDA aplicamos los principios del Artículo 4 de la Ley 1581 de 2012:
- **Legalidad y Finalidad:** Todo tratamiento obedece a finalidades legítimas, explícitas e informadas previamente al Titular.
- **Libertad:** El tratamiento solo se ejerce con el consentimiento previo, expreso e informado del Titular mediante casillas desmarcadas por defecto (*opt-in* activo), registrando prueba electrónica verificable (Art. 8 Ley 1581 y Art. 7 Decreto 1377).
- **Minimización y Temporalidad:** Solo recolectamos los datos estrictamente necesarios para cada finalidad y los suprimimos cuando la finalidad concluye.
- **Veracidad, Calidad y Transparencia:** La plataforma registra únicamente información suministrada por el Titular o derivada de su interacción real (sin inventar atributos profesionales ni perfiles sintéticos) y garantiza acceso permanente y gratuito a información sobre su uso.
- **Acceso y Circulación Restringida:** Los datos personales no se publican abiertamente en internet ni se comercializan. El acceso interno está segmentado por roles técnicos con privilegios mínimos.
- **Seguridad y Confidencialidad:** Aplicamos cifrado en tránsito (TLS), reglas declarativas en Cloud Firestore y purga transaccional inmediata al resolver revisiones manuales de identidad.

---

## 2. Categorías de Datos Recolectados y Tratamiento de Datos Sensibles

### 2.1 Datos Personales Generales, de Interacción y Operativos
1. **Identificación y contacto:** Nombre o alias de presentación, correo electrónico, número de teléfono móvil (WhatsApp) y fecha de nacimiento (para validar mayoría de edad, ≥ 18 años).
2. **Perfil social, seguridad en sala y preferencias (opcionales/contextuales):** Fotografía de perfil (`photoURL`), enlace público de LinkedIn (`linkedinUrl` / `linkedinSlug`), profesión declarada, zonas preferidas en Bogotá, cóctel favorito, género y preferencia de emparejamiento para el balance matemático de mesas, palabra clave de seguridad (*safeword*) y contacto telefónico de emergencia opcional (`emergencyContact`, respecto del cual el usuario declara haber informado a su contacto para uso exclusivo ante emergencias médicas o de seguridad en el evento).
3. **Pre-registros y postulaciones comerciales:** Datos ingresados voluntariamente en la lista de espera (`waitlist`: nombre, WhatsApp, correo, LinkedIn opcional y atribución de campaña UTM/referido) y en formularios de alianza comercial para establecimientos (`leads`: nombre del local, zona, nombre/teléfono de contacto comercial y notas de proyección).
4. **Operación de eventos, votos y mensajería efímera:** Estado e historial de reservas y canjes en barra, encuentros en rondas (`encounters`), votos privados de afinidad (`likes`, legibles únicamente por el emisor y el motor de cierre), mensajes en **chats temporales post-evento (`chats`) con ventana operativa de cuarenta y ocho (48) horas en interfaz y expiración lógica máxima de setenta y dos (72) horas en reglas de base de datos** protegidos con filtro automático contra filtración prematura de teléfonos/correos, tokens de notificaciones (`pushTokens` / `notifications`), mensajes entrantes de soporte o confirmación por WhatsApp (`whatsapp_inbound`) y lectura puntual de geolocalización en navegador únicamente cuando el usuario la autoriza en su dispositivo durante un check-in presencial (sin rastreo continuo ni en segundo plano).
5. **Datos transaccionales:** Confirmación, estado y referencia de pago de entradas (Wompi / Nequi), sin almacenar jamás números completos de tarjetas débito/crédito ni códigos CVV.

### 2.2 Datos Sensibles (Biometría Facial e Imagen de Documento — Arts. 5 y 6 Ley 1581; Art. 6 Decreto 1377)
> **Estado operativo actual:** La captura biométrica para usuarios reales se mantiene técnicamente bloqueada (`kycEnabledForRealUsers: false`) hasta contar con el concepto jurídico firmado por abogado colombiano colegiado. Una vez habilitada, se rige estrictamente por las siguientes reglas:

1. **Carácter Facultativo y No Condicionamiento:** Ningún Titular está obligado a autorizar el tratamiento de sus datos sensibles biométricos. La creación de cuenta, el guardado de datos básicos de perfil y la navegación general utilizan autorizaciones independientes y no bloquean al usuario que decline la biometría.
2. **Alternativa sin Tratamiento Biométrico Digital:** Quien decida no otorgar autorización para la verificación biométrica en la aplicación podrá solicitar validación presencial de identidad y mayoría de edad directamente en la recepción del establecimiento aliado ante el anfitrión autorizado de RONDA (exhibición visual de documento oficial original sin captura fotográfica ni escaneo biométrico), coordinándola previamente por `legal@ronda.uno` o WhatsApp oficial `+57 302 654 3854` antes del cierre de aforo del evento.
3. **Procesamiento Primario Local en el Dispositivo (Cero Vectores Persistidos en Servidor):**
   - Solo tras marcar de forma libre y expresa la casilla independiente `#kyc-biometric-consent`, la aplicación solicita acceso a la cámara para capturar un encuadre facial con prueba de vida (parpadeo) y una imagen del frente del documento de identidad.
   - La comparación matemática entre el rostro y el documento (vectores faciales efímeros en memoria RAM y lectura óptica auxiliar OCR) se ejecuta **localmente en el navegador del propio dispositivo del usuario**.
   - **RONDA NO almacena plantillas ni vectores biométricos (descriptores faciales) en sus servidores ni bases de datos.** Cuando la verificación local en el dispositivo resulta exitosa, las imágenes y vectores en memoria se descartan al instante sin subir fotografías del documento ni del selfie a Firestore.
4. **Escalación Excepcional a Revisión Humana Confidencial (`kycReviews`):**
   - Únicamente cuando la validación local falla tras dos (2) intentos consecutivos, la aplicación registra un caso pendiente en la colección restringida `kycReviews` con fotografía JPEG comprimida del selfie y del frente del documento (límite técnico en cliente y reglas de servidor ≤ 350 KB por imagen, ≤ 700 KB combinados), extracto OCR acotado (≤ 500 caracteres) e indicadores técnicos del fallo.
   - **Acceso Ultrarrestringido:** Tanto las reglas de Cloud Firestore como el endpoint de servidor restringen la lectura y resolución de `kycReviews` **exclusivamente al rol `superadmin` (Oficial de Verificación)**. Los roles comerciales, anfitriones de bares aliados, red y demás usuarios tienen acceso denegado.
5. **Purga Transaccional Post-Decisión y Barrido de Expiración a 30 Días:**
   - En la misma transacción atómica en que el `superadmin` aprueba o rechaza un caso (incluso si el usuario ya hubiese suprimido su perfil), el sistema ejecuta `deleteField()` eliminando fotografías Base64, texto OCR, motivos detallados, métricas faciales y datos personales identificadores del caso, conservando solo una traza mínima de auditoría sin biometría (`status`, `reviewedBy`, `reviewedAt`, `consentAcceptedAt`, `consentVersion`).
   - Adicionalmente, al abrir la cola de revisión en la consola `SuperAdmin`, el sistema ejecuta un barrido automático que rechaza y purga de inmediato cualquier caso pendiente cuya antigüedad supere **treinta (30) días calendario** desde su captura, respaldado por revisión periódica del Oficial de Protección de Datos para asegurar que ningún caso pendiente supere dicho tope.
6. **Prohibición Absoluta de Comercialización o Entrenamiento:** Las imágenes y datos derivados jamás se venden, ceden, alquilan ni utilizan para entrenar modelos de inteligencia artificial propios o de terceros, vigilancia masiva ni perfilamiento publicitario.

---

## 3. Finalidades Específicas del Tratamiento
1. **Cuenta, Lista de Espera y Reservas:** Gestionar el pre-registro en lista de espera, la creación de cuenta de mayores de 18 años y la reserva de cupos en experiencias presenciales.
2. **Alianzas Comerciales B2B:** Atender solicitudes de gastrobares y establecimientos interesados en operar noches RONDA.
3. **Seguridad y Prevención de Suplantación (Datos Sensibles — Facultativo):** Prevenir suplantación de identidad y cuentas apócrifas en eventos presenciales nocturnos.
4. **Operación del Evento y Rotación Matemática:** Asignar mesas equilibradas sin repetir parejas previas (`mem-rr-v2`) y habilitar dinámicas en sala y protocolo *safeword*.
5. **Coincidencias Mutuas (*Double Opt-In*) y Chat Temporal:** Revelar coincidencias al día siguiente exclusivamente cuando ambas partes votaron afirmativamente y habilitar un chat temporal interno (ventana operativa de 48h en sala, con expiración lógica máxima de 72h en reglas de base de datos) sin exponer teléfono ni correo personal.
6. **Pagos, Comunicaciones Operativas y Preferencias Opt-In:** Confirmar pagos de entradas, enviar códigos de check-in y atender soporte por correo y WhatsApp. Las opciones de compartir estadísticas agregadas de consumo (*RONDA Signals*) o recibir avisos opcionales de equilibrio de mesas por WhatsApp vienen **desactivadas por defecto** y solo operan si el usuario las activa expresamente en sus ajustes (cumpliendo la Ley 2300 de 2023).
7. **Mejora del Servicio Anonimizada:** Recibir calificaciones de experiencia y encuestas opcionales de baja en `churn_surveys` desprovistas de identificador de usuario y correo electrónico.

---

## 4. Prueba de la Autorización (Arts. 8 y 12 Ley 1581; Art. 7 Decreto 1377)
RONDA registra prueba electrónica verificable de las autorizaciones otorgadas mediante casillas independientes desmarcadas por defecto, almacenando marca temporal exacta (`ISO-8601`) e identificador de versión (`2026-12-v2.4`):
- En registro de cuenta (`users/{uid}.legalConsents.termsAcceptedAt` y `termsVersion`).
- En lista de espera (`waitlist/{id}.consentAcceptedAt` y `consentVersion`) y postulaciones B2B (`leads/{id}.consentAcceptedAt` y `consentVersion`).
- En verificación biométrica facultativa (`users/{uid}.legalConsents.biometricAcceptedAt` / `biometricVersion` y `kycReviews/{id}.consentAcceptedAt` / `consentVersion`).

---

## 5. Encargados del Tratamiento, Terceros Tecnológicos y Transmisión Internacional (Art. 26 Ley 1581; Art. 25 Decreto 1377)
Para operar la plataforma, RONDA se apoya en encargados y proveedores de infraestructura tecnológica sujetos a estándares de seguridad y confidencialidad:

| Proveedor / Servicio | Rol Técnico | Jurisdicción | Alcance de Datos / Metadatos |
|---|---|---|---|
| **Google LLC (Firebase Auth, Cloud Firestore, Firebase Hosting, Google Fonts)** | Autenticación, base de datos cifrada, alojamiento web y tipografías web | Estados Unidos | Credenciales cifradas, documentos de aplicación (`users`, `waitlist`, `leads`, `chats`, `kycReviews`) y solicitudes HTTP de fuentes |
| **Vercel Inc.** | Funciones *serverless* de backend (webhooks de pago, WhatsApp y cierre de matches) | Estados Unidos | Tokens de sesión verificados y eventos transaccionales |
| **Meta Platforms, Inc. (WhatsApp Cloud API / enlaces `wa.me`)** | Canal de mensajería operativa, soporte y confirmaciones cuando el usuario interactúa vía WhatsApp | Estados Unidos | Número telefónico, metadatos de mensajería y contenido del mensaje enviado/recibido por WhatsApp |
| **Wompi S.A.S. y Nequi (Grupo Bancolombia)** | Pasarela de pagos electrónicos y recaudo de entradas | República de Colombia | Datos transaccionales de pago procesados directamente en el entorno regulado de la entidad |
| **jsDelivr CDN y Unsplash CDN** | Distribución estática de modelos matemáticos en navegador e imágenes ilustrativas de sedes | Global / EE. UU. | Únicamente solicitud HTTP estándar de descarga de recursos públicos (jamás recibe fotos ni biometría del usuario) |
| **Polygon RPC / Pinata IPFS (Opcional Web3)** | Emisión opcional de coleccionables digitales de asistencia únicamente si el usuario vincula voluntariamente una billetera pública | Descentralizado / EE. UU. | Dirección pública `wallet_address` y metadatos públicos del certificado (se advierte que las transacciones en redes blockchain públicas son técnicamente inmutables) |

Al otorgar su autorización bajo esta Política, el Titular conoce y autoriza expresamente la **transmisión internacional** de sus datos personales hacia los encargados tecnológicos ubicados en Estados Unidos (Google LLC, Vercel Inc. y Meta Platforms, Inc. cuando utilice canales de WhatsApp), exclusivamente para ejecutar las finalidades descritas en la Sección 3, conforme al Artículo 26 de la Ley 1581 de 2012 y al Artículo 25 del Decreto 1377 de 2013.

---

## 6. Derechos de los Titulares (Art. 8 Ley 1581 de 2012)
El Titular de los datos personales tiene derecho gratuito a:
1. **Conocer, actualizar y rectificar** sus datos personales frente a RONDA respecto de datos parciales, inexactos, incompletos, fraccionados, que induzcan a error o cuyo tratamiento esté prohibido o no haya sido autorizado.
2. **Solicitar prueba de la autorización** otorgada a RONDA, salvo las excepciones del Art. 10 de la Ley 1581.
3. **Ser informado**, previa solicitud, respecto del uso que se le ha dado a sus datos personales.
4. **Presentar ante la Superintendencia de Industria y Comercio (SIC)** quejas por infracciones a la Ley 1581 de 2012 y sus decretos reglamentarios, una vez agotado el trámite de consulta o reclamo ante RONDA (Art. 16 Ley 1581).
5. **Revocar la autorización y/o solicitar la supresión del dato** cuando en el tratamiento no se respeten los principios, derechos y garantías constitucionales y legales, o en cualquier momento siempre que no exista un deber legal o contractual de permanecer en la base de datos (Art. 9 Decreto 1377).
6. **Acceder en forma gratuita** a sus datos personales que hayan sido objeto de tratamiento (Art. 21 Decreto 1377 de 2013).

---

## 7. Área Responsable, Procedimientos y Plazos Legales (Arts. 14 y 15 Ley 1581; Art. 13 Decreto 1377)

**Área Responsable:** El **Área / Oficial de Protección de Datos Personales de RONDA System** es la dependencia encargada de recibir, tramitar y responder todas las peticiones, consultas, quejas, reclamos, rectificaciones, revocatorias y solicitudes de supresión de los Titulares a través del correo **`legal@ronda.uno`** (con respaldo en `soporte@ronda.uno` y WhatsApp `+57 302 654 3854`).

### 7.1 Autoservicio Inmediato en la Aplicación («Darse de baja y suprimir mis datos»)
Desde **Perfil → Configuración → «Darse de baja y suprimir mis datos»**, el Titular puede ejecutar la baja inmediata:
1. El sistema elimina en el acto las subcolecciones propias del usuario (`users/{uid}/encounters`, `notifications`, `pushTokens`) y el documento raíz `users/{uid}` en Cloud Firestore.
2. Elimina la cuenta de acceso en Firebase Authentication (`deleteUser`). Si por política de seguridad de Firebase la sesión lleva abierta largo tiempo y exige autenticación reciente (`auth/requires-recent-login`), la aplicación elimina igualmente de inmediato todos los datos en Firestore y cachés locales, cierra la sesión e informa al usuario que puede reingresar una vez o escribir a `legal@ronda.uno` para purgar la credencial de correo remanente.
3. Purga las cachés locales del navegador (`localStorage`, `sessionStorage`, `localforage` y bases locales IndexedDB de la app).
4. Si existiera una solicitud `kycReviews` pendiente previa a la baja, el sistema transaccional permite al `superadmin` / Oficial de Protección de Datos rechazarla y purgar sus imágenes sin bloqueo aunque `users/{uid}` ya no exista. *(Nota legal: los soportes contables o transaccionales sujetos a deber legal de conservación tributaria/comercial se mantienen bloqueados únicamente para dicho fin legal conforme al Art. 11 del Decreto 1377 de 2013).*

### 7.2 Procedimiento de Consultas (Artículo 14 de la Ley 1581 de 2012)
Los Titulares o sus causahabientes podrán consultar la información personal del Titular que repose en RONDA escribiendo a **`legal@ronda.uno`**:
- **Término de respuesta:** Máximo **diez (10) días hábiles** contados a partir de la fecha de recibo de la consulta.
- **Prórroga:** Cuando no fuere posible atender la consulta dentro de dicho término, se informará al interesado antes del vencimiento expresando los motivos de la demora y señalando la fecha en que se atenderá, la cual en ningún caso podrá superar los **cinco (5) días hábiles** siguientes al vencimiento del primer término.

### 7.3 Procedimiento de Reclamos: Corrección, Actualización, Supresión o Revocatoria (Artículo 15 de la Ley 1581 de 2012)
El Titular o sus causahabientes podrán formular reclamo ante **`legal@ronda.uno`** con la identificación del Titular, la descripción de los hechos que dan lugar al reclamo, la dirección de notificación y los documentos que se quieran hacer valer:
1. **Reclamo incompleto:** Si el reclamo resulta incompleto, se requerirá al interesado dentro de los **cinco (5) días hábiles** siguientes a su recepción para que subsane las fallas. Transcurridos **dos (2) meses** desde la fecha del requerimiento sin que el solicitante presente la información requerida, se entenderá que ha desistido del reclamo.
2. **Falta de competencia interna/traslado:** En caso de que quien reciba el reclamo no sea competente para resolverlo, dará traslado al Área / Oficial de Protección de Datos en un término máximo de **dos (2) días hábiles** e informará de la situación al interesado.
3. **Leyenda en base de datos:** Una vez recibido el reclamo completo, se incluirá en la base de datos en un término no mayor a **dos (2) días hábiles** una leyenda que diga *"reclamo en trámite"* y el motivo del mismo, manteniéndola hasta que el reclamo sea decidido.
4. **Término máximo de decisión:** El término máximo para atender el reclamo será de **quince (15) días hábiles** contados a partir del día siguiente a la fecha de su recibo. Cuando no fuere posible atenderlo dentro de dicho término, se informará al interesado los motivos de la demora y la fecha en que se atenderá su reclamo, la cual en ningún caso podrá superar los **ocho (8) días hábiles** siguientes al vencimiento del primer término.

---

## 8. Seguridad de la Información y Gestión de Incidentes
RONDA aplica controles de autenticación, reglas declarativas en Cloud Firestore auditadas en emulador automatizado que impiden lecturas cruzadas entre clientes o escalamiento de privilegios, y aislamiento estricto de `kycReviews`. Ante cualquier incidente de seguridad que comprometa la confidencialidad, integridad o disponibilidad de datos personales, el Oficial de Protección de Datos activará el protocolo de contención y realizará el reporte a la Superintendencia de Industria y Comercio dentro de los términos regulatorios vigentes (quince [15] días hábiles desde su detección según directrices de la SIC) y la notificación a los Titulares afectados cuando corresponda.

---

## 9. Fecha de Entrada en Vigencia y Vigencia de las Bases de Datos (Art. 13 num. 6 Decreto 1377)
- **Fecha de entrada en vigencia de esta Política:** **02 de diciembre de 2026** (`Versión 2026-12-v2.4`).
- **Vigencia de las bases de datos:** Los datos generales de cuenta y de pre-registro se conservarán durante el tiempo razonable y necesario para cumplir las finalidades del servicio mientras el Titular mantenga su vínculo activo y no solicite su supresión, sin perjuicio de los deberes legales o contables de conservación documental. Los mensajes en chats temporales post-evento tienen ventana operativa de **48 horas** en sala y expiración lógica máxima de **72 horas** en reglas de base de datos. Las evidencias fotográficas de revisión manual de identidad (`kycReviews`) se purgan de forma inmediata al decidirse el caso y nunca permanecen pendientes por más de **30 días calendario**. Todo cambio sustancial en la identidad del Responsable o en las finalidades del tratamiento será comunicado a los Titulares antes o a más tardar al momento de implementarlo, recabando nueva autorización cuando la ley lo exija (Arts. 5 y 13 Decreto 1377 de 2013).

---

## PARTE 3 — TÉRMINOS Y CONDICIONES DE USO DEL SERVICIO
(Origen: `docs/TERMINOS_Y_CONDICIONES.md`)
# Términos y Condiciones de Uso del Servicio (RONDA)

> **Versión:** `2026-12-v2.4` · **Fecha de entrada en vigencia:** `02 de diciembre de 2026`  
> **Jurisdicción:** República de Colombia (Código de Comercio, Estatuto del Consumidor Ley 1480 de 2011, Ley Estatutaria 1581 de 2012, Decreto 1377 de 2013 y Ley 2300 de 2023).  
> **Operador:** RONDA System — `[COMPLETAR POR ABOGADO: Razón Social o Persona Natural Comerciante / NIT o C.C.]` (en adelante "RONDA" o "La Plataforma").  
> **Domicilio:** Bogotá D.C., República de Colombia · `[COMPLETAR POR ABOGADO: Dirección física de notificación judicial]`

---

## 1. Aceptación de los Términos y Elegibilidad
Al registrarse, acceder o utilizar la plataforma web, inscribirse en listas de espera, adquirir cupos o asistir a las experiencias presenciales de RONDA, el usuario declara ser **mayor de dieciocho (18) años**, contar con plena capacidad civil y aceptar de manera libre e informada los presentes Términos y Condiciones de Uso. El tratamiento de datos personales generales y, en su caso, la autorización separada y facultativa sobre datos sensibles biométricos se rigen por la **Política de Tratamiento de Datos Personales (`Versión 2026-12-v2.4`, vigente desde el 02 de diciembre de 2026)**, disponible en `/app#legal-privacidad`.

---

## 2. Naturaleza del Servicio
RONDA es una plataforma tecnológica que organiza experiencias presenciales curadas de conversación rotativa (*speed dating* contemporáneo) y dinamización social en gastrobares aliados en Bogotá D.C.
- La plataforma facilita la reserva de cupos, la verificación de elegibilidad y seguridad de asistentes, la asignación matemática de mesas sin repetición de parejas (`mem-rr-v2`), dinámicas de conversación y la revelación diferida de coincidencias mutuas (*Double Opt-In*) con chat temporal post-evento (ventana operativa de 48h en sala y expiración lógica máxima de 72h en reglas de base de datos).
- RONDA **no es una agencia matrimonial ni de corretaje sentimental**, y no garantiza compatibilidad, afinidad ni resultados personales posteriores al evento.

---

## 3. Verificación de Identidad Facultativa, Alternativa Presencial y Código de Conducta

### 3.1 Verificación de Identidad y Carácter Facultativo de la Biometría (Art. 6 Ley 1581 de 2012)
1. **Seguridad de la Comunidad:** Para proteger la confianza e integridad de los asistentes a experiencias nocturnas presenciales, el acceso a determinadas funciones operativas (como el catálogo privado de sedes confirmadas y el ingreso a rondas verificadas) requiere validación de identidad y mayoría de edad.
2. **Carácter Facultativo de la Biometría Digital:** Conforme al Artículo 6 de la Ley 1581 de 2012 y al Artículo 6 del Decreto 1377 de 2013, ningún usuario está obligado a autorizar el tratamiento digital de datos sensibles biométricos (el cual además permanece desactivado en la aplicación hasta contar con visto bueno jurídico colegiado). Cuando se encuentre habilitado y el usuario otorgue autorización previa y separada, la comparación entre rostro y documento se ejecuta localmente en la memoria RAM del navegador sin almacenar vectores biométricos en servidores; solo tras dos (2) intentos fallidos se envía evidencia JPEG acotada a revisión humana exclusiva de `superadmin`, purgándose en el acto mismo de la decisión (y mediante barrido de expiración en máximo 30 días calendario si quedara pendiente).
3. **Alternativa No Biométrica en Puerta:** Quien decida no autorizar la verificación biométrica digital podrá coordinar la validación presencial de su documento original de identidad directamente en la recepción del establecimiento aliado ante el anfitrión autorizado de RONDA (exhibición visual de mayoría de edad y titularidad sin captura fotográfica ni escaneo biométrico), solicitándola previamente en `legal@ronda.uno` o WhatsApp oficial `+57 302 654 3854` antes del cierre de aforo del evento.
4. **Veracidad y Prohibición de Suplantación:** El enlace opcional a LinkedIn corresponde a información pública declarada por el usuario. Queda estrictamente prohibida la suplantación de identidad, la creación de cuentas falsas o la presentación de documentos alterados o ajenos.

### 3.2 Código de Conducta en Sala y Política Anti-Acoso
1. Queda terminantemente prohibido cualquier acto de acoso, intimidación, discriminación, contacto físico no consentido, grabación no autorizada o vulneración a la dignidad e intimidad de los asistentes o del personal del establecimiento.
2. Los anfitriones de RONDA y del establecimiento aliado operan bajo protocolo de *safeword* (palabra segura) y se reservan la facultad de retirar de forma inmediata a cualquier participante que infrinja este Código de Conducta, sin derecho a reembolso de la entrada.
3. **Intercambio de Contacto por Doble Consentimiento:** Durante las rondas de conversación está prohibido presionar a otros asistentes para obtener teléfonos, direcciones o redes personales. El canal temporal post-evento (ventana operativa de 48 horas en sala y expiración lógica máxima de 72 horas en reglas de Firestore, con filtro automático contra filtración de números telefónicos y correos) se habilita al día siguiente (10:00 AM) **únicamente cuando ambas personas registraron interés mutuo (*Match*)**.

---

## 4. Ticketing, Reprogramación, Estatuto del Consumidor y Política Anti No-Show
1. **Adquisición de Entradas:** Los cupos se reservan únicamente por canales oficiales habilitados (Wompi S.A.S. / Nequi) e incluyen la participación en las rondas del evento, un (1) cóctel o bebida de bienvenida de autor según la ficha del evento y los beneficios anunciados en el local aliado.
2. **Reprogramación, Retracto y Reversión de Pago (Ley 1480 de 2011):**
   - Avisando con al menos **veinticuatro (24) horas** de antelación al inicio del evento, el usuario podrá reprogramar su cupo sin recargo para una fecha posterior con disponibilidad.
   - Lo anterior se aplica respetando en todo momento las disposiciones imperativas del Estatuto del Consumidor (Ley 1480 de 2011, incluyendo el régimen aplicable del Art. 47 y el procedimiento legal de **reversión del pago** del Art. 51 y Decreto 587 de 2016 cuando se utilicen instrumentos de pago electrónico ante fraude, operación no solicitada o servicio no prestado, presentando la solicitud dentro de los cinco [5] días hábiles siguientes en `legal@ronda.uno`). `[VALIDAR REDACCIÓN FINAL DE RETRACTO/NO-SHOW CON ABOGADO DE CONSUMO]`.
3. **Política Operativa Anti No-Show:** Dado que la experiencia requiere paridad y aforo confirmado por mesa, la inasistencia injustificada sin aviso previo menor a 24 horas ocasiona la pérdida del cupo reservado para esa fecha y registra una marcación operativa (*strike*) en la cuenta.

---

## 5. Propiedad Intelectual
Todos los derechos patrimoniales y morales aplicables sobre el software, algoritmos de rotación de mesas (`mem-rr-v2`), interfaces gráficas, diseños editoriales, marcas, signos distintivos y materiales físicos de mesa son titularidad exclusiva de RONDA o de sus licenciantes. Queda prohibida su reproducción, extracción automatizada (*scraping*), ingeniería inversa o explotación comercial sin autorización escrita.

---

## 6. Baja de Cuenta, Revocatoria y Derechos de Habeas Data
1. El usuario puede **eliminar su cuenta y revocar su autorización en cualquier momento** desde **Perfil → Configuración → «Darse de baja y suprimir mis datos»**, eliminando de inmediato su documento `users/{uid}`, sus subcolecciones propias (`encounters`, `notifications`, `pushTokens`), las cachés locales del navegador y su credencial en Firebase Authentication (o cerrando sesión con aviso inmediato si Firebase exige autenticación reciente para borrar la credencial de correo), sin bloquear la purga de eventuales solicitudes `kycReviews` huérfanas.
2. Asimismo, puede acudir ante el **Área / Oficial de Protección de Datos Personales de RONDA System** en **`legal@ronda.uno`** para formular consultas (atendidas en máximo **10 días hábiles**, prorrogables por 5 días hábiles, Art. 14 Ley 1581) o reclamos de corrección, actualización, revocatoria o supresión (atendidos en máximo **15 días hábiles**, prorrogables por 8 días hábiles, Art. 15 Ley 1581).

---

## 7. Área Responsable y Canales Oficiales PQRS
- **Dependencia Responsable:** Área / Oficial de Protección de Datos Personales y Atención al Usuario — RONDA System
- **Correo Legal y Protección de Datos:** `legal@ronda.uno`
- **Correo de Soporte Operativo:** `soporte@ronda.uno` / `contacto@ronda.uno`
- **Línea Oficial WhatsApp:** `+57 302 654 3854`
- **Ciudad y Jurisdicción:** Bogotá D.C., República de Colombia
