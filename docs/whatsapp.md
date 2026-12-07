# WhatsApp Cloud API oficial

Fjnance puede recibir webhooks de WhatsApp Business Platform (Cloud API) y enviar mensajes de texto o plantillas aprobadas. La integración permanece apagada mientras `WHATSAPP_HABILITADO` no sea `true`. No enlaza números con usuarios ni genera gastos: el evento entrante se valida y se deduplica, y se conserva solo su huella SHA-256 durante siete días. No se almacenan cuerpos, texto ni números de remitentes.

## Configuración

Proporciona al proceso backend, o al servicio `backend` de Compose, las variables siguientes desde el gestor de secretos del entorno:

| Variable | Uso |
| --- | --- |
| `WHATSAPP_HABILITADO=true` | Activa webhook y colección de deduplicación. |
| `WHATSAPP_PHONE_NUMBER_ID` | ID del número habilitado en Meta. |
| `WHATSAPP_ACCESS_TOKEN` | Token de acceso con permiso de mensajería. |
| `WHATSAPP_APP_SECRET` | Secreto de la aplicación para validar `X-Hub-Signature-256`. |
| `WHATSAPP_VERIFY_TOKEN` | Cadena elegida para el desafío GET de Meta. |
| `WHATSAPP_GRAPH_VERSION` | Opcional; versión `vN.N`, valor inicial `v24.0`. |

No pongas valores secretos en archivos `.env` versionados, imágenes, documentación ni logs. Al habilitarlo, reinicia el backend. Si falta un valor requerido o la versión no es válida, el backend falla al iniciar.

## Alta en Meta

Configura una aplicación de Meta con el producto WhatsApp, una cuenta WABA y un número de Cloud API. Registra una URL HTTPS pública que apunte a `https://<dominio>/webhooks/whatsapp` y usa el mismo `WHATSAPP_VERIFY_TOKEN`. Suscribe el campo `messages`. El proxy de entrada debe reenviar `/webhooks/whatsapp` al backend, conservar el cuerpo sin transformaciones y permitir HTTPS; la configuración Nginx actual enruta `/api/` y no publica esta ruta. Ajusta el proxy y el despliegue público como parte del entorno donde se vaya a alojar el backend. Las pruebas locales usan localhost y no verifican una cuenta real de Meta.

Meta verifica la firma HMAC del cuerpo original antes de aceptar eventos; eventos duplicados se reconocen por ID y número configurado. La API responde al webhook una vez registrado el evento; el procesamiento financiero conversacional queda fuera de esta integración.

## Envíos

El backend exporta `enviarTextoWhatsApp(config, {destino, texto})` y `enviarPlantillaWhatsApp(config, {destino, nombre, idioma, componentes})` desde `backend/src/whatsapp.js`. Son primitivas para uso interno del servidor, sin ruta pública que permita enviar mensajes a terceros. El entorno debe obtener `config` con `configuracionWhatsApp()`. Los envíos requieren conexión de salida HTTPS hacia Graph API y se limitan a diez segundos. En producción respeta las ventanas de atención, consentimiento y políticas de plantillas de Meta.
