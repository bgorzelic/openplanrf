"""Renders the hospital campus sample at night in Blender Cycles: glass fronts, every floor lit by its own predicted signal.
The signal is the RF engine's prediction (uncalibrated) exported by kit/export-campus.mjs. The buildings are our own and generic.
python kit/campus.py SCENE_DIR OUT.png [--w 1600] [--spp 64] [--view hero|high|close]"""
import argparse, math, os, sys, json, random
import bpy, numpy as np
from mathutils import Matrix, Vector
ap = argparse.ArgumentParser(); ap.add_argument('dir'); ap.add_argument('out'); ap.add_argument('--w', type=int, default=1600); ap.add_argument('--h', type=int, default=0); ap.add_argument('--spp', type=int, default=64); ap.add_argument('--view', default='hero'); ap.add_argument('--heli', type=float, default=5); ap.add_argument('--signal', type=float, default=1); ap.add_argument('--assets', default=''); A = ap.parse_args()
bpy.ops.wm.read_factory_settings(use_empty=True); sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import kit; from kit import C, M, MATS
S = json.load(open(f'{A.dir}/scene.json')); FH = S['floorH']; sc = bpy.context.scene; R3 = Matrix.Rotation(math.pi / 2, 4, 'X'); rnd = random.Random(4)
lin = lambda c: tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c) + (1,)
def mat(name, col, rough=.6, metal=0, glow=0):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = lin(C(col) if isinstance(col, str) else col); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if glow: b.inputs['Emission Color'].default_value = b.inputs['Base Color'].default_value; b.inputs['Emission Strength'].default_value = glow
    return m
def noisy(m, scale, amt):
    t = m.node_tree; b = t.nodes['Principled BSDF']; col = b.inputs['Base Color'].default_value[:]; n = t.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = 6; mx = t.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; tc = t.nodes.new('ShaderNodeTexCoord'); t.links.new(tc.outputs['Object'], n.inputs['Vector'])
    mx.inputs[6].default_value = tuple(c * (1 - amt) for c in col[:3]) + (1,); mx.inputs[7].default_value = tuple(min(1, c * (1 + amt)) for c in col[:3]) + (1,); t.links.new(n.outputs[0], mx.inputs[0]); t.links.new(mx.outputs[2], b.inputs['Base Color']); return m
def boxes(name, items, m, bevel=0):  # [x, y, z, w, h, d, turn]: y at the bottom, plan metres
    V, F = [], []
    for x, y, z, w, h, d, *t in items:
        c, s = (math.cos(t[0]), math.sin(t[0])) if t else (1, 0); k = len(V)
        for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            for yy in (y, y + h): u, v = a * w / 2, b * d / 2; V.append((x + u * c - v * s, yy, z + u * s + v * c))
        F += [(k, k+2, k+3, k+1), (k+2, k+4, k+5, k+3), (k+4, k+6, k+7, k+5), (k+6, k, k+1, k+7), (k+1, k+3, k+5, k+7), (k, k+6, k+4, k+2)]
    if not V: return
    me = bpy.data.meshes.new(name); me.from_pydata(V, [], F); me.materials.append(m); o = bpy.data.objects.new(name, me); o.matrix_world = R3; sc.collection.objects.link(o)
    if bevel: b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 2
    return o
rect = lambda x, z, w, d, y, h: (x + w / 2, y, z + d / 2, w, h, d)
def heat_nodes(t, F, f):  # colour and mask of one floor's predicted signal at this point of the plan
    img = bpy.data.images.get(f'heat{f}'); N, L = t.nodes.new, t.links.new
    if not img: img = bpy.data.images.new(f'heat{f}', int(F['w']), int(F['h']), alpha=True); raw = np.fromfile(f'{A.dir}/heat{f}.rgba', np.uint8).reshape(int(F['h']), int(F['w']), 4).astype(np.float32) / 255; img.pixels.foreach_set(raw[::-1].ravel()); img.pack()
    geo = N('ShaderNodeNewGeometry'); mp = N('ShaderNodeMapping'); mp.vector_type = 'TEXTURE'; mp.inputs['Location'].default_value = (F['x0'], -(F['z0'] + F['D']), 0); mp.inputs['Scale'].default_value = (F['W'], F['D'], 1); L(geo.outputs['Position'], mp.inputs[0])
    tx = N('ShaderNodeTexImage'); tx.image = img; tx.extension = 'EXTEND'; L(mp.outputs[0], tx.inputs[0]); hs = N('ShaderNodeHueSaturation'); hs.inputs['Saturation'].default_value = 1.35; L(tx.outputs[0], hs.inputs['Color']); return hs.outputs[0], tx.outputs[1]
def heat(name, f, strength, base):  # a floor finish with that floor's predicted signal glowing over it
    m = photo(name, *base) if isinstance(base, tuple) else noisy(mat(name, base, .35), 3, .06); t = m.node_tree; N, L = t.nodes.new, t.links.new; col, mask = heat_nodes(t, S['floors'][f - 1], f); em = N('ShaderNodeEmission'); em.inputs[1].default_value = strength; L(col, em.inputs[0]); ad = N('ShaderNodeAddShader'); L(t.nodes['Principled BSDF'].outputs[0], ad.inputs[0]); L(em.outputs[0], ad.inputs[1]); L(ad.outputs[0], t.nodes['Material Output'].inputs[0]); return m
