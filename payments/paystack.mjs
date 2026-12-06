import {createHmac,timingSafeEqual} from 'node:crypto';
import {validateIntent} from './core.mjs';
export function createPaystack({secret,fetchImpl=fetch}) {
 if(typeof secret!=='string'||!secret.startsWith('sk_test_')) throw new Error('Sandbox secret required');
 async function request(path,options={}) {
  const response=await fetchImpl('https://api.paystack.co'+path,{...options,redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'}});
  if(!response.ok) throw new Error('Paystack request failed');
  const body=await response.json();
  if(body.status!==true||!body.data) throw new Error('Paystack rejected request');
  return body.data;
 }
 return {
  provider:'paystack',
  async initialize(intent,email) {
   validateIntent(intent);
   if(intent.provider!=='paystack'||typeof email!=='string'||!email.includes('@')) throw new Error('Invalid checkout');
   const data=await request('/transaction/initialize',{method:'POST',body:JSON.stringify({email,amount:intent.amountMinor,currency:intent.currency,reference:intent.reference})});
   const url=new URL(data.authorization_url);
   if(data.reference!==intent.reference||url.origin!=='https://checkout.paystack.com'||url.username||url.password) throw new Error('Invalid checkout response');
   return {reference:data.reference,authorizationUrl:url.href};
  },
  async verify(reference) {
   if(typeof reference!=='string'||!/^[A-Za-z0-9_-]{16,128}$/.test(reference)) throw new Error('Invalid reference');
   const d=await request('/transaction/verify/'+encodeURIComponent(reference));
   return {status:d.status==='success'&&d.domain==='test'?'paid':'pending',reference:d.reference,amountMinor:d.amount,currency:d.currency,transactionId:Number.isSafeInteger(d.id)&&d.id>0?String(d.id):''};
  },
  authenticateWebhook(raw,signature) {
   if(!Buffer.isBuffer(raw)||typeof signature!=='string'||!/^[a-f0-9]{128}$/i.test(signature)) return false;
   return timingSafeEqual(createHmac('sha512',secret).update(raw).digest(),Buffer.from(signature,'hex'));
  }
 };
}
