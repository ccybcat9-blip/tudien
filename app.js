'use strict';
// Từ điển Lào - Việt / Việt - Lào (bản web cho iPhone). Dữ liệu nằm trong bộ nhớ, sửa đổi lưu trong IndexedDB.
const DATA_FILES = ['data/lv.json', 'data/vl.json'];
const $ = id => document.getElementById(id);

// ================= Chuẩn hoá chữ =================
const TONE = /(o)([̣̀́̃̉])([ae])|(u)([̣̀́̃̉])(y)/g;
function key(s) {
  let d = (s || '').trim().toLowerCase().normalize('NFD');
  d = d.replace(TONE, (m, a, t, b, c, t2, e) => a ? a + b + t : c + e + t2);   // hoá = hóa, thuỷ = thủy
  return d.normalize('NFC').replace(/ໜ/g, 'ຫນ').replace(/ໝ/g, 'ຫມ').replace(/ຼ/g, 'ລ');
}
const hasLao = s => /[຀-໿]/.test(s);
function plain(s) {
  if (hasLao(s || '')) return key(s);
  return key(s).normalize('NFD').replace(/đ/g, 'd').replace(/\p{Mn}/gu, '');
}
const _ta = document.createElement('textarea');
function decode(s) { _ta.innerHTML = s; return _ta.value; }
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const textOf = h => key(decode((h || '').replace(/<[^>]+>/g, ' ')));

// ================= Dữ liệu =================
const all = new Map();          // id → {id,d,w,m,r,k,p}
let sorted = [[], []];          // theo từng từ điển: sắp theo k
let sortedP = [[], []];         // sắp theo p (không dấu) rồi k
let baseCount = 0;

function mk(id, d, w, m, r) { return { id, d, w, m, r, k: key(w), p: plain(w), t: null }; }
const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;
function rebuild() {
  for (const d of [0, 1]) {
    const arr = [];
    for (const e of all.values()) if (e.d === d) arr.push(e);
    sorted[d] = arr.slice().sort((a, b) => cmp(a.k, b.k) || a.id - b.id);
    sortedP[d] = arr.sort((a, b) => cmp(a.p, b.p) || cmp(a.k, b.k) || a.id - b.id);
  }
}
function lowerBound(arr, col, k) {
  let lo = 0, hi = arr.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid][col] < k) lo = mid + 1; else hi = mid; }
  return lo;
}

// Lấy các từ đứng quanh từ cần tra (giống lật từ điển giấy)
function around(d, q, before = 100, after = 400) {
  const k = key(q);
  const usePlain = d === 1 && plain(k) === k;
  const arr = usePlain ? sortedP[d] : sorted[d], col = usePlain ? 'p' : 'k';
  const i = lowerBound(arr, col, k);
  const list = arr.slice(Math.max(0, i - before), i + after);
  const index = Math.min(i, before);
  const found = i < arr.length && arr[i][col].startsWith(k);
  return { list, index, found };
}
function searchMeaning(d, q, limit = 1000) {
  const k = key(q);
  if (!k) return sorted[d].slice(0, limit);
  const res = [];
  for (const e of sorted[d]) {
    if (e.t === null) e.t = textOf(e.m);
    if (e.k.includes(k) || e.t.includes(k)) res.push(e);
  }
  res.sort((a, b) => (b.k === k) - (a.k === k) || a.k.length - b.k.length || cmp(a.k, b.k));
  return res.slice(0, limit);
}
function findExact(d, w) {
  const k = key(w), arr = sorted[d], i = lowerBound(arr, 'k', k);
  return i < arr.length && arr[i].k === k ? arr[i] : null;
}

