import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors = {"Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version", "Access-Control-Allow-Methods":"POST, OPTIONS", "Access-Control-Max-Age":"86400", "Vary":"Origin"};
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
    const body = await req.json();
    const admin = createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    if(body.action === "refresh") {
      const {data:rows,error:readError} = await admin.from("supplier_quote_emails").select("id,provider_id").eq("org_id",profile.org_id).not("provider_id","is",null).order("created_at",{ascending:false}).limit(10);
      if(readError) return json({error:"Cannot load delivery history"},500);
      let updated=0, failed=0;
      for(const row of rows || []) {
        const response = await fetch("https://api.resend.com/emails/"+encodeURIComponent(row.provider_id),{headers:{Authorization:"Bearer "+key}});
        if(!response.ok) { failed++; if(response.status===429) break; continue; }
        const email = await response.json();
        const allowed = ["sent","delivered","opened","clicked","bounced","complained","delivery_delayed","failed","scheduled","canceled"];
        if(allowed.includes(email.last_event)) {
          const {error} = await admin.from("supplier_quote_emails").update({status:email.last_event}).eq("id",row.id).eq("org_id",profile.org_id);
          if(error) failed++; else updated++;
        }
        await new Promise(resolve=>setTimeout(resolve,600));
      }
      return json({updated,failed});
    }
    const {to,subject,message,filename,pdf,requestId} = body;
    if(typeof to !== "string" || !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(to) || to.length>254 ||
      typeof subject !== "string" || !subject.trim() || subject.length>200 || /[\r\n]/.test(subject) ||
      typeof message !== "string" || message.length>10000 ||
      typeof filename !== "string" || !/^[\w.-]+\.pdf$/i.test(filename) ||
      typeof pdf !== "string" || pdf.length>10000000 || !pdf.startsWith("JVBERi0") || !/^[A-Za-z0-9+/]+={0,2}$/.test(pdf) ||
      typeof requestId !== "string" || !/^[a-f0-9-]{36}$/i.test(requestId)) return json({error:"Invalid email or PDF attachment"},400);
    const {data: reservation,error: reserveError} = await admin.rpc("reserve_supplier_quote",{p_id:requestId,p_org:profile.org_id,p_sender:user.id,p_recipient:to,p_subject:subject,p_message:message,p_filename:filename,p_pdf:pdf});
    if(reserveError || !reservation) return json({error:"Unable to reserve send; check request or hourly limit"},429);
    if(reservation.provider_id) return json({id:reservation.provider_id,status:reservation.status});
    if(Date.now()-Date.parse(reservation.created_at)>23*3600000) return json({error:"Expired request; check delivery before sending again"},409);
    const response = await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":profile.org_id+"/"+user.id+"/"+requestId},body:JSON.stringify({from,to:[to],subject,text:message,reply_to:user.email,attachments:[{filename,content:pdf}]})});
    const result = await response.json().catch(() => ({}));
    if(!response.ok || !result.id) {
      console.error("send-supplier-quote provider rejection", { status: response.status, name: result?.name, message: result?.message });
      return json({error: response.status === 401 || response.status === 403 ? "Email provider credentials or sender authorization were rejected. Check the Resend API key and verified sender." : response.status === 422 ? "Email provider rejected the recipient, sender, or PDF attachment. Verify the recipient and SUPPLIER_QUOTE_FROM sender." : "Email provider did not accept the request. Check Resend configuration and retry using the same request."},502);
    }
    const {error:saveError} = await admin.from("supplier_quote_emails").update({provider_id:result.id,status:"submitted"}).eq("id",requestId).eq("org_id",profile.org_id);
    if(saveError) return json({error:"Provider accepted request but history update failed; retry same request"},503);
    return json({id:result.id,status:"submitted"});
  } catch { return json({error:"Unable to submit email"},500); }
});
