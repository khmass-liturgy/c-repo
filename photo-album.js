let albumBusy=false;
function renderPhotoAlbum() {
  if(!cloudUser)return;
  const root=document.getElementById('photoAlbumView');
  root.replaceChildren();
  const heading=document.createElement('h2');heading.textContent='연주사진 앨범';
  const help=document.createElement('p');
  help.textContent='공연 이력과 연결하지 않은 사진을 비공개로 보관하세요. JPG·PNG·WebP, 파일당 최대 50MB';
  const upload=document.createElement('input');upload.type='file';upload.multiple=true;
  upload.accept='image/jpeg,image/png,image/webp';upload.setAttribute('aria-label','연주사진 올리기');
  upload.disabled=albumBusy;upload.onchange=()=>uploadAlbumPhotos([...upload.files]);
  const status=document.createElement('p');status.id='albumStatus';status.setAttribute('role','status');
  const retry=document.createElement('button');retry.type='button';retry.className='btn-ghost';retry.textContent='저장 다시 시도';
  retry.onclick=saveAlbumPhotos;
  const grid=document.createElement('div');grid.className='album-grid';
  root.append(heading,help,upload,status,retry,grid);
  const photos=state.photoAlbum||[];
  if(!photos.length){const empty=document.createElement('p');empty.textContent='아직 사진이 없습니다. 여러 장을 함께 선택할 수 있습니다.';grid.append(empty);}
  for(const photo of [...photos].reverse()) {
    const card=document.createElement('article');card.className='album-card';
    const open=document.createElement('button');open.type='button';open.className='album-image';open.setAttribute('aria-label',photo.name+' 크게 보기');
    const img=document.createElement('img');img.alt=photo.name;img.loading='lazy';open.append(img);
    CRepoSupabase.createScoreUrl(photo.path,3600).then(url=>{if(card.isConnected&&cloudUser){img.src=url;open.onclick=()=>showAlbumPhoto(photo,url);}}).catch(()=>{img.alt='사진을 불러오지 못했습니다. 앨범을 다시 열어주세요';});
    const name=document.createElement('p');name.textContent=photo.name;
    const dateLabel=document.createElement('label');dateLabel.textContent='촬영 날짜 ';
    const date=document.createElement('input');date.type='date';date.value=photo.takenDate||'';
    date.onchange=()=>{photo.takenDate=date.value;saveAlbumPhotos();};dateLabel.append(date);
    const label=document.createElement('label');label.textContent='사진 설명';
    const memo=document.createElement('textarea');memo.rows=4;memo.value=photo.description||'';memo.placeholder='연주 장소, 함께한 사람, 기억하고 싶은 내용을 적어주세요.';
    memo.oninput=()=>{photo.description=memo.value;saveAll();status.textContent='설명 저장 대기 중…';};
    memo.onchange=saveAlbumPhotos;label.append(memo);
    card.append(open,name,dateLabel,label);grid.append(card);
  }
}
async function saveAlbumPhotos() {
  if(!cloudUser)return false;
  saveAll();
  const ok=await flushChanges();
  const status=document.getElementById('albumStatus');
  if(status)status.textContent=ok?'✓ 사진과 설명 저장 완료':'저장 실패 · 창을 닫지 말고 연결 후 저장 다시 시도를 눌러주세요';
  return ok;
}
async function uploadAlbumPhotos(files) {
  if(albumBusy||!cloudUser)return;
  const owner=cloudUser.id;
  albumBusy=true;renderPhotoAlbum();
  let count=0;const errors=[];
  state.photoAlbum||=[];
  try {
    for(const file of files) {
      if(!['image/jpeg','image/png','image/webp'].includes(file.type)||!file.size||file.size>50*1024*1024){errors.push(file.name+' · 형식 또는 50MB 제한 확인');continue;}
      document.getElementById('albumStatus').textContent=file.name+' 업로드 중…';
      try {
        const takenDate=await photoTakenDate(file);
        const path=newScoreObjectPath(owner,'photo-album',file.type);
        await CRepoSupabase.uploadScore(path,file);
        if(owner!==cloudUser?.id)return;
        state.photoAlbum.push({id:newScoreObjectId(),path,name:file.name,mimeType:file.type,takenDate,description:'',uploadedAt:new Date().toISOString()});
        count++;
      }catch{errors.push(file.name+' · 업로드 실패');}
    }
  }finally{albumBusy=false;}
  renderPhotoAlbum();
  const ok=count?await saveAlbumPhotos():false;
  document.getElementById('albumStatus').textContent=(count?(ok?count+'장 저장 완료':count+'장 전송 · 목록 저장 실패, 저장 다시 시도를 눌러주세요'):'저장된 사진 없음')+(errors.length?' · '+errors.join(', '):'');
}
function showAlbumPhoto(photo,url) {
  const dialog=document.createElement('dialog');dialog.className='album-dialog';
  const close=document.createElement('button');close.textContent='닫기';close.onclick=()=>dialog.close();
  const img=document.createElement('img');img.src=url;img.alt=photo.name;
  const caption=document.createElement('p');caption.textContent=photo.description||photo.name;
  dialog.append(close,img,caption);dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();
}