// ================= IndexedDB: lưu các thay đổi của người dùng =================
let idb;
function openDb() {
  return new Promise((ok, fail) => {
    const r = indexedDB.open('tudien', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('edits', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}
function tx(mode, fn) {
  return new Promise((ok, fail) => {
    const t = idb.transaction('edits', mode), st = t.objectStore('edits');
    const r = fn(st);
    t.oncomplete = () => ok(r && r.result);
    t.onerror = () => fail(t.error);
  });
}
const getEdits = () => tx('readonly', st => st.getAll());
const putEdit = rec => tx('readwrite', st => st.put(rec));
const clearEdits = () => tx('readwrite', st => st.clear());

function applyEdit(x) {
  if (x.del) all.delete(x.id);
  else all.set(x.id, mk(x.id, x.d, x.w, x.m, x.r || ''));
}

// ================= Hiển thị nghĩa (giống bản Windows) =================
const Br = "<br><span class='bul'>•</span>";
const HeadRx = /<p>\s*<b>([^<]*?)\s*(?:<sub>\s*([^<]*?)\s*<\/sub>)?\s*([IV]{1,3})?\s*<\/b>/g;
const RefRx = /(ຄື|Nh(?:<i>)?\.(?:<\/i>)?|Như)((?:\s|<\/?[bi]>|&nbsp;)*)<b>(.+?)<\/b>/g;
const SenseRx = /<b>\s*(\d{1,2}|I{1,3}|IV|V)\s*(?:<i>)?\.?(?:<\/i>)?\s*<\/b>(?:\s*<i>\s*\.\s*<\/i>|\s*\.)?/g;
const Diamond = /\s*((?:<\/?[bi]>\s*)*)♦\s*((?:<\/[bi]>\s*)*)/g;
const sig = w => [...key(w).replace(/\s/g, '')].sort().join('');

function removeRepeatedHeadword(m, word) {
  if (!m) return '';
  const wk = sig(word);
  m = m.replace(/<h3>[\s\S]*?<\/h3>/g, '');
  return m.replace(HeadRx, (x, g1, g2, g3, off, s) => {
    if (sig(decode(g1)) !== wk) return x;
    const next = off + x.length;
    if (next < s.length && /\p{Mn}/u.test(s[next])) return x;    // dữ liệu bị cắt giữa chữ Lào → giữ nguyên
    const n = (g2 || '').trim(), roman = g3 || '';
    return (n ? `<p><span class='hn'>${n}</span>` : '<p>') + (roman ? `<b class='rm'>${roman}</b>` : '');
  });
}

function format(m) {
  if (!m) return '';
  // 1) Từ tham chiếu (ຄື / Nh.) → liên kết bấm được
  m = m.replace(RefRx, (x, g1, g2, inner) => {
    let t = inner.replace(/<sub>.*?<\/sub>/g, '');
    t = decode(t.replace(/<[^>]+>/g, '')).trim().replace(/[.,;: ]+$/, '').trim();
    if (!t) return x;
    return `${g1}${g2}<b><a class='ref' data-w="${esc(t)}">${inner}</a></b>`;
  });
  // 2) Nghĩa đánh số 1, 2, 3... xuống dòng (trừ khi ở đầu đoạn)
  m = m.replace(SenseRx, (x, g1, off, s) => (off === 0 || s.slice(off - 3, off) === '<p>') ? x : `<br><b class='sn'>${g1}.</b> `);
  // 3) Ví dụ đầu tiên của mỗi nghĩa xuống dòng
  m = breakFirstExamples(m);
  // 4) Các ví dụ sau dấu ♦ xuống dòng
  m = m.replace(Diamond, (x, g1, g2) => g1 + g2.trim() + Br);
  return m;
}

function breakFirstExamples(m) {
  const bounds = [];
  for (const b of m.matchAll(/<p>|<br>/g)) bounds.push(b.index + b[0].length);
  bounds.push(m.length);
  let out = '', segStart = 0;
  for (const end of bounds) {
    if (end < segStart) continue;
    out += breakSegment(m.substring(segStart, end), segStart >= 4 && m.substring(segStart - 4, segStart) === '<br>');
    segStart = end;
  }
  return out + m.substring(segStart);
}

function breakSegment(seg, afterBr = false) {
  // Dòng người dùng tự xuống dòng mà là câu ví dụ "...: ..." thì cũng thụt vào và có dấu •
  let lineIsExample = false;
  let canBeExample = afterBr && !seg.trimStart().startsWith("<b class='sn'>") && !seg.trimStart().startsWith("<span class='bul'>");
  let inTag = false, paren = 0, lastDot = -1, textSince = 0;
  const cuts = [];
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    if (c === '<') { inTag = true; continue; }
    if (inTag) { if (c === '>') inTag = false; continue; }
    if (c === '♦') { lastDot = -1; continue; }
    if (c === '(') paren++;
    else if (c === ')') { if (paren > 0) paren--; }
    else if (paren === 0 && c === '.') { if (textSince > 3) lastDot = i; }
    else if (paren === 0 && c === ':') {
      if (lastDot >= 0) cuts.push(lastDot + 1);
      else if (canBeExample && !cuts.length) lineIsExample = true;
      canBeExample = false; lastDot = -1;
    }
    if (!/\s/.test(c)) textSince++;
  }
  // Dòng tự xuống dòng không có ":" nhưng có phần in nghiêng và không bắt đầu bằng từ loại (ຄ., ນ., dt....) → cũng là ví dụ
  if (!lineIsExample && !cuts.length && afterBr && seg.includes('<i>') && !seg.trimStart().startsWith("<b class='sn'>") && !seg.trimStart().startsWith("<span class='bul'>")) {
    const plainText = decode(seg.replace(/<[^>]+>/g, '')).trim();
    if (plainText && !/^\S{1,5}\.(\s|$)/.test(plainText)) lineIsExample = true;
  }
  const Bul = "<span class='bul'>•</span>";
  if (!cuts.length) return lineIsExample ? Bul + seg.trimStart() : seg;
  let out = '', pos = 0;
  for (let cut of cuts) {
    const mm = seg.substring(cut).match(/^(\s*<\/[bi]>)*/);
    cut += mm[0].length;
    out += seg.substring(pos, cut) + Br;
    pos = cut;
    while (pos < seg.length && /\s/.test(seg[pos])) pos++;
  }
  out += seg.substring(pos);
  return lineIsExample ? Bul + out.trimStart() : out;
}

// Dữ liệu gốc có ~4.700 chỗ dấu chữ Lào bị gõ lặp (ví dụ ເວົ້ົ້າ). Windows tự ẩn, còn iPhone hiện thành vòng tròn chấm → bỏ dấu lặp khi hiển thị.
const LaoMarks = /[\u0eb1\u0eb4-\u0ebc\u0ec8-\u0ecd]{2,}/g;
const fixLao = s => s && s.replace(LaoMarks, r => [...new Set(r)].join(''));
function entryHtml(e) { return fixLao(entryHtml0(e)); }
function entryHtml0(e) {
  let h = `<h1>${esc(e.w)}</h1>${format(removeRepeatedHeadword(e.m, e.w))}`;
  const rel = (e.r || '').split('|').filter(Boolean);
  if (rel.length) h += "<div class='rel'>Từ liên quan: " + rel.map(w => `<a data-w="${esc(w)}">${esc(w)}</a>`).join('') + '</div>';
  return h;
}
const toEditable = h => (h || '').replace(/<br\s*\/?>/gi, '\n').replace(/(<\/h3>|<\/p>)/gi, '$1\n').replace(/\s+$/, '');
const fromEditable = t => (t || '').replace(/\r\n/g, '\n').trim().replace(/(<\/h3>|<\/p>)\n/gi, '$1').replace(/\n/g, '<br>');

// ================= Giao diện =================
let dict = 0, cur = null, list = [], selIdx = -1;
let fontPx = +localStorage.getItem('fontPx') || 18;
const isWide = () => matchMedia('(min-width:700px)').matches;

function setDict(d, rerun = true) {
  dict = d;
  try { localStorage.setItem('dict', d); } catch (e) {}
  document.body.className = document.body.className.replace(/\b(lv|vl)\b/g, '').trim() + (d ? ' vl' : ' lv');
  $('segLV').classList.toggle('on', d === 0);
  $('segVL').classList.toggle('on', d === 1);
  document.querySelector('meta[name=theme-color]').content = d ? '#c62828' : '#1565c0';
  updateCount();
  if (rerun) runSearch(false);
}
function updateCount() { $('mInfo').textContent = `Phiên bản ${$('appVersion').textContent} · Tác giả: Phạm Hồng Quang · ${sorted[0].length.toLocaleString('vi')} từ Lào-Việt, ${sorted[1].length.toLocaleString('vi')} từ Việt-Lào.`; }

function autoDetect() {
  if ($('chkMeaning').checked) return;
  const t = $('q').value.trim();
  if (!t) return;
  const want = hasLao(t) ? 0 : (/\p{L}/u.test(t) ? 1 : dict);
  if (want !== dict) setDict(want, false);
}

function runSearch(openFirst, selectId = 0) {
  const q = $('q').value;
  let idx = 0, found = true;
  if (!$('chkMeaning').checked && q.trim()) {
    ({ list, index: idx, found } = around(dict, q));
    $('lblCount').textContent = found ? '' : 'Không có từ này';
  } else {
    list = $('chkMeaning').checked ? searchMeaning(dict, q) : sorted[dict].slice(0, 1000);
    $('lblCount').textContent = list.length >= 1000 ? 'Hơn 1000 kết quả' : `${list.length} kết quả`;
  }
  if (selectId) { const i = list.findIndex(x => x.id === selectId); if (i >= 0) { idx = i; found = true; } }
  renderList();
  if (!list.length || !found) {
    selIdx = -1; cur = null;
    if (list.length) scrollToIdx(Math.min(idx, list.length - 1), false);
    showNotFound(q);
    if (openFirst) openDetail();
  } else {
    idx = Math.min(idx, list.length - 1);
    select(idx, false);
    scrollToIdx(idx, true);
    if (openFirst) openDetail();
  }
}

function renderList() {
  const ul = $('list');
  const frag = document.createDocumentFragment();
  list.forEach((e, i) => { const li = document.createElement('li'); li.textContent = fixLao(e.w); li.dataset.i = i; frag.appendChild(li); });
  ul.replaceChildren(frag);
  if (!list.length) ul.innerHTML = "<li class='msg'>Không có kết quả.</li>";
}
function scrollToIdx(i, center) {
  const li = $('list').children[i];
  if (li) $('list').scrollTop = Math.max(0, li.offsetTop - (center ? 3 * li.offsetHeight : 0));
}
function select(i, scroll = true) {
  const ul = $('list');
  if (selIdx >= 0 && ul.children[selIdx]) ul.children[selIdx].classList.remove('sel');
  selIdx = i; cur = list[i];
  if (ul.children[i]) ul.children[i].classList.add('sel');
  if (scroll) { const li = ul.children[i]; if (li && (li.offsetTop < ul.scrollTop || li.offsetTop > ul.scrollTop + ul.clientHeight - li.offsetHeight)) scrollToIdx(i, true); }
  showEntry();
}
function showEntry() {
  const d = $('detail');
  d.innerHTML = cur ? entryHtml(cur) : '';
  d.scrollTop = 0;
}
function showNotFound(q) {
  $('detail').innerHTML = q.trim()
    ? `<div class='empty'>Không tìm thấy "<b>${esc(q.trim())}</b>".<br><br>Danh sách đang hiện các từ gần nhất.<br><button id='addHere'>➕ Thêm từ này</button></div>`
    : "<div class='empty'>Gõ từ cần tra vào ô tìm kiếm.</div>";
  const b = $('addHere'); if (b) b.onclick = () => openEditor(null);
}
// Mở trang nghĩa thì ghi thêm 1 bước vào lịch sử, để nút/vuốt Quay lại của Android đưa về danh sách thay vì thoát app
// iPhone/iPad: không ghi lịch sử (cử chỉ vuốt mép của iOS sẽ làm màn hình nháy); dùng vuốt riêng của app
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function openDetail() {
  document.body.classList.add('showDetail'); $('q').blur();
  if (!isIOS && !isWide() && !(history.state && history.state.d)) history.pushState({ d: 1 }, '');
}
function closeDetail() {
  if (history.state && history.state.d) history.back();      // popstate sẽ đóng trang nghĩa
  else document.body.classList.remove('showDetail');
}
window.addEventListener('popstate', () => {
  const sheet = ['editSheet', 'menuSheet'].map($).find(x => !x.classList.contains('hidden'));
  if (sheet) {                                                // đang mở bảng sửa/menu: Quay lại chỉ đóng bảng đó
    sheet.classList.add('hidden');
    if (!isIOS && document.body.classList.contains('showDetail')) history.pushState({ d: 1 }, '');
    return;
  }
  document.body.classList.remove('showDetail');
});
function setFont(px) { fontPx = Math.max(12, Math.min(40, px)); localStorage.setItem('fontPx', fontPx); document.documentElement.style.setProperty('--fs', fontPx + 'px'); $('fVal').textContent = fontPx; }
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), 2200); }

