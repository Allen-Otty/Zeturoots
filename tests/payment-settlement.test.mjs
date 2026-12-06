import {test} from 'node:test';
import assert from 'node:assert/strict';
import {settlePayment} from '../payments/settlement.mjs';
const reference='zr_test_reference_123';
const intent={reference,provider:'paystack',amountMinor:100,currency:'KES'};
function fixture(status='paid'){
 let calls=0;
 return {deps:{intents:{get:async()=>intent},adapters:{paystack:{provider:'paystack',verify:async()=>({...intent,status,transactionId:'tx1'})}},settlement:{apply:async()=>++calls===1}},calls:()=>calls};
}
test('verified evidence reaches settlement',async()=>{const f=fixture();assert.equal((await settlePayment(reference,f.deps)).applied,true);assert.equal(f.calls(),1);});
test('pending payment never reaches settlement',async()=>{const f=fixture('pending');await assert.rejects(settlePayment(reference,f.deps));assert.equal(f.calls(),0);});
test('unknown intent never reaches settlement',async()=>{const f=fixture();f.deps.intents.get=async()=>null;await assert.rejects(settlePayment(reference,f.deps));assert.equal(f.calls(),0);});
test('reports already applied settlement',async()=>{const f=fixture();await settlePayment(reference,f.deps);assert.equal((await settlePayment(reference,f.deps)).applied,false);});
