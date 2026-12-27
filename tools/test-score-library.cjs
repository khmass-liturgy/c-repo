const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
for (const [, script] of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)) new vm.Script(script);
function source(name) {
  let start = html.indexOf(`async function ${name}(`);
  if (start < 0) start = html.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `Missing ${name}`);
  const body = html.slice(start);
  const firstLine = body.slice(0, body.indexOf('\n'));
  return firstLine.endsWith('}') ? firstLine : body.slice(0, body.indexOf('\n}') + 2);
}

const stored = new Map();
const messages = [];
const container = { innerHTML: '', querySelectorAll: () => [], querySelector: () => null };
const categoryName = { value: '', focus() {} };
const categoryModalClasses = new Set();
const categoryModal = { classList: {
  add: name => categoryModalClasses.add(name),
  remove: name => categoryModalClasses.delete(name),
  contains: name => categoryModalClasses.has(name)
} };
const elements = {
  scoreLibraryContainer: container,
  scoreLibrarySearch: { value:'', focus() {} },
  scoreLibraryCount: {}, scoreLibraryClear: {},
  libraryCategorySort: {}, libraryCategoryDirection: {}, libraryFileSort: {}, libraryFileDirection: {},
  libraryTitleDialog: {dataset:{},showModal(){this.open=true;},close(){this.open=false;}},
  libraryTitleInput: {value:'',select(){},setCustomValidity(message){this.error=message;},reportValidity(){}},
  scoreLibraryCategoryName: categoryName,
  scoreLibraryCategoryModal: categoryModal,
  scoreLibraryCategoryModalTitle: { textContent: '' },
  scoreLibraryUploadStatus: { textContent: '' },
  libraryUploadRetry: {},
  scoreFileOpenBtn: { style: {} },
  scoreFileDeleteBtn: { style: {}, disabled: false },
  scoreFileMeta: { textContent: '' },
  pieceScoreLibrarySelect: { innerHTML: '', value: '', disabled: false, onchange: null },
  newPieceScoreLibrarySelect: { innerHTML: '', value: '', disabled: false, onchange: null },
  newPieceTitle: { value: '', classList: { add() {}, remove() {} } },
  newPieceComposer: { value: '' }, newPieceCat: { value: 'repertoire' }, newPieceStatus: { value: '암보' },
  addPieceModal: { classList: { add() {}, remove() {} } }
};
let idCounter = 0;
let loggedIn = { id: 'user-123' };
let confirmCallback = null;
const uploaded = [];
const deleted = [];
const context = vm.createContext({
  console, Date, Map, Set, Uint8Array,
  crypto: { randomUUID: () => `uuid-${++idCounter}` },
  document: { getElementById: id => elements[id] || null },
  CRepoSupabase: {
    user: () => loggedIn,
    revokeKhcg: async ()=>{}, listActiveScoreShares: async ()=>[],
    uploadScore: async (path, file) => { uploaded.push({ path, file }); return { path }; },
    deleteScore: async path => { deleted.push(path); }
  },
  localStorage: { setItem: (key, value) => stored.set(key, value), getItem: key => stored.get(key) },
  scheduleCloudSave() {stored.set('remote',JSON.stringify({state:context.state}));},
  flushChanges:async()=>true, libraryUpload:null,
  cloudUser:loggedIn, scoreLibraryActiveShares:new Map(), khcgGrants:new Map(),
  scoreLibraryShareError:'', scoreLibraryShareStatusKey:'ready', scoreLibraryShareLoadingKey:'',
  currentScoreShareStatusKey:()=> 'ready', refreshScoreLibraryShareStatus(){},
  showToast: message => messages.push(message),
  render() {},
  openConfirm: (message, callback) => { confirmCallback = callback; },
  state: { pieces: {}, concertPlans: [], concertArchives: [] }, editingPiece: null,
  categories: [], scoreLibrarySelectedCategoryId: 'all', editingScoreLibraryCategoryId: null,
  khcgScorePickerMode: false,
  PIECE_PRACTICE_NOTES: {}, DEFAULT_DURATIONS: {}, currentCatTab: 'all',
  getCatById: id => context.categories.find(category => category.id === id),
  closeAddModal() {}, render() {}
});
vm.runInContext([
  'practiceEscape', 'ensureScoreLibrary', 'newScoreObjectId', 'newScoreObjectPath', 'saveAll', 'formatScoreFileSize',
  'scoreLibraryMatcher', 'clearScoreLibrarySearch', 'renderScoreLibrary', 'openScoreLibraryCategoryModal', 'closeScoreLibraryCategoryModal',
  'librarySortSettings', 'changeLibrarySort', 'sortLibraryItems',
  'openLibraryTitle', 'saveLibraryTitle',
  'saveScoreLibraryCategory', 'deleteScoreLibraryCategory', 'moveScoreLibraryFile',
  'handleScoreLibraryUpload', 'updateLibraryUploadStatus', 'saveLibraryUpload', 'deleteScoreLibraryFile', 'getPieceData', 'setScoreEditorState',
  'populateScoreLibraryPicker', 'scorePathIsArchived', 'scorePathIsReferenced',
  'linkRepertoireScore', 'attachLibraryScoreToPiece', 'removeEditingScore', 'populateNewPieceScorePicker', 'saveNewPiece'
].map(source).join('\n'), context);
const run = code => vm.runInContext(code, context);

