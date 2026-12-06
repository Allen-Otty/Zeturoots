import {verifyPayment} from './core.mjs';
// Dependencies must be trusted server implementations, never supplied by a browser.
export async function settlePayment(reference,{intents,adapters,settlement}) {
 if(typeof reference !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(reference)) throw new Error('Invalid reference');
 const intent=await intents.get(reference);
 if(!intent || intent.reference!==reference) throw new Error('Unknown intent');
 const evidence=await verifyPayment(intent,adapters[intent.provider]);
 const applied=await settlement.apply(evidence);
 if(typeof applied!=='boolean') throw new Error('Invalid settlement response');
 return {reference,applied};
}