def pane():  # thin glass: clear head-on, reflecting at a glance. No refraction, so it stays quiet at low sample counts.
    m = bpy.data.materials.new('glass'); m.use_nodes = True; t = m.node_tree; N, L = t.nodes.new, t.links.new; t.nodes.remove(t.nodes['Principled BSDF']); tr = N('ShaderNodeBsdfTransparent'); tr.inputs[0].default_value = (.86, .93, .92, 1); gl = N('ShaderNodeBsdfGlossy'); gl.inputs['Roughness'].default_value = .04; fr = N('ShaderNodeFresnel'); fr.inputs[0].default_value = 1.45; mx = N('ShaderNodeMixShader'); L(fr.outputs[0], mx.inputs[0]); L(tr.outputs[0], mx.inputs[1]); L(gl.outputs[0], mx.inputs[2]); L(mx.outputs[0], t.nodes['Material Output'].inputs[0]); return m
def photo(name, tex, size, tint=(1, 1, 1), rough=(0, 1), wet=0, bump=.6):  # CC0 texture set (diffuse, normal, roughness) box-mapped at real size
    if not A.assets: return noisy(mat(name, tuple(.35 * c for c in tint), .7), 2, .1)
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; N, L = t.nodes.new, t.links.new; b = t.nodes['Principled BSDF']; g = N('ShaderNodeTexCoord'); mp = N('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1 / size,) * 3; L(g.outputs['Object'], mp.inputs[0])
    def im(k, data):
        n = N('ShaderNodeTexImage'); n.image = bpy.data.images.load(f'{A.assets}/tex/{tex}_{k}.jpg', check_existing=True); n.projection = 'BOX'; n.projection_blend = .2; L(mp.outputs[0], n.inputs[0])
        if data: n.image.colorspace_settings.name = 'Non-Color'
        return n.outputs[0]
    mul = N('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs[0].default_value = 1; L(im('diff', 0), mul.inputs[6]); mul.inputs[7].default_value = (*tint, 1); L(mul.outputs[2], b.inputs['Base Color'])
    rr = N('ShaderNodeMapRange'); L(im('rough', 1), rr.inputs[0]); rr.inputs[3].default_value, rr.inputs[4].default_value = rough; out = rr.outputs[0]
    if wet:  # rain left on the ground: patches where the surface turns to a mirror
        n = N('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = .11; n.inputs['Detail'].default_value = 5; L(g.outputs['Object'], n.inputs[0]); k = N('ShaderNodeMapRange'); k.inputs[1].default_value = .42; k.inputs[2].default_value = .62; L(n.outputs[0], k.inputs[0]); mx = N('ShaderNodeMix'); L(k.outputs[0], mx.inputs[0]); L(out, mx.inputs[2]); mx.inputs[3].default_value = wet; out = mx.outputs[0]
    L(out, b.inputs['Roughness']); bu = N('ShaderNodeBump'); bu.inputs['Strength'].default_value = bump; bu.inputs['Distance'].default_value = .02; L(im('rough', 1), bu.inputs['Height']); L(bu.outputs[0], b.inputs['Normal']); return m
def hazed(m):  # evening air: far things fade towards the colour of the horizon
    ht = m.node_tree; cd = ht.nodes.new('ShaderNodeCameraData'); mr = ht.nodes.new('ShaderNodeMapRange'); mr.inputs[1].default_value = 180; mr.inputs[2].default_value = 2600; em = ht.nodes.new('ShaderNodeEmission'); em.inputs[0].default_value = lin(C('#B98872')); em.inputs[1].default_value = .22; mx = ht.nodes.new('ShaderNodeMixShader'); ht.links.new(cd.outputs[1], mr.inputs[0]); ht.links.new(mr.outputs[0], mx.inputs[0]); ht.links.new(ht.nodes['Principled BSDF'].outputs[0], mx.inputs[1]); ht.links.new(em.outputs[0], mx.inputs[2]); ht.links.new(mx.outputs[0], ht.nodes['Material Output'].inputs[0]); return m
GLASS, WHITE, DARK, ROOF, STEEL = pane(), photo('stone', 'concrete_wall_008', 4, (1.5, 1.45, 1.36), (.5, .95)), mat('dark', '#1B2123', .45, .4), photo('roof', 'concrete_floor_02', 5, (.45, .47, .5), (.5, 1), .12), mat('steel2', '#8E979A', .35, .7)
WARM, COOL = mat('warm', '#FFD9A0', .5, 0, 9), mat('cool', '#E6F3FF', .5, 0, 7)
# ---- buildings: x, z, width, depth, storeys, roof on ----
BLOCK = {'tower': (44, 20, 40, 18, 5, True), 'er': (48, 44, 36, 14, 2, True), 'imaging': (8, 20, 22, 16, 2, True), 'clinic': (100, 20, 24, 17, 3, True), 'plant': (8, 46, 16, 12, 1, True)}
LINKS = [(60, 38, 4, 6, 2), (30, 27, 14, 3, 2), (84, 27, 16, 3, 2)]; OPEN = 1.5  # open blocks show their top storey cut at 1.5 m
top = {}  # storey height drawn for a point: full, or cut where the roof is off
def height(x, z, f):
    for bx, bz, w, d, n, roof in BLOCK.values():
        if bx - .01 <= x <= bx + w + .01 and bz - .01 <= z <= bz + d + .01: return FH - .35 if roof or f < n else OPEN
    return FH - .5
mull, slab, cap = [], [], []; by_floor = {}
for x, z, w, d, n, roof in list(BLOCK.values()) + [(*l, True) for l in LINKS]:
    for f in range(1, n + 1):
        y = (f - 1) * FH; full = roof or f < n; h = FH - .35 if full else OPEN
        if f > 1: slab += [rect(x - .25, z - .25, w + .5, .5, y - .35, .4), rect(x - .25, z + d - .25, w + .5, .5, y - .35, .4), rect(x - .25, z - .25, .5, d + .5, y - .35, .4), rect(x + w - .25, z - .25, .5, d + .5, y - .35, .4)]; slab.append(rect(x, z, w, d, y - .35, .2))
        for ax, az, L, along in ((x, z, w, 1), (x, z + d, w, 1), (x, z, d, 0), (x + w, z, d, 0)):
            by_floor.setdefault(f, []).append((ax + L / 2, y + .05, az, L, h - .05, .03) if along else (ax, y + .05, az + L / 2, .03, h - .05, L)); k = max(1, round(L / 1.75))
            for i in range(k + 1): u = L * i / k; mull.append((ax + u, y, az, .07, h, .16) if along else (ax, y, az + u, .16, h, .07))
            if not full: cap.append((ax + L / 2, y + h, az, L + .2, .07, .2) if along else (ax, y + h, az + L / 2, .2, .07, L + .2))
    if roof and n > 0 and w * d > 60: H = n * FH - .35; slab += [rect(x - .3, z - .3, w + .6, d + .6, H, .4)]; cap += [rect(x - .3, z - .3, w + .6, .25, H + .4, .6), rect(x - .3, z + d + .05, w + .6, .25, H + .4, .6), rect(x - .3, z - .3, .25, d + .6, H + .4, .6), rect(x + w + .05, z - .3, .25, d + .6, H + .4, .6)]
    elif roof: slab.append(rect(x - .15, z - .15, w + .3, d + .3, n * FH - .5, .2))

def signal_glass(f):  # clear glass, plus a glow in the colour of the predicted level just inside it
    m = pane(); t = m.node_tree; N, L = t.nodes.new, t.links.new; F = S['floors'][f - 1]; out = t.nodes['Material Output']; base = out.inputs[0].links[0].from_socket; h = heat_nodes(t, F, f); em = N('ShaderNodeEmission'); L(h[0], em.inputs[0]); em.inputs[1].default_value = .085 * A.signal
    ad = N('ShaderNodeAddShader'); L(base, ad.inputs[0]); L(em.outputs[0], ad.inputs[1]); L(ad.outputs[0], out.inputs[0]); return m
for f, v in by_floor.items(): boxes(f'glass{f}', v, signal_glass(f) if A.signal else GLASS)
boxes('mullions', mull, DARK); boxes('slabs', slab, WHITE, .03); boxes('caps', cap, WHITE)
# corner piers and a stair spine make the tower read as a building, not a box of glass
boxes('piers', [(x, 0, z, 1.1, 5 * FH + .6, 1.1) for x in (44, 84) for z in (20, 38)] + [(x, 0, z, .8, n * FH - (FH - OPEN), .8) for b in ('er', 'imaging', 'clinic') for X, Z, w, d, n, _ in [BLOCK[b]] for x in (X, X + w) for z in (Z, Z + d)], WHITE, .05)
# ---- floors, inner walls, furniture ----
by = {}
for r in S['rooms']:
    x, _, z, w, _, d = r['box']; y = (r['floor'] - 1) * FH; by.setdefault((r['floor'], r['a'] if r['out'] else 'in'), []).append(rect(x, z, w, d, y - (.14 if r['out'] else .1), .1 if r['out'] else .12))
GR = {'courtyard': ('sparse_grass', 3, (.75, .95, .6)), 'parking': ('asphalt_02', 4, (.55, .57, .6), (.35, .9), .08), 'outdoor': ('concrete_pavers', 3, (.7, .7, .7), (.3, .9), .1), 'plaza': ('concrete_pavers', 3, (.8, .8, .78), (.3, .9), .1)}
for (f, k), v in by.items(): boxes(f'floor{f}{k}', v, heat(f'h{f}{k}', f, (.03 if k != 'in' else .26) * A.signal, GR.get(k, '#C9CEC9')))
iw = []
for w in S['walls']:
    if w.get('ext'): continue
    (ax, az), (bx, bz) = w['a'], w['b']; L = math.hypot(bx - ax, bz - az); cx, cz = (ax + bx) / 2, (az + bz) / 2; iw.append((cx, (w['floor'] - 1) * FH, cz, L, height(cx, cz, w['floor']), .12, math.atan2(bz - az, bx - ax)))
ceil = [rect(x + .2, z + .2, w - .4, d - .4, f * FH - .42, .05) for x, z, w, d, n_, _ in BLOCK.values() for f in range(1, n_ + 1)]; boxes('ceilings', ceil, mat('ceilings', '#E9EAE6', .9))
blind = []
for x, z, w, d, n_, _ in [BLOCK[b] for b in ('tower', 'er', 'imaging', 'clinic')]:
    for f in range(1, n_ + 1):
        for ax, az, L, along in ((x, z + d - .25, w, 1), (x + .25, z, d, 0), (x + w - .25, z, d, 0), (x, z + .25, w, 1)):
            k = max(1, round(L / 1.75)); u = L / k
            for i in range(k):
                if rnd.random() < .42: h = rnd.choice((.7, 1.2, 1.2, 1.9, 3.2)); y = f * FH - .4 - h; blind.append((ax + u * (i + .5), y, az, u * .94, h, .02) if along else (ax, y, az + u * (i + .5), .02, h, u * .94))
bm_ = mat('blind', '#E8E2D4', .9); bm_.node_tree.nodes['Principled BSDF'].inputs['Transmission Weight'].default_value = .25; boxes('blinds', blind, bm_)
boxes('inner', iw, mat('wall', '#EDEEE9', .8))
ME = kit.build(); KM = [mat('k_' + k, M[k][0], M[k][1], M[k][2], M[k][3]) for k in MATS]; PAINT = [mat(f'car{i}', c, .22, .45) for i, c in enumerate(('#C9CED0', '#5B656A', '#8B9396', '#E8E6E0', '#3A3F42', '#2F4148'))]
for me in ME.values(): [me.materials.append(m) for m in KM]
def place(model, x, y, z, turn=0, s=(1, 1, 1)): o = bpy.data.objects.new(model, ME[model]); o.matrix_world = R3 @ Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, 'Y') @ Matrix.Diagonal((*s, 1)); sc.collection.objects.link(o); return o
n = 0
for r in S['rooms']:
    y = (r['floor'] - 1) * FH; lim = height(r['box'][0] + r['box'][3] / 2, r['box'][2] + r['box'][5] / 2, r['floor'])
    for i in r['items']:
        if i['model'] in ('car', 'van', 'truck', 'tree'): continue
        o = place(i['model'], i['x'], y + i['y'] + (.02 if not r['out'] else -.04), i['z'], i['turn'], (i['sx'], min(i['sy'], lim) if i['model'] == 'step' else i['sy'], i['sz']))
        if i['model'] == 'car': n += 1; sl = o.material_slots[MATS.index('carpaint')]; sl.link = 'OBJECT'; sl.material = PAINT[(n * 5 + n // 3) % 6]
# ---- access points, about three times life size, with a light ring ----
halo = mat('halo', '#FFFFFF', .5, 0, 9); mast = []
bpy.ops.mesh.primitive_torus_add(major_radius=.5, minor_radius=.035, major_segments=40, minor_segments=8); TORUS = bpy.context.object.data; TORUS.materials.append(halo); bpy.data.objects.remove(bpy.context.object)
for a in S['aps']:
    x, _, z = a['pos']; y = (a['floor'] - 1) * FH
    if a['out']: place('netapout', x, a['pos'][1], z, 0, (2.6,) * 3); mast.append((x, 0, z, .12, a['pos'][1] + .3, .12)); continue
    h = height(x, z, a['floor']); yy = y + (h - .25 if h > 2 else 2.3); o = place('netap', x, yy, z, 0, (3,) * 3); o.matrix_world = o.matrix_world @ Matrix.Rotation(math.pi, 4, 'X') if h < 2 else o.matrix_world
    t = bpy.data.objects.new('ring', TORUS); t.location = (x, -z, yy - (.12 if h > 2 else 0)); sc.collection.objects.link(t)
boxes('mast', mast, STEEL)
# ---- roof of the tower: helipad, plant, edge light ----
H = 5 * FH + .05
def disc(name, x, z, y, r0, r1, m, a0=0, a1=2 * math.pi, k=96): V = [(x + r * math.cos(a0 + (a1 - a0) * i / k), y, z + r * math.sin(a0 + (a1 - a0) * i / k)) for i in range(k + 1) for r in (r0, r1)]; me = bpy.data.meshes.new(name); me.from_pydata(V, [], [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(k)]); me.materials.append(m); o = bpy.data.objects.new(name, me); o.matrix_world = R3; sc.collection.objects.link(o)
boxes('rooftop', [rect(44.2, 20.2, 39.6, 17.6, H, .03), rect(8.2, 46.2, 15.6, 11.6, FH + .05, .03)], ROOF); PX, PZ = 73, 29
PAD = mat('padpaint', '#F2F5F2', .6, 0, 1.6); disc('pad', PX, PZ, H + .9, 0, 7.4, noisy(mat('padbase', '#2A3032', .8), 1, .1)); boxes('padlegs', [(PX + 6 * math.cos(q), H, PZ + 6 * math.sin(q), .3, .85, .3) for q in [i * math.pi / 4 for i in range(8)]], STEEL); disc('padrim', PX, PZ, H + .89, 7.4, 7.7, STEEL); disc('padring', PX, PZ, H + .92, 6.1, 6.5, PAD)
boxes('H', [(PX - 1.5, H + .92, PZ, .75, .02, 4.6), (PX + 1.5, H + .92, PZ, .75, .02, 4.6), (PX, H + .92, PZ, 3, .02, .75)], PAD); boxes('padlights', [(PX + 7.2 * math.cos(q), H + .93, PZ + 7.2 * math.sin(q), .16, .12, .16) for q in [i * math.pi / 10 for i in range(20)]], mat('green', '#7CFFA0', .5, 0, 30))
boxes('plantroom', [rect(48, 21.5, 14, 6, H, 2.6)], WHITE, .05); boxes('louvre', [(48.5 + i * .5, H + .4, 27.55, .12, 1.8, .1) for i in range(27)], DARK); boxes('hvac', [(50 + i * 4.2, H, 33.5, 2.8, 1.5, 2.2) for i in range(3)] + [(12 + i * 4, FH + .1, 52, 2.6, 1.7, 3) for i in range(3)], STEEL, .06)
for i in range(3): disc('fan', 50 + i * 4.2, 33.5, H + 1.52, 0, .8, DARK)
# ---- canopies and signs: words, no emblem ----
boxes('canopy', [rect(66, 58, 12, 7, 3.9, .3), rect(103, 37, 10, 4.5, 3.6, .25), rect(56, 38, 3.5, 2, 3.4, .2)], WHITE, .04); boxes('canopylight', [rect(66.5, 58.5, 11, 6, 3.86, .03), rect(103.4, 37.4, 9.2, 3.7, 3.56, .03)], WARM); boxes('posts', [(x, 0, z, .25, 3.9, .25) for x, z in ((66.5, 64.5), (77.5, 64.5))] + [(x, 0, 41.2, .2, 3.6, .2) for x in (103.4, 112.6)], STEEL)
def sign(text, x, y, z, size, m, turn=0): cu = bpy.data.curves.new(text, 'FONT'); cu.body = text; cu.size = size; cu.extrude = .06; cu.align_x = 'CENTER'; cu.space_character = 1.08; cu.materials.append(m); o = bpy.data.objects.new(text, cu); o.location = (x, -z, y); o.rotation_euler = (math.pi / 2, 0, turn); sc.collection.objects.link(o)
RED = mat('red', '#FF3B30', .5, 0, 5); sign('EMERGENCY', 72, 4.35, 65.05, 1.35, RED); sign('HOSPITAL', 64, 5 * FH + .9, 38.4, 2.2, COOL); sign('CLINIC', 108, 4.0, 41.6, .95, COOL)
# ---- grounds: roads, kerbs, lamps, trees ----
boxes('site', [rect(2, 0, 128, 73, -1.1, .9)], photo('site', 'concrete_pavers', 3, (.5, .5, .5), (.35, .95), .1), .1)
road = photo('road', 'asphalt_02', 5, (.5, .52, .56), (.35, .85), .05); boxes('road', [rect(-160, 73, 460, 11, -.24, .04), rect(85, 40, 4.6, 33, -.19, .03), rect(87, 70.2, 6, 3, -.19, .03), rect(56, 70, 20, 3.4, -.19, .03)], road); W2 = mat('line', '#DDE1DC', .7, 0, .12)
boxes('lines', [(-158 + i * 6, -.195, 78.5, 2.8, .01, .14) for i in range(76)] + [(70, -.195, z, 460, .01, .12) for z in (73.5, 83.5)], W2)
bays = [(((p[0] + q[0]) / 2), -.035, (p[1] + q[1]) / 2, math.hypot(q[0] - p[0], q[1] - p[1]) + .05, .006, .11, math.atan2(q[1] - p[1], q[0] - p[0])) for r in S['rooms'] if r.get('f') in ('stalls-cars', 'crossing', 'dock-yard') for l in r['lines'] for p, q in zip(l, l[1:])]; boxes('bays', bays, W2)
lamps = [(x, z) for x in range(-20, 160, 18) for z in (72.2,)] + [(90, 59), (127, 59), (127, 47), (30, 38.5), (47, 60), (26, 62), (32, 19), (58, 19), (84, 14), (99, 45)]
boxes('lamps', [(x, -.2, z, .12, 6, .12) for x, z in lamps] + [(x, 5.75, z + .7, .16, .1, 1.5) for x, z in lamps], DARK); boxes('lampheads', [(x, 5.7, z + 1.1, .3, .05, .7) for x, z in lamps], mat('lamp', '#FFC98A', .5, 0, 40))
for x, z in lamps: l = bpy.data.lights.new('s', 'SPOT'); l.energy = 900; l.color = lin(C('#FFC890'))[:3]; l.spot_size = 2.3; l.spot_blend = .9; l.shadow_soft_size = .3; o = bpy.data.objects.new('s', l); o.location = (x, -z - 1.1, 5.6); sc.collection.objects.link(o)
def asset(name):  # a CC0 model as one mesh, base at the origin, joined and shared by every copy
    old = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=f'{A.assets}/{name}.glb'); new = [o for o in bpy.data.objects if o not in old]; ms = [o for o in new if o.type == 'MESH']; out = []
    for o in ms: me = o.data; me.transform(o.matrix_world); lo = [min(v.co[i] for v in me.vertices) for i in range(3)]; hi = [max(v.co[i] for v in me.vertices) for i in range(3)]; me.transform(Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]))); out.append(me)
    for o in new: bpy.data.objects.remove(o)
    return out
