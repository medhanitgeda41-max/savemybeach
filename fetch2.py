"""Round 2 of extra photos: TACO litter on sand/water, Commons ghost nets, look-alikes and UAE beaches. Writes credits.csv."""
import csv, json, os, random, re, sys, time, urllib.request
sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
OUT = sys.argv[1]
UA = {'User-Agent': 'beach-dataset-builder/1.0 (educational; python urllib)'}
import importlib.util
spec = importlib.util.spec_from_file_location('fx', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fetch_extra_lib.py'))
fx = importlib.util.module_from_spec(spec); spec.loader.exec_module(fx)

CATS = {
    'ghost_net': ['Ghost nets', 'Abandoned fishing nets', 'Fishing nets on beaches', 'Marine debris fishing gear'],
    'lookalike': ['Rocks on beaches', 'Pebble beaches', 'Beach wrack', 'Seaweed on the beach', 'Wet rocks', 'Shingle beaches'],
    'uae_beach': ['Beaches of the United Arab Emirates', 'Beaches of Dubai', 'Beaches of Abu Dhabi', 'Beaches of Qatar', 'Beaches of Bahrain', 'Beaches of Oman'],
}
os.makedirs(OUT, exist_ok=True)
cf = open(os.path.join(OUT, 'credits.csv'), 'w', newline='', encoding='utf-8')
w = csv.writer(cf); w.writerow(['file', 'class', 'source page', 'author', 'licence'])
seen = set()
for cls, cats in CATS.items():
    os.makedirs(os.path.join(OUT, cls), exist_ok=True)
    for cat in cats:
        titles = [t for t in dict.fromkeys(fx.files_in(cat)) if t not in seen][:200]
        got = 0
        for i in range(0, len(titles), 40):
            for title, url, page, author, lic in fx.info(titles[i:i + 40]):
                if got >= 80 or title in seen: continue
                seen.add(title)
                name = f"{re.sub(r'[^a-z0-9]+', '-', cat.lower())[:20]}_{got:03d}.jpg"
                try:
                    data = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30).read()
                    if len(data) < 5000: continue
                    open(os.path.join(OUT, cls, name), 'wb').write(data)
                    w.writerow([f'{cls}/{name}', cls, page, author, lic]); got += 1
                except Exception: pass
                time.sleep(0.15)
        print(f'{cls:12s} {cat:40s} {got}', flush=True)

# TACO: litter photographed on sand / pebbles / water, not indoors or on pavement
a = json.load(open(sys.argv[2], encoding='utf-8'))
bg = {}
for s in a['scene_annotations']: bg.setdefault(s['image_id'], set()).update(s.get('background_ids', []))
ok = [im for im in a['images'] if bg.get(im['id']) and bg[im['id']] & {3, 6} and not bg[im['id']] & {1, 2}]
random.Random(7).shuffle(ok)
os.makedirs(os.path.join(OUT, 'taco'), exist_ok=True)
got = 0
for im in ok:
    if got >= 220: break
    url = im.get('flickr_640_url') or im.get('flickr_url')
    if not url: continue
    try:
        data = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30).read()
        if len(data) < 5000: continue
        name = f'taco_{got:03d}.jpg'
        open(os.path.join(OUT, 'taco', name), 'wb').write(data)
        w.writerow([f'taco/{name}', 'plastic_waste', im.get('flickr_url', url), 'TACO dataset (Proença & Simões 2020)', 'CC BY 4.0']); got += 1
    except Exception: pass
print(f'taco candidates {len(ok)}, downloaded {got}', flush=True)
cf.close()
