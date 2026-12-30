"""Renders a sample site with the model kit in Blender Cycles. The signal is the RF engine's prediction exported by kit/export.mjs, not drawn by hand.
python kit/hero.py SCENE_DIR OUT.png [--look day|night] [--w 1920] [--spp 128] [--cam wide|low|rack]"""
import bpy, sys, json, math, argparse, os
import numpy as np
ap = argparse.ArgumentParser(); ap.add_argument('dir'); ap.add_argument('out'); ap.add_argument('--look', default='day'); ap.add_argument('--w', type=int, default=960); ap.add_argument('--h', type=int, default=0); ap.add_argument('--spp', type=int, default=48); ap.add_argument('--cam', default='wide'); ap.add_argument('--shell', action='store_true'); ap.add_argument('--wipe', type=float, default=None)
A = ap.parse_args(); bpy.ops.wm.read_factory_settings(use_empty=True)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import kit; from kit import C, M, MATS; from mathutils import Matrix, Vector
S = json.load(open(f'{A.dir}/scene.json')); night = A.look == 'night'; sc = bpy.context.scene; R3 = Matrix.Rotation(math.pi / 2, 4, 'X')
lin = lambda c: tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c) + (1,)
def mat(name, col, rough=.6, metal=0, glow=0, glass=0):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = lin(col); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if glow: b.inputs['Emission Color'].default_value = lin(col); b.inputs['Emission Strength'].default_value = glow
    if glass: b.inputs['Transmission Weight'].default_value = glass; b.inputs['IOR'].default_value = 1.05
    return m
KM = [mat(k, M[k][0], M[k][1], M[k][2], M[k][3] * (1.2 if night else .8)) for k in MATS]
def noisy(m, scale, amt, kind='ShaderNodeTexNoise'):  # slight tonal variation so large flat areas do not look like plastic
    t = m.node_tree; b = t.nodes['Principled BSDF']; col = b.inputs['Base Color'].default_value[:]; n = t.nodes.new(kind); n.inputs['Scale'].default_value = scale; mx = t.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; tc = t.nodes.new('ShaderNodeTexCoord'); t.links.new(tc.outputs['Object'], n.inputs['Vector'])
    if 'Detail' in n.inputs: n.inputs['Detail'].default_value = 6
    mx.inputs[6].default_value = tuple(c * (1 - amt) for c in col[:3]) + (1,); mx.inputs[7].default_value = tuple(min(1, c * (1 + amt)) for c in col[:3]) + (1,); t.links.new(n.outputs[0], mx.inputs[0]); t.links.new(mx.outputs[2], b.inputs['Base Color']); return m
def add(name, me, mats, mx=Matrix()): 
    for m in mats: me.materials.append(m)
    o = bpy.data.objects.new(name, me); o.matrix_world = R3 @ mx; sc.collection.objects.link(o); return o
def boxes(name, items, m, bevel=0):  # [x, y, z, w, h, d, turn] y at the bottom
    V, F = [], []
    for x, y, z, w, h, d, *t in items:
        c, s = math.cos(t[0]) if t else 1, math.sin(t[0]) if t else 0; k = len(V)
        for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            for yy in (y, y + h): u, v = a * w / 2, b * d / 2; V.append((x + u * c - v * s, yy, z + u * s + v * c))
        F += [(k, k+2, k+3, k+1), (k+2, k+4, k+5, k+3), (k+4, k+6, k+7, k+5), (k+6, k, k+1, k+7), (k+1, k+3, k+5, k+7), (k, k+6, k+4, k+2)]
    me = bpy.data.meshes.new(name); me.from_pydata(V, [], F); o = add(name, me, [m]); o.data.flip_normals() if False else None
    if bevel: b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 2
    return o