def put(me, x, z, y, s, turn): o = bpy.data.objects.new('plant', me); o.location = (x, -z, y); o.scale = s if isinstance(s, tuple) else (s,) * 3; o.rotation_euler[2] = turn; sc.collection.objects.link(o); return o
if A.assets:
    tree = asset('island_tree_02')[0]; shrubs = asset('shrub_04') + asset('shrub_03')[:1]
    near = [(3.5, z) for z in range(22, 72, 8)] + [(x, 71) for x in (9, 18, 27, 37, 45, 88, 98, 110, 122)] + [(33, 45), (40, 43), (31, 54), (42, 52), (36, 62), (43, 65), (31, 66), (92, 22), (96, 36), (36, 22), (39, 35), (87, 42), (26, 42)] + [(34 + 7 * i, 8 + 5 * (i % 2)) for i in range(7)] + [(x, 90 + 3 * (i % 2)) for i, x in enumerate(range(-30, 78, 11))]
    far = [(rnd.uniform(-90, 230), rnd.uniform(-75, -8)) for _ in range(90)] + [(rnd.uniform(-70, -8), rnd.uniform(-10, 68)) for _ in range(26)] + [(rnd.uniform(140, 230), rnd.uniform(-10, 68)) for _ in range(26)]
    belt = [(60 + R * math.cos(q), 20 - R * math.sin(q)) for q, R in ((rnd.uniform(.75, 3.7), rnd.uniform(110, 620) ** 1.0) for _ in range(1500))]
    for x, z in near + far + belt: k = rnd.uniform(1.7, 2.5); put(tree, x + rnd.uniform(-.7, .7), z + rnd.uniform(-.7, .7), -.25, (k, k, k * rnd.uniform(1, 1.25)), rnd.uniform(0, 6.3))
    hedge = [(x, z) for z in (59.2,) for x in np.arange(48.5, 65, .55)] + [(x, z) for z in (59.2,) for x in np.arange(79, 84, .55)] + [(x, 38.8) for x in np.arange(44.5, 56, .55)] + [(x, 38.8) for x in np.arange(65, 84, .55)] + [(47.2, z) for z in np.arange(45, 58, .55)] + [(rnd.uniform(29, 45), rnd.uniform(41, 67)) for _ in range(120)]
    for x, z in hedge: put(rnd.choice(shrubs), float(x), float(z), -.05, rnd.uniform(2.2, 3.4), rnd.uniform(0, 6.3))
