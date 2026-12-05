// Narrow loopback-only settings. Only presence is readable, never the stored key.
const presence=({supported,configured})=>({supported:supported===true,configured:supported===true&&configured===true});
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
export function createPersonalAiSettings(keyStore, {isTeacher} = {}){
 return async(req,res)=>{
  if(new URL(req.url,'http://local').pathname!=='/api/settings/sentence-check')return false;
  const host=req.headers.host??'';const origin=req.headers.origin;
  if(!/^(?:127\.0\.0\.1|localhost)(?::[0-9]+)?$/.test(host)||req.headers['sec-fetch-site']==='cross-site'||(origin&&origin!==`http://${host}`)||(req.method!=='GET'&&origin!==`http://${host}`)){
   json(res,403,{error:'Nur in den lokalen Tafelraum-Einstellungen verfügbar.'});return true;
  }
  try{
   // Same origin alone cannot distinguish the local Room from the teacher.
   if(!isTeacher || (req.method!=='PUT' && await isTeacher(req,'')!==true)){json(res,403,{error:'Nur in der Lehreransicht verfügbar.'});return true;}
   if(req.method==='GET'){json(res,200,presence(await keyStore.status()));return true;}
   if(!['PUT','DELETE'].includes(req.method)){json(res,405,{error:'Aktion nicht verfügbar.'});return true;}
   if(req.method==='DELETE'){json(res,200,presence(await keyStore.remove()));return true;}
   if(req.headers['content-type']?.split(';')[0]!=='application/json'){json(res,415,{error:'JSON erforderlich.'});return true;}
   const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>1024){json(res,413,{error:'Eingabe zu lang.'});return true;}chunks.push(chunk);}
   const body=Buffer.concat(chunks).toString('utf8');
   let data;try{data=JSON.parse(body);}catch{json(res,400,{error:'Ungültige Eingabe.'});return true;}
   if(!data||Object.keys(data).join(',')!=='key'||typeof data.key!=='string'){json(res,400,{error:'Ungültige Eingabe.'});return true;}
   if(await isTeacher(req,body)!==true){json(res,403,{error:'Nur in der Lehreransicht verfügbar.'});return true;}
   json(res,200,presence(await keyStore.save(data.key.trim())));
  }catch(error){json(res,error.status===400?400:503,{error:error.status===400?'Bitte einen vollständigen OpenAI-API-Key eingeben.':'Der macOS-Schlüsselbund ist nicht erreichbar. Bitte erneut versuchen.'});}
  return true;
 };
}