# ---- the signal: the plan's own colours on the floor ----
img = bpy.data.images.new('heat', S['w'], S['h'], alpha=True); raw = np.fromfile(f'{A.dir}/heat.rgba', np.uint8).reshape(S['h'], S['w'], 4).astype(np.float32) / 255; img.pixels.foreach_set(raw[::-1].ravel()); img.pack()
def with_heat(m, strength):  # mixes the field over a floor material, right of the wipe line
    t = m.node_tree; out = t.nodes['Material Output']; b = t.nodes['Principled BSDF']; L = t.links.new; N = t.nodes.new
    geo = N('ShaderNodeNewGeometry'); sep = N('ShaderNodeSeparateXYZ'); L(geo.outputs['Position'], sep.inputs[0])
    def ma(op, a, b_, c=None):
        n = N('ShaderNodeMath'); n.operation = op
        for i, v in enumerate((a, b_, c)): 
            if v is None: continue
            L(v, n.inputs[i]) if hasattr(v, 'links') else setattr(n.inputs[i], 'default_value', v)
        return n.outputs[0]
    u = ma('DIVIDE', ma('SUBTRACT', sep.outputs[0], S['x0']), S['W']); v = ma('ADD', 1, ma('DIVIDE', ma('ADD', sep.outputs[1], S['z0']), S['D'])); cm = N('ShaderNodeCombineXYZ'); L(u, cm.inputs[0]); L(v, cm.inputs[1])
    tx = N('ShaderNodeTexImage'); tx.image = img; tx.extension = 'CLIP'; L(cm.outputs[0], tx.inputs[0]); em = N('ShaderNodeEmission'); hs = N('ShaderNodeHueSaturation'); hs.inputs['Saturation'].default_value = 1.08; hs.inputs['Value'].default_value = 1; L(tx.outputs[0], hs.inputs['Color'])
    if night: L(hs.outputs[0], em.inputs[0]); em.inputs[1].default_value = strength
    else: em = N('ShaderNodeBsdfDiffuse'); L(hs.outputs[0], em.inputs[0])
    mix = N('ShaderNodeMixShader')
    f = tx.outputs[1]
    if A.wipe is not None: f = ma('MULTIPLY', f, ma('GREATER_THAN', ma('ADD', sep.outputs[0], ma('MULTIPLY', sep.outputs[1], .35)), A.wipe))
    f = ma('MULTIPLY', f, .95 if night else .88); L(f, mix.inputs[0]); L(b.outputs[0], mix.inputs[1]); L(em.outputs[0], mix.inputs[2]); L(mix.outputs[0], out.inputs[0]); return m
HS = .42 if night else 1.0; fl = lambda n, c, r=.5, sc_=3, a=.05: with_heat(noisy(mat(n, C(c), r), sc_, a), HS)
FLOOR = {'corridor': fl('vinyl', '#D9DCD8', .3), 'ward': fl('ward', '#C9D6D6', .4), 'office': fl('carpet', '#A9B1AE', .95, 60, .12), 'cafeteria': fl('oakfloor', '#C8A67C', .45, 2, .12), 'classroom': fl('carpet2', '#8FA3A3', .95, 60, .12), 'restroom': fl('tile', '#E4E6E2', .25), 'storage': fl('conc', '#B9BBB7', .6, 2, .08), 'mechanical': fl('raised', '#6F7A80', .5), 'other': fl('other', '#CDD2D2', .4)}
GROUND = {'courtyard': fl('lawn', '#7E9B58', .95, 9, .3), 'parking': fl('asphalt', '#4C5154', .9, 25, .15), 'outdoor': fl('bay', '#6B7072', .9, 25, .12), 'plaza': fl('paving', '#BDB7AB', .8, 6, .08)}
X0, Z0, X1, Z1 = S['x0'], S['z0'], S['x0'] + S['W'], S['z0'] + S['D']; pad = 3
boxes('plinth', [((X0 + X1) / 2, -1.2, (Z0 + Z1) / 2, S['W'] + 2 * pad, 1.12, S['D'] + 2 * pad)], noisy(mat('plinth', C('#C9C5BB') if not night else C('#2A302D'), .85), 4, .06), .12)
CUT = 1.55; inside = [r for r in S['rooms'] if not r['out']]; outs = [r for r in S['rooms'] if r['out']]
for g, src, y in ((FLOOR, inside, 0), (GROUND, outs, -.08)):
    by = {}
    for r in src: x, _, z, w, _, d = r['box']; by.setdefault(r['a'] if r['a'] in g else list(g)[-1], []).append((x + w / 2, y - .1, z + d / 2, w, .1 + (.02 if g is FLOOR else .04), d))
    for k, v in by.items(): boxes('floor ' + k, v, g[k])
