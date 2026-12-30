"""Generic cars for the kit: a sedan, an SUV and a hatchback, each lofted from side, plan and cross-section curves. No maker's shape, grille or badge is copied."""
import bmesh, bpy, math

def curve(keys):  # smooth monotone curve through (x, y) points
    xs, ys = zip(*keys); n = len(xs); d = [(ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]) for i in range(n - 1)]; m = [d[0]] + [0 if d[i - 1] * d[i] <= 0 else 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]) for i in range(1, n - 1)] + [d[-1]]
    def f(x):
        x = min(max(x, xs[0]), xs[-1]); i = max(0, min(n - 2, sum(1 for v in xs if v <= x) - 1)); h = xs[i + 1] - xs[i]; t = (x - xs[i]) / h
        return ys[i] * (2 * t ** 3 - 3 * t * t + 1) + h * m[i] * (t ** 3 - 2 * t * t + t) + ys[i + 1] * (3 * t * t - 2 * t ** 3) + h * m[i + 1] * (t ** 3 - t * t)
    return f

# x runs from the back bumper to the front; heights and half widths in metres. top: bonnet, belt and boot. roof: the glasshouse above it, from the foot of the back window to the foot of the windscreen.
CARS = {
 'car': dict(L=4.62, wheel=.335, axles=(-1.38, 1.36), top=[(-2.31, .74), (-2.24, .97), (-2.0, 1.035), (-1.5, 1.03), (-.6, .965), (.6, .945), (1.05, .925), (1.7, .84), (2.1, .74), (2.31, .58)], half=[(-2.31, .66), (-2.22, .80), (-1.9, .885), (-1, .915), (1, .915), (1.8, .885), (2.15, .79), (2.31, .60)],
   roof=[(-1.88, 1.02), (-1.55, 1.17), (-1.1, 1.36), (-.6, 1.44), (-.1, 1.455), (.25, 1.415), (.65, 1.24), (1.16, .925)], front=.32, back=-1.02, side=-1.30, pillars=[(-.42, -.33)], ground=.2, seams=(-1.18, -.37, .74)),
 'suv': dict(L=4.66, wheel=.37, axles=(-1.36, 1.38), top=[(-2.33, .92), (-2.27, 1.08), (-2.1, 1.12), (-1.2, 1.09), (.5, 1.055), (1.1, 1.03), (1.75, .97), (2.12, .87), (2.33, .68)], half=[(-2.33, .74), (-2.24, .86), (-1.9, .925), (-1, .945), (1, .945), (1.8, .915), (2.15, .82), (2.33, .64)],
   roof=[(-2.26, 1.09), (-2.12, 1.38), (-1.9, 1.60), (-1.4, 1.675), (-.6, 1.70), (0, 1.685), (.32, 1.62), (.7, 1.41), (1.16, 1.03)], front=.34, back=-1.88, side=-1.86, pillars=[(-1.36, -1.25), (-.42, -.32)], ground=.26, seams=(-1.24, -.36, .76)),
 'hatch': dict(L=4.12, wheel=.32, axles=(-1.24, 1.28), top=[(-2.06, .84), (-2.0, 1.0), (-1.85, 1.04), (-1, .985), (.5, .955), (1.0, .93), (1.55, .86), (1.88, .76), (2.06, .6)], half=[(-2.06, .68), (-1.98, .79), (-1.65, .865), (-.9, .89), (.9, .89), (1.6, .86), (1.92, .77), (2.06, .6)],
   roof=[(-1.96, 1.02), (-1.78, 1.28), (-1.5, 1.44), (-1.0, 1.495), (-.3, 1.505), (.15, 1.46), (.6, 1.25), (1.08, .93)], front=.24, back=-1.5, side=-1.44, pillars=[(-1.2, -1.11), (-.36, -.27)], ground=.19, seams=(-1.06, -.3, .72)),
}

def grid(rows, mats, mirror=True):  # rows[i][j] = (x, y, z); mats(i, j) -> material name; the left half is mirrored
    bm = bmesh.new(); out = {}
    for s in ((1, -1) if mirror else (1,)):
        V = [[bm.verts.new((x, y, z * s)) for x, y, z in r] for r in rows]
        for i in range(len(rows) - 1):
            for j in range(len(rows[0]) - 1):
                q = [V[i][j], V[i + 1][j], V[i + 1][j + 1], V[i][j + 1]]; f = bm.faces.new(q if s > 0 else q[::-1]); out[f] = mats(i, j)
    return bm, out

