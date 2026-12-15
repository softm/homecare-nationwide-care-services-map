import test from 'node:test';
import assert from 'node:assert/strict';
import {sendEmail} from '../src/email-service.mjs';
const env={EMAIL_ENABLED:'true',RESEND_API_KEY:'test-placeholder',EMAIL_FROM:'Test <noreply@example.invalid>'};
const message={to:'test@example.invalid',subject:'Test',text:'Test'};
test('disabled transport does not send',async()=>{await assert.rejects(sendEmail({...env,EMAIL_ENABLED:'false'},message,()=>assert.fail('unexpected fetch')), /email_unavailable/);});
test('transport uses configured sender and returns provider id',async()=>{const result=await sendEmail(env,message,async(url,opts)=>{assert.equal(url,'https://api.resend.com/emails');assert.equal(opts.headers.Authorization,'Bearer test-placeholder');assert.deepEqual(JSON.parse(opts.body),{from:env.EMAIL_FROM,to:[message.to],subject:message.subject,text:message.text});return new Response(JSON.stringify({id:'mock-id'}),{status:200});});assert.equal(result.id,'mock-id');});
test('provider rejection is sanitized',async()=>{await assert.rejects(sendEmail(env,message,async()=>new Response('private provider details',{status:400})),/email_delivery_failed/);});