# ---- walls: cut at 1.55 m, windows in the outside walls ----
ext, inr, glass, frame, cap = [], [], [], [], []
for w in S['walls']:
    (ax, az), (bx, bz) = w['a'], w['b']; L = math.hypot(bx - ax, bz - az); t = math.atan2(bz - az, bx - ax); e = w.get('ext'); T = w['t'] if e or w.get('shield') else .12; at = lambda u: (ax + math.cos(t) * u, az + math.sin(t) * u)
    def seg(lst, u0, u1, y, h, th): x, z = at((u0 + u1) / 2); lst.append((x, y, z, u1 - u0, h, th, t))
    ex = T / 2 if e else 0; seg(cap, -ex, L + ex, CUT, .03, T + .004)
    if e and L > 2.4:
        n = max(1, round(L / 3.5)); b = L / n; seg(ext, -ex, L + ex, .02, .8, T)
        for i in range(n): u = i * b; g0, g1 = u + b * .2, u + b * .8; seg(ext, u - (ex if i == 0 else 0), g0, .82, CUT - .82, T); seg(ext, g1, u + b + (ex if i == n - 1 else 0), .82, CUT - .82, T); seg(glass, g0, g1, .84, CUT - .84, .03); seg(frame, g0, g1, .82, .04, T + .06); seg(frame, (g0 + g1) / 2 - .02, (g0 + g1) / 2 + .02, .84, CUT - .84, .06)
    else: seg(ext if e else inr, -ex, L + ex, .02, CUT - .02, T)
boxes('ext', ext, noisy(mat('render', C('#E9E4DA'), .85), 8, .04)); boxes('int', inr, mat('wall', C('#F3F2EE'), .8)); boxes('glass', glass, mat('pane', C('#CFE3E6'), .05, 0, 0, .9)); boxes('frame', frame, mat('frame', C('#2B3133'), .4)); boxes('cap', cap, mat('cap', C('#2B3133'), .7))
leaf = []
for d in S['doors']:
    (ax, az), (bx, bz) = d['a'], d['b']; L = math.hypot(bx - ax, bz - az)
    if d['kind'] == 'open': continue
    ix, iz = d['into']; t = math.atan2(bz - az, bx - ax)
    for (px, pz), s in ([((ax, az), 1)] if d['kind'] == 'door' else [((ax, az), 1), ((bx, bz), -1)]):
        l = L if d['kind'] == 'door' else L / 2; ux, uz = math.cos(t) * s, math.sin(t) * s; a = math.radians(72); dx, dz = ux * math.cos(a) + ix * math.sin(a), uz * math.cos(a) + iz * math.sin(a); leaf.append((px + dx * l / 2, .03, pz + dz * l / 2, l, CUT - .03, .045, math.atan2(dz, dx)))