def build(m, spec, MATS):
    top, half, roof = curve(spec['top']), curve(spec['half']), curve(spec['roof']); X = spec['L'] / 2; g = spec['ground']; R = spec['wheel']; x0, x1 = spec['roof'][0][0], spec['roof'][-1][0]
    ends = [X * (1 - (1 - math.cos(t * math.pi / 2)) * .16) for t in [i / 6 for i in range(6)]]; arch = [a + s * (R + .055) * c for a in spec['axles'] for s in (-1, 1) for c in (1, .8, .45)] + list(spec['axles']); xs = sorted({round(v, 3) for v in ends + [-e for e in ends] + arch + [-.9, -.45, 0, .45, .8]}); xs = [x for i, x in enumerate(xs) if i == 0 or x - xs[i - 1] > .012]
    def low(x): e = max(0, abs(x) - X + .5) / .5; return g + .10 * e ** 2
    def section(x):
        w, t, b = half(x), top(x), low(x); f = lambda k: b + (t - b) * k
        return [(x, b, 0), (x, b, w * .80), (x, b + .02, w * .925), (x, f(.18), w * .975), (x, f(.42), w), (x, f(.62), w * .994), (x, f(.80), w * .972), (x, f(.92), w * .945), (x, t - .012, w * .885), (x, t + .006, w * .78), (x, t + .018, w * .52), (x, t + .024, w * .26), (x, t + .027, 0)]
    rows = [section(x) for x in xs]
    def paint(i, j):
        x = (xs[i] + xs[i + 1]) / 2
        return 'trim' if j < 2 or (j == 2 and abs(x) < 1.0) else 'carpaint'
    bm, mt = grid(rows, paint)
    for k in (0, -1):  # the two ends, closed with a rounded face
        r = rows[k]; n = len(r) - 1; full = [(y, z) for _, y, z in r] + [(y, -z) for _, y, z in r[-2:0:-1]]; c = sum(y for y, _ in full) / len(full); s = 1 if k else -1; ring = [bm.verts.new((r[0][0], y, z)) for y, z in full]
        for shrink, push in ((.86, .022), (.5, .038)):
            nxt = [bm.verts.new((r[0][0] + s * push, c + (y - c) * shrink, z * shrink)) for y, z in full]
            for a in range(len(ring)): b = (a + 1) % len(ring); f = bm.faces.new([ring[a], ring[b], nxt[b], nxt[a]] if s < 0 else [ring[a], nxt[a], nxt[b], ring[b]]); mt[f] = 'carpaint'
            ring = nxt
        f = bm.faces.new(ring[::-1] if s > 0 else ring); mt[f] = 'carpaint'
    for f, n in mt.items(): f.material_index = MATS.index(n); f.smooth = True
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.0008); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); me = bpy.data.meshes.new('b'); bm.to_mesh(me); bm.free()
    for n in MATS: me.materials.append(bpy.data.materials.get(n) or bpy.data.materials.new(n))
    o = bpy.data.objects.new('b', me); bpy.context.scene.collection.objects.link(o); cut = []
    for a in spec['axles']:
        bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=28, radius1=R + .055, radius2=R + .055, depth=3)
        for v in bm.verts: v.co.x, v.co.y = v.co.x + a, v.co.y + R + .01
        for f in bm.faces: f.material_index = MATS.index('trim')
        c = bpy.data.meshes.new('c'); bm.to_mesh(c); bm.free(); [c.materials.append(q) for q in me.materials]; co = bpy.data.objects.new('c', c); bpy.context.scene.collection.objects.link(co); d = o.modifiers.new('a', 'BOOLEAN'); d.object = co; d.operation = 'DIFFERENCE'; d.solver = 'EXACT'; cut.append(co)
    done = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); m.parts.append(done)
    for q in cut + [o]: bpy.data.objects.remove(q)
    # glasshouse
    F, B = spec['front'], spec['back']; gx = sorted({round(v, 3) for v in [x0, x0 + .05, x1, x1 - .05, x1 - .14, F, B, (F + x1) / 2, F + .1, (B + x0) / 2, B - .08, spec['side'], -.7, 0, *[p for q in spec['pillars'] for p in q]] if x0 <= v <= x1})
    def house(x):
        y0 = top(x) - .02; h = max(.012, roof(x) + .02 - top(x)); w = half(x) * .955 - .012; rc = min(.13, h * .42); lean = .30 * h ** 1.15; side = [0, .07, .30, .55, .80]; r = [(x, y0 + (h - rc) * k, w - lean * ((h - rc) * k / max(h, .01)) ** 1.25) for k in side]; zt = w - lean * ((h - rc) / h) ** 1.25
        for a in (0, 30, 60): r.append((x, y0 + h - rc + rc * math.sin(math.radians(a)), zt - rc * 1.05 * (1 - math.cos(math.radians(a)))))
        ze = zt - rc * 1.05
        for k in (1, .8, .4, 0): r.append((x, y0 + h + .018 * (1 - k * k), ze * k))
        return r
    hr = [house(x) for x in gx]
    def pane(i, j):
        x = (gx[i] + gx[i + 1]) / 2
        if j < 1: return 'trim'
        if j >= 6: return ('pane' if x1 - .05 > x > F or x0 + .05 < x < B else 'trim' if x > x1 - .05 else 'carpaint') if j >= 7 else ('trim' if x > F or x < B else 'carpaint')
        if j < 5: return 'trim' if any(p < x < q for p, q in spec['pillars']) else 'pane' if F + .42 > x > spec['side'] or (x >= F and j < 4) else 'carpaint'
        return 'carpaint'
    bm, mt = grid(hr, pane)
    for f, n in mt.items(): f.material_index = MATS.index(n); f.smooth = True
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.0008); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); me = bpy.data.meshes.new('h'); bm.to_mesh(me); bm.free(); m.parts.append(me)
    # wheels, with ten slim spokes over a dark dish
    for a in spec['axles']:
        z = half(a) - .115
        for s in (-1, 1):
            m.cyl(a, R, s * z, R, .215, 'tyre', n=26, axis='z', bevel=.03); m.cyl(a, R, s * (z + .092), R * .70, .04, 'dark', n=24, axis='z'); m.cyl(a, R, s * (z + .112), R * .14, .02, 'alloy', n=12, axis='z')
            for k in range(5):
                for e in (-.13, .13): t = k * 2 * math.pi / 5 + e; m.box(a + math.cos(t) * R * .38, R + math.sin(t) * R * .38 - .011, s * (z + .108), R * .58, .022, .016, 'alloy', 0, rz=t)
            pts = [(a + math.cos(t) * R * .70, R + math.sin(t) * R * .70, s * (z + .108)) for t in [k * 2 * math.pi / 22 for k in range(23)]]; m.tube(pts, .014, 'alloy', 4)
    # lamps, grille, plates, door lines, handles, mirrors
    for s in (-1, 1):
        w = half(X - .1); xf, xb = X - .045, -X + .03; yf, yb = top(X - .1) - .075, top(-X + .06) - .11
        m.box(X - .13, yf - .055, s * (half(X - .13) - .10), .17, .115, .24, 'lens', .035, ry=-s * .70, seg=2); m.box(X - .045, yf - .06, s * (half(X - .045) - .17), .10, .10, .24, 'lens', .03, ry=-s * .22, seg=2); m.box(X - .015, yf - .035, s * (half(X - .045) - .17), .055, .045, .17, 'lamp2', .012, ry=-s * .22)
        m.box(-X + .085, yb - .03, s * (half(-X + .085) - .085), .15, .11, .20, 'tail', .03, ry=s * .62, seg=2); m.box(-X + .012, yb - .03, s * (half(-X) - .10), .07, .10, .24, 'tail', .025, ry=s * .12, seg=2)
        zm = half(.8) * .955; m.box(x1 - .33, top(.8) + .035, s * (zm + .075), .13, .125, .17, 'carpaint', .045, ry=s * .15, seg=2); m.box(x1 - .37, top(.8) + .01, s * (zm - .0), .06, .04, .1, 'trim', .01)
        for x in spec['seams']:
            r = section(x); [m.box(x, r[j][1], s * ((r[j][2] + r[j + 1][2]) / 2 + .001), .007, r[j + 1][1] - r[j][1] + .004, .006, 'trim', 0, rx=s * math.atan2(r[j][2] - r[j + 1][2], r[j + 1][1] - r[j][1])) for j in range(2, 7)]
        for x in spec['seams'][:2]: q = section(x + .16); m.box(x + .17, q[6][1] - .035, s * (q[6][2] + .012), .17, .026, .022, 'carpaint', .009)
        m.box(0, g + .02, s * (half(0) * .955), spec['axles'][1] - spec['axles'][0] - 2 * R - .16, .06, .05, 'trim', .015)
    w = half(X); fy = top(X) - .055; m.box(X - .005, g + .09, 0, .08, .12, w * 1.5, 'trim', .03, seg=2); m.box(X + .018, fy - .135, 0, .06, .115, w * 1.15, 'black', .03, seg=2); m.box(X + .05, fy - .085, 0, .006, .008, w * 1.0, 'alloy', 0); m.box(X + .05, fy - .06, 0, .006, .008, w * 1.0, 'alloy', 0); m.box(X + .045, g + .22, 0, .012, .10, .42, 'pillow', .004)
    m.box(-X - .04, top(-X) - .22, 0, .012, .11, .42, 'pillow', .004); m.box(-X - .02, g + .10, 0, .06, .15, w * 1.5, 'trim', .02); m.box(-X - .012, top(-X) - .06, 0, .05, .02, w * 1.3, 'tail', .006)
