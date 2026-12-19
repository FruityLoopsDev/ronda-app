export const DEFAULT_TEMPLATES = [
  {
    id: 'tpl-confirmacion-cupo',
    name: 'Confirmación de Cupo',
    category: 'Operación',
    description: 'Confirma el cupo oficial en la experiencia RONDA con ubicación, fecha y dress code.',
    subject: 'Tu cupo en RONDA está confirmado · {{fecha}}',
    isDefault: true,
    updatedAt: '2026-01-15T12:00:00.000Z',
    html: `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Confirmación de Cupo — RONDA</title>
</head>
<body style="margin:0;padding:0;background-color:#0A0A0A;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#F5F5F5;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0A0A0A;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#141414;border:1px solid #262626;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:28px 32px 20px;border-bottom:1px solid #262626;text-align:center;">
              <div style="font-size:11px;letter-spacing:4px;text-transform:uppercase;color:#D4AF37;font-weight:700;">RONDA · BOGOTÁ</div>
              <h1 style="margin:12px 0 0;font-size:24px;line-height:1.25;color:#FFFFFF;font-weight:600;">Tu lugar en la mesa está confirmado</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px;">
              <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#D4D4D4;">
                Hola <strong style="color:#FFFFFF;">{{nombre}}</strong>,
              </p>
              <p style="margin:0 0 22px;font-size:15px;line-height:1.6;color:#A3A3A3;">
                Nos alegra confirmar tu asistencia a nuestra próxima edición de speed dating presencial. Preparamos una noche curada con conversaciones reales, cero pantallas y excelente coctelería.
              </p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0F0F0F;border:1px solid #262626;border-radius:12px;margin-bottom:24px;">
                <tr>
                  <td style="padding:18px 20px;">
                    <div style="font-size:11px;text-transform:uppercase;letter-spacing:1.5px;color:#D4AF37;margin-bottom:8px;font-weight:600;">Detalles del evento</div>
                    <p style="margin:0 0 6px;font-size:14px;color:#F5F5F5;"><strong>Fecha y hora:</strong> {{fecha}}</p>
                    <p style="margin:0 0 6px;font-size:14px;color:#F5F5F5;"><strong>Lugar:</strong> {{gastrobar}}</p>
                    <p style="margin:0;font-size:14px;color:#A3A3A3;"><strong>Recomendación:</strong> Llega 15 minutos antes para tu check-in y bebida de bienvenida.</p>
                  </td>
                </tr>
              </table>
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 auto 20px;">
                <tr>
                  <td style="border-radius:10px;background-color:#D4AF37;">
                    <a href="https://ronda.uno" target="_blank" style="display:inline-block;padding:13px 26px;font-size:14px;font-weight:700;color:#0A0A0A;text-decoration:none;letter-spacing:0.3px;">Ver mi pase de acceso</a>
                  </td>
                </tr>
              </table>
              <p style="margin:0;font-size:13px;line-height:1.5;color:#737373;text-align:center;">
                Si surge algún imprevisto, responde a este correo con al menos 24h de anticipación.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;background-color:#0F0F0F;border-top:1px solid #262626;text-align:center;">
              <p style="margin:0;font-size:12px;color:#525252;">© RONDA · Experiencias sociales presenciales en Bogotá</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`,
  },
  {
    id: 'tpl-recordatorio-evento',
    name: 'Recordatorio de Evento',
    category: 'Recordatorio',
    description: 'Recordatorio elegante 24 horas antes del evento con recomendaciones prácticas.',
    subject: 'Nos vemos pronto en {{gastrobar}} · RONDA',
    isDefault: true,
    updatedAt: '2026-01-15T12:00:00.000Z',
    html: `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Recordatorio de Evento — RONDA</title>
</head>
<body style="margin:0;padding:0;background-color:#0A0A0A;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#F5F5F5;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0A0A0A;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#141414;border:1px solid #262626;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:28px 32px 20px;border-bottom:1px solid #262626;">
              <div style="font-size:11px;letter-spacing:4px;text-transform:uppercase;color:#D4AF37;font-weight:700;">RECORDATORIO · RONDA</div>
              <h1 style="margin:10px 0 0;font-size:22px;line-height:1.3;color:#FFFFFF;font-weight:600;">Todo está listo para tu noche, {{nombre}}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 32px;">
              <p style="margin:0 0 18px;font-size:15px;line-height:1.6;color:#A3A3A3;">
                Falta muy poco para nuestra ronda presencial. Aquí tienes el resumen rápido para que solo te preocupes por disfrutar:
              </p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-left:3px solid #D4AF37;background-color:#0F0F0F;border-radius:0 10px 10px 0;margin-bottom:22px;">
                <tr>
                  <td style="padding:16px 20px;">
                    <p style="margin:0 0 8px;font-size:14px;color:#FFFFFF;"><strong>Cuándo:</strong> {{fecha}}</p>
                    <p style="margin:0 0 8px;font-size:14px;color:#FFFFFF;"><strong>Dónde:</strong> {{gastrobar}}</p>
                    <p style="margin:0;font-size:14px;color:#A3A3A3;"><strong>Tip:</strong> Trae batería en tu celular únicamente para hacer el check-in y marcar tus matches al cierre.</p>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#D4D4D4;">
                Nuestro host te recibirá en la entrada de <strong>{{gastrobar}}</strong> y te indicará tu primera mesa.
              </p>
              <table role="presentation" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="border-radius:10px;border:1px solid #D4AF37;background-color:transparent;">
                    <a href="https://ronda.uno" target="_blank" style="display:inline-block;padding:11px 22px;font-size:14px;font-weight:600;color:#D4AF37;text-decoration:none;">Abrir instrucciones de llegada</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;background-color:#0F0F0F;border-top:1px solid #262626;text-align:center;">
              <p style="margin:0;font-size:12px;color:#525252;">RONDA · Conexiones reales sin algoritmos de swipe</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`,
  },
  {
    id: 'tpl-resultados-matches',
    name: 'Resultados de Matches',
    category: 'Post-Evento',
    description: 'Anuncia la disponibilidad de matches mutuos después de la noche RONDA.',
    subject: 'Tus resultados de RONDA en {{gastrobar}} ya están listos',
    isDefault: true,
    updatedAt: '2026-01-15T12:00:00.000Z',
    html: `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Resultados de Matches — RONDA</title>
</head>
<body style="margin:0;padding:0;background-color:#0A0A0A;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#F5F5F5;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0A0A0A;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#141414;border:1px solid #262626;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:30px 32px 22px;background:linear-gradient(180deg,#1A160B 0%,#141414 100%);border-bottom:1px solid #262626;text-align:center;">
              <div style="font-size:11px;letter-spacing:4px;text-transform:uppercase;color:#D4AF37;font-weight:700;">MATCHES DISPONIBLES</div>
              <h1 style="margin:12px 0 0;font-size:24px;line-height:1.25;color:#FFFFFF;font-weight:600;">Gracias por ser parte de la noche, {{nombre}}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px;text-align:center;">
              <p style="margin:0 0 18px;font-size:15px;line-height:1.65;color:#D4D4D4;">
                Ya procesamos las elecciones confidenciales de nuestra edición en <strong style="color:#FFFFFF;">{{gastrobar}}</strong> ({{fecha}}).
              </p>
              <p style="margin:0 0 26px;font-size:14px;line-height:1.6;color:#A3A3A3;">
                Ingresa a tu perfil privado de RONDA para descubrir tus coincidencias mutuas y desbloquear el contacto directo de las personas con quienes hiciste match.
              </p>
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 auto 24px;">
                <tr>
                  <td style="border-radius:10px;background-color:#D4AF37;">
                    <a href="https://ronda.uno" target="_blank" style="display:inline-block;padding:14px 28px;font-size:14px;font-weight:700;color:#0A0A0A;text-decoration:none;">Descubrir mis matches</a>
                  </td>
                </tr>
              </table>
              <p style="margin:0;font-size:12px;color:#737373;">
                Recuerda: solo compartimos datos cuando el interés es 100% mutuo.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;background-color:#0F0F0F;border-top:1px solid #262626;text-align:center;">
              <p style="margin:0;font-size:12px;color:#525252;">© RONDA · Nos vemos en la próxima ronda</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`,
  },
  {
    id: 'tpl-lista-espera',
    name: 'Confirmación Lista de Espera',
    category: 'Operación',
    description: 'Confirma la incorporación a la lista de espera de RONDA con detalles del evento.',
    subject: 'Confirmación Lista de Espera - RONDA',
    isDefault: true,
    updatedAt: '2026-12-18T12:00:00.000Z',
    html: `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Confirmación de Lista de Espera — RONDA</title>
</head>
<body style="margin:0;padding:0;background-color:#0A0A0A;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#F5F5F5;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0A0A0A;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#141414;border:1px solid #262626;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:28px 32px 20px;border-bottom:1px solid #262626;text-align:center;">
              <div style="font-size:11px;letter-spacing:4px;text-transform:uppercase;color:#D4AF37;font-weight:700;">RONDA · BOGOTÁ</div>
              {{#if bannerUrl}}<p style="margin:0;font-size:13px;line-height:1.5;color:#737373;text-align:center;"><img src="{{bannerUrl}}" alt="Banner RONDA" style="max-width:600px; width:100%; display:block; margin:0 auto; border-radius:12px;" /></p>{{/if}}
              <h1 style="margin:12px 0 0;font-size:24px;line-height:1.25;color:#FFFFFF;font-weight:600;">Te esperamos en nuestra próxima noche RONDA</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px;">
              <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#D4D4D4;">
                Hola <strong style="color:#FFFFFF;">{{nombre}}</strong>,
              </p>
              <p style="margin:0 0 22px;font-size:15px;line-height:1.6;color:#A3A3A3;">
                Hemos recibido tu solicitud para formar parte de nuestra comunidad exclusiva. Estamos curando una noche especial de conversaciones significativas y excelente coctelería.
              </p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0F0F0F;border:1px solid #262626;border-radius:12px;margin-bottom:24px;">
                <tr>
                  <td style="padding:18px 20px;">
                    <div style="font-size:11px;text-transform:uppercase;letter-spacing:1.5px;color:#D4AF37;margin-bottom:8px;font-weight:600;">Detalles del evento</div>
                    <p style="margin:0 0 6px;font-size:14px;color:#F5F5F5;"><strong>Fecha y hora:</strong> {{fecha}}</p>
                    <p style="margin:0 0 6px;font-size:14px;color:#F5F5F5;"><strong>Lugar:</strong> {{gastrobar}}</p>
                    <p style="margin:0;font-size:14px;color:#A3A3A3;"><strong>Recomendación:</strong> Llega 15 minutos antes para tu check-in y bebida de bienvenida.</p>
                  </td>
                </tr>
              </table>
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 auto 20px;">
                <tr>
                  <td style="border-radius:10px;background-color:#D4AF37;">
                    <a href="https://ronda.uno" target="_blank" style="display:inline-block;padding:13px 26px;font-size:14px;font-weight:700;color:#0A0A0A;text-decoration:none;letter-spacing:0.3px;">Ver nuestro calendario de eventos</a>
                  </td>
                </tr>
              </table>
              {{#if bannerUrl}}<p style="margin:0;font-size:13px;line-height:1.5;color:#737373;text-align:center;"><img src="{{bannerUrl}}" alt="Banner RONDA" style="max-width:600px; width:100%; display:block; margin:0 auto; border-radius:12px;" /></p>{{/if}}
              <p style="margin:0;font-size:13px;line-height:1.5;color:#737373;text-align:center;">
                Si surge algún imprevisto, responde a este correo con al menos 24h de anticipación.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;background-color:#0F0F0F;border-top:1px solid #262626;text-align:center;">
              <p style="margin:0;font-size:12px;color:#525252;">© RONDA · Experiencias sociales presenciales en Bogotá</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`,
  },
];
