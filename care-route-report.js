/* SOFTM-ROUTE-REPORT 날짜:20261206 : 현재 탐색 결과를 기기 안에서 PNG·PDF로 저장 */
(function(root){
'use strict';
const icons={report:'M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7 M9 16h7',compare:'M4 4h6v16H4z M14 4h6v16h-6z',route:'M5 5h9a5 5 0 0 1 0 10H9 M12 12l-3 3 3 3',image:'M3 3h18v18H3z M3 17l6-6 4 4 3-3 5 5',pdf:'M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7 M9 16h5'};
function icon(name){return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name]||icons.report}"/></svg>`;}
// 탐색 API의 실제 도로 경로 좌표를 투영한 보고서용 지도(배경 타일 없음).
function routeMap(result){
 const valid=p=>Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<=180&&Math.abs(p[1])<85;
 const path=(result.path||[]).filter(valid);
 if(path.length<2)throw new Error('경로 지도 좌표가 없습니다. 경로를 다시 탐색해 주세요.');
 const project=p=>[p[0]*Math.PI/180,Math.log(Math.tan(Math.PI/4+p[1]*Math.PI/360))];
 const markers=[{point:result.origin.point,label:'출발'},...result.stops.map((stop,i)=>({point:stop.point,label:String(i+1)}))].map(m=>({...m,coord:[m.point?.lng,m.point?.lat]})).filter(m=>valid(m.coord));
 const coords=[...path,...markers.map(m=>m.coord)].map(project);
 let west=Infinity,east=-Infinity,south=Infinity,north=-Infinity;for(const [x,y] of coords){west=Math.min(west,x);east=Math.max(east,x);south=Math.min(south,y);north=Math.max(north,y);}
 const width=976,height=620,pad=65,scale=Math.min((width-2*pad)/Math.max(east-west,.000001),(height-2*pad)/Math.max(north-south,.000001));
 const point=p=>{const [x,y]=project(p);return [width/2+(x-(west+east)/2)*scale,height/2-(y-(north+south)/2)*scale];};
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const g=canvas.getContext('2d');g.fillStyle='#eff5f2';g.fillRect(0,0,width,height);
 g.strokeStyle='#dce7e1';g.lineWidth=1;for(let x=0;x<width;x+=80){g.beginPath();g.moveTo(x,0);g.lineTo(x,height);g.stroke();}for(let y=0;y<height;y+=80){g.beginPath();g.moveTo(0,y);g.lineTo(width,y);g.stroke();}
 function road(color,w){g.beginPath();path.forEach((p,i)=>{const [x,y]=point(p);i?g.lineTo(x,y):g.moveTo(x,y);});g.strokeStyle=color;g.lineWidth=w;g.lineJoin='round';g.lineCap='round';g.stroke();}road('#fff',13);road('#176caa',7);
 markers.forEach((m,i)=>{const [x,y]=point(m.coord);g.beginPath();g.arc(x,y,i===0?24:20,0,Math.PI*2);g.fillStyle=i===0?'#173f6b':'#176c58';g.fill();g.lineWidth=3;g.strokeStyle='#fff';g.stroke();g.font='bold 20px Pretendard, sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillStyle='#fff';g.fillText(m.label,x,y);});
 g.textAlign='left';g.textBaseline='alphabetic';g.font='bold 20px sans-serif';g.fillStyle='#24493b';g.fillText('↑ N',width-65,34);
 g.font='19px Pretendard, sans-serif';g.fillText('실제 탐색 경로 · 번호는 방문 순서 (배경지도 생략)',22,height-20);
 return canvas;
}
async function pages(result,rows){
 await document.fonts.ready;
 const output=[];let c,ctx,y;
 function page(){c=document.createElement('canvas');c.width=1120;c.height=1584;ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='#176c58';ctx.fillRect(0,0,c.width,12);y=82;output.push(c);}
 function line(value,{size=26,bold=false,color='#273d36'}={}){
  ctx.font=`${bold?700:400} ${size}px Pretendard, sans-serif`;let text='';const lines=[];
  for(const ch of String(value??'')){if(ch==='\n'||ctx.measureText(text+ch).width>976){lines.push(text);text=ch==='\n'?'':ch;}else text+=ch;}lines.push(text);
  for(const row of lines){if(y+size*1.6>1480){page();ctx.font=`${bold?700:400} ${size}px Pretendard, sans-serif`;}ctx.fillStyle=color;ctx.fillText(row,72,y);y+=size*1.6;}
 }
 page();line('돌봄한눈 · 방문 경로 보고서',{size:40,bold:true});line(new Date().toLocaleString('ko-KR'),{size:20,color:'#65776f'});y+=24;
 line(`${(result.distance/1000).toFixed(1)} km · 약 ${Math.round(result.duration/60000)}분 · ${result.stops.length}곳 방문`,{size:32,bold:true});line(`출발: ${result.origin.label}`);y+=20;
 line('방문 경로 지도',{size:30,bold:true});
 const map=routeMap(result);if(y+map.height>1480)page();ctx.drawImage(map,72,y);y+=map.height+48;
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
async function download(result,rows,format){const sheets=await pages(result,rows);let blob;if(format==='pdf')blob=pdf(sheets);else{const c=document.createElement('canvas');c.width=1120;c.height=1584*sheets.length;const ctx=c.getContext('2d');sheets.forEach((page,i)=>ctx.drawImage(page,0,i*1584));blob=await new Promise(resolve=>c.toBlob(resolve,'image/png'));}if(!blob)throw new Error('파일을 만들지 못했습니다.');const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`돌봄한눈_방문보고서_${new Date().toISOString().slice(0,10)}.${format}`;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}
function open(result,rows){if(!result)return;const dialog=document.createElement('dialog');dialog.className='care-report-dialog';dialog.innerHTML=`<h2>방문 경로 보고서</h2><p>경로 지도·출발지·방문 순서·예상 거리와 시간을 저장합니다.</p><div><button data-format="png">${icon('image')}이미지 다운로드</button><button data-format="pdf">${icon('pdf')}PDF 다운로드</button></div><p role="status"></p><button data-close>닫기</button>`;document.body.append(dialog);dialog.querySelector('[data-close]').onclick=()=>dialog.close();dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.querySelectorAll('[data-format]').forEach(button=>button.onclick=async()=>{button.disabled=true;const status=dialog.querySelector('[role="status"]');status.textContent='보고서를 만들고 있습니다…';try{await download(result,rows,button.dataset.format);status.textContent='다운로드 파일을 만들었습니다.';}catch(error){status.textContent=error.message;}finally{button.disabled=false;}});dialog.showModal();}
root.CareRouteReport={open,pages,pdf,icon,routeMap};
})(globalThis);
