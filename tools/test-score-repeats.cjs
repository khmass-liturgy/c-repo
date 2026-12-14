// Synthetic staff only. No private scores or browser libraries required.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync(path.join(__dirname, '../score-navigation.js'), 'utf8');
const api = vm.runInNewContext(source.replace('return {create};',
  'return {readStaff,readText,routes,progress};'), {window:{}});

const width=800, height=540;
const data=new Uint8Array(width*height*4).fill(255);
function rect(x,y,w,h,gray=0) {
  for (let j=y;j<y+h;j++) for (let i=x;i<x+w;i++) data[(j*width+i)*4+1]=gray;
}
for (const top of [90,270,435]) {
  for (let i=0;i<5;i++) rect(30,top+10*i,740,1);
}
function repeat(x,y,sides) {
  rect(x-2,y,5,41);
  for (const side of sides) {
    rect(x+side*8,y,1,41,182);
    for (const dy of [15,25]) rect(x+side*14-1,y+dy-2,3,3);
  }
}
repeat(100,90,[1]);
repeat(400,90,[-1,1]);
repeat(700,90,[-1]);
repeat(500,270,[-1]);
repeat(200,435,[]); // A double bar without dots must not repeat.
rect(192,435,1,41);
rect(185,449,3,3); // A single dot is not a repeat either.
const {staff,marks}=api.readStaff({width,height,getContext:()=>({getImageData:()=>({data})})});
assert.equal(staff.length,3);
assert.deepEqual(Array.from(marks,m=>m.type),['start','end','start','end','end']);
marks.forEach(m=>m.p=0);
const jumps=api.routes(marks,[staff]);
assert.equal(jumps[0].target,marks[0]);
assert.equal(jumps[1].target,marks[2]);
assert.equal(jumps[2].target,marks[3]);
const offsets=marks.slice(0,4).map(m=>api.progress(m,staff));
assert.ok(offsets.every((v,i)=>!i || v>offsets[i-1]));
const glyph=api.readText([{str:'\ue042',transform:[1,0,0,1,400,110],width:15}],
  {width,height,convertToViewportPoint:(x,y)=>[x,y]},staff);
assert.deepEqual(Array.from(glyph,m=>m.type),['end','start']);
console.log('SCORE_REPEATS_OK');
