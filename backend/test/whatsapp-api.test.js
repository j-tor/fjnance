import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {appDePrueba,baseDePrueba} from './soporte-mongodb.js';

test('Webhook WhatsApp verifica challenge, firma, tamaño y deduplica en MongoDB',async t=>{
  const base=await baseDePrueba(); const previas=Object.fromEntries(['WHATSAPP_HABILITADO','WHATSAPP_PHONE_NUMBER_ID','WHATSAPP_ACCESS_TOKEN','WHATSAPP_APP_SECRET','WHATSAPP_VERIFY_TOKEN'].map(k=>[k,process.env[k]]));
  Object.assign(process.env,{WHATSAPP_HABILITADO:'true',WHATSAPP_PHONE_NUMBER_ID:'12345',WHATSAPP_ACCESS_TOKEN:'token-falso',WHATSAPP_APP_SECRET:'secreto-falso',WHATSAPP_VERIFY_TOKEN:'verificacion-falsa'});
  let servidor;
  try {
    servidor=await appDePrueba(base); await new Promise(r=>servidor.listen(0,'127.0.0.1',r)); const url=`http://127.0.0.1:${servidor.address().port}/webhooks/whatsapp`;
    const consultar=async search=>fetch(url+search);
    assert.equal((await consultar('?hub.mode=subscribe&hub.verify_token=incorrecto&hub.challenge=xyz')).status,403);
    const reto=await consultar('?hub.mode=subscribe&hub.verify_token=verificacion-falsa&hub.challenge=xyz'); assert.equal(reto.status,200); assert.equal(await reto.text(),'xyz');
    const cuerpo=Buffer.from(JSON.stringify({object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:'12345'},messages:[{id:'wamid.HTTPtest',from:'50499999999',timestamp:'123',type:'text',text:{body:'no guardar'}}]}}]}]}));
    const firma='sha256='+createHmac('sha256','secreto-falso').update(cuerpo).digest('hex');
    assert.equal((await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-Hub-Signature-256':'sha256='+('0'.repeat(64))},body:cuerpo})).status,401);
    const primero=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-Hub-Signature-256':firma},body:cuerpo}); assert.equal(primero.status,200); assert.deepEqual(await primero.json(),{recibidos:1});
    const repetido=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-Hub-Signature-256':firma},body:cuerpo}); assert.deepEqual(await repetido.json(),{recibidos:0});
    assert.equal((await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-Hub-Signature-256':firma},body:Buffer.alloc(262145)})).status,413);
    assert.equal((await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-Hub-Signature-256':firma},body:'{'})).status,401);
  } finally {
    if(servidor?.listening) await new Promise(r=>servidor.close(r)); if(servidor) await servidor.cerrarPersistencia(); await base.limpiar();
    for(const [k,v] of Object.entries(previas)) {if(v===undefined) delete process.env[k]; else process.env[k]=v;}
  }
});
