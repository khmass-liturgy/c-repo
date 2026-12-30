// Keep the searchable plain text authoritative. Quill operations add optional inline styles.
window.StudioNotes=(()=>{
  const sizes=['14px','16px','18px','20px','24px','28px','32px','36px'];
  const colors=[
    ['기본색',''],['빨강','#ff8079'],['주황','#ffab62'],['노랑','#f4d36a'],
    ['초록','#72dfa8'],['하늘','#79d8f7'],['파랑','#91baff'],['보라','#c7a1ff'],
    ['분홍','#ff9fce'],['흰색','#ffffff']
  ];
  const marks=['bold','italic','underline','strike'];
  if(window.Quill) {
    const size=Quill.import('attributors/style/size');
    size.whitelist=sizes;
    Quill.register(size,true);
  }

  // Only accept text with known inline attributes. Never inject stored HTML or embeds.
  function runs(text,ops) {
    const plain=[{insert:text+'\n'}];
    if(!Array.isArray(ops)||!ops.every(op=>typeof op?.insert==='string')||
        ops.map(op=>op.insert).join('')!==text+'\n')return plain;
    return ops.map(({insert,attributes:a={}})=>{
      const attributes={};
      for(const key of marks)if(a?.[key]===true)attributes[key]=true;
      if(sizes.includes(a?.size))attributes.size=a.size;
      if(typeof a?.color==='string'&&/^#[0-9a-f]{6}$/i.test(a.color))attributes.color=a.color;
      return {insert,attributes};
    });
  }

  function display(node,text,ops) {
    if(!node||!ops)return;
    const parts=runs(text,ops);
    node.replaceChildren();
    node.style.whiteSpace='pre-wrap';
    parts.forEach(({insert,attributes:a={}},index)=>{
      const span=document.createElement('span');
      span.textContent=index===parts.length-1?insert.slice(0,-1):insert;
      if(a.bold)span.style.fontWeight='700';
      if(a.italic)span.style.fontStyle='italic';
      span.style.textDecoration=[a.underline?'underline':'',a.strike?'line-through':''].join(' ').trim();
      if(a.size)span.style.fontSize=a.size;
      if(a.color)span.style.color=a.color;
      node.append(span);
    });
  }

  function mount(input,ops,onChange) {
    if(!window.Quill)return null;
    const wrapper=document.createElement('div');
    wrapper.className='studio-note';
    wrapper.innerHTML=`
      <div class="note-tools" role="group" aria-label="글자 서식">
        <select aria-label="글자 크기" title="글자 크기"></select>
        <span class="note-marks">
          <button type="button" aria-label="굵게" title="굵게"><b>B</b></button>
          <button type="button" aria-label="기울임" title="기울임"><i>I</i></button>
          <button type="button" aria-label="밑줄" title="밑줄"><u>U</u></button>
          <button type="button" aria-label="취소선" title="취소선"><s>S</s></button>
        </span>
        <button type="button" class="note-clear" title="서식 지우기">서식 지우기</button>
        <span class="note-colors" role="group" aria-label="글자 색상"></span>
      </div>
      <div class="note-body"></div>`;
    const size=wrapper.querySelector('select');
    for(const value of sizes)size.add(new Option(value==='16px'?'16px 기본':value,value));
    const palette=wrapper.querySelector('.note-colors');
    for(const [label,value] of colors) {
      const swatch=document.createElement('button');
      swatch.type='button';
      swatch.value=value;
      swatch.title=label;
      swatch.setAttribute('aria-label',label);
      swatch.style.setProperty('--swatch',value||'var(--cream)');
      swatch.onclick=()=>apply('color',value||false);
      palette.append(swatch);
    }
    const tools=wrapper.querySelector('.note-tools');
    const buttons=tools.querySelectorAll('.note-marks button');
    const q=new Quill(wrapper.querySelector('.note-body'),{
      formats:[...marks,'size','color'], placeholder:input.placeholder,
      modules:{toolbar:false,history:{userOnly:true}}
    });
    q.root.setAttribute('role','textbox');
    q.root.setAttribute('aria-multiline','true');
    q.root.setAttribute('aria-label',input.getAttribute('aria-label'));
    q.setContents(runs(input.value,ops),'silent');
    q.history.clear();
    let range={index:0,length:0};
    function syncTools() {
      const fmt=q.getFormat(range);
      size.value=fmt.size||'16px';
      for(const swatch of palette.children)
        swatch.setAttribute('aria-pressed',String(swatch.value===(fmt.color||'')));
      buttons.forEach((button,i)=>button.setAttribute('aria-pressed',String(!!fmt[marks[i]])));
    }
    function apply(key,value) {
      if(!q.hasFocus())q.setSelection(range.index,range.length,'silent');
      if(key==='clear') {
        if(range.length)q.removeFormat(range.index,range.length,'user');
        else for(const mark of [...marks,'size','color'])q.format(mark,false,'user');
      } else q.format(key,value,'user');
      syncTools();
    }
    tools.addEventListener('mousedown',event=>{
      if(event.target.closest('button'))event.preventDefault();
    });
    size.onchange=()=>apply('size',size.value==='16px'?false:size.value);
    buttons.forEach((button,i)=>{
      button.onclick=()=>apply(marks[i],button.getAttribute('aria-pressed')!=='true');
    });
    tools.querySelector('.note-clear').onclick=()=>apply('clear');
    q.on('editor-change',(type,selection)=>{
      if(type==='selection-change'&&selection)range=selection;
      if(type==='text-change') {
        input.value=q.getText().slice(0,-1);
        const delta=q.getContents().ops;
        ops=delta.some(op=>op.attributes)?runs(input.value,delta):undefined;
        onChange(input.value,ops);
      }
      syncTools();
    });
    input.hidden=true;
    input.after(wrapper);
    syncTools();
    return {element:wrapper,getFormats:()=>ops};
  }
  return {mount,display};
})();