function gotoWord(w) {
  $('chkMeaning').checked = false;
  $('q').value = w;
  autoDetect();
  runSearch(true);
}

// ---------- Thêm / Sửa / Xoá ----------
let editing = null;
function openEditor(e) {
  editing = e;
  const q = $('q').value.trim();
  $('eTitle').textContent = e ? 'Sửa từ' : 'Thêm từ mới';
  $('eDict').value = e ? e.d : dict;
  $('eWord').value = e ? e.w : (q && !findExact(dict, q) ? q : '');
  $('eMeaning').value = e ? toEditable(e.m) : '';
  $('eRelated').value = e ? (e.r || '').split('|').filter(Boolean).join('; ') : '';
  preview();
  $('editSheet').classList.remove('hidden');
}
function preview() {
  const w = $('eWord').value.trim();
  $('ePreview').innerHTML = entryHtml({ w, m: fromEditable($('eMeaning').value), r: '' });
}
function wrapSel(tag) {
  const t = $('eMeaning'), s = t.selectionStart, e = t.selectionEnd, v = t.value;
  t.value = v.slice(0, s) + `<${tag}>` + v.slice(s, e) + `</${tag}>` + v.slice(e);
  t.focus(); t.setSelectionRange(s + tag.length + 2, e + tag.length + 2);
  preview();
}
async function saveEditor() {
  const w = $('eWord').value.normalize('NFC').trim();
  if (!w) { alertMsg('Hãy nhập từ.'); return; }
  const d = +$('eDict').value;
  const ex = findExact(d, w);
  if (ex && (!editing || ex.id !== editing.id) && !confirm(`Từ "${ex.w}" đã có trong từ điển. Vẫn lưu thêm một mục nữa?`)) return;
  const rec = {
    id: editing ? editing.id : 10000000 + Date.now(),
    d, w, m: fromEditable($('eMeaning').value).normalize('NFC'),
    r: $('eRelated').value.split(/[;|]/).map(x => x.trim()).filter(Boolean).join('|').normalize('NFC'),
  };
  try { await putEdit(rec); } catch (err) { alertMsg('Lỗi khi lưu: ' + err); return; }
  applyEdit(rec); rebuild(); updateCount();
  $('editSheet').classList.add('hidden');
  setDict(d, false);
  $('chkMeaning').checked = false;
  $('q').value = w;
  runSearch(!isWide(), rec.id);
  toast(`Đã lưu từ "${w}".`);
}
async function deleteCurrent() {
  if (!cur) { toast('Hãy chọn một từ trước.'); return; }
  if (!confirm(`Bạn có chắc muốn xoá từ "${cur.w}" không?`)) return;
  const w = cur.w, i = selIdx;
  try { await putEdit({ id: cur.id, del: true }); } catch (err) { alertMsg('Lỗi: ' + err); return; }
  all.delete(cur.id); rebuild(); updateCount();
  list.splice(i, 1); renderList();
  if (list.length) select(Math.min(i, list.length - 1)); else { cur = null; showEntry(); }
  toast(`Đã xoá từ "${w}".`);
}
const alertMsg = m => alert(m);

