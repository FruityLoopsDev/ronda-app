# RONDA — Google Colab & Data Science Lab

Espacio para notebooks de analítica, simulación y prototipado en **Google Colab**.

## Notebooks disponibles
- `ronda_analytics_colab.ipynb`: Analítica de **CRM B2B** (pipeline de bares, zonas y comisiones Scout) y **Embudo B2C** (Waitlist → Pago → Check-in / Club Fundador 100), con exportación de gráficas a 300 DPI.

## Cómo usarlo en Google Colab
1. Abre [Google Colab](https://colab.research.google.com/) → **Archivo → Subir cuaderno** (o ábrelo desde tu repositorio en GitHub si está conectado).
2. Selecciona `notebooks/ronda_analytics_colab.ipynb`.
3. En la sección **1. Carga de Datos**:
   - Deja `USE_DEMO_DATA = True` para probar con datos sintéticos (sin exponer datos reales).
   - Cambia `USE_DEMO_DATA = False` para subir el CSV exportado desde `/crm.html` (botón **Exportar CSV**).

## Reglas obligatorias de seguridad (Ley 1581 de 2012)
- **Prohibido** subir `serviceAccountKey.json`, claves de Firebase/Wompi o tokens de producción a Colab o Google Drive.
- **Prohibido** versionar en Git archivos `.csv`, `.xlsx` o `.png` con datos reales de usuarios o leads (`notebooks/exports_ronda/` no debe subirse con datos reales).
- El sanitizador `sanitize_pii()` del notebook elimina automáticamente columnas sensibles (`Contacto`, `Telefono`, `WhatsApp E164`, `Notas`, `email`, `phone`, `cedula`) y aplica hash SHA-256 corto a los IDs al cargar.
