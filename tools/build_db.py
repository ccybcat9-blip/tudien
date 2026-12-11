import csv, re, sqlite3, sys, unicodedata, html, os
csv.field_size_limit(10**9)
src_lv, src_vl, out = sys.argv[1:4]
H3 = re.compile(r'<h3[^>]*>(.*?)</h3>.*?<div class="mean">(.*?)</div>\s*</div>', re.S)
def clean_inner(s):
    s = re.sub(r'<!--.*?-->', '', s, flags=re.S)
    s = re.sub(r'<(/?)(\w+)[^>]*>', lambda m: f'<{m.group(1)}{m.group(2).lower()}>' if m.group(2).lower() in ('b','i','u','sub','sup','p','br') else '', s)
    s = re.sub(r'\s*\n\s*', ' ', s).strip()
    s = s.replace('<p></p>','')
    return s
def clean(m):
    parts = []
    for hw, mean in H3.findall(m):
        parts.append(f'<h3>{clean_inner(hw)}</h3>{clean_inner(mean)}')
    if not parts:
        return clean_inner(m)
    return ''.join(parts)
TONE = re.compile('(o)([\u0300\u0301\u0303\u0309\u0323])([ae])|(u)([\u0300\u0301\u0303\u0309\u0323])(y)')
def key(s):
    s = unicodedata.normalize('NFD', s.strip().lower())
    s = TONE.sub(lambda m: (m.group(1) or m.group(4)) + (m.group(3) or m.group(6)) + (m.group(2) or m.group(5)), s)
    s = unicodedata.normalize('NFC', s)
    return s.replace('\u0edc', '\u0eab\u0e99').replace('\u0edd', '\u0eab\u0ea1').replace('\u0ebc', '\u0ea5')
def plain(s):
    if any('\u0e80' <= c <= '\u0eff' for c in s): return key(s)
    s = unicodedata.normalize('NFD', key(s)).replace('đ','d')
    return ''.join(c for c in s if unicodedata.category(c) != 'Mn')
def text_of(h): return html.unescape(re.sub(r'<[^>]+>', ' ', h))
if os.path.exists(out): os.remove(out)
db = sqlite3.connect(out)
db.executescript('''
PRAGMA page_size=4096;
CREATE TABLE entries(id INTEGER PRIMARY KEY, dict INTEGER NOT NULL, word TEXT NOT NULL, wkey TEXT NOT NULL, wplain TEXT NOT NULL,
  meaning TEXT NOT NULL, mtext TEXT NOT NULL, related TEXT NOT NULL DEFAULT '');
CREATE TABLE meta(k TEXT PRIMARY KEY, v TEXT);
INSERT INTO meta VALUES('version','1');
''')
stats = {}
for d, f in ((0, src_lv), (1, src_vl)):
    rows = []; empty = 0
    for r in csv.DictReader(open(f, encoding='utf-8')):
        w = unicodedata.normalize('NFC', r['word']).strip()
        if not w: continue
        mh = unicodedata.normalize('NFC', clean(r['meaning']))
        if not mh: empty += 1
        rel = '|'.join(dict.fromkeys(x.strip() for x in r['related_words'].split('@@@@@@') if x.strip()))
        rows.append((d, w, key(w), plain(w), mh, key(text_of(mh)), unicodedata.normalize('NFC', rel)))
    db.executemany('INSERT INTO entries(dict,word,wkey,wplain,meaning,mtext,related) VALUES(?,?,?,?,?,?,?)', rows)
    stats[d] = (len(rows), empty)
db.executescript('''
CREATE INDEX ix_key ON entries(dict, wkey);
CREATE INDEX ix_plain ON entries(dict, wplain);
VACUUM; ANALYZE;''')
db.close()
print(stats, os.path.getsize(out)//1024//1024, 'MB')
