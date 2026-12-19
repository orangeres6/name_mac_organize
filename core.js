'use strict';
// Both index.html and the offline tests use this module. All names are leaf names.
const Moa = (() => {
  const initials = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  const finals = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';
  const split = name => {
    const dot = name.lastIndexOf('.');
    return dot < 0 ? [name, ''] : [name.slice(0, dot), name.slice(dot)];
  };
  const isVowel = c => c >= 'ㅏ' && c <= 'ㅣ';
  function keyboard(stem) {
    let out = '';
    for (let i = 0; i < stem.length; i++) {
      const initial = initials.indexOf(stem[i]);
      if (initial === -1 || !isVowel(stem[i + 1])) { out += stem[i]; continue; }
      const vowel = stem.charCodeAt(++i) - 0x314f;
      const tail = finals.indexOf(stem[i + 1]);
      const next = initials.includes(stem[i + 1]) && isVowel(stem[i + 2]);
      let cp = 0xac00 + (initial * 21 + vowel) * 28;
      if (!next && tail > 0) { cp += tail; i++; }
      out += String.fromCharCode(cp);
    }
    return out;
  }
  function compose(name, loose = false) {
    const [stem, suffix] = split(name);
    // Never normalize a suffix, Latin accents, symbols, or other languages.
    const fixed = stem.replace(/[\u1100-\u1112\u1161-\u1175\u11a8-\u11c2\uac00-\ud7a3]+/gu,
      letters => letters.normalize('NFC'));
    return (loose ? keyboard(fixed) : fixed) + suffix;
  }
  function display(name) {
    const [stem, suffix] = split(name);
    return stem.replace(/[\u1100-\u1112\u1161-\u1175\u11a8-\u11c2]/gu, ch => {
      const n = ch.charCodeAt(0);
      if (n < 0x1161) return initials[n - 0x1100];
      if (n < 0x11a8) return String.fromCharCode(0x314f + n - 0x1161);
      return finals[n - 0x11a7];
    }) + suffix;
  }
  function safe(name) {
    return name.length > 0 && name.length <= 255 && !/[\\/:*?"<>|\u0000-\u001f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(name)
      && !/[ .]$/u.test(name) && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:[ .]|$)/i.test(name);
  }
  function plan(files, loose) {
    const counts = new Map();
    const rows = files.map(file => {
      const before = file.name;
      const after = compose(before, loose);
      const key = after.toUpperCase().normalize('NFC');
      counts.set(key, (counts.get(key) || 0) + 1);
      return {file, before, after, key};
    });
    for (const row of rows) {
      row.state = !safe(row.after) ? 'invalid' : row.after === row.before ? 'same' :
        counts.get(row.key) > 1 ? 'conflict' : 'ready';
    }
    return rows;
  }

  // ZIP method 0 (store). Read bounded chunks for the CRC; the actual payload
  // is the original File object, never a decoded or re-encoded string.
  const table = Uint32Array.from({length:256}, (_,i) => {
    let x = i;
    for (let j = 0; j < 8; j++) x = x & 1 ? 0xedb88320 ^ (x >>> 1) : x >>> 1;
    return x >>> 0;
  });
  const encoder = new TextEncoder();
  function header(isCentral, record) {
    const {name, crc, file, offset} = record;
    const length = isCentral ? 46 : 30;
    const buf = new Uint8Array(length + name.length);
    const d = new DataView(buf.buffer);
    const u16 = (i,n) => d.setUint16(i,n,true);
    const u32 = (i,n) => d.setUint32(i,n,true);
    u32(0, isCentral ? 0x02014b50 : 0x04034b50);
    const base = isCentral ? 6 : 4;
    if (isCentral) { u16(4,20); u32(42,offset); }
    u16(base,20);
    u16(base+2,0x0800);
    const date = new Date(file.lastModified);
    const year = Math.max(1980, Math.min(2107, date.getFullYear()));
    u16(base+6, date.getHours()<<11 | date.getMinutes()<<5 | date.getSeconds()>>1);
    u16(base+8, (year-1980)<<9 | (date.getMonth()+1)<<5 | date.getDate());
    u32(base+10,crc);
    u32(base+14,file.size);
    u32(base+18,file.size);
    u16(base+22,name.length);
    buf.set(name,length);
    return buf;
  }
  const sizeError = '한 ZIP에는 4GB 미만, 최대 65,534개까지 담을 수 있어요. 나눠서 선택해 주세요.';
  async function zip(rows, progress = ()=>{}, signal) {
    if (!rows.length || rows.length>65534) throw new RangeError(sizeError);
    let bytes=22, total=0, loaded=0, offset=0;
    const files=[], central=[], seen=new Set();
    for (const {file, after, state} of rows) {
      const key=after.toUpperCase().normalize('NFC');
      if (state!=='ready' || !safe(after) || seen.has(key) ||
        (compose(file.name,false)!==after && compose(file.name,true)!==after))
        throw new Error('파일 이름을 다시 확인해 주세요.');
      seen.add(key);
      total += file.size;
      bytes += file.size + 76 + encoder.encode(after).length*2;
      if(bytes>=0xffffffff) throw new RangeError(sizeError);
    }
    let lastPause=Date.now();
    for(const {file,after} of rows){
      let crc = -1;
      for(let i=0; i<file.size; i+=1024*1024) {
        if(signal?.aborted) throw new DOMException('취소','AbortError');
        const chunk = new Uint8Array(await file.slice(i,i+1024*1024).arrayBuffer());
        for(let j=0;j<chunk.length;j++) crc=table[(crc ^ chunk[j])&255] ^ (crc>>>8);
        loaded+=chunk.length;
        if(Date.now()-lastPause>=45){
          progress(loaded/total);
          await new Promise(resolve=>setTimeout(resolve,0));
          lastPause=Date.now();
        }
      }
      const record = {file, name:encoder.encode(after), crc:(~crc)>>>0, offset};
      const local=header(false,record);
      files.push(local,file);
      central.push(header(true,record));
      offset+=local.length+file.size;
    }
    if(signal?.aborted) throw new DOMException('취소','AbortError');
    const end=new Uint8Array(22), footer=new DataView(end.buffer);
    footer.setUint32(0,0x06054b50,true);
    footer.setUint16(8,rows.length,true);
    footer.setUint16(10,rows.length,true);
    footer.setUint32(12,bytes-offset-22,true);
    footer.setUint32(16,offset,true);
    progress(1);
    return new Blob([...files,...central,end],{type:'application/zip'});
  }
  return { plan, compose, display, split, zip };
})();
if(typeof module!=='undefined') module.exports=Moa;
