import {launchIsolated} from './material-browser.mjs';

// Run the fixed raster operations in a blank renderer. No document, markup,
// URL or code supplied by the agent is evaluated.
export async function raster(images, options, signal, root, workspace) {
  signal.throwIfAborted();
  const browser = await launchIsolated(root, workspace, {width:800,height:600});
  const stop = () => void browser.close().catch(() => {});
  const active = AbortSignal.any([signal, AbortSignal.timeout(30000)]);
  active.addEventListener('abort', stop, {once:true});
  try {
    active.throwIfAborted();
    const page = await browser.newPage();
    return await page.evaluate(processImages, {images, options});
  } catch (error) {
    signal.throwIfAborted();
    throw Error(error.message.match(/Bildwerkzeug: [^\n]+/)?.[0] ?? 'Bild konnte nicht lokal verarbeitet werden.');
  } finally {
    active.removeEventListener('abort', stop);
    await browser.close();
  }
}

export async function processImages({images, options: o}) {
  const fail = message => { throw Error('Bildwerkzeug: ' + message); };
  const integer = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;
  const canvas = (w,h) => {
    if (!integer(w,1,8192) || !integer(h,1,8192) || w*h > 16000000) fail('Bildgröße prüfen.');
    return new OffscreenCanvas(w,h).getContext('2d', {willReadFrequently:true});
  };
  const box = (x,y,width,height) => ({x,y,width,height});
  // Map the unit square back to a photographed quadrilateral. Sampling the
  // source for each output pixel avoids gaps. The optional scan worker is
  // outside the agent sandbox and is not required for this operation.
  function rectify(source, corners) {
    const {width:w, height:h}=source;
    const points=corners.map(({x,y})=>({x:x*(w-1),y:y*(h-1)}));
    const [a,b,c,d]=points;
    for (let i=0;i<4;i++) {
      const p=points[i], q=points[(i+1)%4], r=points[(i+2)%4];
      if ((q.x-p.x)*(r.y-q.y)-(q.y-p.y)*(r.x-q.x)<1) fail('Vier konvexe Ecken im Uhrzeigersinn benötigt.');
    }
    const distance=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y);
    const width=1+Math.round(Math.max(distance(a,b),distance(c,d)));
    const height=1+Math.round(Math.max(distance(a,d),distance(b,c)));
    const target=canvas(width,height);
    const original=canvas(w,h);
    original.drawImage(source,0,0);
    const data=original.getImageData(0,0,w,h).data;
    const frame=target.createImageData(width,height);
    const dx=b.x-c.x, dy=b.y-c.y, ex=d.x-c.x, ey=d.y-c.y;
    const sx=a.x-b.x+c.x-d.x, sy=a.y-b.y+c.y-d.y;
    const determinant=dx*ey-ex*dy;
    const g=(sx*ey-ex*sy)/determinant, k=(dx*sy-sx*dy)/determinant;
    for (let row=0;row<height;row++) {
      const v=row/(height-1);
      for (let col=0;col<width;col++) {
        const u=col/(width-1), z=1+g*u+k*v;
        const x=Math.max(0,Math.min(w-1,(a.x*(1-u-v)+b.x*(1+g)*u+d.x*(1+k)*v)/z));
        const y=Math.max(0,Math.min(h-1,(a.y*(1-u-v)+b.y*(1+g)*u+d.y*(1+k)*v)/z));
        const ix=Math.floor(x), iy=Math.floor(y), fx=x-ix, fy=y-iy;
        const i=(iy*w+ix)*4, right=ix+1<w?4:0, down=iy+1<h?w*4:0;
        for (let channel=0;channel<4;channel++) {
          const j=i+channel;
          frame.data[(row*width+col)*4+channel]=(1-fy)*((1-fx)*data[j]+fx*data[j+right])
            +fy*((1-fx)*data[j+down]+fx*data[j+down+right]);
        }
      }
    }
    target.putImageData(frame,0,0);
    return target.canvas;
  }

  const files = [];
  let pixels = 0, bytes = 0;
  const count=o.action==='sheet' ? 1 : images.length*(o.regions?.length ?? (o.columns??1)*(o.rows??1));
  const across=Math.ceil(Math.sqrt(count));
  const cell=Math.floor(960/across);
  let proof=o.preview && count>1 ? canvas(across*cell, Math.ceil(count/across)*cell) : undefined;
  async function encode(canvas) {
    const blob=await canvas.convertToBlob({type:'image/png'});
    if (blob.size>16777216) fail('PNG zu groß. Kleinere Ausgabe wählen.');
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result.split(',')[1]);
      reader.onerror=reject;
      reader.readAsDataURL(blob);
    });
  }
  async function emit(ctx) {
    const {width:w, height:h} = ctx.canvas;
    pixels += w*h;
    if (pixels > 24000000) fail('Bitte weniger Ausschnitte auf einmal.');
    const frame = ctx.getImageData(0,0,w,h);
    const d = frame.data;
    // Flood only from the border. White details inside closed contours stay intact.
    if (o.clearBorder !== undefined) {
      const tolerance = o.clearBorder;
      if (!integer(tolerance,0,255)) fail('Weißtoleranz 0–255 wählen.');
      const queue = new Uint32Array(w*h), seen = new Uint8Array(w*h);
      let end = 0;
      function visit(i) {
        if (seen[i]) return;
        seen[i] = 1;
        const p = i*4;
        if (d[p+3] && Math.min(d[p],d[p+1],d[p+2]) < 255-tolerance) return;
        d[p+3] = 0;
        queue[end++] = i;
      }
      for (let x=0;x<w;x++) { visit(x); visit((h-1)*w+x); }
      for (let y=0;y<h;y++) { visit(y*w); visit((y+1)*w-1); }
      for (let k=0;k<end;k++) {
        const i = queue[k];
        if (i%w) visit(i-1);
        if (i%w<w-1) visit(i+1);
        if (i>=w) visit(i-w);
        if (i+w<w*h) visit(i+w);
      }
      ctx.putImageData(frame,0,0);
    }
    let visible=0, clear=0, partial=0, left=w, top=h, right=-1, bottom=-1;
    let sum=0, squares=0, gradient=0, pairs=0;
    for (let i=0;i<d.length;i+=4) {
      if (!d[i+3]) { clear++; continue; }
      if (d[i+3]<255) partial++;
      const x=i/4%w, y=Math.floor(i/4/w);
      left=Math.min(left,x); top=Math.min(top,y); right=Math.max(right,x); bottom=Math.max(bottom,y);
      const luma = (d[i]*.299+d[i+1]*.587+d[i+2]*.114);
      sum+=luma; squares+=luma*luma; visible++;
      d[i]=luma;
      if (x && d[i-1]) { gradient+=Math.abs(d[i]-d[i-4]); pairs++; }
      if (y && d[i-4*w+3]) { gradient+=Math.abs(d[i]-d[i-4*w]); pairs++; }
    }
    if (!visible) fail('Ausschnitt ist vollständig transparent.');
    const bounds=box(left,top,right-left+1,bottom-top+1);
    let output=ctx.canvas;
    if (o.trim) {
      const cut=canvas(bounds.width,bounds.height);
      cut.drawImage(output,-left,-top);
      output=cut.canvas;
    }
    const file={width:output.width,height:output.height,sourceFrame:{width:w,height:h,clear,partial,bounds},
      luminanceStdDev:+Math.sqrt(Math.max(0,squares/visible-(sum/visible)**2)).toFixed(2),
      meanAdjacentContrast:+(gradient/Math.max(1,pairs)).toFixed(2)};
    if (o.printWidthMm) file.ppi=Math.round(output.width*25.4/o.printWidthMm);
    if (o.action !== 'inspect') {
      file.png=await encode(output);
      bytes+=file.png.length;
      if (bytes>44*1024*1024) fail('Ausgabe zu groß. Weniger Bilder gleichzeitig wählen.');
    }
    if (o.preview && count===1) {
      // Keep (0,0) at the image origin so the preview doubles as a crop reference.
      const scale=Math.min(1,1400/Math.max(output.width,output.height));
      const width=Math.max(1,Math.round(output.width*scale));
      const height=Math.max(1,Math.round(output.height*scale));
      proof=canvas(width,height);
      proof.drawImage(output,0,0,width,height);
      file.previewSize={width,height};
    } else if (proof) {
      const col=files.length%across, row=Math.floor(files.length/across);
      const scale=Math.min((cell-16)/output.width,(cell-24)/output.height,1);
      proof.fillStyle='#dedede';
      proof.fillRect(col*cell,row*cell,cell,cell);
      proof.drawImage(output,col*cell+(cell-output.width*scale)/2,row*cell+18,output.width*scale,output.height*scale);
      proof.fillStyle='black';
      proof.font='14px sans-serif';
      proof.fillText(String(files.length+1),col*cell+5,row*cell+15);
    }
    files.push(file);
  }

  let total=0;
  const sources=[];
  for (const encoded of images) {
    const data=Uint8Array.fromBase64(encoded);
    const source=await createImageBitmap(new Blob([data]), {imageOrientation:'from-image'});
    total+=source.width*source.height;
    if (source.width>8192 || source.height>8192 || source.width*source.height>16000000 || total>24000000) fail('Zu viele Bildpunkte.');
    sources.push(o.corners ? rectify(source,o.corners) : source);
  }
  if (o.action==='compare') {
    const [a,b]=sources;
    if (!b || a.width!==b.width || a.height!==b.height) fail('Vergleich benötigt zwei gleich große Bilder.');
    const ctx=canvas(a.width,a.height);
    function rgba(source) {
      ctx.clearRect(0,0,a.width,a.height);
      ctx.drawImage(source,0,0);
      return new Uint32Array(ctx.getImageData(0,0,a.width,a.height).data.buffer);
    }
    const first=rgba(a), second=rgba(b);
    let changed=0, left=a.width, top=a.height, right=-1, bottom=-1;
    for (let i=0;i<first.length;i++) if (first[i]!==second[i]) {
      changed++;
      const x=i%a.width,y=Math.floor(i/a.width);
      left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);
    }
    return {changed,bounds:changed ? box(left,top,right-left+1,bottom-top+1) : null};
  }
  if (o.action==='sheet') {
    const columns=o.columns ?? Math.ceil(Math.sqrt(sources.length));
    const w=o.width ?? Math.max(...sources.map(s=>s.width));
    const h=o.height ?? Math.max(...sources.map(s=>s.height));
    const pad=o.padding ?? 0;
    const ctx=canvas(columns*w,Math.ceil(sources.length/columns)*h);
    if (2*pad>=Math.min(w,h)) fail('Rand größer als Zelle.');
    sources.forEach((s,i)=>{
      const scale=Math.min((w-2*pad)/s.width,(h-2*pad)/s.height);
      ctx.drawImage(s,i%columns*w+(w-s.width*scale)/2,Math.floor(i/columns)*h+(h-s.height*scale)/2,
        s.width*scale,s.height*scale);
    });
    await emit(ctx);
  } else for (const source of sources) {
    const {width:w,height:h}=source;
    const rows=o.rows ?? 1, columns=o.columns ?? 1;
    const boxes=o.regions ?? Array.from({length:rows*columns},(_,i)=>{
      const x=i%columns,y=Math.floor(i/columns);
      const edgeX=n=>Math.round(n*w/columns), edgeY=n=>Math.round(n*h/rows);
      return box(edgeX(x),edgeY(y),edgeX(x+1)-edgeX(x),edgeY(y+1)-edgeY(y));
    });
    for (const {x,y,width,height} of boxes) {
      if (!integer(x,0,w-1)||!integer(y,0,h-1)||!integer(width,1,w-x)||!integer(height,1,h-y)) fail('Ausschnitt liegt außerhalb des Bildes.');
      const angle=(o.rotate ?? 0)*Math.PI/180;
      // Preserve the full frame for small deskew angles as well as right angles.
      const sin=Math.abs(Math.sin(angle)), cos=Math.abs(Math.cos(angle));
      const frameWidth=Math.ceil(width*cos+height*sin-1e-8);
      const frameHeight=Math.ceil(height*cos+width*sin-1e-8);
      const ratio=frameWidth/frameHeight;
      const dw=o.width ?? (o.height ? Math.round(o.height*ratio) : frameWidth);
      const dh=o.height ?? Math.round(dw/ratio);
      const ctx=canvas(dw,dh);
      ctx.imageSmoothingQuality='high';
      ctx.translate(dw/2,dh/2);
      ctx.scale((o.mirror?-1:1)*dw/frameWidth,dh/frameHeight);
      ctx.rotate(angle);
      ctx.filter='contrast('+(o.contrast ?? 1)+') brightness('+(o.brightness ?? 1)+')';
      // Resampling a source rectangle can blend pixels from the next cell.
      // Give transformed crops their own edges before applying the filter.
      const crop=(width!==w || height!==h) && (angle || dw!==width || dh!==height)
        ? await createImageBitmap(source,x,y,width,height) : null;
      try {
        ctx.drawImage(crop ?? source,crop ? 0 : x,crop ? 0 : y,width,height,-width/2,-height/2,width,height);
      } finally {
        crop?.close();
      }
      await emit(ctx);
    }
  }
  return {files,...(proof && {preview:await encode(proof.canvas)})};
}
