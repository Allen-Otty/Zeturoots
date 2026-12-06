import {validateIntent} from './core.mjs';
const base='https://sandbox.safaricom.co.ke';
export function createMpesa({consumerKey,consumerSecret,shortcode,passkey,callbackUrl,tracking,receipts,fetchImpl=fetch,clock=()=>new Date()}){
 if(!consumerKey||!consumerSecret||!/^\d{5,7}$/.test(shortcode)||!passkey||!tracking?.get||!tracking?.put||!receipts?.getVerified)throw new Error('Missing sandbox configuration');
 const callback=new URL(callbackUrl);
 if(callback.protocol!=='https:'||callback.username||callback.password)throw new Error('Invalid callback');
 async function request(path,headers,body){
  const res=await fetchImpl(base+path,{method:body===undefined?'GET':'POST',headers,redirect:'error',signal:AbortSignal.timeout(15000),...(body===undefined?{}:{body:JSON.stringify(body)})});
  if(!res.ok)throw new Error('Daraja HTTP failure');
  return res.json();
 }
 async function auth(){
  const d=await request('/oauth/v1/generate?grant_type=client_credentials',{Authorization:'Basic '+Buffer.from(consumerKey+':'+consumerSecret).toString('base64')});
  if(typeof d.access_token!=='string'||!d.access_token)throw new Error('Missing token');
  return {Authorization:'Bearer '+d.access_token,'Content-Type':'application/json'};
 }
 function credentials(){
  const timestamp=new Date(clock().getTime()+3*3600000).toISOString().slice(0,19).replace(/[-T:]/g,'');
  return {BusinessShortCode:shortcode,Password:Buffer.from(shortcode+passkey+timestamp).toString('base64'),Timestamp:timestamp};
 }
 return {provider:'mpesa',
 async initialize(intent,phone){
  validateIntent(intent);
  if(intent.provider!=='mpesa'||intent.amountMinor%100!==0||!/^254[17]\d{8}$/.test(phone))throw new Error('Invalid STK checkout');
  if(await tracking.get(intent.reference))throw new Error('Order already initialized');
  const d=await request('/mpesa/stkpush/v1/processrequest',await auth(),{...credentials(),TransactionType:'CustomerPayBillOnline',Amount:intent.amountMinor/100,PartyA:phone,PartyB:shortcode,PhoneNumber:phone,CallBackURL:callback.href,AccountReference:intent.reference.slice(-12),TransactionDesc:'Wallet funding'});
  if(String(d.ResponseCode)!=='0'||typeof d.CheckoutRequestID!=='string'||!d.CheckoutRequestID||typeof d.MerchantRequestID!=='string'||!d.MerchantRequestID)throw new Error('STK request rejected');
  await tracking.put(intent.reference,{checkoutId:d.CheckoutRequestID,merchantId:d.MerchantRequestID});
  return {reference:intent.reference,status:'pending'};
 },
 async verify(reference){
  if(typeof reference!=='string'||!/^[A-Za-z0-9_-]{16,128}$/.test(reference))throw new Error('Invalid reference');
  const t=await tracking.get(reference);
  if(!t?.checkoutId||!t?.merchantId)throw new Error('Unknown STK request');
  const d=await request('/mpesa/stkpushquery/v1/query',await auth(),{...credentials(),CheckoutRequestID:t.checkoutId});
  if(String(d.ResultCode)!=='0'||d.CheckoutRequestID!==t.checkoutId||d.MerchantRequestID!==t.merchantId)return {status:'pending'};
  // STK query does not independently establish amount and receipt. Require trusted reconciliation evidence.
  // Never implement getVerified using an unauthenticated callback alone.
  const receipt=await receipts.getVerified(t.checkoutId);
  if(!receipt||receipt.checkoutId!==t.checkoutId||receipt.merchantId!==t.merchantId||receipt.reference!==reference)return {status:'pending'};
  return {status:'paid',reference,amountMinor:receipt.amountMinor,currency:receipt.currency,transactionId:receipt.receiptNumber};
 }
 };
}