async function main() {
  const example={title:'당신은 사랑받기 위해 태어난 사람',fileName:'AveMaria_quartet.pdf'};
  for(const term of ['ㄷㅅㅇ','당ㅅㅇ','ㅅㄹㅂㄱㅇㅎ','ᄃᄉᄋ','사랑 ㅌㅇㄴ','AVE MARIA','quartet.pdf','ㄷㅅㅇ ㅎㅈ','합주']) {
    assert.ok(context.scoreLibraryMatcher(term)(example,'합주'),term);
  }
  assert.ok(!context.scoreLibraryMatcher('ㄷㄷㄷ')(example,'합주'));
  assert.ok(context.scoreLibraryMatcher('ㄲㅊ')({title:'꽃처럼'}));
  assert.ok(context.scoreLibraryMatcher('lagrima')({title:'Lágrima'}));
  assert.equal(run('ensureScoreLibrary()'), true, 'Old records receive an empty library');
  assert.equal(run('state.scoreLibrary.files.length'), 0);
  run("state.scoreLibrary.categories.push({id:'legacy',name:'기존 카테고리'}); ensureScoreLibrary();");
  assert.equal(run("state.scoreLibrary.categories[0].khcgPublic"), false, 'Existing categories remain private on migration');
  run("state.scoreLibrary.categories=[];");

  run("openScoreLibraryCategoryModal(); document.getElementById('scoreLibraryCategoryName').value='바흐'; saveScoreLibraryCategory();");
  assert.equal(run('state.scoreLibrary.categories.length'), 1);
  const firstCategoryId = run('state.scoreLibrary.categories[0].id');
  assert.equal(run('state.scoreLibrary.categories[0].khcgPublic'), false, 'New categories start private to KHCG');
  assert.ok(!html.includes('function toggleScoreLibraryKhcgPublic'));
  assert.equal(run('scoreLibrarySelectedCategoryId'), firstCategoryId);

  run("document.getElementById('scoreLibraryCategoryName').value='바흐'; saveScoreLibraryCategory();");
  assert.equal(run('state.scoreLibrary.categories.length'), 1, 'Duplicate category names are rejected');
  assert.ok(messages.at(-1).includes('이미 있습니다'));

  run("openScoreLibraryCategoryModal(); document.getElementById('scoreLibraryCategoryName').value='연주회'; saveScoreLibraryCategory();");
  const secondCategoryId = run('state.scoreLibrary.categories[1].id');
  run(`openScoreLibraryCategoryModal('${firstCategoryId}'); document.getElementById('scoreLibraryCategoryName').value='바로크'; saveScoreLibraryCategory();`);
  assert.equal(run('state.scoreLibrary.categories[0].name'), '바로크');

  const pdf = { name: '바흐_무반주_1006.pdf', type: 'application/pdf', size: 1024 * 1024 };
  const event = { target: { files: [pdf], value: 'selected' } };
  run(`scoreLibrarySelectedCategoryId='${firstCategoryId}'`);
  await run('handleScoreLibraryUpload(uploadEvent)', context.uploadEvent = event);
  assert.equal(event.target.value, '', 'File selection resets after upload');
  assert.equal(uploaded.length, 1);
  assert.ok(uploaded[0].path.startsWith('user-123/library/'));
  assert.ok(!/[가-힣]/u.test(uploaded[0].path), 'Storage paths use ASCII-safe names');
  assert.ok(uploaded[0].path.endsWith('/score.pdf'));
  assert.equal(run('state.scoreLibrary.files.length'), 1);
  assert.equal(run('state.scoreLibrary.files[0].categoryId'), firstCategoryId);
  assert.equal(run('state.scoreLibrary.files[0].title'), '바흐_무반주_1006');
  assert.equal(run('state.scoreLibrary.files[0].fileName'), '바흐_무반주_1006.pdf');
  assert.ok(container.innerHTML.includes('바흐_무반주_1006'));
  elements.scoreLibrarySearch.value='ㅂㅎ ㅁㅂㅈ';
  run('renderScoreLibrary()');
  assert.equal(elements.scoreLibraryCount.textContent,'검색 결과 1개');
  assert.ok(container.innerHTML.includes('바흐_무반주_1006'));
  elements.scoreLibrarySearch.value='ㄷㅅㅇ';
  run('renderScoreLibrary()');
  assert.ok(container.innerHTML.includes('검색 결과가 없습니다'));
  assert.equal(run('state.scoreLibrary.files.length'),1);
  run('clearScoreLibrarySearch()');
  assert.equal(elements.scoreLibrarySearch.value,'');
  assert.ok(elements.scoreLibraryClear.hidden);
  assert.equal(run("newScoreObjectPath('user-123','library','image/jpeg')"), 'user-123/library/uuid-5/score.jpg');
  run('renderScoreLibrary()');
  assert.ok(container.innerHTML.includes('카테고리 이동'), 'Each score offers an explicit category move control');
  assert.ok(container.innerHTML.includes(`value="${secondCategoryId}"`), 'Move control lists other categories');

  const fileId = run('state.scoreLibrary.files[0].id');
  context.categories.push({ id: 'repertoire', name: '레파토리', icon: '🎼', pieces: [] });
  run('populateNewPieceScorePicker()');
  assert.ok(elements.newPieceScoreLibrarySelect.innerHTML.includes('바흐_무반주_1006'), 'New repertoire picker lists library scores');
  elements.newPieceScoreLibrarySelect.value = fileId;
  elements.newPieceScoreLibrarySelect.onchange();
  assert.equal(elements.newPieceTitle.value, '바흐_무반주_1006', 'Selecting a library score fills the repertoire title');
  elements.newPieceStatus.value = '연습중';
  run('saveNewPiece()');
  assert.equal(context.categories[0].pieces[0].title, '바흐_무반주_1006');
  assert.equal(run("state.pieces['바흐_무반주_1006'].scoreStoragePath"), uploaded[0].path, 'New repertoire entry reuses the library score path');
  assert.equal(run("state.pieces['바흐_무반주_1006'].scoreLibraryFileId"), fileId);
  delete context.state.pieces['바흐_무반주_1006'];
  context.categories[0].pieces.length = 0;

  run(`moveScoreLibraryFile('${fileId}','${secondCategoryId}')`);
  assert.equal(run('state.scoreLibrary.files[0].categoryId'), secondCategoryId);
  run("khcgScorePickerMode=true; scoreLibrarySelectedCategoryId='all'; renderScoreLibrary();");
  assert.ok(container.innerHTML.includes('바흐_무반주_1006.pdf'), 'Owner can select a private file for sharing');
  assert.ok(container.innerHTML.includes('data-library-pick'));
  assert.ok(!container.innerHTML.includes('data-library-rename'));
  assert.equal(context.khcgGrants.size,0,'Opening picker does not grant access');
  run("khcgScorePickerMode=false; scoreLibrarySelectedCategoryId='all'; renderScoreLibrary();");
  assert.equal(stored.has('guitar_repertory_v4'),false);
  assert.equal(JSON.parse(stored.get('remote')).state.scoreLibrary.files[0].categoryId, secondCategoryId,
    'Category move is persisted');

  run(`deleteScoreLibraryCategory('${secondCategoryId}')`);
  assert.equal(confirmCallback, null, 'Categories with files cannot be deleted');
  assert.ok(messages.at(-1).includes('다른 카테고리'));

  run(`deleteScoreLibraryFile('${fileId}')`);
  await confirmCallback();
  assert.equal(deleted.length, 1, 'Deleting an unreferenced library entry removes its file');
  assert.equal(run('state.scoreLibrary.files.length'), 0);
  run(`deleteScoreLibraryCategory('${secondCategoryId}')`);
  await confirmCallback();
  assert.equal(run('state.scoreLibrary.categories.length'), 1);
  assert.ok(JSON.parse(stored.get('remote')).state.scoreLibrary);

  loggedIn = null;
  run(`scoreLibrarySelectedCategoryId='${firstCategoryId}'`);
  await run('handleScoreLibraryUpload(uploadEvent)', context.uploadEvent = { target: { files: [pdf], value: '' } });
  assert.equal(uploaded.length, 1, 'Unauthenticated uploads are blocked');
  loggedIn = { id: 'user-123' };
  const batchEvent = { target: { files: [pdf,
    { name: '악보.txt', type: 'text/plain', size: 100 },
    { name: '너무큼.pdf', type: 'application/pdf', size: 50 * 1024 * 1024 + 1 },
    { name: '두번째.png', type: 'image/png', size: 2048 }
  ], value: 'selected' } };
  await run('handleScoreLibraryUpload(uploadEvent)', context.uploadEvent = batchEvent);
  assert.equal(batchEvent.target.value, '', 'Multi-file selection resets after upload');
  assert.equal(uploaded.length, 3, 'Valid files upload while unsupported and oversized files are skipped');
  assert.equal(run('state.scoreLibrary.files.length'), 2);
  assert.ok(messages.at(-1).includes('2개 파일 저장 완료, 2개 실패'));
  assert.match(elements.scoreLibraryUploadStatus.textContent,/너무큼.pdf · 50MB 초과/);
  await context.handleScoreLibraryUpload({target:{files:[batchEvent.target.files[2]]}});
  assert.doesNotMatch(messages.at(-1),/저장 완료/);
  assert.match(messages.at(-1),/실패.*50MB 초과/);

  run("state.pieces['테스트곡']={}; editingPiece='테스트곡'; populateScoreLibraryPicker(state.pieces['테스트곡'])");
  const sharedFileId = run("state.scoreLibrary.files.find(file=>file.fileName==='바흐_무반주_1006.pdf').id");
  assert.ok(elements.pieceScoreLibrarySelect.innerHTML.includes('바흐_무반주_1006.pdf'));
  await run(`attachLibraryScoreToPiece('${sharedFileId}')`);
  const sharedPath = run("state.pieces['테스트곡'].scoreStoragePath");
  assert.equal(sharedPath, run(`state.scoreLibrary.files.find(file=>file.id==='${sharedFileId}').path`));
  assert.equal(run("state.pieces['테스트곡'].scoreFileName"), '바흐_무반주_1006.pdf');
  assert.equal(run("state.pieces['테스트곡'].scoreLibraryFileId"), sharedFileId);
  assert.equal(deleted.length, 1, 'Attaching a library score does not copy or delete the file');

  run(`deleteScoreLibraryFile('${sharedFileId}')`);
  await confirmCallback();
  assert.equal(run('state.scoreLibrary.files.length'), 1);
  assert.equal(run("state.pieces['테스트곡'].scoreStoragePath"), sharedPath,
    'Removing a library listing keeps a score still used by a repertoire piece');
  assert.equal(deleted.length, 1);
  await run('removeEditingScore()');
  assert.equal(run("state.pieces['테스트곡'].scoreStoragePath"), undefined);
  assert.equal(deleted.length, 1, 'Unlinking a library score never deletes the stored file');
  const library=context.state.scoreLibrary;
  library.categories=[
    {id:'b',name:'나',createdAt:'2025-01-01'}, {id:'a10',name:'가10',createdAt:'2026-03-01'},
    {id:'a2',name:'가2',createdAt:'2026-01-01'}, {id:'old',name:'다'}
  ];
  library.files=[
    {id:'1',categoryId:'a10',title:'곡10',fileName:'a.pdf',uploadedAt:'2026-04-01',size:30,path:'1'},
    {id:'2',categoryId:'a2',title:'곡2',fileName:'c.pdf',uploadedAt:'2026-02-01',size:50,path:'2'},
    {id:'3',categoryId:'a2',title:'왈츠',fileName:'b.pdf',uploadedAt:'2026-03-01',size:10,path:'3'}
  ];
  run("scoreLibrarySelectedCategoryId='all'; renderScoreLibrary()");
  const before=JSON.stringify([library.categories,library.files]);
  const order=attr=>Array.from(container.innerHTML.matchAll(new RegExp('data-library-'+attr+'="([^"]+)"','g')),m=>m[1]);
  const check=(group,field,expected,reverse)=>{
    const attr=group==='Category'?'category':'open';
    context.changeLibrarySort(group,field);
    assert.deepEqual(order(attr),expected,field);
    context.changeLibrarySort(group);
    assert.deepEqual(order(attr),reverse,field+' reversed');
  };
  check('Category','name',['all','a2','a10','b','old'],['all','old','b','a10','a2']);
  check('Category','count',['all','a2','a10','b','old'],['all','b','old','a10','a2']);
  check('Category','created',['all','a10','a2','b','old'],['all','b','a2','a10','old']);
  check('Category','latest',['all','a10','a2','b','old'],['all','a2','a10','b','old']);
  check('File','title',['2','1','3'],['3','1','2']);
  check('File','filename',['1','3','2'],['2','3','1']);
  check('File','size',['2','1','3'],['3','1','2']);
  check('File','category',['2','3','1'],['1','2','3']);
  check('File','uploaded',['1','3','2'],['2','3','1']);
  assert.equal(elements.libraryFileDirection.textContent,'↑ 오래된순');
  run("scoreLibrarySelectedCategoryId='a2'; renderScoreLibrary()");
  assert.deepEqual(order('open'),['2','3']);
  context.changeLibrarySort('File');
  assert.equal(elements.libraryFileDirection.textContent,'↓ 최신순');
  assert.deepEqual(order('open'),['3','2']);
  context.changeLibrarySort('File');
  run("scoreLibrarySelectedCategoryId='all'");
  elements.scoreLibrarySearch.value='곡';
  run('renderScoreLibrary()');
  assert.deepEqual(order('open'),['2','1']);
  run("scoreLibrarySelectedCategoryId='a2'; renderScoreLibrary()");
  assert.deepEqual(order('open'),['2']);
  assert.equal(JSON.stringify([library.categories,library.files]),before);
  assert.deepEqual(JSON.parse(stored.get('remote')).state.scoreLibrary.sort,{
    Category:{field:'latest',descending:false},File:{field:'uploaded',descending:false}
  });
  context.openLibraryTitle('2');
  assert.equal(elements.libraryTitleInput.value,'곡2');
  elements.libraryTitleInput.value='   ';
  context.saveLibraryTitle();
  assert.equal(elements.libraryTitleDialog.open,true);
  assert.equal(library.files[1].title,'곡2');
  elements.libraryTitleInput.value='  눈꽃 <독주>  ';
  context.saveLibraryTitle();
  assert.equal(elements.libraryTitleDialog.open,false);
  assert.deepEqual(JSON.parse(stored.get('remote')).state.scoreLibrary.files[1],
    {...JSON.parse(before)[1][1],title:'눈꽃 <독주>'});
  elements.scoreLibrarySearch.value='ㄴㄲ';
  run('renderScoreLibrary()');
  assert.deepEqual(order('open'),['2']);
  assert.ok(container.innerHTML.includes('눈꽃 &lt;독주&gt;'));
  assert.ok(container.innerHTML.includes('c.pdf'));
  context.scoreLibrarySelectedCategoryId='a2';
  elements.scoreLibrarySearch.value='없는 악보';
  context.flushChanges=async()=>false;
  await context.handleScoreLibraryUpload({target:{files:[{...pdf,name:'큰 악보.pdf',size:49254238}]}});
  assert.match(messages.at(-1),/목록 저장 실패/);
  assert.equal(elements.libraryUploadRetry.hidden,false);
  const beforeRetry=uploaded.length;
  context.flushChanges=async()=>true;
  await context.saveLibraryUpload();
  assert.equal(uploaded.length,beforeRetry);
  assert.equal(elements.libraryUploadRetry.hidden,true);
  assert.equal(elements.scoreLibrarySearch.value,'');
  assert.match(container.innerHTML,/just-uploaded/);
  assert.match(container.innerHTML,/큰 악보.pdf/);
  console.log('SCORE_LIBRARY_TEST_OK: category CRUD, upload, organization, authentication, and persistence');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
