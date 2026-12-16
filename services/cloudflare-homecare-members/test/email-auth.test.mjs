import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeEmail,codeDigest,resetVerifiedPassword} from '../src/email-auth.mjs';
const env={EMAIL_ENABLED:'true',EMAIL_OTP_HMAC_KEY:'test-only-key-'.repeat(4)};
test('email normalization and malformed address rejection',()=>{
 assert.equal(normalizeEmail(' Test@Example.com '),'test@example.com');
 for(const email of ['','a@b','a b@example.com','a@@example.com'])assert.throws(()=>normalizeEmail(email));
});
test('OTP digest binds challenge and secret',()=>{
 const digest=codeDigest(env,'challenge-a','123456');
 assert.equal(digest.length,64);
 assert.notEqual(digest,codeDigest(env,'challenge-b','123456'));
 assert.notEqual(digest,codeDigest(env,'challenge-a','123457'));
 assert.notEqual(digest,codeDigest({...env,EMAIL_OTP_HMAC_KEY:'other-test-key-'.repeat(4)},'challenge-a','123456'));
 assert.throws(()=>codeDigest({},'challenge-a','123456'));
});
test('reset rejects non-reset or unbound challenge before database access',async()=>{
 for(const row of [{purpose:'signup',user_id:'u',credential_snapshot:'h'},{purpose:'reset',user_id:null,credential_snapshot:'h'},{purpose:'reset',user_id:'u'}])await assert.rejects(resetVerifiedPassword(env,row,'new-password'),{code:'invalid_code'});
});
