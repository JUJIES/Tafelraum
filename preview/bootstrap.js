// Only loaded by the static preview. No lesson, preference or answer survives a reload.
{
  const room = location.pathname === '/room.html';
  const volcanoes = new URLSearchParams(location.search).get('lesson') === 'volcanoes'
    || (room && document.referrer && new URL(document.referrer).searchParams.get('lesson') === 'volcanoes');
  const language = volcanoes ? 'en' : 'de';
  document.documentElement.lang = language;
  const entries = new Map([
    ['tafelraum-ui-language-v1',language],
    ['surface-lab-archive-linked-v1','1'],
    ['tafelraum-active-class',volcanoes ? 'class-start' : 'class-8b'],
    ['surface-lab-active-lesson',volcanoes ? 'volcanoes' : 'lesson-water'],
  ]);
  if(!room) document.addEventListener('DOMContentLoaded',()=>{
    const bar=document.querySelector('#preview-bar');
    if(!bar)return;
    bar.innerHTML=volcanoes
      ? '<strong>Tafelraum · Live demo</strong><span>Changes stay in this tab.</span><a href="/guide.html" target="_blank" rel="noopener">Lesson guide</a><a href="/">Kondensation</a><a href="/?lesson=volcanoes">Reset</a>'
      : '<strong>Tafelraum · Mitmachen</strong><span>Tippe ins Arbeitsblatt oder klicke in der Präsentation auf „Weiter“.</span><a href="/kondensation.html" target="_blank" rel="noopener">Kurzanleitung</a><a href="/?lesson=volcanoes">Volcanoes</a><a href="/">Neu starten</a>';
  });
  const memory = {get length(){return entries.size},getItem:k=>entries.get(k)??null,setItem:(k,v)=>entries.set(String(k),String(v)),removeItem:k=>entries.delete(k),clear:()=>entries.clear(),key:i=>[...entries.keys()][i]??null};
  Object.defineProperty(window,'localStorage',{value:memory});
  Object.defineProperty(window,'sessionStorage',{value:memory});
}
// Catalogue reconciliation runs on startup. Acknowledge it in this tab only.
// Other non-read requests never leave the browser, including attempted uploads.
{
  const read=window.fetch.bind(window);
  let catalog=/* static catalogue */ null;
  window.fetch=async (input,options)=>{
    const address=new URL(typeof input==='string'|| input instanceof URL ? input : input.url,location.href);
    const method=(options?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    if(address.origin!==location.origin && !['blob:','data:'].includes(address.protocol))return Response.error();
    if(address.pathname==='/api/archive'){
      if(method==='PUT'){
        catalog={...catalog,catalog:JSON.parse(options.body).catalog};
        return Response.json(catalog);
      }
      if(method==='GET'&&catalog)return Response.json(catalog);
    }
    if(method!=='GET'&&method!=='HEAD')return Response.json({error:'This action is unavailable in the preview.'},{status:405});
    return read(input,options);
  };
}
