"""Trees and hedges for the 3D view: grown from code, rendered in Blender Cycles from several angles, and packed into one picture (src/tree-data.js).

Run:  python kit/trees.py            (needs bpy, numpy, pillow; about two minutes on four cores)
The page draws each plant as one flat picture turned to the camera, picked by viewing angle, so hundreds cost little. The pictures hold leaf colour with
soft sky shading only; the page adds the sun, so the same picture works by day and at dusk. No outside model or photograph is used.
"""
import bpy, math, sys, io, os, base64, json
import numpy as np
from PIL import Image

AZ, ELS, N = 6, (8, 36, 78), 256  # viewing angles round the plant, elevations in degrees, pixels per picture
# name: height, crown radius, crown bottom, crown shape exponent, leaves, leaf length, leaf colours, seed
KINDS = {'oak': (9.0, 4.1, 2.3, 1.0, 70000, .16, ((.085, .17, .032), (.17, .25, .045)), 3), 'ash': (10.0, 2.7, 2.0, 1.35, 52000, .15, ((.11, .19, .04), (.21, .28, .06)), 8), 'hedge': (1.25, .85, .0, .8, 26000, .06, ((.05, .115, .03), (.10, .17, .045)), 5)}

def grow(H, R, base, shape, rng):  # space colonisation: branches reach for points spread through the crown
    k = 2600; u = rng.normal(size=(k * 3, 3)); u /= np.linalg.norm(u, axis=1)[:, None]; r = rng.random(k * 3) ** .42; p = u * r[:, None]
    bump = 1 + .16 * np.sin(3 * np.arctan2(u[:, 1], u[:, 0]) + 5 * u[:, 2]) + .1 * np.sin(7 * np.arctan2(u[:, 1], u[:, 0]) - 4 * u[:, 2]); p *= bump[:, None]
    z = (p[:, 2] + 1) / 2; w = np.clip(1.12 - .34 * np.clip(z - .35, 0, 1) * shape * 1.6, .25, 1.2); pts = np.c_[p[:, 0] * R * w, p[:, 1] * R * w, base + np.clip(z, .02, 1) * (H - base)][:k]
    nodes = [np.array([0, 0, 0.])]; par = [-1]; step = H / 42
    while nodes[-1][2] < base + (H - base) * .22: q = nodes[-1] + np.array([rng.normal() * .1, rng.normal() * .1, 1]) * step; nodes.append(q); par.append(len(nodes) - 2)
    A = pts.copy(); infl, kill = H * .30, step * 1.7
    for _ in range(90):
        if len(A) < 20: break
        Q = np.array(nodes); d = np.linalg.norm(A[:, None] - Q[None], axis=2); near = d.argmin(1); m = d.min(1); new = 0
        for n in np.unique(near[m < infl]):
            v = A[(near == n) & (m < infl)] - Q[n]; v = (v / np.linalg.norm(v, axis=1)[:, None]).mean(0) + rng.normal(size=3) * .12 + np.array([0, 0, .06]); l = np.linalg.norm(v)
            if l > .05: nodes.append(Q[n] + v / l * step); par.append(int(n)); new += 1
        A = A[np.linalg.norm(A[:, None] - np.array(nodes)[None], axis=2).min(1) > kill]
        if not new: break
    return np.array(nodes), np.array(par)

def material(name, col, rough, leaf=False):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = rough
    if leaf:
        a = t.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'c'; t.links.new(a.outputs[0], b.inputs['Base Color']); tr = t.nodes.new('ShaderNodeBsdfTranslucent'); t.links.new(a.outputs[0], tr.inputs[0]); mx = t.nodes.new('ShaderNodeMixShader'); mx.inputs[0].default_value = .35
        t.links.new(b.outputs[0], mx.inputs[1]); t.links.new(tr.outputs[0], mx.inputs[2]); t.links.new(mx.outputs[0], t.nodes['Material Output'].inputs[0]); b.inputs['Specular IOR Level'].default_value = .25
    else: b.inputs['Base Color'].default_value = (*col, 1)
    return m

