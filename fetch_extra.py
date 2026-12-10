"""Download extra training photos from curated Wikimedia Commons categories (free licences only), with credits."""
import csv, json, os, re, sys, time, urllib.parse, urllib.request
sys.stdout.reconfigure(encoding='utf-8')
OUT = sys.argv[1]
UA = {'User-Agent': 'beach-dataset-builder/1.0 (educational; python urllib)'}
OK = re.compile(r'^(cc0|public domain|pd|cc by(-sa)? [0-9.]+|cc by(-sa)?)$', re.I)
CATS = {
    'trapped_animal': ['Sea turtles in nets', 'Whale entanglement', 'Animals affected by marine debris',
                       'Morus bassanus affected by plastic waste', 'Phoebastria immutabilis affected by plastic waste',
                       'Animals with plastic waste', 'Birds with plastic waste', 'Plastic waste as cause of death', 'Animals in waste'],
    'oil_tar': ['Tarballs', 'Oiled birds', 'Oiled animals', 'Refugio oil spill', 'Rena oil spill', 'Guimaras oil spill',
                '2021 Israel oil spill', 'MT Princess Empress oil spill', 'Jiyeh power station oil spill', '2024 Manila Bay oil spill',
                'Cosco Busan Oil Spill', '1969 Santa Barbara oil spill'],
}
MAX_PER_CAT = 60

def api(**p):
    p.update(format='json')
    u = 'https://commons.wikimedia.org/w/api.php?' + urllib.parse.urlencode(p)
    for i in range(3):
        try: return json.load(urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=30))
        except Exception: time.sleep(2)
    return {}

def files_in(cat, depth=1):
    out, sub = [], []
    cont = {}
    while True:
        r = api(action='query', list='categorymembers', cmtitle='Category:' + cat, cmtype='file|subcat', cmlimit=500, **cont)
        for m in r.get('query', {}).get('categorymembers', []):
            (sub if m['ns'] == 14 else out).append(m['title'])
        if 'continue' not in r: break
        cont = {'cmcontinue': r['continue']['cmcontinue']}
    if depth > 0:
        for s in sub[:15]: out += files_in(s.replace('Category:', ''), depth - 1)
    return out

def info(titles):
    r = api(action='query', titles='|'.join(titles), prop='imageinfo', iiprop='url|extmetadata|mime', iiurlwidth=480)
    for p in r.get('query', {}).get('pages', {}).values():
        ii = (p.get('imageinfo') or [{}])[0]
        if ii.get('mime') not in ('image/jpeg', 'image/png'): continue
        m = ii.get('extmetadata', {})
        lic = re.sub('<[^>]+>', '', m.get('LicenseShortName', {}).get('value', '')).strip()
        if not OK.match(lic): continue
        yield p['title'], ii.get('thumburl') or ii['url'], ii.get('descriptionurl', ''), re.sub('<[^>]+>', '', m.get('Artist', {}).get('value', '?')).strip()[:100], lic

seen = set()
with open(os.path.join(OUT, 'credits.csv'), 'w', newline='', encoding='utf-8') as cf:
    w = csv.writer(cf); w.writerow(['file', 'class', 'source page', 'author', 'licence'])
    for cls, cats in CATS.items():
        os.makedirs(os.path.join(OUT, cls), exist_ok=True)
        for cat in cats:
            titles = [t for t in dict.fromkeys(files_in(cat)) if t not in seen][:MAX_PER_CAT * 2]
            got = 0
            for i in range(0, len(titles), 40):
                for title, url, page, author, lic in info(titles[i:i + 40]):
                    if got >= MAX_PER_CAT or title in seen: continue
                    seen.add(title)
                    slug = re.sub(r'[^a-z0-9]+', '-', cat.lower())[:20]
                    name = f'{slug}_{got:03d}.jpg'
                    try:
                        data = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30).read()
                        if len(data) < 5000: continue
                        open(os.path.join(OUT, cls, name), 'wb').write(data)
                        w.writerow([f'{cls}/{name}', cls, page, author, lic]); got += 1
                    except Exception: pass
                    time.sleep(0.15)
            print(f'{cls:15s} {cat:45s} {got}', flush=True)