// ---------- Sao lưu / khôi phục ----------
async function doExport() {
  const edits = await getEdits();
  if (!edits.length) { toast('Bạn chưa thêm, sửa hay xoá từ nào.'); return; }
  const json = JSON.stringify({ app: 'tudien-lao-viet', version: 1, date: new Date().toISOString(), edits });
  const name = `TuDien-saoluu-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([json], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function doImport(file) {
  try {
    const o = JSON.parse(await file.text());
    if (!o || !Array.isArray(o.edits)) throw new Error('File không đúng định dạng');
    if (!confirm(`Nhập ${o.edits.length} thay đổi từ bản sao lưu?`)) return;
    for (const x of o.edits) { await putEdit(x); applyEdit(x); }
    rebuild(); updateCount(); runSearch(false);
    toast('Đã nhập bản sao lưu.');
  } catch (e) { alertMsg('Không đọc được bản sao lưu: ' + e.message); }
}
async function doReset() {
  if (!confirm('Khôi phục dữ liệu gốc sẽ XOÁ mọi từ bạn đã thêm, sửa, xoá.\nNên sao lưu trước. Tiếp tục?')) return;
  await clearEdits();
  location.reload();
}
function showHelp() {
  cur = null;
  $('detail').innerHTML = `<h1>Hướng dẫn</h1>
<p><b>Tra từ:</b> gõ vào ô tìm kiếm. Gõ chữ Lào thì tự chuyển sang Lào → Việt, gõ chữ Việt thì tự chuyển sang Việt → Lào.
Tiếng Việt gõ không dấu cũng được (ví dụ <i>an ninh</i>, <i>hoa</i>). Kiểu dấu cũ/mới (hoá/hóa, thuỷ/thủy) đều tìm ra.</p>
<p>Danh sách hiện các từ đứng quanh từ đang tra, từ khớp được tô màu. Bấm phím <b>Tìm</b> trên bàn phím để mở ngay nghĩa của từ đó.
Nút ◀ ▶ để xem từ trước, từ sau.</p>
<p><b>Tìm cả trong nghĩa:</b> đánh dấu ô này để tìm các mục có chữ bạn gõ trong phần nghĩa.</p>
<p><b>Thêm / Sửa / Xoá:</b> nút ＋ ở góc dưới danh sách để thêm từ; khi xem một từ, bấm ✏️ để sửa, 🗑 để xoá.</p>
<p><b>Dữ liệu</b> nằm ngay trong iPhone, dùng được khi không có mạng. Các từ bạn thêm/sửa/xoá chỉ lưu trên máy này;
thỉnh thoảng hãy vào ☰ → <i>Sao lưu</i> để lưu một bản dự phòng (vào ứng dụng Tệp hoặc gửi qua Zalo, mail...).</p>`;
  $('menuSheet').classList.add('hidden');
  openDetail();
}

// ---------- Gắn sự kiện ----------
let deb;
function wire() {
  $('segLV').onclick = () => setDict(0);
  $('segVL').onclick = () => setDict(1);
  $('q').addEventListener('input', () => { autoDetect(); clearTimeout(deb); deb = setTimeout(() => runSearch(false), 120); });
  $('q').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(deb); runSearch(true); } });
  $('btnClear').onclick = () => { $('q').value = ''; runSearch(false); $('q').focus(); };
  $('chkMeaning').onchange = () => runSearch(false);
  $('list').addEventListener('click', e => { const li = e.target.closest('li[data-i]'); if (li) { select(+li.dataset.i, false); openDetail(); } });
  $('detail').addEventListener('click', e => { const a = e.target.closest('a[data-w]'); if (a) { e.preventDefault(); gotoWord(a.dataset.w); } });
  $('btnBack').onclick = closeDetail;
  $('btnPrev').onclick = () => { if (selIdx > 0) select(selIdx - 1); };
  $('btnNext').onclick = () => { if (selIdx >= 0 && selIdx < list.length - 1) select(selIdx + 1); };
  $('btnEdit').onclick = () => cur ? openEditor(cur) : toast('Hãy chọn một từ trước.');
  $('btnDel').onclick = deleteCurrent;
  $('fabAdd').onclick = () => openEditor(null);
  $('btnMenu').onclick = () => $('menuSheet').classList.remove('hidden');
  $('mClose').onclick = () => $('menuSheet').classList.add('hidden');
  $('menuSheet').onclick = e => { if (e.target.id === 'menuSheet') $('menuSheet').classList.add('hidden'); };
  $('mAdd').onclick = () => { $('menuSheet').classList.add('hidden'); openEditor(null); };
  $('mExport').onclick = doExport;
  $('mImport').onclick = () => $('fileImport').click();
  $('fileImport').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) doImport(f); };
  $('mReset').onclick = doReset;
  $('mHelp').onclick = showHelp;
  $('fMinus').onclick = () => setFont(fontPx - 2);
  $('fPlus').onclick = () => setFont(fontPx + 2);
  $('eCancel').onclick = () => $('editSheet').classList.add('hidden');
  $('eSave').onclick = saveEditor;
  $('eBold').onclick = () => wrapSel('b');
  $('eItal').onclick = () => wrapSel('i');
  let pt; const pv = () => { clearTimeout(pt); pt = setTimeout(preview, 250); };
  $('eMeaning').addEventListener('input', pv); $('eWord').addEventListener('input', pv);
  // Đang xem nghĩa: vuốt từ trái sang phải = bấm nút "‹ Danh sách"
  let sx = null, sy = 0;
  document.addEventListener('touchstart', e => {
    sx = null;
    if (!document.body.classList.contains('showDetail') || e.touches.length !== 1) return;
    if (!$('editSheet').classList.contains('hidden') || !$('menuSheet').classList.contains('hidden')) return;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY;
  }, { passive: true });
  document.addEventListener('touchend', e => {
    if (sx === null) return;
    const t = e.changedTouches[0], dx = t.clientX - sx, dy = Math.abs(t.clientY - sy);
    sx = null;
    // Chờ một chút: nếu iPhone đã tự "quay lại" bằng cử chỉ vuốt mép của hệ thống thì không quay lại thêm lần nữa
    // (quay lại 2 lần làm app tải lại từ đầu và nhảy về từ điển Lào - Việt)
    if (dx > 60 && dy < dx * 0.7) setTimeout(() => { if (document.body.classList.contains('showDetail')) $('btnBack').click(); }, isIOS ? 0 : 120);
  }, { passive: true });
}

// ================= Khởi động =================
async function fetchJson(url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(url + ': ' + res.status);
  const total = +res.headers.get('content-length') || 0;
  if (!res.body || !total) return res.json();
  const reader = res.body.getReader(), chunks = []; let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; onProgress(got / total); }
  const buf = new Uint8Array(got); let o = 0; for (const c of chunks) { buf.set(c, o); o += c.length; }
  return JSON.parse(new TextDecoder().decode(buf));
}

// Bản cập nhật do app Windows đăng lên (data/updates.json). Áp dụng trước các sửa đổi trên chính iPhone.
let serverUpdate = null;
async function applyServerUpdates() {
  try {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 6000);
    const res = await fetch('data/updates.json?t=' + Date.now(), { cache: 'no-store', signal: ctl.signal });
    clearTimeout(tm);
    if (!res.ok) return;
    const o = await res.json();
    if (!o || !Array.isArray(o.upserts)) return;
    for (const id of o.deletes || []) all.delete(id);
    for (const x of o.upserts) all.set(x.id, mk(x.id, x.d, x.w, x.m, x.r || ''));
    serverUpdate = { date: o.date, n: o.upserts.length + (o.deletes || []).length };
  } catch (e) { console.warn('updates', e); }
}

async function start() {
  setFont(fontPx);
  wire();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  try {
    const prog = [0, 0];
    const show = () => { $('splashBar').style.width = Math.round((prog[0] + prog[1]) * 50) + '%'; };
    const [lv, vl] = await Promise.all(DATA_FILES.map((f, i) => fetchJson(f, p => { prog[i] = p; show(); })));
    $('splashMsg').textContent = 'Đang chuẩn bị...';
    await new Promise(r => setTimeout(r, 0));
    [lv, vl].forEach((rows, d) => rows.forEach((r, i) => { const id = d * 1000000 + i + 1; all.set(id, mk(id, d, r[0], r[1], r[2])); }));
    baseCount = all.size;
    await applyServerUpdates();
    try { idb = await openDb(); (await getEdits()).forEach(applyEdit); } catch (e) { console.warn(e); }
    rebuild();
  } catch (e) {
    $('splashMsg').innerHTML = 'Không tải được dữ liệu từ điển.<br>Lần mở đầu tiên cần có mạng.<br><br><small>' + esc(e.message || e) + '</small>';
    return;
  }
  setDict(+localStorage.getItem('dict') === 1 ? 1 : 0, false);   // nhớ từ điển đang dùng lần trước
  runSearch(false);
  if (isWide()) showHelpIfEmpty();
  $('splash').classList.add('hidden');
  if (serverUpdate && serverUpdate.n && localStorage.getItem('lastUpdate') !== serverUpdate.date) {
    localStorage.setItem('lastUpdate', serverUpdate.date);
    if (typeof toast === 'function') toast(`Đã nhận cập nhật từ máy tính (${serverUpdate.n} thay đổi).`);
  }
}
function showHelpIfEmpty() { if (!cur) $('detail').innerHTML = "<div class='empty'>Gõ từ cần tra vào ô tìm kiếm.</div>"; }
start();
