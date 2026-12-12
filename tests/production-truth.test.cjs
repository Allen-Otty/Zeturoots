const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const app=fs.readFileSync(path.join(root,'app.js'),'utf8');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const cloud=fs.readFileSync(path.join(root,'zr-cloud.js'),'utf8');

test('authentication is handled by Supabase Auth, not missing legacy auth endpoints',()=>{
  assert.match(app,/auth\.signInWithPassword/); assert.match(app,/auth\.signUp/); assert.match(app,/auth\.signOut/);
  assert.doesNotMatch(app,/\/api\/auth\/(login|register|otp-request|otp-verify|forgot-password|reset-password)/);
});
test('email OTP and password recovery use real Supabase flows',()=>{
  assert.match(app,/auth\.signInWithOtp/); assert.match(app,/auth\.verifyOtp/);
  assert.match(app,/auth\.resetPasswordForEmail/); assert.match(app,/auth\.updateUser\(\{\s*password/);
  assert.match(cloud,/PASSWORD_RECOVERY/); assert.doesNotMatch(app+html,/254254|Demo code|Demo:/);
});
test('user metadata cannot grant database roles or verification',()=>{
  assert.match(app,/requested_role/); assert.match(app,/databaseRole:dbRole/); assert.match(app,/verified:false/);
  assert.doesNotMatch(app,/verified:\s*true/);
});
test('analytics use live artist stats and contain no fabricated totals',()=>{
  assert.match(app,/rpc\('artist_stats'\)/); assert.match(html,/id="analytics-total-plays"/);
  assert.doesNotMatch(html,/2\.4M|890K|57\.2K|142,500/);
});
test('cash-outs create review requests rather than instant transfers',()=>{
  assert.match(app,/rpc\('request_cashout'/); assert.match(app,/does not send M-Pesa funds immediately/);
  assert.doesNotMatch(app,/QK918X293|KES 48,250|M-Pesa Payout Successful/);
});
test('ticket scanning fails closed without a verifier',()=>{
  assert.match(app,/LIVE VERIFICATION UNAVAILABLE/); assert.match(app,/do not admit/);
  assert.doesNotMatch(app,/VALID TICKET: ADMIT ONE/);
});
test('failed M-Pesa checkout is never reported as successful',()=>{
  assert.match(app,/Payment remains pending until a verified M-Pesa callback confirms it/);
  assert.match(app,/No payment was confirmed/); assert.doesNotMatch(app,/Payment Confirmed!|M-Pesa payment successful!/);
});
test('Supabase session events synchronize the application session',()=>{
  assert.match(app,/async syncSupabaseUser/); assert.match(cloud,/window\.app\.syncSupabaseUser/);
});
