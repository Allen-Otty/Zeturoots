export const providers = Object.freeze(['paystack','pesapal','mpesa']);
export function validateIntent(intent) {
  if (!intent || !providers.includes(intent.provider)) throw new Error('Unsupported provider');
  if (typeof intent.reference !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(intent.reference)) throw new Error('Invalid reference');
  if (!Number.isSafeInteger(intent.amountMinor) || intent.amountMinor <= 0) throw new Error('Invalid amount');
  if (intent.currency !== 'KES') throw new Error('Unsupported currency');
  return intent;
}
// Server-side only: adapter must query provider using server credentials.
// Browser redirects and raw webhook bodies are never verification evidence.
export async function verifyPayment(intent, adapter) {
  validateIntent(intent);
  if (!adapter || adapter.provider !== intent.provider || typeof adapter.verify !== 'function') throw new Error('Provider unavailable');
  const result = await adapter.verify(intent.reference);
  if (!result || result.status !== 'paid' || result.reference !== intent.reference ||
      result.amountMinor !== intent.amountMinor || result.currency !== intent.currency ||
      typeof result.transactionId !== 'string' || !result.transactionId.trim()) throw new Error('Payment not verified');
  return Object.freeze({provider:intent.provider,reference:intent.reference,transactionId:result.transactionId,amountMinor:intent.amountMinor,currency:intent.currency});
}
