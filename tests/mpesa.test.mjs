import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMpesa} from '../payments/mpesa.mjs';
import {verifyPayment} from '../payments/core.mjs';
const reference='zr_test_reference_123',intent={reference,provider:'mpesa',amountMinor:10000,currency:'KES'};
const receipt={reference,checkoutId:'checkout1',merchantId:'merchant1',amountMinor:10000,currency:'KES',receiptNumber:'TEST123'};
function fixture(evidence=receipt,resultCode='0'){
 const map=new Map();
 return createMpesa({consumerKey:'fixture',consumerSecret:'fixture',shortcode:'174379',passkey:'fixture',callbackUrl:'https://example.com/callback',tracking:{get:async k=>map.get(k),put:async(k,v)=>map.set(k,v)},receipts:{getVerified:async()=>evidence},fetchImpl:async url=>({ok:true,json:async()=>url.includes('/oauth/')?{access_token:'fixture'}:url.includes('/processrequest')?{ResponseCode:'0',CheckoutRequestID:'checkout1',MerchantRequestID:'merchant1'}:{ResultCode:resultCode,CheckoutRequestID:'checkout1',MerchantRequestID:'merchant1'}})});
}
test('STK initiation is pending',async()=>assert.equal((await fixture().initialize(intent,'254712345678')).status,'pending'));
test('rejects fractional shilling STK',async()=>assert.rejects(fixture().initialize({...intent,amountMinor:10001},'254712345678')));
test('requires independent receipt evidence',async()=>{const a=fixture(null);await a.initialize(intent,'254712345678');await assert.rejects(verifyPayment(intent,a));});
test('accepts matching trusted receipt and query',async()=>{const a=fixture();await a.initialize(intent,'254712345678');assert.equal((await verifyPayment(intent,a)).transactionId,'TEST123');});
test('rejects incorrect amount',async()=>{const a=fixture({...receipt,amountMinor:9000});await a.initialize(intent,'254712345678');await assert.rejects(verifyPayment(intent,a));});
test('rejects unsuccessful query even with receipt',async()=>{const a=fixture(receipt,'1032');await a.initialize(intent,'254712345678');await assert.rejects(verifyPayment(intent,a));});