# ---- long-exposure traffic: light, no cars ----
def trail(z, col, e, y, x0=-160, x1=300):
    cu = bpy.data.curves.new('trail', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = .022; sp = cu.splines.new('BEZIER'); n = 9; sp.bezier_points.add(n - 1); ph = rnd.uniform(0, 6)
    for i, p in enumerate(sp.bezier_points): p.co = (x0 + (x1 - x0) * i / (n - 1), -(z + .25 * math.sin(i * 1.3 + ph)), y); p.handle_left_type = p.handle_right_type = 'AUTO'
    cu.materials.append(mat('trail', col, .5, 0, e)); sc.collection.objects.link(bpy.data.objects.new('trail', cu))
for k in range(5): z = 80.3 + rnd.uniform(-.5, .5); [trail(z + d, '#FF2A1C', rnd.uniform(2, 5), .55 + rnd.uniform(0, .3)) for d in (-.65, .65)]
for k in range(4): z = 76.3 + rnd.uniform(-1.1, 1.1); [trail(z + d, '#FFDDB5', rnd.uniform(1, 4.5), .45 + rnd.uniform(0, .2)) for d in (-.65, .65)]
boxes('ground', [(65, -.56, 40, 9000, .3, 9000)], hazed(photo('ground', 'sparse_grass', 4, (.55, .72, .45), (.6, 1)))); boxes('verge', [rect(-160, 84, 460, 3.2, -.2, .06)], photo('verge', 'concrete_pavers', 3, (.6, .6, .6), (.35, .95), .1))
far_b, far_w = [], []
for _ in range(900):
    q, R = rnd.uniform(1.2, 3.6), rnd.uniform(800, 2600); x, z = 60 + R * math.cos(q), -R * math.sin(q) + 20; bw, bh, bd = rnd.uniform(14, 44), rnd.choice((6, 6, 7, 9, 12, 12, 18, 30)) * (1 + (R > 1500) * .9), rnd.uniform(12, 30); far_b.append((x, -1, z, bw, bh, bd))
    for _ in range(int(bw * bh / 34)): far_w.append((x + rnd.uniform(-.47, .47) * bw, round(rnd.uniform(1, bh - 2) / 3) * 3 + .8, z + bd / 2 + .1, rnd.choice((1.2, 2, 3)), 1.1, .1))
boxes('town', far_b, hazed(mat('town', '#56606E', 1))); boxes('townlights', far_w, mat('townlight', '#FFC58A', .5, 0, 1.4))
# ---- helicopter settling onto the pad: our own shape, no real type or livery ----
def loft(name, rings, m, seg=28, sub=2):  # rings along x: (x, y centre, half width, half height, squareness)
    vs = [(x, hw * math.copysign(abs(math.cos(q)) ** (2 / n), math.cos(q)), y + hh * math.copysign(abs(math.sin(q)) ** (2 / n), math.sin(q))) for x, y, hw, hh, n in rings for q in [2 * math.pi * i / seg for i in range(seg)]]; k = len(rings)
    fs = [(a * seg + i, a * seg + (i + 1) % seg, (a + 1) * seg + (i + 1) % seg, (a + 1) * seg + i) for a in range(k - 1) for i in range(seg)] + [tuple(range(seg))[::-1], tuple((k - 1) * seg + i for i in range(seg))]
    me = bpy.data.meshes.new(name); me.from_pydata(vs, [], fs); me.polygons.foreach_set('use_smooth', [True] * len(fs)); me.materials.append(m); o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); d = o.modifiers.new('s', 'SUBSURF'); d.levels = d.render_levels = sub; o.parent = HELI; return o
