import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors = {"Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods":"POST, OPTIONS"};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status, headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async req => {
  if(req.method === "OPTIONS") return new Response(null,{headers:cors});
  if(req.method !== "POST") return json({error:"Method not allowed"},405);
  try {
    const client = createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_ANON_KEY")!,{global:{headers:{Authorization:req.headers.get("Authorization") || ""}}});
    const {data:{user},error} = await client.auth.getUser();
    if(error || !user) return json({error:"Sign in required"},401);
    const {data:profile} = await client.from("profiles").select("org_id").eq("id",user.id).single();
    if(!profile?.org_id) return json({error:"Company membership required"},403);
    const key = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("SUPPLIER_QUOTE_FROM");
    if(!key || !from) return json({error:"Supplier email delivery is not configured"},503);
    const {to,subject,message,filename,pdf,requestId} = await req.json();
    if(typeof to !== "string" || !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(to) || to.length>254 ||
      typeof subject !== "string" || !subject.trim() || subject.length>200 || /[\r\n]/.test(subject) ||
      typeof message !== "string" || message.length>10000 ||
      typeof filename !== "string" || !/^[\w.-]+\.pdf$/i.test(filename) ||
      typeof pdf !== "string" || pdf.length>10000000 || !pdf.startsWith("JVBERi0") || !/^[A-Za-z0-9+/]+={0,2}$/.test(pdf) ||
      typeof requestId !== "string" || !/^[a-f0-9-]{36}$/i.test(requestId)) return json({error:"Invalid email or PDF attachment"},400);
    const response = await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":profile.org_id+"/"+user.id+"/"+requestId},body:JSON.stringify({from,to:[to],subject,text:message,reply_to:user.email,attachments:[{filename,content:pdf}]})});
    const result = await response.json();
    if(!response.ok || !result.id) return json({error:"Email provider did not accept the request. Retry using the same request."},502);
    return json({id:result.id,status:"submitted"});
  } catch { return json({error:"Unable to submit email"},500); }
});
