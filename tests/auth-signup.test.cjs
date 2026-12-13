const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','app.js'),'utf8');
const start=source.indexOf('  authEmailError(error)');
const end=source.indexOf('  async createSupabaseAccount(',start);
assert.ok(start>=0&&end>start);
const Auth=vm.runInNewContext('(class Auth {\n'+source.slice(start,end)+'\n})');
test('email quotas are explained without pretending an account was created',()=>{
 const auth=new Auth();
 assert.match(auth.authEmailError({code:'over_email_send_rate_limit'}),/sending limit/);
 assert.match(auth.authEmailError({message:'email rate limit exceeded'}),/sign in instead/);
 assert.match(auth.authEmailError({code:'email_address_not_authorized'}),/not available/);
 assert.match(auth.authEmailError({status:429}),/Too many requests/);
});
test('multiple form submissions initiate only one signup and restore the button',async()=>{
 const auth=new Auth();let calls=0,release;
 const b={disabled:false,innerHTML:'Create account'};
 const attrs=new Map();const form={querySelector:()=>b,setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k)};
 const event={preventDefault(){},currentTarget:form};
 auth.createSupabaseAccount=()=>{calls++;return new Promise(r=>{release=r;});};
 const pending=auth.submitSignupForm(event,'reg-',()=>{},true);
 assert.equal(b.disabled,true);
 assert.equal(attrs.get('aria-busy'),'true');
 await auth.submitSignupForm(event,'page-reg-',()=>{},false);
 assert.equal(calls,1);
 release(false);await pending;
 assert.equal(b.disabled,false);
 assert.equal(auth.signupPending,false);
 assert.equal(attrs.has('aria-busy'),false);
});
test('failed requests release submission lock',async()=>{
 const auth=new Auth();auth.createSupabaseAccount=async()=>{throw Error('offline')};
 await assert.rejects(auth.submitSignupForm(null,'reg-',()=>{},true),/offline/);
 assert.equal(auth.signupPending,false);
});