def bit(name, sx, sy, sz, x, y, z, m, ry=0): bpy.ops.mesh.primitive_cube_add(size=1); o = bpy.context.object; o.name = name; o.scale = (sx, sz, sy); o.location = (x, z, y); o.rotation_euler[1] = ry; o.data.materials.append(m); d = o.modifiers.new('b', 'BEVEL'); d.width = .02; d.segments = 2; o.parent = HELI; return o
if A.heli > 0:
    HELI = bpy.data.objects.new('heli', None); sc.collection.objects.link(HELI); HELI.location = (PX + .6 * A.heli, -PZ - .5 * A.heli, H + .95 + A.heli); HELI.rotation_euler = (0, math.radians(-4), math.radians(-52))
    BODY, TRIM, HG = mat('hbody', '#E9ECEB', .18, .1), mat('htrim', '#1F5A48', .2, .1), mat('hglass', '#0A1114', .04, .2)
    loft('cabin', [(3.05, 1.15, .1, .1, 2), (2.9, 1.18, .42, .34, 2.2), (2.3, 1.32, .78, .66, 2.4), (1.3, 1.5, .95, .92, 2.7), (0, 1.55, .98, .98, 3), (-1.3, 1.62, .92, .9, 2.8), (-2.3, 1.85, .6, .58, 2.4), (-2.9, 2.0, .34, .36, 2)], BODY)
    loft('screen', [(2.96, 1.32, .2, .14, 2), (2.6, 1.5, .62, .46, 2.3), (2.1, 1.66, .8, .56, 2.5), (1.35, 1.8, .95, .62, 2.7), (.95, 1.86, .93, .6, 2.7)], HG)
    for sgn in (-1, 1): bit('window', 1.5, .62, .04, -.15, 1.85, .975 * sgn, HG); bit('stripe', 3.6, .13, .03, -.4, 1.22, .965 * sgn, TRIM); bit('skid', 3.5, .08, .08, .3, .06, 1.05 * sgn, DARK); [bit('leg', .07, .75, .07, x, .4, .92 * sgn, DARK) for x in (1.2, -.7)]
    loft('cowl', [(1.0, 2.5, .3, .1, 2.2), (.5, 2.62, .5, .3, 2.4), (-.8, 2.62, .5, .34, 2.4), (-1.9, 2.4, .32, .26, 2.2), (-2.4, 2.25, .15, .12, 2)], BODY)
    loft('boom', [(-2.5, 2.0, .36, .36, 2), (-4, 2.1, .24, .25, 2), (-6.2, 2.25, .15, .17, 2)], BODY)
    loft('ring', [(-5.9, 2.35, .16, .3, 2), (-6.3, 2.45, .15, .72, 2.4), (-6.9, 2.55, .13, .8, 2.4), (-7.4, 2.7, .08, .62, 2.2)], TRIM); bit('fin', .8, 1.3, .1, -7.1, 3.6, 0, BODY, .35); bit('plane', .55, .07, 2.3, -5.2, 2.3, 0, BODY)
    bit('mast', .16, .75, .16, -.1, 3.1, 0, DARK); bit('hub', .5, .12, .5, -.1, 3.45, 0, DARK)
    # the rotor over one exposure: a faint disc with four denser sweeps
    bpy.ops.mesh.primitive_circle_add(vertices=128, radius=5.2, fill_type='NGON'); o = bpy.context.object; o.location = (-.1, 0, 3.47); o.parent = HELI; rm = bpy.data.materials.new('rotor'); rm.use_nodes = True; t = rm.node_tree; N, L = t.nodes.new, t.links.new; tc = N('ShaderNodeTexCoord'); sp = N('ShaderNodeSeparateXYZ'); L(tc.outputs['Object'], sp.inputs[0])
    an = N('ShaderNodeMath'); an.operation = 'ARCTAN2'; L(sp.outputs[1], an.inputs[0]); L(sp.outputs[0], an.inputs[1]); q = N('ShaderNodeMath'); q.operation = 'MULTIPLY'; q.inputs[1].default_value = 4 / (2 * math.pi); L(an.outputs[0], q.inputs[0]); fr = N('ShaderNodeMath'); fr.operation = 'FRACT'; L(q.outputs[0], fr.inputs[0]); r_ = N('ShaderNodeValToRGB'); e = r_.color_ramp.elements; e[0].color = (.07, .07, .07, 1); e[1].color = (.62, .62, .62, 1); e[0].position = .35; e[1].position = .97; L(fr.outputs[0], r_.inputs[0])
    tr = N('ShaderNodeBsdfTransparent'); mx = N('ShaderNodeMixShader'); L(r_.outputs[0], mx.inputs[0]); L(tr.outputs[0], mx.inputs[1]); b = t.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (.05, .055, .06, 1); b.inputs['Roughness'].default_value = .4; L(b.outputs[0], mx.inputs[2]); L(mx.outputs[0], t.nodes['Material Output'].inputs[0]); o.data.materials.append(rm)
    for x, y, z, c, e_, s_ in ((-.4, 1.3, -1.0, '#FF2A1C', 60, .09), (-.4, 1.3, 1.0, '#30FF70', 60, .09), (-7.3, 4.3, 0, '#FFFFFF', 120, .1), (0, .52, 0, '#FF3020', 60, .12)): bit('nav', s_, s_, s_, x, y, z, mat('nav', c, .5, 0, e_))
    l = bpy.data.lights.new('landing', 'SPOT'); l.energy = 9000; l.color = (1, .95, .86); l.spot_size = .6; l.spot_blend = .7; o = bpy.data.objects.new('landing', l); o.location = (2.2, 0, .6); o.rotation_euler = (0, math.radians(28), 0); o.parent = HELI; sc.collection.objects.link(o)
