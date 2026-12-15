// Shared transport. Never log credentials, recipients or message bodies.
export async function sendEmail(env,{to,subject,text},fetcher=fetch){
 if(env.EMAIL_ENABLED!=='true'||!env.RESEND_API_KEY||!env.EMAIL_FROM) throw new Error('email_unavailable');
 const response=await fetcher('https://api.resend.com/emails',{
  method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},
  body:JSON.stringify({from:env.EMAIL_FROM,to:[to],subject,text}),
  signal:AbortSignal.timeout(10000)
 });
 if(!response.ok) throw new Error('email_delivery_failed');
 const result=await response.json();
 if(typeof result.id!=='string'||!result.id) throw new Error('email_delivery_failed');
 return {id:result.id};
}