boxes('doors', leaf, mat('door', C('#B98A58'), .5), .006)
paint = [(((p[0] + q[0]) / 2), -.036, (p[1] + q[1]) / 2, math.hypot(q[0] - p[0], q[1] - p[1]) + .05, .006, .11, math.atan2(q[1] - p[1], q[0] - p[0])) for r in outs if r['f'] in ('stalls-cars', 'crossing', 'dock-yard') for l in r['lines'] for p, q in zip(l, l[1:])]
if paint: boxes('paint', paint, mat('paint', C('#E9ECE8'), .8))
path = [((p[0] + q[0]) / 2, -.036, (p[1] + q[1]) / 2, math.hypot(q[0] - p[0], q[1] - p[1]) + .1, .01, .22, math.atan2(q[1] - p[1], q[0] - p[0])) for r in outs if r['f'] == 'garden' for l in r['lines'] if len(l) != 7 for p, q in zip(l, l[1:])]
if path: boxes('path', path, mat('path', C('#D8D0C0'), .9))
# ---- models ----
ME = kit.build(); used = set(); CARS = ['#C9CED0', '#2F4F63', '#8C3B32', '#E8E6E0', '#3A3F42', '#7D8C7A']; paints = [mat(f'car{i}', C(c), .22, .45) for i, c in enumerate(CARS)]
for me in ME.values(): [me.materials.append(m) for m in KM]
def place(model, x, y, z, turn=0, s=(1, 1, 1), scale=None):
    o = bpy.data.objects.new(model, ME[model]); o.matrix_world = R3 @ Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, 'Y') @ Matrix.Diagonal((*s, 1)); sc.collection.objects.link(o); return o