def plant(H, R, base, shape, leaves, size, tint, seed):
    rng = np.random.default_rng(seed); nodes, par = grow(H, R, base, shape, rng); sc = bpy.context.scene
    kids = np.zeros(len(nodes), int); np.add.at(kids, par[1:], 1); area = np.where(kids == 0, 1., 0.)
    for i in range(len(nodes) - 1, 0, -1): area[par[i]] += area[i]
    rad = (.012 if base else .004) * (H / 9) * area ** .5; vs, fs = [], []  # pipe model: a branch's area is the sum of its twigs
    for i in range(1, len(nodes)):
        a, b = nodes[par[i]], nodes[i]; d = (b - a) / np.linalg.norm(b - a); x = np.cross(d, [0.3, .9, .2]); x /= np.linalg.norm(x); y = np.cross(d, x); k = len(vs); m = 8 if rad[i] > .03 else 4; ra = max(rad[i], min(rad[par[i]], rad[i] * 1.25)) * (1.35 if par[i] == 0 else 1)
        for q in range(m): c, s = math.cos(2 * math.pi * q / m), math.sin(2 * math.pi * q / m); vs.append(a - d * rad[i] * .4 + (x * c + y * s) * ra); vs.append(b + (x * c + y * s) * rad[i])
        fs += [(k + 2 * q, k + 2 * ((q + 1) % m), k + 2 * ((q + 1) % m) + 1, k + 2 * q + 1) for q in range(m)]
    me = bpy.data.meshes.new('wood'); me.from_pydata([tuple(v) for v in vs], [], fs); me.polygons.foreach_set('use_smooth', [True] * len(fs)); me.materials.append(material('bark', (.13, .10, .075), .95)); sc.collection.objects.link(bpy.data.objects.new('wood', me))
    tips = np.flatnonzero((area <= 5) & (np.arange(len(nodes)) > 3)); t = tips[rng.integers(0, len(tips), leaves)]; spread = H * (.031 if base else .06); c = nodes[t] + rng.normal(size=(leaves, 3)) * spread * np.array([1, 1, .75]); c[:, 2] = np.maximum(c[:, 2], .03)
    n = rng.normal(size=(leaves, 3)) * .75 + np.array([0, 0, 1.]); out = c - np.array([0, 0, base + (H - base) * .4]); n += out / np.linalg.norm(out, axis=1)[:, None] * .8; n /= np.linalg.norm(n, axis=1)[:, None]
    x = np.cross(n, rng.normal(size=(leaves, 3))); x /= np.linalg.norm(x, axis=1)[:, None]; y = np.cross(n, x); L = size * rng.uniform(.7, 1.25, leaves)[:, None]; V = np.stack([c - x * L * .5, c + y * L * .28 + n * L * .05, c + x * L * .55 - n * L * .08, c - y * L * .28 + n * L * .05], 1).reshape(-1, 3)
    me = bpy.data.meshes.new('leaves'); me.from_pydata(V.tolist(), [], np.arange(leaves * 4).reshape(-1, 4).tolist()); a, b = (np.array(q) for q in tint); f = np.clip(rng.normal(.45, .28, leaves) + .25 * (c[:, 2] / H - .5), 0, 1)[:, None]; col = (a * (1 - f) + b * f) * rng.uniform(.82, 1.15, leaves)[:, None]
    at = me.color_attributes.new('c', 'FLOAT_COLOR', 'CORNER'); at.data.foreach_set('color', np.repeat(np.c_[col, np.ones(leaves)], 4, 0).ravel()); me.materials.append(material('leaf', None, .55, True)); sc.collection.objects.link(bpy.data.objects.new('leaves', me)); return np.r_[V, np.array(vs)]

