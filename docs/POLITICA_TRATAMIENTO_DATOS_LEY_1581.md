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
