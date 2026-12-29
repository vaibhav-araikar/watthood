// Generated values only. Import validators, never the server or mail transport.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = p => readFileSync(new URL('../'+p,import.meta.url),'utf8');
const source = read('frontend/src/utils/changePassword.js');
const email = 'member@example.test';
const token = 'f'.repeat(64);
const registration = password => ({name:'Test Member',email,phone:'+12025550126',password});
const reset = (password,confirmPassword=password) => ({token,newPassword:password,confirmPassword});

async function policies(mode) {
  const old = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV=mode;
    const auth=await import('../backend/src/validators/auth.validator.js?mode='+mode);
    const recovery=await import('../backend/src/validators/passwordReset.validator.js?mode='+mode);
    // Use the same boolean that Vite supplies to the browser in each build.
    const js=source.replaceAll('import.meta.env.DEV',String(mode==='development'));
    const ui=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
    return {...auth,...recovery,ui};
  } finally {
    if(old===undefined)delete process.env.NODE_ENV;
    else process.env.NODE_ENV=old;
  }
}

for(const [mode,min] of [['production',15],['development',8]]) {
  const {registerSchema,resetPasswordSchema,loginSchema,ui}=await policies(mode);
  test(mode+' client defaults',()=>{
    assert.equal(ui.MIN_PASSWORD_LENGTH,min);
    assert.equal(ui.MAX_PASSWORD_BYTES,72);
  });
  for(const [name,pw,ok] of [
    ['empty','',false],['below minimum','x'.repeat(min-1),false],
    ['minimum','x'.repeat(min),true],['14 characters','x'.repeat(14),min<=14],
    ['15 characters','x'.repeat(15),true],['72 bytes','a'.repeat(72),true],
    ['73 bytes','a'.repeat(73),false],['72 UTF-8 bytes','अ'.repeat(24),true],
    ['73 UTF-8 bytes','अ'.repeat(24)+'a',false]
  ]){
    test(mode+' registration, reset and change agree at '+name,()=>{
      assert.equal(ui.getPasswordBytes(pw),Buffer.byteLength(pw,'utf8'));
      assert.equal(registerSchema.safeParse(registration(pw)).success,ok);
      assert.equal(resetPasswordSchema.safeParse(reset(pw)).success,ok);
      const errors=ui.validatePasswordChange({currentPassword:'some other value',newPassword:pw,confirmPassword:pw});
      assert.equal(Object.keys(errors).length===0,ok);
    });
  }
  test(mode+' confirmation mismatch',()=>{
    assert.equal(resetPasswordSchema.safeParse(reset('x'.repeat(16),'y'.repeat(16))).success,false);
  });
  test(mode+' new password minimum is independent of sign-in',()=>{
    assert.equal(loginSchema.safeParse({identifier:email,password:'a'.repeat(8)}).success,true);
    assert.equal(loginSchema.safeParse({identifier:email,password:''}).success,false);
    assert.equal(loginSchema.safeParse({identifier:email,password:'अ'.repeat(25)}).success,false);
  });
}