def shoot(name, spec, az=AZ, els=ELS, n=N, samples=40):
    bpy.ops.wm.read_factory_settings(use_empty=True); P = plant(*spec); lo, hi = P.min(0), P.max(0); c = np.array([0, 0, (max(0, lo[2]) + hi[2]) / 2]); R = np.linalg.norm(P - c, axis=1).max() * 1.01
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = samples; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 5; sc.render.film_transparent = True; sc.render.resolution_x = sc.render.resolution_y = n; sc.view_settings.view_transform = 'Standard'; sc.render.image_settings.color_mode = 'RGBA'
    w = bpy.data.worlds.new('w'); w.use_nodes = True; w.node_tree.nodes['Background'].inputs[1].default_value = 1.6; w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); sc.world = w
    cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = 2 * R; o = bpy.data.objects.new('c', cam); sc.collection.objects.link(o); sc.camera = o; tiles = []
    for el in els:
        for a in range(az):
            t, q = 2 * math.pi * a / az, math.radians(el); d = np.array([math.sin(t) * math.cos(q), -math.cos(t) * math.cos(q), math.sin(q)]); o.location = c + d * 60; o.rotation_euler = (math.pi / 2 - q, 0, t)
            sc.render.filepath = f'/tmp/plant.png'; bpy.ops.render.render(write_still=True); tiles.append(Image.open('/tmp/plant.png').convert('RGBA').copy())
    print(name, 'radius', round(float(R), 2), 'centre', round(float(c[2]), 2), flush=True); return tiles, round(float(R), 3), round(float(c[2]), 3)

def bleed(im):  # the colour of the solid leaves carried out into the thin and clear pixels, so no pale rim shows and smaller mip levels do not turn grey
    a = np.asarray(im).astype(np.float32); rgb, al = a[..., :3], a[..., 3:] / 255; solid = (al > .7).astype(np.float32); acc, wt = rgb * solid, solid.copy(); out, done = rgb.copy(), solid > 0
    for s in (1, 1, 2, 3, 4, 6, 8):
        acc, wt = (sum(np.roll(q, (i, j), (0, 1)) for i in (-s, 0, s) for j in (-s, 0, s)) for q in (acc, wt)); fresh = ~done & (wt > 0); out = np.where(fresh, acc / np.maximum(wt, 1e-6), out); done |= fresh
    return Image.fromarray(np.dstack([np.clip(np.where(done, out, 0), 0, 255), a[..., 3]]).astype(np.uint8), 'RGBA')

def write(sheet, info):
    b = io.BytesIO(); bleed(sheet).save(b, 'WEBP', quality=46, alpha_quality=50, method=6, exact=True); here = os.path.dirname(os.path.abspath(__file__))
    open(os.path.join(here, '../src/tree-data.js'), 'w').write('// Generated by kit/trees.py; do not edit. Our own plants, rendered from code.\nexport const TREE_ANGLES = ' + json.dumps({'az': AZ, 'els': ELS, 'rows': len(KINDS) * len(ELS)}) + ';\nexport const TREES = ' + json.dumps(info) + ";\nexport const TREE_SHEET = 'data:image/webp;base64," + base64.b64encode(b.getvalue()).decode() + "';\n"); print('sheet', sheet.size, len(b.getvalue()) // 1024, 'KB')

if __name__ == '__main__':
    if '--test' in sys.argv:
        im = Image.new('RGB', (1536, 1024), (150, 180, 210))
        for i, (k, s) in enumerate(KINDS.items()):
            for j, t in enumerate(shoot(k, s, 1, (8, 40), 512, 32)[0]): im.paste(t, (i * 512, j * 512), t)
        im.save('/tmp/trees-test.png'); sys.exit()
    sheet = Image.new('RGBA', (AZ * N, len(ELS) * len(KINDS) * N)); info = {}
    for i, (k, s) in enumerate(KINDS.items()):
        tiles, R, c = shoot(k, s); info[k] = {'row': i, 'r': R, 'c': c, 'h': s[0]}
        for j, t in enumerate(tiles): sheet.paste(t, ((j % AZ) * N, (i * len(ELS) + j // AZ) * N))
    write(sheet, info)
