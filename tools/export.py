import sqlite3, json, sys
c = sqlite3.connect(sys.argv[1])
for d, name in ((0, 'lv'), (1, 'vl')):
    rows = [list(r) for r in c.execute('select word, meaning, related from entries where dict=? order by id', (d,))]
    with open(f'{sys.argv[2]}/{name}.json', 'w', encoding='utf-8') as f:
        json.dump(rows, f, ensure_ascii=False, separators=(',', ':'))