n = 0
for r in S['rooms']:
    for i in r['items']:
        if i['model'] == 'step' and i['sy'] > CUT: i['sy'] = CUT
        o = place(i['model'], i['x'], i['y'] + (.02 if not r['out'] else -.04), i['z'], i['turn'], (i['sx'], i['sy'], i['sz']))
        if i['model'] == 'car': n += 1; sl = o.material_slots[MATS.index('carpaint')]; sl.link = 'OBJECT'; sl.material = paints[(n * 5 + n // 3) % 6]
AS = 3.2  # access points are drawn larger than life, or they would be two pixels wide
stem = []; halo = mat('halo', C('#FFFFFF'), .5, 0, 6 if night else 2.5)
for a in S['aps']:
    x, y, z = a['pos']
    if a['out']: place('netapout', x, y, z, 0, (AS * .8,) * 3); stem.append((x, -.04, z, .1, y + .3, .1)); continue
    o = place('netap', x, 2.75, z, 0, (AS,) * 3); o.matrix_world = o.matrix_world @ Matrix.Rotation(math.pi, 4, 'X')  # face up: in a cutaway seen from above the back plate would hide it
    ring = bpy.data.meshes.new('r'); import bmesh; bm = bmesh.new(); bmesh.ops.create_circle(bm, segments=48, radius=.43); bm.to_mesh(ring); cu = add('ring', ring, [halo], Matrix.Translation((x, 2.75, z)) @ Matrix.Rotation(math.pi / 2, 4, 'X')); cu.modifiers.new('s', 'SKIN'); [setattr(v, 'radius', (.012, .012)) for v in ring.skin_vertices[0].data] if ring.skin_vertices else None
if stem: boxes('mast', stem, KM[MATS.index('steel')])
# ---- the signal in the air: surfaces of equal predicted level, from the engine at eleven heights, so walls bend them ----
if A.shell:
    from skimage.measure import marching_cubes; from scipy.ndimage import zoom, gaussian_filter; J = json.load(open(f'{A.dir}/vol.json')); V = np.fromfile(f'{A.dir}/vol.f32', np.float32).reshape(len(J['H']), J['nz'], J['nx']); V = np.where(np.isfinite(V), V, -90); V = gaussian_filter(zoom(V, (3, 2, 2), order=1), (1, 1, 1))
    for lev, col, st in ((-50, '#8CF08C', .5), (-46, '#D8FFD0', .8)):
        P = np.pad(V, 1, constant_values=-90); vs, fs, no, _ = marching_cubes(P, lev); dy = (J['H'][-1] - J['H'][0]) / (V.shape[0] - 1); vs = np.stack([J['x0'] + (vs[:, 2] - .5) * J['cell'] / 2, J['H'][0] + (vs[:, 0] - 1) * dy, J['z0'] + (vs[:, 1] - .5) * J['cell'] / 2], 1)
        me = bpy.data.meshes.new('shell'); me.from_pydata(vs.tolist(), [], fs.tolist()); me.shade_smooth(); m = bpy.data.materials.new('shell'); m.use_nodes = True; t = m.node_tree; t.nodes.remove(t.nodes['Principled BSDF']); N = t.nodes.new; em = N('ShaderNodeEmission'); em.inputs[0].default_value = lin(C(col)); em.inputs[1].default_value = st; tr = N('ShaderNodeBsdfTransparent'); lw = N('ShaderNodeLayerWeight'); lw.inputs[0].default_value = .25; mp = N('ShaderNodeMapRange'); mp.inputs[3].default_value = .02; mp.inputs[4].default_value = .5
        mx = N('ShaderNodeMixShader'); L = t.links.new; L(lw.outputs['Facing'], mp.inputs[0]); L(mp.outputs[0], mx.inputs[0]); L(tr.outputs[0], mx.inputs[1]); L(em.outputs[0], mx.inputs[2]); L(mx.outputs[0], t.nodes['Material Output'].inputs[0]); o = add('shell', me, [m]); o.visible_shadow = False
# ---- light and camera ----
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = lin(C('#0B0F0E' if night else '#E6EEF1')); bg.inputs[1].default_value = .55 if night else .75
def light(kind, loc, rot_to, e, size, col):
    l = bpy.data.lights.new(kind, kind); l.energy = e; l.color = lin(C(col))[:3]
    if kind == 'AREA': l.size = size
    else: l.angle = math.radians(size)
    o = bpy.data.objects.new('l', l); o.location = loc; o.rotation_euler = (Vector(rot_to) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); sc.collection.objects.link(o)
c = Vector(((X0 + X1) / 2, -(Z0 + Z1) / 2, 0))
if night: light('SUN', c + Vector((-60, 50, 70)), c, .35, 4, '#A9C6E8'); light('AREA', c + Vector((50, -60, 40)), c, 9000, 50, '#FFD9A8')
else: light('SUN', c + Vector((-55, -38, 62)), c, 4.0, 2.5, '#FFE9CC')
back = noisy(mat('back', C('#0E1211' if night else '#E4EBEC'), .95), 1, 0); gm = bpy.data.meshes.new('g'); gm.from_pydata([(-900, -1.2, -900), (900, -1.2, -900), (900, -1.2, 900), (-900, -1.2, 900)], [], [(3, 2, 1, 0)]); add('back', gm, [back])
cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
CAM = {'wide': ((58, -104, 58), (31.5, -31, 0), 50), 'low': ((60, -78, 24), (30, -33, 0), 40), 'close': ((37, -60, 17), (25, -37, 0), 38), 'rack': ((46.25, -30.0, 1.75), (43.7, -27.4, 1.05), 26)}[A.cam]
co.location = CAM[0]; co.rotation_euler = (Vector(CAM[1]) - Vector(CAM[0])).to_track_quat('-Z', 'Y').to_euler(); cam.lens = CAM[2]; cam.clip_end = 3000
if A.cam in ('low', 'close'): cam.dof.use_dof = True; cam.dof.focus_distance = (Vector(CAM[1]) - Vector(CAM[0])).length; cam.dof.aperture_fstop = .12 if A.cam == 'low' else .2
sc.render.engine = 'CYCLES'; cy = sc.cycles; cy.samples = A.spp; cy.use_denoising = True; cy.max_bounces = 6; cy.transparent_max_bounces = 24; cy.use_adaptive_sampling = True; cy.adaptive_threshold = .03; sc.render.resolution_x = A.w; sc.render.resolution_y = A.h or round(A.w * 9 / 16); sc.view_settings.view_transform = 'AgX'
try: sc.view_settings.look = 'AgX - Medium High Contrast'
except Exception: pass
sc.view_settings.exposure = .55 if night else .1; sc.render.filepath = os.path.abspath(A.out); sc.render.image_settings.file_format = 'PNG'; bpy.ops.render.render(write_still=True)
