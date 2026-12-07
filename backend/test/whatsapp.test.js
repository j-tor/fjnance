import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {configuracionWhatsApp, verificarFirmaWhatsApp, analizarEventoWhatsApp, recibirEventoWhatsApp, enviarTextoWhatsApp, enviarPlantillaWhatsApp} from '../src/whatsapp.js';

const entorno={WHATSAPP_HABILITADO:'true', WHATSAPP_PHONE_NUMBER_ID:'12345', WHATSAPP_ACCESS_TOKEN:'token-falso-de-prueba', WHATSAPP_APP_SECRET:'secreto-falso-de-prueba', WHATSAPP_VERIFY_TOKEN:'verificacion-falsa'};
const evento={object:'whatsapp_business_account', entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:'12345'},messages:[{id:'wamid.HBgM123',from:'50499999999',timestamp:'100',type:'text',text:{body:'dato privado'}}]}}]}]};

test('WhatsApp configuración apagada, completa y fallida',()=>{
  assert.equal(configuracionWhatsApp({}),null);
  assert.equal(configuracionWhatsApp({...entorno,WHATSAPP_HABILITADO:'false'}),null);
  assert.equal(configuracionWhatsApp(entorno).version,'v24.0');
  assert.throws(()=>configuracionWhatsApp({...entorno,WHATSAPP_ACCESS_TOKEN:''}),/Falta configurar/);
  assert.throws(()=>configuracionWhatsApp({...entorno,WHATSAPP_GRAPH_VERSION:'latest'}),/inválida/);
});

test('WhatsApp firma HMAC exige cuerpo original y sintaxis completa',()=>{
  const cuerpo=Buffer.from(JSON.stringify(evento)); const firma='sha256='+createHmac('sha256',entorno.WHATSAPP_APP_SECRET).update(cuerpo).digest('hex');
  assert.equal(verificarFirmaWhatsApp(cuerpo,firma,entorno.WHATSAPP_APP_SECRET),true);
  assert.equal(verificarFirmaWhatsApp(Buffer.from(cuerpo.toString()+' '),firma,entorno.WHATSAPP_APP_SECRET),false);
  assert.equal(verificarFirmaWhatsApp(cuerpo,'sha256=00',entorno.WHATSAPP_APP_SECRET),false);
  assert.equal(verificarFirmaWhatsApp(cuerpo,undefined,entorno.WHATSAPP_APP_SECRET),false);
});

test('WhatsApp analiza mensajes configurados y rechaza eventos malformados o de otro número',()=>{
  assert.deepEqual(analizarEventoWhatsApp(evento,'12345'),[{id:'wamid.HBgM123',remitente:'50499999999',tipo:'text',fecha:'100'}]);
  assert.throws(()=>analizarEventoWhatsApp({...evento,object:'otro'},'12345'),/inválido/);
  assert.throws(()=>analizarEventoWhatsApp(evento,'99999'),/inválido/);
  assert.throws(()=>analizarEventoWhatsApp({...evento,entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:'12345'},messages:[{...evento.entry[0].changes[0].value.messages[0],id:'no-valido'}]}}]}]},'12345'),/inválido/);
});

test('WhatsApp deduplica eventos sin persistir remitente ni contenido',async()=>{
  const docs=new Map(); const db={collection:()=>({async insertOne(doc){if(docs.has(doc._id))throw {code:11000};docs.set(doc._id,doc);}})};
  assert.deepEqual(await recibirEventoWhatsApp({db,numeroId:'12345',evento}),{recibidos:1});
  assert.deepEqual(await recibirEventoWhatsApp({db,numeroId:'12345',evento}),{recibidos:0});
  const almacenado=JSON.stringify([...docs.values()]); assert.equal(almacenado.includes('50499999999'),false); assert.equal(almacenado.includes('dato privado'),false);
  await assert.rejects(recibirEventoWhatsApp({db,numeroId:'otro',evento}),/inválido/);
});

test('WhatsApp envía texto y plantillas con validación y errores remotos genéricos',async()=>{
  const config=configuracionWhatsApp(entorno); const llamadas=[]; const fetcher=async(url,opciones)=>{llamadas.push({url,opciones});return new Response(JSON.stringify({messages:[{id:'wamid.enviado'}]}));};
  assert.deepEqual(await enviarTextoWhatsApp(config,{destino:'50499999999',texto:' Hola '},fetcher),{id:'wamid.enviado'});
  assert.equal(llamadas[0].url,'https://graph.facebook.com/v24.0/12345/messages'); assert.equal(JSON.parse(llamadas[0].opciones.body).text.body,'Hola'); assert.equal(llamadas[0].opciones.headers.Authorization,'Bearer token-falso-de-prueba');
  assert.deepEqual(await enviarPlantillaWhatsApp(config,{destino:'50499999999',nombre:'aviso_pago'},fetcher),{id:'wamid.enviado'}); assert.equal(JSON.parse(llamadas[1].opciones.body).template.name,'aviso_pago');
  await assert.rejects(enviarTextoWhatsApp(config,{destino:'x',texto:'hola'},fetcher),{status:400});
  await assert.rejects(enviarTextoWhatsApp(config,{destino:'50499999999',texto:' '},fetcher),{status:400});
  await assert.rejects(enviarPlantillaWhatsApp(config,{destino:'50499999999',nombre:'Mala plantilla'},fetcher),{status:400});
  await assert.rejects(enviarTextoWhatsApp(config,{destino:'50499999999',texto:'hola'},async()=>new Response('{}',{status:500})),{status:502,message:'Meta no pudo aceptar el mensaje.'});
});
