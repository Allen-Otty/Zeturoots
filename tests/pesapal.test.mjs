import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPesapal,minorUnits} from '../payments/pesapal.mjs';
import {verifyPayment} from '../payments/core.mjs';
const id='b945e4af-80a5-4ec1-8706-e03f8332fb04',reference='zr_test_reference_123';
const intent={provider:'pesapal',reference,amountMinor:10025,currency:'KES'};
function fixture(change={}){
 const map=new Map();
 const a=createPesapal({consumerKey:'fixture',consumerSecret:'fixture',notificationId:id,callbackUrl:'https://example.com/callback',tracking:{get:async k=>map.get(k),put:async(k,v)=>map.set(k,v)},fetchImpl:async url=>({ok:true,json:async()=>({status:'200',...(url.includes('RequestToken')?{token:'fixture'}:url.includes('SubmitOrderRequest')?{merchant_reference:reference,order_tracking_id:id,redirect_url:'https://cybqa.pesapal.com/checkout'}:{merchant_reference:reference,amount:100.25,currency:'KES',status_code:1,payment_status_description:'Completed',...change})})})});
 return a;
}
test('converts decimal amounts exactly',()=>{assert.equal(minorUnits('100.25'),10025);assert.equal(minorUnits('0.01'),1);assert.throws(()=>minorUnits('1.001'));});
test('rejects unknown tracking reference',async()=>assert.rejects(fixture().verify(reference)));
test('initializes and verifies matching payment',async()=>{const a=fixture();await a.initialize(intent,'test@example.com');assert.equal((await verifyPayment(intent,a)).transactionId,id);});
test('rejects reversed payment',async()=>{const a=fixture({status_code:3,payment_status_description:'Reversed'});await a.initialize(intent,'test@example.com');await assert.rejects(verifyPayment(intent,a));});
test('rejects mismatched amount',async()=>{const a=fixture({amount:99});await a.initialize(intent,'test@example.com');await assert.rejects(verifyPayment(intent,a));});
test('rejects repeated initialized order',async()=>{const a=fixture();await a.initialize(intent,'test@example.com');await assert.rejects(a.initialize(intent,'test@example.com'));});
