'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const ui = document.body;
  const sample = ['여행 사진.jpg','프로젝트_최종.pdf','설정.json'].map(name=>({name:name.normalize('NFD')}));
  const dialog = document.querySelector('dialog');
  let files=[], rows=[], active=null, dragDepth=0;
  function node(tag,cn,text) {
    const el = document.createElement(tag);
    if(cn)el.className=cn;
    if(text!==undefined)el.textContent=text;
    return el;
  }
  function icon(name, cn) {
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const use=document.createElementNS(svg.namespaceURI,'use');
    use.setAttribute('href','#'+name);
    svg.setAttribute('aria-hidden','true');
    if (cn)svg.setAttribute('class',cn);
    svg.append(use);
    return svg;
  }
  function iconButton(symbol, hint, action) {
    const b=node('button','square '+symbol);
    b.setAttribute('aria-label',hint);
    b.title=hint;
    b.append(icon(symbol));
    b.onclick=action;
    return b;
  }
  function theme(value) {
    document.documentElement.dataset.theme=value;
    const label=value==='dark'?'밝은 화면으로 전환':'어두운 화면으로 전환';
    $('theme').title=label;
    $('theme').setAttribute('aria-label',label);
    $('theme').replaceChildren(icon(value==='dark'?'sun':'moon'));
    document.querySelector('meta[name=theme-color]').content=value==='dark'?'#151621':'#f8f9fd';
  }
  try { theme(localStorage.getItem('moa.theme')==='dark'?'dark':'light'); } catch {theme('light');}
  $('theme').onclick=()=>{
    const next=document.documentElement.dataset.theme==='dark'?'light':'dark';
    theme(next);
    try{localStorage.setItem('moa.theme',next);}catch{}
  };
  const tips={
    guide:['사용법', ['파일을 추가해요','파일을 끌어다 놓거나 ‘파일 선택’을 누르세요. 파일 여러 개를 한 번에 선택하거나 이어서 추가할 수 있어요.'],
      ['미리보기를 확인해요','왼쪽은 자모를 펼쳐 보여 준 원래 이름, 오른쪽은 새 이름이에요. ×는 목록에서만 빼요. 새 이름이 겹치면 하나만 남겨 주세요.'],
      ['바뀐 이름으로 받아요','하나는 개별 파일로, 여러 개는 ZIP으로 받아요. 이미 정리된 파일은 건너뛰어요. 원본 파일의 이름과 내용은 그대로 남아요.']],
    explain:['ㄱㅏ 형태도 합치기',['기본 설정','맥에서 온 분리형 한글은 자동으로 합쳐요. 직접 입력한 자음과 모음은 그대로 둬요.'],
      ['글자가 아직 떨어져 보인다면','옵션을 켜면 직접 입력한 ‘ㅎㅏㄴㄱㅡㄹ’도 ‘한글’로 바꿔요. 글자가 의도와 다르게 합쳐질 수 있으니 미리보기를 확인하세요.']],
    how:['저장 방식',['이름을 바꾼 사본','브라우저에서 원본 파일을 직접 수정하거나 삭제하지 않아요. 마지막 점부터 확장자를 그대로 유지하고 한글만 합쳐요.'],
      ['한 파일은 그대로, 여러 파일은 ZIP','파일이 하나면 새 이름으로 내려받아요. 여러 개면 파일 내용을 바꾸지 않고 ZIP 하나에 담아요. ZIP 한 개의 크기는 4GB 미만이어야 해요. 다운로드 위치에 같은 이름이 있으면 브라우저가 번호를 붙일 수 있어요.'],
      ['이 브라우저 안에서만','파일과 이름은 서버로 보내지 않아요. 탭을 새로고침하거나 닫으면 목록이 사라져요. 화면 테마만 이 기기에 기억해요.']]
  };
  for(const [id,[title,...sections]] of Object.entries(tips)){
    $(id).onclick=()=>{
      $('modalTitle').textContent=title;
      $('helpBody').replaceChildren(...sections.flatMap(([t,d])=>[node('h3','',t),node('p','',d)]));
      dialog.showModal();
    };
  }
  $('ok').onclick=$('close').onclick=()=>dialog.close();
  dialog.onclick=e=>{if(e.target===dialog){
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
  }};
  function say(text, error=false) {
    $('feedback').textContent=text;
    $('feedback').classList.toggle('error',error);
  }
  function category(name){
    const ext=Moa.split(name)[1].slice(1).toLowerCase();
    if(/^(gif|tiff?|png|jpe?g|heic|webp|avif|bmp|svg|psd|ai)$/.test(ext))return 'picture';
    if(/^(mov|mp4|mkv|webm|avi|m4v)$/.test(ext))return 'video';
    if(/^(flac|mp3|wav|m4a|aac|ogg)$/.test(ext))return 'music';
    if(/^(js|jsx|json|ts|xml|html|css|yml|py|yaml)$/.test(ext))return 'code';
    return ext==='pdf'?'pdf':'file';
  }
  function saveBlob(file,name) {
    const url=URL.createObjectURL(file);
    const link=node('a');
    link.href=url;link.download=name;
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),120000);
  }
  function single(row){
    if(active || row.state!=='ready')return;
    try {
      saveBlob(new Blob([row.file],{type:'application/octet-stream'}),row.after);
      say('새 이름으로 다운로드를 요청했어요. 원본은 그대로예요.');
    } catch {say('파일을 읽지 못했어요. 다시 선택해 주세요.',true);}
  }
  async function copyName(row,btn){
    try{
      await navigator.clipboard.writeText(row.after);
      btn.replaceChildren(icon('check'));
      say('바뀐 파일 이름을 복사했어요.');
      setTimeout(()=>btn.replaceChildren(icon('copy')),1600);
    }catch{say('복사 권한이 없어요. 변경 후 이름을 선택해 직접 복사해 주세요.',true);}
  }
  function render(){
    const real=files.length>0;
    rows=Moa.plan(real?files:sample,$('compat').checked);
    const ready=rows.filter(row=>row.state==='ready');
    ui.classList.toggle('hasFiles',real);
    $('count').textContent=real?files.length.toLocaleString()+'개':'예시';
    $('clear').hidden=$('tray').hidden=!real;
    $('call').textContent=real?'파일을 더 추가할 수 있어요':'파일을 여기에 끌어다 놓으세요';
    $('choose').querySelector('span').textContent=real?'파일 추가':'파일 선택';
    const fragment=document.createDocumentFragment();
    for(const row of rows){
      const line=node('div','row '+row.state);
      const old=node('div','fname old');
      const type=category(row.before);
      const tile=node('span','ico '+type);
      tile.append(icon(type==='pdf'?'file':type));
      const orig=node('bdi','',Moa.display(row.before));
      orig.title=row.before;
      old.append(tile,orig);
      const updated=node('div','fname out');
      const after=node('bdi','',row.after);
      after.title=row.after;
      updated.append(after);
      const tools=node('div','tools');
      if(real){
        if(row.state==='ready'){
          tools.append(iconButton('copy',row.after+' 이름 복사',e=>copyName(row,e.currentTarget)),
            iconButton('save',row.after+' 개별 다운로드',()=>single(row)));
        }else{
          tools.append(node('span','reason',({same:'그대로',conflict:'이름 중복',invalid:'제외'})[row.state]));
        }
        const remove=iconButton('x',row.before+' 목록에서 빼기',()=>{
          if(active)return;
          files=files.filter(f=>f!==row.file);
          say('');render();
        });
        remove.classList.add('remove');
        tools.append(remove);
      }
      line.append(old,icon('arrow','arrow'),updated,tools);
      fragment.append(line);
    }
    $('rows').replaceChildren(fragment);
    if(!real)return;
    const skip=rows.length-ready.length;
    const conflicts=rows.some(row=>row.state==='conflict');
    const invalid=rows.some(row=>row.state==='invalid');
    $('summary').textContent=ready.length+'개 변경 가능'+(skip?' · '+skip+'개 건너뜀':'');
    $('detail').textContent=conflicts?'이름이 겹치는 파일은 하나만 남겨 주세요.':
      invalid?'사용할 수 없는 파일 이름은 제외했어요.':
      !ready.length?'합칠 자모가 없어요. 필요하면 ㄱㅏ 옵션을 켜세요.':
      ready.length>1?'변경할 파일만 새 이름으로 ZIP에 담아요.':'새 이름으로 사본을 받아요.';
    $('save').disabled=!ready.length;
    $('save').querySelector('span').textContent=ready.length>1?ready.length+'개 ZIP으로 받기':'이름 바꿔 받기';
  }
  function add(input,ignored=0) {
    if(active)return;
    const fresh=Array.from(input);
    if(fresh.length+files.length>65534){say('한 번에 65,534개까지 선택할 수 있어요. 나눠서 추가해 주세요.',true);return;}
    const skipped=ignored+fresh.filter(f=>!f||!f.name).length;
    for(const file of fresh)if(file&&file.name)files.push(file);
    say(skipped?'폴더나 읽을 수 없는 항목 '+skipped+'개를 제외했어요. 파일을 선택해 주세요.':'',!!skipped);
    const previous=files.length-fresh.length;
    render();
    if(previous<=0)$('rows').scrollTop=0;
  }
  $('clear').onclick=()=>{if(!active){files=[];say('');render();}};
  $('compat').onchange=()=>{say('');render();};
  $('drop').onclick=e=>{ if(!active&&e.target!==$('pick'))$('pick').click(); };
  $('pick').onchange=e=>{add(e.target.files); e.target.value='';};
  document.addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='o'&&!dialog.open&&!active){
      e.preventDefault();$('pick').click();
    }
  });
  function resetDrag(){dragDepth=0;ui.classList.remove('dragging');}
  function canDrop(e){return !active&&!dialog.open&&Array.from(e.dataTransfer.types).includes('Files');}
  window.addEventListener('dragenter',e=>{
    e.preventDefault();
    if(canDrop(e)){dragDepth++;ui.classList.add('dragging');}
  });
  window.addEventListener('dragover',e=>{e.preventDefault();e.dataTransfer.dropEffect=canDrop(e)?'copy':'none';});
  window.addEventListener('dragleave',()=>{if(--dragDepth<=0)resetDrag();});
  window.addEventListener('dragend',resetDrag);
  window.addEventListener('drop',e=>{
    e.preventDefault();resetDrag();
    if(!canDrop(e))return;
    const items=Array.from(e.dataTransfer.items||[]).filter(x=>x.kind==='file');
    if(!items.length){add(e.dataTransfer.files);return;}
    const list=items.map(item=>item.webkitGetAsEntry?.()?.isDirectory?null:item.getAsFile());
    add(list);
  });
  function busy(state){
    $('stop').hidden=$('progress').hidden=!state;
    $('save').hidden=state;
    for(const b of document.querySelectorAll('#rows button,#choose,#pick,#compat,#clear'))b.disabled=state;
    $('progress').value=0;
  }
  $('stop').onclick=()=>active?.abort();
  $('save').onclick=async()=>{
    if(active||!files.length)return;
    const chosen=rows.filter(r=>r.state==='ready');
    if(chosen.length===1){single(chosen[0]);return;}
    if(!chosen.length)return;
    active=new AbortController();
    busy(true);say('파일을 이 기기에서 ZIP으로 묶고 있어요.');
    try {
      const blob=await Moa.zip(chosen,p=>$('progress').value=p,active.signal);
      if(active.signal.aborted){say('취소했어요.');return;}
      saveBlob(blob,'모아쓰기_'+chosen.length+'개.zip');
      say('ZIP 다운로드를 요청했어요. 원본은 그대로예요.');
    }catch(e){
      if(e.name==='AbortError')say('취소했어요. 원본은 그대로예요.');
      else say(e instanceof RangeError?e.message:'ZIP을 만들지 못했어요. 파일을 다시 선택하거나 개별 다운로드를 이용해 주세요.',true);
    }finally{busy(false);active=null;}
  };
  render();
})();
