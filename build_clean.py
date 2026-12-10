"""Build the cleaned dataset from the visual review. Classes: trapped_animal, oil_tar, plastic_waste, nothing_to_report."""
import json, os, shutil, sys
S = os.path.dirname(os.path.abspath(__file__))
ORIG = os.path.join(S, 'data', 'SaveMy beach', 'beach_dataset')
EXTRA = os.path.join(S, 'data', 'extra')
OUT = os.path.join(S, 'data', 'clean')
f = lambda cls, n: os.path.join(ORIG, cls, f'{cls}_{n:04d}.jpg')

keep = {'trapped_animal': [], 'oil_tar': [], 'plastic_waste': [], 'nothing_to_report': []}
# --- original dataset (numbers = photo numbers on the review sheets)
keep['trapped_animal'] += [f('trapped_animal', n) for n in [4, 5, 6, 7, 13, 14, 17, 18, 22, 23, 25, 26, 32, 44, 81, 82, 84]]
keep['trapped_animal'] += [f('plastic_waste', 57)]                       # turtle on a net, was in plastic
keep['oil_tar'] += [f('oil_tar', n) for n in [0, 2, 3, 5, 11, 18, 22, 23, 26, 27, 28, 36, 37, 52, 54, 62, 65, 66, 81, 91, 92, 100, 111, 120, 126, 127, 128, 142]]
plastic_drop = {0, 3, 12, 13, 18, 20, 22, 27, 29, 34, 44, 45, 48, 56, 57, 59, 60, 61, 62, 63, 64, 66, 71, 72, 73, 74, 75, 78, 79, 80, 82, 83, 85, 86, 87, 89,
                93, 94, 95, 96, 97, 101, 102, 103, 104, 105, 109, 110, 125, 128, 137, 138, 140, 149}
keep['plastic_waste'] += [f('plastic_waste', n) for n in range(150) if n not in plastic_drop]
keep['plastic_waste'] += [f('other', 28)]                                # bottle on sand, was in other
clean_drop = {1, 2, 3, 4, 6, 7, 15, 16, 17, 19, 20, 21, 22, 23, 25, 53, 55, 68, 69, 92, 93, 101, 111, 113, 114, 121, 147, 149}
other_drop = {17, 21, 22, 28, 29, 34, 36, 37, 56, 71}
keep['nothing_to_report'] += [f('clean_beach', n) for n in range(150) if n not in clean_drop]
keep['nothing_to_report'] += [f('other', n) for n in range(106) if n not in other_drop]

# --- extra Commons photos (numbers = review sheet index)
def extra(cls, idx, sheetname):
    files = json.load(open(os.path.join(S, 'sheets', sheetname + '_index.json')))
    return [os.path.join(EXTRA, cls, files[i]) for i in idx]
keep['trapped_animal'] += extra('trapped_animal', [1, 5, 6, 7, 8, 10, 11, 12, 15, 16, 17, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 36, 37, 38, 39,
                                                   43, 44, 78, 79, 80, 124, 125, 126, 127, 140, 141, 142, 153, 154, 177, 180, 185, 186, 187, 188, 189, 190, 192, 193,
                                                   194, 196, 197, 198, 199, 200, 201, 204, 205, 208, 209, 210, 214, 215, 216, 217, 218, 219, 220, 225], 'xa')
if len(sys.argv) > 1:
    keep['oil_tar'] += extra('oil_tar', json.loads(sys.argv[1]), 'xo')

shutil.rmtree(OUT, ignore_errors=True)
for cls, paths in keep.items():
    os.makedirs(os.path.join(OUT, cls))
    for i, p in enumerate(paths):
        assert os.path.exists(p), p
        shutil.copy(p, os.path.join(OUT, cls, f'{cls}_{i:04d}' + os.path.splitext(p)[1]))
    print(f'{cls:18s} {len(paths)}')
