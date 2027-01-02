// Read the camera's original wall-clock date without converting time zones.
async function photoTakenDate(file) {
  const bytes=new Uint8Array(await file.arrayBuffer());
  const view=new DataView(bytes.buffer);
  if(bytes[0]!==255||bytes[1]!==216)return '';
  for(let p=2;p+10<bytes.length;) {
    if(bytes[p]!==255)break;
    const marker=bytes[p+1],length=view.getUint16(p+2);
    if(marker===218||marker===217||length<2||p+2+length>bytes.length)break;
    if(marker===225&&String.fromCharCode(...bytes.slice(p+4,p+10))==='Exif\0\0') {
      const base=p+10,end=p+2+length,le=bytes[base]===73;
      const u16=o=>{if(o<base||o+2>end)throw Error();return view.getUint16(o,le)};
      const u32=o=>{if(o<base||o+4>end)throw Error();return view.getUint32(o,le)};
      try {
        if(u16(base+2)!==42)return '';
        const find=(offset,tag)=>{
          const n=u16(offset);
          if(n>512)return null;
          for(let i=0;i<n;i++){const o=offset+2+i*12;if(u16(o)===tag)return o;}
          return null;
        };
        const ptr=find(base+u32(base+4),0x8769);
        if(!ptr)return '';
        const entry=find(base+u32(ptr+8),0x9003);
        if(!entry||u16(entry+2)!==2||u32(entry+4)<19)return '';
        const start=base+u32(entry+8);
        if(start<base||start+19>end)return '';
        const s=String.fromCharCode(...bytes.slice(start,start+19));
        const m=/^(\d{4}):(\d{2}):(\d{2}) /.exec(s);
        if(!m)return '';
        const date=m.slice(1).join('-'),d=new Date(date+'T12:00:00Z');
        return !isNaN(d)&&d.toISOString().slice(0,10)===date?date:'';
      }catch{return '';}
    }
    p+=length+2;
  }
  return '';
}

async function attachPerformancePhoto(record,refresh) {
  const input=document.createElement('input');
  input.type='file';input.accept='image/jpeg,image/png,image/webp';
  input.onchange=async()=>{
    const file=input.files[0],owner=cloudUser?.id;
    if(!file||!owner)return;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)){showToast('JPG, PNG, WebP 사진을 선택해주세요');return;}
    if(file.size>50*1024*1024){showToast('사진은 50MB 이하로 선택해주세요');return;}
    showToast('사진을 저장하고 촬영 날짜를 확인하고 있습니다');
    try {
      const taken=await photoTakenDate(file);
      const path=newScoreObjectPath(owner,'performance-photos',file.type);
      await CRepoSupabase.uploadScore(path,file);
      if(cloudUser?.id!==owner)return;
      record.photos||=[];
      record.photos.push({path,name:file.name,mimeType:file.type,takenDate:taken});
      if(taken&&record.photos.length===1)record.date=taken;
      if(await refresh()===false){showToast('사진 전송 후 기록 저장 실패 · 연결 후 다시 저장해주세요');return;}
      showToast(taken?'사진 촬영 날짜를 공연 날짜로 입력했습니다':'촬영 날짜 정보가 없어 기존 날짜를 유지했습니다');
    }catch{showToast('사진 저장에 실패했습니다. 다시 시도해주세요');}
  };
  input.click();
}

function performancePhotoControls(container,record,refresh) {
  const box=document.createElement('div');
  box.className='performance-photos';
  box.style.cssText='display:flex;flex-wrap:wrap;gap:8px;width:100%;margin-top:8px';
  const date=document.createElement('input');
  date.type='date';date.value=record.date||'';date.setAttribute('aria-label','공연 날짜 수정');
  date.onchange=async()=>{if(date.value){record.date=date.value;await refresh();}};
  box.append(date);
  const add=document.createElement('button');
  add.type='button';add.className='btn-ghost';add.textContent='📷 사진 첨부';
  add.onclick=()=>attachPerformancePhoto(record,refresh);
  box.append(add);
  for(const photo of record.photos||[]) {
    const button=document.createElement('button');
    button.type='button';button.className='btn-ghost';
    button.textContent=photo.name||'사진 보기';
    button.onclick=async()=>{
      try {
        const url=await CRepoSupabase.createScoreUrl(photo.path,3600);
        const dialog=document.createElement('dialog');
        dialog.style.cssText='margin:auto;padding:12px;max-width:95vw;max-height:95vh;background:#101418;color:white';
        const img=document.createElement('img');img.src=url;img.alt=photo.name||'공연 사진';
        img.style.cssText='display:block;max-width:85vw;max-height:80vh;object-fit:contain';
        const close=document.createElement('button');close.textContent='닫기';close.onclick=()=>dialog.close();
        dialog.append(close,img);dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();
      }catch{showToast('사진을 열지 못했습니다');}
    };
    box.append(button);
  }
  container.append(box);
}
