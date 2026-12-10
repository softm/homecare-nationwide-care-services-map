/* SOFTM-ROUTE-REPORT 날짜:20261206 : 현재 탐색 결과를 기기 안에서 PNG·PDF로 저장 */
(function(root){
'use strict';
const icons={report:'M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7 M9 16h7',compare:'M4 4h6v16H4z M14 4h6v16h-6z',route:'M5 5h9a5 5 0 0 1 0 10H9 M12 12l-3 3 3 3',image:'M3 3h18v18H3z M3 17l6-6 4 4 3-3 5 5',pdf:'M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7 M9 16h5'};
function icon(name){return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name]||icons.report}"/></svg>`;}
// SOFTM-REPORT-TILES 날짜:20261211 : 실제 표시한 네이버 지도 타일과 동일한 경계에 경로를 투영해 PNG·PDF에 함께 저장.
async function routeMap(result,options={}){
 const map=options.map,host=document.getElementById('naverMap');
 if(!map||!host?.clientWidth)throw new Error('지도를 표시한 뒤 보고서를 다시 만들어 주세요.');
 const valid=p=>Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1]);
 const path=(result.path||[]).filter(valid);if(path.length<2)throw new Error('경로를 다시 탐색해 주세요.');
 const markers=[{point:result.origin.point,label:'출발'},...result.stops.map((stop,i)=>({point:stop.point,label:String(i+1)}))];
 options.fit?.([...path.map(([lng,lat])=>({lng,lat})),...markers.map(m=>m.point)]);
 const visibleTiles=()=>{const box=host.getBoundingClientRect();return [...host.querySelectorAll('img')].filter(img=>{const r=img.getBoundingClientRect();return img.naturalWidth>=128&&img.naturalHeight>=128&&r.width>=128&&r.height>=128&&r.right>box.left&&r.left<box.right&&r.bottom>box.top&&r.top<box.bottom&&getComputedStyle(img).visibility!=='hidden'&&getComputedStyle(img).display!=='none';});};
 let previous='',stable=0,tiles=[];
 for(let attempt=0;attempt<80;attempt++){
  await new Promise(resolve=>setTimeout(resolve,100));tiles=visibleTiles();
  const signature=tiles.map(img=>{const r=img.getBoundingClientRect();return [img.currentSrc||img.src,r.x,r.y,r.width,r.height].join(',');}).join('|');
  const box=host.getBoundingClientRect(),pending=[...host.querySelectorAll('img')].some(img=>{const r=img.getBoundingClientRect();return r.width>=128&&r.height>=128&&r.right>box.left&&r.left<box.right&&r.bottom>box.top&&r.top<box.bottom&&(!img.complete||!img.naturalWidth);});
  stable=!pending&&signature&&signature===previous?stable+1:0;previous=signature;if(stable>=4)break;
 }
 if(!tiles.length||stable<4)throw new Error('지도 이미지가 아직 준비되지 않았습니다. 지도가 모두 표시된 후 다시 시도해 주세요.');
 const box=host.getBoundingClientRect(),bounds=map.getBounds(),sw=bounds.getSW(),ne=bounds.getNE();
 const snapshots=tiles.map(img=>({src:img.currentSrc||img.src,rect:img.getBoundingClientRect()}));
 let images=[];
 try{
  images=await Promise.all(snapshots.map(async tile=>{
   const image=new Image();image.crossOrigin='anonymous';
   await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('timeout')),10000);image.onload=()=>{clearTimeout(timer);resolve();};image.onerror=()=>{clearTimeout(timer);reject(new Error('tile'));};image.src=tile.src;});return {...tile,image};
  }));
 }catch{throw new Error('지도 이미지를 불러오지 못했습니다. 네트워크 연결을 확인한 뒤 다시 시도해 주세요.');}
 const width=976,height=620,footer=30,scale=Math.min(width/box.width,(height-footer)/box.height),dx=(width-box.width*scale)/2,dy=(height-footer-box.height*scale)/2;
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const g=canvas.getContext('2d');g.fillStyle='#eff5f2';g.fillRect(0,0,width,height);
 g.save();g.beginPath();g.rect(dx,dy,box.width*scale,box.height*scale);g.clip();
 images.forEach(({image,rect})=>g.drawImage(image,dx+(rect.left-box.left)*scale,dy+(rect.top-box.top)*scale,rect.width*scale,rect.height*scale));
 const mercator=lat=>Math.log(Math.tan(Math.PI/4+lat*Math.PI/360)),north=mercator(ne.lat()),south=mercator(sw.lat());
 const point=([lng,lat])=>[dx+(lng-sw.lng())/(ne.lng()-sw.lng())*box.width*scale,dy+(north-mercator(lat))/(north-south)*box.height*scale];
 function road(color,w){g.beginPath();path.forEach((p,i)=>{const [x,y]=point(p);i?g.lineTo(x,y):g.moveTo(x,y);});g.strokeStyle=color;g.lineWidth=w;g.lineJoin='round';g.lineCap='round';g.stroke();}road('#fff',10);road('#175cb5',6);
 markers.forEach((m,i)=>{const [x,y]=point([m.point.lng,m.point.lat]);g.beginPath();g.arc(x,y,i===0?24:20,0,Math.PI*2);g.fillStyle=i===0?'#173f6b':'#176c58';g.fill();g.lineWidth=3;g.strokeStyle='#fff';g.stroke();g.font='bold 20px sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillStyle='#fff';g.fillText(m.label,x,y);});g.restore();
 g.textAlign='left';g.textBaseline='alphabetic';g.font='16px sans-serif';g.fillStyle='#24493b';g.fillText('© NAVER Corp. · 실제 탐색 경로 · 번호는 방문 순서',16,height-9);
 try{canvas.toDataURL('image/png');}catch{throw new Error('지도 이미지 저장이 제한되었습니다. 다시 시도해 주세요.');}
 return canvas;
}
async function pages(result,rows,options={}){
 await document.fonts.ready;
 const output=[];let c,ctx,y;
 function page(){c=document.createElement('canvas');c.width=1120;c.height=1584;ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='#176c58';ctx.fillRect(0,0,c.width,12);y=82;output.push(c);}
 function line(value,{size=26,bold=false,color='#273d36'}={}){
  ctx.font=`${bold?700:400} ${size}px Pretendard, sans-serif`;let text='';const lines=[];
  for(const ch of String(value??'')){if(ch==='\n'||ctx.measureText(text+ch).width>976){lines.push(text);text=ch==='\n'?'':ch;}else text+=ch;}lines.push(text);
  for(const row of lines){if(y+size*1.6>1480){page();ctx.font=`${bold?700:400} ${size}px Pretendard, sans-serif`;}ctx.fillStyle=color;ctx.fillText(row,72,y);y+=size*1.6;}
 }
 page();line(options.title||(result?'돌봄한눈 · 방문 경로 보고서':'돌봄한눈 · 담은기관 보고서'),{size:40,bold:true});line(new Date().toLocaleString('ko-KR'),{size:20,color:'#65776f'});y+=24;
 if(!result){
  if(options.lines)options.lines.forEach(text=>line(text,{size:24}));
  else{line(`담은 기관 ${rows.length}곳`,{size:30,bold:true});rows.forEach((row,i)=>{line(`${i+1}. ${row.n}`,{bold:true});line(row.a||'주소 미확인',{size:23});line(`전화: ${row.tel||row.phone||'미확인'} · 평가: ${row.g||row.ev?.grade||'미확인'}`,{size:23});y+=20;});line('경로 미탐색 · 거리와 예상 시간은 포함하지 않습니다.',{size:21,color:'#65776f'});}return output;
 }
 line(`${(result.distance/1000).toFixed(1)} km · 약 ${Math.round(result.duration/60000)}분 · ${result.stops.length}곳 방문`,{size:32,bold:true});line(`출발: ${result.origin.label}`);y+=20;
 line('방문 경로 지도',{size:30,bold:true});
 const map=await routeMap(result,options);if(y+map.height>1480)page();ctx.drawImage(map,72,y);y+=map.height+48;
 line('방문 순서',{size:30,bold:true});
 result.stops.forEach((stop,i)=>{const row=rows.find(row=>String(row.i)===String(stop.id));line(`${i+1}. ${stop.name}`,{bold:true});if(row?.a)line(row.a,{size:23,color:'#65776f'});y+=14;});
 if(result.optimization?.requested){y+=14;line(result.optimization.changed?'최적경로 적용 · 방문 순서 변경':'최적경로 적용 · 방문 순서 유지',{bold:true});if(result.optimization.changed){line('변경 전: '+result.optimization.before.map(x=>x.name).join(' → '),{size:23});line('변경 후: '+result.optimization.after.map(x=>x.name).join(' → '),{size:23});}}
 y+=20;line('자동차 경로 기준의 예상 거리·시간입니다. 실제 교통상황에 따라 달라질 수 있습니다.',{size:21,color:'#65776f'});
 output.forEach((canvas,i)=>{const g=canvas.getContext('2d');g.font='20px sans-serif';g.fillStyle='#65776f';g.fillText(`돌봄한눈 · ${i+1} / ${output.length}`,72,1536);});return output;
}
function pdf(images){
 const enc=new TextEncoder(),parts=[],offsets=[0];let length=0;const add=x=>{const data=typeof x==='string'?enc.encode(x):x;parts.push(data);length+=data.length;};
 const object=(id,data)=>{offsets[id]=length;add(`${id} 0 obj\n`);add(data);add('\nendobj\n');};
 add('%PDF-1.4\n');object(1,'<< /Type /Catalog /Pages 2 0 R >>');object(2,`<< /Type /Pages /Count ${images.length} /Kids [${images.map((_,i)=>`${3+i*3} 0 R`).join(' ')}] >>`);
 images.forEach((canvas,i)=>{const id=3+i*3;object(id,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im ${id+1} 0 R >> >> /Contents ${id+2} 0 R >>`);const raw=atob(canvas.toDataURL('image/jpeg',.94).split(',')[1]),bytes=Uint8Array.from(raw,ch=>ch.charCodeAt(0));offsets[id+1]=length;add(`${id+1} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`);add(bytes);add('\nendstream\nendobj\n');const stream='q 595.28 0 0 841.89 0 0 cm /Im Do Q';object(id+2,`<< /Length ${enc.encode(stream).length} >>\nstream\n${stream}\nendstream`);});
 const start=length;add(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);for(const offset of offsets.slice(1))add(`${String(offset).padStart(10,'0')} 00000 n \n`);add(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`);return new Blob(parts,{type:'application/pdf'});
}
async function download(result,rows,format,options){const sheets=await pages(result,rows,options);let blob;if(format==='pdf')blob=pdf(sheets);else{const c=document.createElement('canvas');c.width=1120;c.height=1584*sheets.length;const ctx=c.getContext('2d');sheets.forEach((page,i)=>ctx.drawImage(page,0,i*1584));blob=await new Promise(resolve=>c.toBlob(resolve,'image/png'));}if(!blob)throw new Error('파일을 만들지 못했습니다.');const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`돌봄한눈_방문보고서_${new Date().toISOString().slice(0,10)}.${format}`;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}
// SOFTM-REPORT-MAP 날짜:20261210 : 로드된 지도 타일을 복사해 실제 지도와 경로를 브라우저 PDF에 유지
function printReport(result,rows){
 const map=document.getElementById('naverMap');if(!map||!map.clientWidth)throw new Error('지도를 표시한 뒤 보고서를 열어 주세요.');
 const report=window.open('','_blank');if(!report)throw new Error('보고서 창을 열도록 팝업을 허용해 주세요.');
 report.opener=null;const doc=report.document;doc.title='돌봄한눈 방문 경로 보고서';
 const style=doc.createElement('style');style.textContent='body{font:16px sans-serif;margin:24px;color:#173f36}h1{font-size:24px}.report-map{position:relative;overflow:hidden;break-inside:avoid;max-width:100%}button{padding:12px 20px}@media print{button{display:none}body{margin:0}@page{size:A4 landscape;margin:12mm}}';doc.head.append(style);
 const title=doc.createElement('h1');title.textContent='돌봄한눈 · 방문 경로 보고서';doc.body.append(title);
 const button=doc.createElement('button');button.textContent='PDF로 저장 / 인쇄';button.onclick=()=>report.print();doc.body.append(button);
 const description=doc.createElement('p');description.textContent=`출발: ${result.origin.label} · ${(result.distance/1000).toFixed(1)}km · 약 ${Math.round(result.duration/60000)}분`;doc.body.append(description);
 const clone=map.cloneNode(true),sources=[map,...map.querySelectorAll('*')],targets=[clone,...clone.querySelectorAll('*')];
 sources.forEach((source,index)=>{const target=targets[index],computed=getComputedStyle(source);for(const key of computed)target.style.setProperty(key,computed.getPropertyValue(key));target.removeAttribute('id');if(source.tagName==='IMG'&&source.complete&&source.naturalWidth){const tile=doc.createElement('canvas');tile.width=source.naturalWidth;tile.height=source.naturalHeight;tile.style.cssText=target.style.cssText;tile.getContext('2d').drawImage(source,0,0);target.replaceWith(tile);}else if(source.tagName==='IMG'){target.src=source.currentSrc||source.src;target.loading='eager';}if(source.tagName==='CANVAS'){target.width=source.width;target.height=source.height;target.getContext('2d')?.drawImage(source,0,0);}});
 const scale=Math.min(1,976/map.clientWidth,520/map.clientHeight),frame=doc.createElement('div');frame.className='report-map';frame.style.width=`${map.clientWidth*scale}px`;frame.style.height=`${map.clientHeight*scale}px`;clone.style.cssText+=`;position:absolute;left:0;top:0;width:${map.clientWidth}px;height:${map.clientHeight}px;max-height:none;transform:scale(${scale});transform-origin:top left;`;frame.append(clone);doc.body.append(frame);
 const list=doc.createElement('ol');result.stops.forEach(stop=>{const item=doc.createElement('li');item.textContent=stop.name;list.append(item);});doc.body.append(list);
 const credit=doc.createElement('p');credit.textContent='지도: NAVER · 현재 탐색 경로 · '+new Date().toLocaleString('ko-KR');doc.body.append(credit);doc.close();
}
function open(result,rows,options={}){const dialog=document.createElement('dialog');dialog.className='care-report-dialog';dialog.innerHTML=`<h2>${options.title||(result?'방문 경로 보고서':'담은기관 보고서')}</h2><p>${options.lines?'선택한 기관의 비교 정보를 저장합니다.':result?'경로 지도·출발지·방문 순서·예상 거리와 시간을 저장합니다.':'담은 기관 정보를 저장합니다.'}</p><div><button data-format="png">${icon('image')}이미지 다운로드</button><button data-format="pdf">${icon('pdf')}PDF 다운로드</button></div><p role="status"></p><button data-close>닫기</button>`;document.body.append(dialog);dialog.querySelector('[data-close]').onclick=()=>dialog.close();dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.querySelectorAll('[data-format]').forEach(button=>button.onclick=async()=>{if(dialog.dataset.busy)return;dialog.dataset.busy='true';const status=dialog.querySelector('[role="status"]');status.textContent='보고서를 만들고 있습니다…';try{await download(result,rows,button.dataset.format,options);status.textContent='다운로드 파일을 만들었습니다.';}catch(error){status.textContent=error.message;}finally{delete dialog.dataset.busy;}});dialog.showModal();}
root.CareRouteReport={open,pages,pdf,icon,routeMap,printReport};
})(globalThis);