# ---- sky, moon, camera ----
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; t = w.node_tree; N, L = t.nodes.new, t.links.new; g = N('ShaderNodeTexCoord'); sp = N('ShaderNodeSeparateXYZ'); L(g.outputs['Generated'], sp.inputs[0]); rp = N('ShaderNodeValToRGB'); rp.color_ramp.interpolation = 'B_SPLINE'; e = rp.color_ramp.elements
for i, (q, c) in enumerate(((.0, '#D98A55'), (.035, '#C98B6B'), (.1, '#7F8AA0'), (.25, '#35557E'), (.6, '#14263F'))): k = e[i] if i < 2 else e.new(q); k.position = q; k.color = lin(C(c))
L(sp.outputs[2], rp.inputs[0]); L(rp.outputs[0], t.nodes['Background'].inputs[0]); t.nodes['Background'].inputs[1].default_value = .85
l = bpy.data.lights.new('moon', 'SUN'); l.energy = .5; l.color = lin(C('#FFC49A'))[:3]; l.angle = .3; o = bpy.data.objects.new('moon', l); o.rotation_euler = (Vector((.8, -.35, -.22))).to_track_quat('-Z', 'Y').to_euler(); sc.collection.objects.link(o)
# ceiling light in the occupied rooms behind glass: some on, some off, as at night
lit = [(r['box'][0] + r['box'][3] / 2, (r['floor']) * FH - .42, r['box'][2] + r['box'][5] / 2, min(1.6, r['box'][3] * .4), .03, min(.5, r['box'][5] * .2)) for r in S['rooms'] if not r['out'] and height(r['box'][0] + r['box'][3] / 2, r['box'][2] + r['box'][5] / 2, r['floor']) > 2 and rnd.random() < .85]; boxes('ceiling', lit, mat('ceil', '#FFE4BE', .5, 0, 48))
for x, z in ((44, 40), (84, 40), (86.5, 20), (86.5, 38), (48, 60), (84, 60), (98.5, 38), (124, 39)):
    l = bpy.data.lights.new('up', 'SPOT'); l.energy = 500; l.color = lin(C('#BFE0FF'))[:3]; l.spot_size = .7; l.spot_blend = .8; o = bpy.data.objects.new('up', l); o.location = (x, -z, .2); o.rotation_euler = (math.pi - (.06 if z > 38 else 0), .06 if x > 86 and z < 39 else 0, 0); sc.collection.objects.link(o)
cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co; cam.clip_end = 3000
P, T, cam.lens = {'hero': ((126, -124, 25), (57, -42, 9), 33), 'high': ((66, -150, 105), (66, -38, 0), 46), 'close': ((96, -92, 20), (66, -40, 7), 34)}[A.view]; co.location = P; co.rotation_euler = (Vector(T) - Vector(P)).to_track_quat('-Z', 'Y').to_euler()
sc.render.engine = 'CYCLES'; cy = sc.cycles; cy.samples = A.spp; cy.use_denoising = True; cy.max_bounces = 6; cy.transparent_max_bounces = 40; cy.sample_clamp_indirect = 4; cy.use_adaptive_sampling = True; cy.adaptive_threshold = .03; cy.caustics_reflective = cy.caustics_refractive = False; sc.render.resolution_x = A.w; sc.render.resolution_y = A.h or round(A.w * 9 / 16); sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'; sc.view_settings.exposure = 1.25
sc.render.filepath = os.path.abspath(A.out); sc.render.image_settings.file_format = 'PNG'
bpy.ops.render.render(write_still=True)
# ---- lens: light spilling round the lamps, and a slightly darker edge ----
from PIL import Image, ImageFilter, ImageChops
im = Image.open(sc.render.filepath).convert('RGB'); W_, H_ = im.size; q = im.resize((W_ // 4, H_ // 4), Image.LANCZOS).point([max(0, v - 190) * 3 if v > 190 else 0 for v in range(256)] * 3)
glow = ImageChops.add(q.filter(ImageFilter.GaussianBlur(W_ / 640)).point(lambda v: v * .3), q.filter(ImageFilter.GaussianBlur(W_ / 130)).point(lambda v: v * .35)).resize((W_, H_), Image.BICUBIC); im = ImageChops.screen(im, glow)
v = Image.radial_gradient('L').resize((W_, H_), Image.BICUBIC).point(lambda k: 255 - max(0, k - 120) * .45); im = ImageChops.multiply(im, Image.merge('RGB', (v,) * 3)); im.save(sc.render.filepath)
