"""data/clean + reviewed round-2 photos -> data/clean2. New photos get an x2_ prefix."""
import json, os, shutil, sys
S = os.path.dirname(os.path.abspath(__file__)); D = os.path.join(S, 'data')
src, dst, ex = os.path.join(D, 'clean'), os.path.join(D, 'clean2'), os.path.join(D, 'extra2')
shutil.rmtree(dst, ignore_errors=True); shutil.copytree(src, dst)
idx = lambda c: json.load(open(os.path.join(S, 'sheets', f'g_{c}_index.json')))
ghost_keep = [1,3,4,6,7,8,9,10,14,15,17,18,19,23,24,25,26,27,28,34,35,43,44,45,53,55,56,57,58,62,63,65,67,68,69,70,71,72]
ghost_animal = [32,33,59,60,61,64,74,78]
look_drop = {0,5,6,8,10,12,19,21,23,40,62,72,99,101,102,103,117,118,119,127,133,136,142,209}
uae_keep = [30,40,42, 49,58,59,61,62,63,64,65,66,71,72,74,76,77,81,82,84,85,86,87,88,91,92,93,94,95,
 101,102,103,104,105,106,107,109,110,111,112,113,116,117,118,119,122,123,124,128,129,130,131,134,137,138,141,143,
 146,147,150,151,154,155,156,159,160,170,172,173,182,183,185,186,189,190,
 192,195,196,197,198,199,201,202,204,207,209,210,211,212,214,216,217,219,221,223,226,227,228,232,236,237,238,
 241,242,244,248,249,250,252,258,260,261,262,263,264,265,267,270,271,272,281,285,
 290,291,294,295,296,297,300,302,305,306,308,309,316,318,320,321,324,326,327,328,329,331,336,338,340,341,343,345]
taco_keep = [4,8,11,14,15,17,18,21,22,37,38,43,45, 49,53,54,59,60,72,73,74,76,87,88,
 97,98,101,105,108,114,116,117,119,121,124,128,129,132,134,138,139, 150,155,158,160,161,166,169,170,180,183,185,186,
 192,199,200,203,205,206,213,215,216]
plan = [('ghost_net', ghost_keep, 'ghost_net'), ('ghost_net', ghost_animal, 'trapped_animal'),
        ('lookalike', [i for i in range(len(idx('lookalike'))) if i not in look_drop], 'nothing_to_report'),
        ('uae_beach', uae_keep, 'nothing_to_report'), ('taco', taco_keep, 'plastic_waste')]
for folder, keep, cls in plan:
    files = idx(folder); os.makedirs(os.path.join(dst, cls), exist_ok=True)
    for i in keep: shutil.copy(os.path.join(ex, folder, files[i]), os.path.join(dst, cls, f'x2_{folder}_{files[i]}'))
    print(f'{folder:10s} -> {cls:18s} +{len(keep)}')
for c in sorted(os.listdir(dst)): print(f'{c:18s} {len(os.listdir(os.path.join(dst, c)))}')
