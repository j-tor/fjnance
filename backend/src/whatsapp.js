import {createHmac, timingSafeEqual, createHash} from 'node:crypto';

const prefijo = 'WHATSAPP_';
const campos = ['PHONE_NUMBER_ID', 'ACCESS_TOKEN', 'APP_SECRET', 'VERIFY_TOKEN'];
export function configuracionWhatsApp(entorno = process.env) {
  if (entorno.WHATSAPP_HABILITADO !== 'true') return null;
  const faltantes = campos.filter(campo => !entorno[prefijo + campo]?.trim());
  if (faltantes.length) throw new Error('Falta configurar WhatsApp: ' + faltantes.map(c => prefijo + c).join(', ') + '.');
  const version = entorno.WHATSAPP_GRAPH_VERSION || 'v24.0';
  if (!/^v\d+\.\d+$/.test(version)) throw new Error('WHATSAPP_GRAPH_VERSION inválida.');
  return Object.freeze({phoneNumberId: entorno.WHATSAPP_PHONE_NUMBER_ID, accessToken: entorno.WHATSAPP_ACCESS_TOKEN, appSecret: entorno.WHATSAPP_APP_SECRET, verifyToken: entorno.WHATSAPP_VERIFY_TOKEN, version});
}

export function verificarFirmaWhatsApp(cuerpo, firma, secreto) {
  if (!Buffer.isBuffer(cuerpo) || typeof firma !== 'string' || !/^sha256=[a-f\d]{64}$/i.test(firma)) return false;
  const esperada = Buffer.from('sha256=' + createHmac('sha256', secreto).update(cuerpo).digest('hex'));
  const recibida = Buffer.from(firma);
  return recibida.length === esperada.length && timingSafeEqual(recibida, esperada);
}

export function analizarEventoWhatsApp(evento, numeroId) {
  if (!evento || evento.object !== 'whatsapp_business_account' || !Array.isArray(evento.entry)) throw new Error('Evento de WhatsApp inválido.');
  const mensajes = [];
  for (const entrada of evento.entry) {
    if (!entrada || !Array.isArray(entrada.changes)) throw new Error('Evento de WhatsApp inválido.');
    for (const cambio of entrada.changes) {
      if (cambio?.field !== 'messages') continue;
      const valor = cambio.value;
      if (!valor || valor.metadata?.phone_number_id !== numeroId || !Array.isArray(valor.messages || [])) throw new Error('Evento de WhatsApp inválido.');
      for (const mensaje of valor.messages || []) {
        if (typeof mensaje?.id !== 'string' || !/^wamid\.[\w.-]{1,500}$/.test(mensaje.id) || typeof mensaje.from !== 'string' || !/^\+?\d{5,20}$/.test(mensaje.from) || typeof mensaje.timestamp !== 'string' || !/^\d{1,15}$/.test(mensaje.timestamp) || !['text','image','audio','video','document','sticker','location','contacts','button','interactive','order','system','unknown'].includes(mensaje.type)) throw new Error('Mensaje de WhatsApp inválido.');
        mensajes.push({id: mensaje.id, remitente: mensaje.from, tipo: mensaje.type, fecha: mensaje.timestamp});
      }
    }
  }
  return mensajes;
}

export async function recibirEventoWhatsApp({db, numeroId, evento}) {
  const mensajes = analizarEventoWhatsApp(evento, numeroId);
  if (!mensajes.length) return {recibidos: 0};
  const coleccion = db.collection('whatsapp_eventos');
  let recibidos = 0;
  for (const mensaje of mensajes) {
    const id = createHash('sha256').update(numeroId + ':' + mensaje.id).digest('hex');
    try {
      await coleccion.insertOne({_id: id, recibido: new Date()});
      recibidos++;
    } catch (error) { if (error.code !== 11000) throw error; }
  }
  return {recibidos};
}

async function pedirMeta(config, cuerpo, fetcher) {
  const url = `https://graph.facebook.com/${config.version}/${config.phoneNumberId}/messages`;
  let respuesta;
  try {
    respuesta = await fetcher(url, {method:'POST', headers:{Authorization:'Bearer ' + config.accessToken, 'Content-Type':'application/json'}, body:JSON.stringify(cuerpo), signal:AbortSignal.timeout(10000)});
    const datos = await respuesta.json();
    if (!respuesta.ok || typeof datos?.messages?.[0]?.id !== 'string') throw new Error('Respuesta remota inválida.');
    return {id: datos.messages[0].id};
  } catch { throw Object.assign(new Error('Meta no pudo aceptar el mensaje.'), {status:502}); }
}

export async function enviarTextoWhatsApp(config, {destino, texto}, fetcher = fetch) {
  if (!/^\+?\d{5,20}$/.test(destino || '') || typeof texto !== 'string' || !texto.trim() || texto.length > 4096) throw Object.assign(new Error('Destino o texto inválido.'), {status:400});
  return pedirMeta(config, {messaging_product:'whatsapp', recipient_type:'individual', to:destino, type:'text', text:{preview_url:false, body:texto.trim()}}, fetcher);
}

export async function enviarPlantillaWhatsApp(config, {destino, nombre, idioma = 'es', componentes}, fetcher = fetch) {
  if (!/^\+?\d{5,20}$/.test(destino || '') || !/^[a-z0-9_]{1,512}$/.test(nombre || '') || !/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(idioma) || (componentes !== undefined && (!Array.isArray(componentes) || JSON.stringify(componentes).length > 65536))) throw Object.assign(new Error('Destino o plantilla inválidos.'), {status:400});
  return pedirMeta(config, {messaging_product:'whatsapp', recipient_type:'individual', to:destino, type:'template', template:{name:nombre, language:{code:idioma}, ...(componentes ? {components:componentes} : {})}}, fetcher);
}
