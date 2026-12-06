import {validateIntent} from './core.mjs';
const base='https://cybqa.pesapal.com/pesapalv3/api';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function minorUnits(value){
 const s=String(value);
 if(!/^\d+(\.\d{1,2})?$/.test(s)) throw new Error('Invalid provider amount');
 const [whole,fraction='']=s.split('.');
 const n=Number(whole)*100+Number(fraction.padEnd(2,'0'));
 if(!Number.isSafeInteger(n)||n<=0) throw new Error('Invalid provider amount');
 return n;
}
export function createPesapal({consumerKey,consumerSecret,notificationId,callbackUrl,tracking,fetchImpl=fetch}){
 if(!consumerKey||!consumerSecret||!uuid.test(notificationId)||!tracking?.get||!tracking?.put) throw new Error('Missing sandbox configuration');
 const callback=new URL(callbackUrl);
 if(callback.protocol!=='https:'||callback.username||callback.password) throw new Error('Invalid callback');
 async function request(path,body,token){
  const res=await fetchImpl(base+path,{method:body===undefined?'GET':'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{Accept:'application/json','Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  if(!res.ok) throw new Error('Pesapal HTTP failure');
  const d=await res.json();
  if(String(d.status)!=='200'||(d.error&&(d.error.code||d.error.error_type||d.error.type))) throw new Error('Pesapal API failure');
  return d;
 }
 async function token(){const d=await request('/Auth/RequestToken',{consumer_key:consumerKey,consumer_secret:consumerSecret});if(typeof d.token!=='string'||!d.token)throw new Error('Missing token');return d.token;}
 return {provider:'pesapal',
 async initialize(intent,email){
  validateIntent(intent);
  if(intent.provider!=='pesapal'||typeof email!=='string'||!email.includes('@'))throw new Error('Invalid checkout');
  if(await tracking.get(intent.reference))throw new Error('Order already initialized');
  const d=await request('/Transactions/SubmitOrderRequest',{id:intent.reference,currency:intent.currency,amount:intent.amountMinor/100,description:'ZetuRoots wallet funding',callback_url:callback.href,notification_id:notificationId,billing_address:{email_address:email,country_code:'KE'}},await token());
  const url=new URL(d.redirect_url);
  if(d.merchant_reference!==intent.reference||!uuid.test(d.order_tracking_id)||url.origin!=='https://cybqa.pesapal.com'||url.username||url.password)throw new Error('Invalid checkout response');
  await tracking.put(intent.reference,d.order_tracking_id);
  return {reference:intent.reference,authorizationUrl:url.href};
 },
 async verify(reference){
  if(typeof reference!=='string'||!/^[A-Za-z0-9_-]{16,128}$/.test(reference))throw new Error('Invalid reference');
  const id=await tracking.get(reference);
  if(!uuid.test(id||''))throw new Error('Unknown tracking ID');
  const d=await request('/Transactions/GetTransactionStatus?orderTrackingId='+encodeURIComponent(id),undefined,await token());
  return {status:d.status_code===1&&d.payment_status_description==='Completed'?'paid':d.status_code===1&&d.payment_status_description==='COMPLETED'?'paid':'pending',reference:d.merchant_reference,amountMinor:minorUnits(d.amount),currency:d.currency,transactionId:id};
 }
 };
}
