"""The 3D model kit: furniture, vehicles, planting and network equipment, built from code so every model is ours (AGPL-3.0-only) and reproducible.

Run with Blender's Python module:  pip install bpy ; python kit/kit.py   writes src/kit-data.js (and kit.glb with --glb PATH).
Models are generic: no vendor's product, proportions or logo is copied. Coordinates here are the app's: x right, y up, z towards the front.
Per vertex: colour, roughness, metalness, glow and ambient occlusion, so the whole kit draws with one material.
"""
import bpy, bmesh, math, sys, json, base64, random
from mathutils import Vector, Matrix, noise
from mathutils.bvhtree import BVHTree

def C(h): return tuple(int(h[i:i+2], 16) / 255 for i in (1, 3, 5))
# name: (colour, roughness, metalness, glow)
M = {
 'white': (C('#EDEFEC'), .45, 0, 0), 'shell': (C('#EFF0EE'), .32, 0, 0), 'linen': (C('#E3E7E6'), .9, 0, 0), 'blanket': (C('#8FA8B4'), .95, 0, 0), 'pillow': (C('#FBFBF8'), .95, 0, 0),
 'oak': (C('#C4A57E'), .55, 0, 0), 'pale': (C('#D3C2A8'), .55, 0, 0), 'walnut': (C('#80634A'), .5, 0, 0), 'steel': (C('#B9C0C4'), .3, .9, 0), 'dark': (C('#394045'), .5, .1, 0), 'mid': (C('#59636A'), .55, .1, 0), 'black': (C('#0E1113'), .35, .1, 0),
 'fabric': (C('#5E7480'), .95, 0, 0), 'fabric2': (C('#8D8272'), .95, 0, 0), 'fabric3': (C('#6F7E78'), .95, 0, 0), 'screen': (C('#C9D8DD'), .3, 0, .45), 'leaf': (C('#8D9B82'), .9, 0, 0), 'leaf2': (C('#9AA78F'), .9, 0, 0), 'bark': (C('#8A7F74'), .95, 0, 0),
 'glass': (C('#5C686D'), .08, .2, 0), 'tyre': (C('#17191A'), .9, 0, 0), 'carpaint': (C('#C9CED0'), .25, .4, 0), 'red': (C('#8E5A52'), .4, .1, 0), 'orange': (C('#B0A08C'), .5, .1, 0), 'blue': (C('#6D7C86'), .45, .2, 0), 'card': (C('#C9B9A2'), .9, 0, 0), 'card2': (C('#BBAA92'), .9, 0, 0),
 'led': (C('#8FE3A6'), .4, 0, 3.5), 'lamp': (C('#1E9A50'), .4, 0, .5), 'amber': (C('#FFB347'), .4, 0, 4.0), 'port': (C('#0A0C0E'), .6, .2, 0), 'gear': (C('#333B41'), .42, .55, 0), 'gear2': (C('#48535B'), .38, .6, 0), 'cableA': (C('#8A979C'), .6, 0, 0), 'cableB': (C('#B9BEC0'), .6, 0, 0), 'cableC': (C('#6F7F88'), .6, 0, 0), 'paper': (C('#F4F1E6'), .9, 0, 0),
 'b1': (C('#7E8E8E'), .8, 0, 0), 'b2': (C('#A79A8A'), .8, 0, 0), 'b3': (C('#D2CCBC'), .8, 0, 0), 'b4': (C('#78828C'), .8, 0, 0), 'b5': (C('#93857D'), .8, 0, 0),
 'trim': (C('#16191B'), .6, 0, 0), 'alloy': (C('#B4BABD'), .3, .75, 0), 'lens': (C('#7C878C'), .08, .5, 0), 'lamp2': (C('#F4F7F8'), .15, 0, .25), 'pane': (C('#1C2428'), .05, .3, 0), 'lamplight': (C('#FFE2B0'), .4, 0, 2.2), 'tail': (C('#6E1512'), .2, 0, .12),
}
MATS = list(M)
if __name__ == '__main__': bpy.ops.wm.read_factory_settings(use_empty=True)  # before any mesh exists

class Model:
    def __init__(s, name): s.name, s.parts = name, []
    def _add(s, bm, mat, smooth=False):
        for f in bm.faces: f.material_index = MATS.index(mat); f.smooth = smooth
        me = bpy.data.meshes.new('p'); bm.to_mesh(me); bm.free(); s.parts.append(me); return s
    def box(s, x, y, z, w, h, d, mat, r=.015, ry=0, rx=0, rz=0, seg=1):  # x, z centre; y is the bottom
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, vec=(w, h, d), verts=bm.verts)
        r = min(r, w * .45, h * .45, d * .45)
        if r > .0065: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=r, segments=seg, affect='EDGES', profile=.5)
        bmesh.ops.transform(bm, matrix=Matrix.Translation((x, y + h / 2, z)) @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rx, 4, 'X') @ Matrix.Rotation(rz, 4, 'Z'), verts=bm.verts)
        return s._add(bm, mat, seg > 1)
    def cyl(s, x, y, z, r, h, mat, r2=None, n=16, axis='y', bevel=0, smooth=True):
        bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=n, radius1=r, radius2=r if r2 is None else r2, depth=h)
        if bevel: bmesh.ops.bevel(bm, geom=[e for e in bm.edges if len(e.link_faces) == 2 and any(len(f.verts) > 4 for f in e.link_faces)], offset=bevel, segments=3, affect='EDGES', profile=.5)
        rot = Matrix.Rotation(-math.pi / 2, 4, 'X') if axis == 'y' else Matrix.Rotation(math.pi / 2, 4, 'Y') if axis == 'x' else Matrix.Identity(4)
        bmesh.ops.transform(bm, matrix=Matrix.Translation((x, y + (h / 2 if axis == 'y' else 0), z)) @ rot, verts=bm.verts); return s._add(bm, mat, smooth)
    def ball(s, x, y, z, r, mat, sub=2, wob=0, sy=1):
        bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
        for v in bm.verts:
            if wob: v.co *= 1 + wob * noise.noise(v.co * 1.7 / r + Vector((x * 3, y * 5, z * 7)))
            v.co.y *= sy
        bmesh.ops.translate(bm, vec=(x, y, z), verts=bm.verts); return s._add(bm, mat, True)
    def dome(s, x, y, z, r, h, mat, n=24):  # lower half ellipsoid, hanging down from y
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=n, v_segments=10, radius=1)
        bmesh.ops.transform(bm, matrix=Matrix.Rotation(math.pi / 2, 4, 'X'), verts=bm.verts)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y > .01], context='VERTS')
        for v in bm.verts: v.co = Vector((x + v.co.x * r, y + v.co.y * h, z + v.co.z * r))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return s._add(bm, mat, True)
    def prism(s, pts, z0, z1, mat, r=.03):  # side profile [(x, y)...] extruded along z
        bm = bmesh.new(); a = [bm.verts.new((x, y, z0)) for x, y in pts]; f = bm.faces.new(a); e = bmesh.ops.extrude_face_region(bm, geom=[f])
        bmesh.ops.translate(bm, vec=(0, 0, z1 - z0), verts=[v for v in e['geom'] if isinstance(v, bmesh.types.BMVert)]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if r: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=r, segments=2, affect='EDGES', profile=.5)
        return s._add(bm, mat, False)
    def tube(s, pts, r, mat, n=6):
        cu = bpy.data.curves.new('t', 'CURVE'); cu.dimensions = '3D'; sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
        for p, q in zip(sp.points, pts): p.co = (*q, 1)
        cu.bevel_depth = r; cu.bevel_resolution = max(0, n // 2 - 2); ob = bpy.data.objects.new('t', cu); bpy.context.scene.collection.objects.link(ob)
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(ob); bm = bmesh.new(); bm.from_mesh(me); return s._add(bm, mat, True)
    def mesh(s):
        bm = bmesh.new()
        for me in s.parts: bm.from_mesh(me)
        out = bpy.data.meshes.new(s.name); bm.to_mesh(out); bm.free(); return out

K = {}
def model(f): m = Model(f.__name__); f(m); K[f.__name__] = m; return f
def legs(m, w, d, h, mat='steel', t=.04, inset=.05):
    for i in (-1, 1):
        for j in (-1, 1): m.box(i * (w / 2 - inset), 0, j * (d / 2 - inset), t, h, t, mat, .004)
def monitor(m, x, y, z, w=.55, ry=0):
    m.box(x, y, z, .22, .015, .16, 'dark', .004, ry); m.box(x, y, z - .02 * math.cos(ry), .04, .16, .03, 'dark', .004, ry); m.box(x, y + .11, z, w, .33, .03, 'black', .008, ry)
    m.box(x + .017 * math.sin(ry), y + .125, z + .017 * math.cos(ry), w - .03, .30, .004, 'screen', 0, ry)

# ---- rooms -------------------------------------------------------------------------------------------------------------------------------
@model
def hospbed(m):  # head at -x
    for i in (-.75, .75):
        for j in (-.36, .36): m.cyl(i, 0, j, .06, .05, 'dark', n=12, axis='y')
    m.box(0, .1, 0, 1.7, .08, .6, 'mid'); m.box(0, .2, 0, .5, .2, .4, 'mid'); m.box(0, .4, 0, 1.98, .06, .88, 'white', .02)
    m.box(.25, .46, 0, 1.45, .13, .84, 'linen', .05, seg=2); m.box(-.68, .52, 0, .7, .13, .84, 'linen', .05, rz=-.35, seg=2); m.box(-.78, .72, 0, .36, .1, .56, 'pillow', .045, rz=-.35, seg=2)
    m.box(.42, .5, 0, 1.1, .12, .9, 'blanket', .05, seg=2); m.box(-1.02, .3, 0, .05, .7, .92, 'pale', .02); m.box(1.02, .3, 0, .05, .45, .92, 'pale', .02)
    for j in (-.48, .48): m.box(-.2, .62, j, .8, .035, .025, 'steel', .008); m.box(-.55, .42, j, .03, .22, .02, 'steel', 0); m.box(.15, .42, j, .03, .22, .02, 'steel', 0)
    m.cyl(-.9, 0, .75, .16, .03, 'dark', n=12); m.cyl(-.9, .03, .75, .012, 1.75, 'steel', n=8); m.box(-.9, 1.76, .75, .02, .02, .28, 'steel', 0); [m.box(-.9, 1.48, .75 + j * .12, .05, .22, .11, 'linen', .02) for j in (-1, 1)]; m.box(-.9, 1.05, .75, .12, .2, .14, 'mid', .02); m.box(-.835, 1.1, .75, .006, .1, .1, 'screen', 0)
@model
def bedside(m): m.box(0, .06, 0, .46, .6, .44, 'pale', .015); m.box(0, .44, .225, .4, .16, .012, 'white', .004); m.box(0, .24, .225, .4, .16, .012, 'white', .004); m.box(0, .66, 0, .5, .03, .48, 'white', .008); m.cyl(.1, .69, 0, .035, .1, 'screen', n=10)
@model
def pod(m):  # en-suite, cut open at the top
    m.box(0, 0, 0, 1.6, .04, 1.4, 'white', 0); t = .06
    m.box(-.77, 0, 0, t, 1.5, 1.4, 'white', .01); m.box(.77, 0, 0, t, 1.5, 1.4, 'white', .01); m.box(0, 0, -.67, 1.6, 1.5, t, 'white', .01); m.box(-.45, 0, .67, .65, 1.5, t, 'white', .01)
    m.box(-.45, .05, -.4, .36, .38, .5, 'shell', .08, seg=2); m.box(-.45, .4, -.58, .38, .35, .16, 'shell', .03); m.box(.45, .75, -.45, .5, .12, .38, 'shell', .04, seg=2)
@model
def armchair(m): m.box(0, .1, .02, .74, .3, .7, 'fabric2', .06, seg=2); m.box(0, .3, -.3, .74, .55, .16, 'fabric2', .06, rx=-.12, seg=2); m.box(-.34, .15, .02, .12, .42, .7, 'fabric2', .05, seg=2); m.box(.34, .15, .02, .12, .42, .7, 'fabric2', .05, seg=2); legs(m, .7, .66, .12, 'oak')
@model
def doublebed(m):  # head at -x
    m.box(0, .08, 0, 1.96, .22, 1.76, 'oak', .02); m.box(.02, .3, 0, 1.9, .2, 1.7, 'linen', .07, seg=2); m.box(.3, .38, 0, 1.34, .16, 1.78, 'fabric3', .06, seg=2); m.box(-1, .1, 0, .06, .85, 1.8, 'walnut', .02)
    for j in (-.42, .42): m.box(-.7, .47, j, .4, .13, .68, 'pillow', .055, rz=-.2, seg=2)
@model
def dresser(m): m.box(0, .06, 0, 1.6, .72, .48, 'oak', .012); [m.box(-.53 + i * .53, .14 + j * .3, .245, .5, .27, .01, 'pale', .004) for i in range(3) for j in range(2)]; m.box(0, .85, -.18, .9, .5, .03, 'black', .01); m.box(0, .87, -.163, .86, .46, .004, 'screen', 0)
@model
def sofa(m):
    m.box(0, .08, 0, 2.2, .3, .88, 'fabric', .06, seg=2); m.box(0, .3, -.34, 2.2, .45, .2, 'fabric', .07, seg=2); [m.box(i * .52, .34, .08, 1.0, .14, .64, 'fabric', .06, seg=2) for i in (-1, 1)]; [m.box(i * 1.02, .1, 0, .16, .5, .88, 'fabric', .06, seg=2) for i in (-1, 1)]; m.box(-.75, .5, -.1, .4, .36, .12, 'fabric2', .05, rx=-.3, seg=2)
@model
def examtable(m):  # head at -x
    m.box(0, 0, 0, 1.3, .5, .56, 'white', .02); [m.box(-.42 + i * .42, .12, .285, .38, .3, .012, 'pale', .004) for i in range(3)]; m.box(.28, .5, 0, 1.2, .1, .66, 'fabric', .04, seg=2); m.box(-.58, .56, 0, .62, .1, .66, 'fabric', .04, rz=-.45, seg=2)
    m.box(.28, .6, 0, 1.18, .012, .42, 'paper', 0); m.box(-.58, .625, 0, .6, .012, .42, 'paper', 0, rz=-.45); m.cyl(.8, 0, -.5, .02, 1.6, 'steel', n=8); m.ball(.8, 1.62, -.42, .09, 'screen', 1, sy=.5)
@model
def cabinet(m): m.box(0, .06, 0, .6, .8, .4, 'white', .01); m.box(0, .86, 0, .62, .035, .42, 'oak', .006); [m.box(i * .145, .1, .203, .27, .72, .01, 'pale', .004) for i in (-1, 1)]; m.box(.05, .9, 0, .3, .13, .2, 'blue', .01)
@model
def stool(m): m.cyl(0, .02, 0, .2, .04, 'steel', n=16); m.cyl(0, .06, 0, .025, .38, 'steel', n=8); m.cyl(0, .43, 0, .19, .07, 'dark', n=18, bevel=.02)
@model
def chair(m): m.box(0, .42, .02, .44, .05, .44, 'fabric', .02, seg=2); m.box(0, .5, -.2, .42, .36, .04, 'fabric', .02, rx=-.14, seg=2); legs(m, .46, .46, .43, 'steel', .025)
@model
def officechair(m):
    for i in range(5): a = i * 2 * math.pi / 5; m.box(math.cos(a) * .14, .05, math.sin(a) * .14, .28, .03, .04, 'dark', .005, ry=-a); m.ball(math.cos(a) * .27, .035, math.sin(a) * .27, .035, 'black', 1)
    m.cyl(0, .07, 0, .025, .36, 'steel', n=8); m.box(0, .43, .02, .5, .08, .48, 'dark', .035, seg=2); m.box(0, .55, -.23, .46, .46, .06, 'mid', .03, rx=-.12, seg=2); [m.box(i * .27, .62, 0, .05, .03, .28, 'dark', .01) for i in (-1, 1)]
@model
def desk(m):  # the sitter is on +z
    m.box(0, .7, 0, 1.4, .035, .7, 'oak', .008); [m.box(i * .64, 0, 0, .05, .7, .6, 'white', .008) for i in (-1, 1)]; m.box(0, .3, -.3, 1.2, .38, .02, 'white', .004)
    monitor(m, -.1, .735, -.14, .58); m.box(-.1, .737, .14, .42, .018, .14, 'dark', .005); m.box(.2, .737, .14, .06, .025, .1, 'dark', .01); m.box(.5, .737, .02, .21, .02, .29, 'paper', 0, ry=.2); m.cyl(.55, .737, -.2, .038, .09, 'fabric2', n=12)
@model
def schooldesk(m):  # pupil on +z, chair included
    m.box(0, .7, -.2, 1.05, .03, .5, 'pale', .01); 
    for i in (-.46, .46): m.box(i, 0, -.2, .03, .7, .4, 'steel', .005)
    m.box(-.2, .732, -.18, .2, .012, .28, 'paper', 0, ry=.15); m.box(.25, .732, -.2, .3, .015, .2, 'dark', .003); m.box(.25, .74, -.3, .3, .19, .012, 'dark', .003, rx=.25); m.box(.25, .747, -.292, .27, .165, .004, 'screen', 0, rx=.25)
    for i in (-.26, .26): m.box(i, .42, .2, .4, .03, .38, 'fabric', .014, seg=2); m.box(i, .52, .4, .38, .28, .03, 'fabric', .014, seg=2); [m.box(i + a * .17, 0, .2 + b * .16, .022, .42 if b < 0 else .75, .022, 'steel', 0) for a in (-1, 1) for b in (-1, 1)]
@model
def board(m): m.box(0, .85, 0, 2, 1.05, .04, 'steel', .01); m.box(0, .88, .022, 1.94, .99, .006, 'shell', 0); m.box(0, .84, .05, 1.6, .02, .07, 'steel', 0); [m.box(-.7 + i * .16, 1.3 + (i % 3) * .1, .027, .1 + .05 * (i % 2), .012, .003, 'blue', 0) for i in range(8)]
@model
def meeting(m): m.box(0, .7, 0, 2.4, .045, 1.1, 'walnut', .02); [m.box(i * .75, 0, 0, .08, .7, .6, 'dark', .01) for i in (-1, 1)]; m.box(0, .745, 0, .5, .02, .16, 'dark', .008); [m.box(i * .7, .746, .25 * i, .3, .012, .21, 'mid', .004, ry=.1) for i in (-1, 1)]
@model
def cafetable(m):
    m.box(0, .7, 0, 2.6, .04, .76, 'white', .02); m.box(0, .35, 0, 2.2, .05, .06, 'dark', .005)
    for i in (-1, 1): m.box(i * .95, 0, 0, .06, .7, .6, 'dark', .01); m.box(0, .42, i * .6, 2.5, .04, .3, 'fabric2' if i < 0 else 'fabric3', .015); [m.box(j * .95, .2, i * .6, .05, .22, .22, 'dark', 0) for j in (-1, 1)]; m.box(i * .95, .2, 0, .05, .05, 1.2, 'dark', 0)
    [m.box(-.9 + i * .6, .74, .16 * (-1) ** i, .36, .015, .26, 'fabric', .005) for i in range(4)]
@model
def roundtable(m):
    m.cyl(0, .7, 0, .48, .035, 'pale', n=28); m.cyl(0, .03, 0, .035, .68, 'dark', n=10); m.cyl(0, 0, 0, .25, .03, 'dark', n=20); m.box(.1, .737, .1, .2, .03, .27, 'b2', .004, ry=.5)
    for a in (.4, 2.5, 4.6):
        x, z = math.cos(a) * .66, math.sin(a) * .66; m.cyl(x, .4, z, .17, .05, 'fabric', n=16); m.cyl(x, 0, z, .12, .4, 'steel', r2=.05, n=8)
@model
def reception(m): m.box(0, 0, -.2, 2, 1.06, .16, 'oak', .012); m.box(0, 1.06, -.2, 2, .04, .34, 'white', .012); m.box(0, .7, .12, 2, .035, .5, 'white', .01); m.box(0, .06, -.286, 2, .03, .01, 'screen', 0); monitor(m, .35, .735, 0, .5); m.box(-.5, .735, .1, .3, .03, .22, 'paper', 0, ry=.2)
@model
def bench(m):
    m.box(0, 0, -.02, 1.6, .84, .6, 'white', .01); m.box(0, .84, 0, 1.6, .05, .7, 'dark', .008); [m.box(-.53 + i * .53, .08, .285, .5, .7, .012, 'pale', .005) for i in range(3)]
    m.box(-.45, .89, -.1, .26, .1, .3, 'mid', .02); m.cyl(-.45, .97, -.05, .035, .24, 'white', n=10); m.box(-.45, 1.0, -.18, .07, .26, .08, 'white', .02); [m.cyl(.1 + i * .11, .89, -.12 + .06 * (i % 2), .035, .12 + .05 * (i % 3), ('blue', 'fabric2', 'screen', 'fabric3')[i % 4], n=10) for i in range(5)]
@model
def kitchen(m): m.box(0, .06, -.02, 1.2, .8, .62, 'steel', .008); m.box(0, .86, 0, 1.2, .04, .7, 'steel', .006); [m.box(i * .3, .12, .295, .56, .68, .012, 'white', .005) for i in (-1, 1)]; [m.cyl(-.42 + .26 * i, .9, -.15 + .26 * j, .1, .02, 'black', n=16) for i in range(2) for j in range(2)]; m.cyl(-.16, .92, -.15, .1, .13, 'mid', n=16); m.box(.32, .895, 0, .4, .012, .36, 'dark', .02); m.box(.32, .9, -.24, .03, .25, .03, 'steel', .005)
@model
def bookshelf(m):  # books on both sides
    rnd = random.Random(4); m.box(0, 0, 0, 1, .08, .46, 'walnut', 0); m.box(0, 1.76, 0, 1, .04, .5, 'walnut', .006); m.box(0, .08, 0, .98, 1.7, .02, 'walnut', 0); [m.box(i * .485, 0, 0, .03, 1.8, .48, 'walnut', .004) for i in (-1, 1)]
    for k in range(4):
        y = .08 + k * .42; m.box(0, y + .4, 0, .96, .02, .46, 'walnut', 0) if k < 3 else None
        for s in (-1, 1):
            x = -.45
            while x < .4: w = rnd.uniform(.1, .26); m.box(x + w / 2, y + .01, s * .12, w - .006, rnd.uniform(.24, .34), .18, f'b{rnd.randint(1, 5)}', 0); x += w
@model
def shelving(m):
    rnd = random.Random(7); [m.box(i * .48, 0, j * .2, .03, 1.8, .03, 'steel', 0) for i in (-1, 1) for j in (-1, 1)]
    for k in range(4):
        y = .12 + k * .5; m.box(0, y, 0, .98, .02, .43, 'steel', 0); x = -.44
        while x < .3 and k < 4: w = rnd.uniform(.16, .3); m.box(x + w / 2, y + .02, 0, w - .02, rnd.uniform(.14, .32), rnd.uniform(.26, .36), rnd.choice(['card', 'card2', 'white', 'blue', 'pillow']), .006); x += w + .02
@model
def seats(m): m.box(0, .38, .06, .74, .09, .5, 'fabric', .035, seg=2); m.box(0, .46, -.2, .74, .4, .07, 'fabric', .03, rx=-.16, seg=2); m.box(0, .3, 0, .8, .05, .06, 'steel', 0); m.box(-.39, .36, .04, .035, .26, .42, 'dark', .01); m.box(-.3, 0, 0, .04, .32, .42, 'steel', .006)
@model
def pallet(m):
    [m.box(0, .0 + .1 * j, -.42 + .21 * i, 1.2, .03, .12, 'pale', 0) for i in range(5) for j in (0, 1)]; [m.box(i * .52, .03, 0, .1, .07, 1, 'pale', 0) for i in (-1, 0, 1)]
    [m.box(-.38 + i * .38, .13 + k * .38, -.24 + j * .48, .365, .37, .465, 'card' if (i + j + k) % 3 else 'card2', .008) for i in range(3) for j in range(2) for k in range(3)]; [m.box(-.38 + i * .38, .13 + k * .38 + .17, .245 + .238, .3, .05, .004, 'paper', 0) for i in range(3) for k in range(3)]
@model
def racking(m):
    [m.box(i * 1.36, 0, j * .5, .09, 7, .08, 'blue', 0) for i in (-1, 1) for j in (-1, 1)]; [m.box(i * 1.36, .4 + k * 1.1, 0, .04, .04, 1, 'blue', 0) for i in (-1, 1) for k in range(6)]; rnd = random.Random(3)
    for k in range(4):
        y = k * 1.7
        if k: [m.box(0, y - .12, j * .5, 2.7, .12, .05, 'orange', 0) for j in (-1, 1)]
        for i in (-.66, .66):
            if rnd.random() < .88: h = rnd.uniform(.7, 1.3); m.box(i, y, 0, 1.15, .13, 1, 'pale', .01); m.box(i, y + .13, 0, 1.08, h, .94, rnd.choice(['card', 'card2', 'white', 'card']), .02); m.box(i, y + .13 + h * .4, .474, .5, .12, .004, 'paper', 0)
@model
def conveyor(m): m.box(0, .72, 0, 2, .05, .7, 'black', .01); [m.box(0, .68, j * .4, 2, .16, .06, 'steel', .01) for j in (-1, 1)]; [m.box(i * .8, 0, j * .36, .06, .7, .06, 'mid', 0) for i in (-1, 1) for j in (-1, 1)]; m.box(-.4, .77, .02, .4, .28, .32, 'card', .01, ry=.15); m.box(.5, .77, -.05, .3, .2, .3, 'card2', .01, ry=-.2)
@model
def toilet(m): m.box(0, 0, .02, .24, .3, .4, 'shell', .06, seg=2); m.box(0, .28, .06, .36, .12, .46, 'shell', .07, seg=3); m.box(0, .4, .06, .35, .025, .44, 'white', .01); m.box(0, .3, -.22, .4, .44, .16, 'shell', .03, seg=2)
@model
def partition(m): m.box(0, .15, 0, .03, 1.35, 1.5, 'fabric3', .004); m.box(0, 0, .7, .04, 1.5, .04, 'steel', 0)
@model
def sinks(m): m.box(0, .74, 0, .8, .1, .45, 'dark', .008); m.box(0, .845, .02, .4, .01, .28, 'shell', .1); m.box(0, .84, -.16, .03, .14, .03, 'steel', .006); m.box(0, .95, .02 - .02, .025, .02, .1, 'steel', 0) ; m.box(0, .2, -.1, .7, .5, .2, 'white', .006)
@model
def scanner(m):
    bm = bmesh.new(); n = 40; 
    for z, r0, r1 in ((0, 0, 0),):
        rings = []
        for (zz, rr) in ((-.32, .92), (-.36, .8), (-.36, .5), (-.25, .4), (.25, .4), (.36, .5), (.36, .8), (.32, .92)): rings.append([bm.verts.new((rr * math.cos(2 * math.pi * i / n), rr * math.sin(2 * math.pi * i / n), zz)) for i in range(n)])
        for a in range(8):
            for i in range(n): bm.faces.new((rings[a][i], rings[(a + 1) % 8][i], rings[(a + 1) % 8][(i + 1) % n], rings[a][(i + 1) % n]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bmesh.ops.transform(bm, matrix=Matrix.Translation((-.35, .95, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'Y'), verts=bm.verts); m._add(bm, 'shell', True)
    m.box(-.35, 0, 0, .7, .4, 1.5, 'shell', .06, seg=2); m.box(.35, 0, 0, .9, .6, .45, 'white', .04, seg=2); m.box(.1, .62, 0, 2.0, .06, .5, 'white', .02); m.box(.1, .68, 0, 1.96, .06, .46, 'fabric', .03, seg=2); m.box(.03, 1.3, .62, .01, .16, .24, 'screen', 0)
@model
def console(m): m.box(0, 0, -.05, 1.4, 1.9, .3, 'white', .02); [m.box(-.45 + .45 * i, .2, .105, .4, 1.5, .012, 'mid', .006) for i in range(3)]; m.box(-.45, 1.2, .115, .3, .2, .006, 'screen', 0); [m.box(0, .5 + .15 * i, .115, .3, .02, .006, 'led', 0) for i in range(3)]
@model
def stage(m): m.box(0, 0, 0, 4, 1, 3, 'walnut', .02); m.box(0, .99, 0, 3.96, .03, 2.96, 'oak', 0); m.box(-1.1, 1.0, .5, .5, 1.1, .4, 'dark', .02)
@model
def bleacher(m): m.box(0, 0, 0, 2, .95, .46, 'mid', .01); m.box(0, .95, 0, 2, .05, .4, 'oak', .012)
@model
def step(m): m.box(0, 0, 0, 1, 1, 1, 'white', .004)
@model
def lift(m): m.box(0, 0, 0, 1.9, .05, 1.9, 'dark', 0); [m.box(i * .93, 0, 0, .05, 1.5, 1.9, 'steel', 0) for i in (-1, 1)]; m.box(0, 0, -.93, 1.9, 1.5, .05, 'steel', 0); m.box(-.62, 0, .93, .6, 1.5, .05, 'steel', 0); m.box(.62, 0, .93, .6, 1.5, .05, 'steel', 0)
# ---- outdoors ----------------------------------------------------------------------------------------------------------------------------
def wheels(m, xs, z, r=.33):
    for x in xs:
        for s in (-1, 1): m.cyl(x, r, s * z, r, .22, 'tyre', n=20, axis='z'); m.cyl(x, r, s * (z + .1), r * .6, .04, 'steel', n=14, axis='z')
import cars
for _n, _s in cars.CARS.items(): K[_n] = Model(_n); cars.build(K[_n], _s, MATS)
@model
def van(m):  # ambulance, front at +x
    m.prism([(-2.9, .45), (-2.9, 2.5), (.9, 2.5), (.95, .45)], -1.03, 1.03, 'shell', .06); m.prism([(.9, .45), (.9, 2.1), (1.45, 2.05), (2.1, 1.3), (2.8, 1.12), (2.88, .45)], -.95, .95, 'shell', .06); m.prism([(1.2, 1.3), (1.2, 1.95), (1.42, 1.95), (2.02, 1.3)], -.97, .97, 'glass', .01); m.prism([(1.52, 2.0), (2.12, 1.32), (2.15, 1.34), (1.55, 2.03)], -.82, .82, 'glass', 0)
    wheels(m, (-1.8, 1.95), .86, .38); [m.box(-1, 1.15, s * 1.035, 3.7, .26, .012, 'orange', 0) for s in (-1, 1)]; [m.box(-1, 1.7, s * 1.035, .55, .16, .014, 'blue', 0) for s in (-1, 1)]; [m.box(-1, 1.5, s * 1.036, .16, .56, .014, 'blue', 0) for s in (-1, 1)]; m.box(.6, 2.5, 0, .3, .12, 1.4, 'blue', .03); m.box(-1.2, 2.5, 0, .9, .16, .8, 'white', .04)
@model
def truck(m):
    m.box(-1.2, 1.1, 0, 9.4, 2.7, 2.5, 'shell', .04); m.box(-1.2, .9, 0, 9.4, .2, 1.2, 'dark', 0); m.prism([(3.9, .6), (3.9, 3.1), (4.3, 3.2), (5.6, 3.0), (5.95, 1.9), (6, .6)], -1.2, 1.2, 'blue', .08); m.prism([(5.72, 2.72), (5.97, 1.95), (6.0, 1.96), (5.76, 2.74)], -1.05, 1.05, 'glass', 0); wheels(m, (-5.0, -3.8, 3.4, 5.1), 1.05, .5)
@model
def tree(m):  # a rounded crown in overlapping smooth masses, as on an architect's model
    m.cyl(0, 0, 0, .11, 2.1, 'bark', r2=.07, n=10); rnd = random.Random(2); m.ball(0, 3.25, 0, 1.2, 'leaf', 3, .16, 1.02)
    for i in range(9): a = i * 2.4; h = -.55 + 1.35 * i / 8; r = 1.05 * math.sqrt(max(.1, 1 - (h / 1.25) ** 2)); m.ball(math.cos(a) * r * .6, 3.25 + h * .85, math.sin(a) * r * .6, rnd.uniform(.55, .7), 'leaf2' if i % 2 else 'leaf', 2, .16)
@model
def shrub(m): m.ball(0, .4, 0, .5, 'leaf', 2, .35, .9); m.ball(.3, .32, .2, .35, 'leaf2', 2, .35, .9); m.ball(-.3, .3, -.12, .36, 'leaf2', 2, .35, .9)
@model
def lamppost(m):  # five metres, the arm along +x
    m.cyl(0, 0, 0, .13, .25, 'dark', n=12); m.cyl(0, .2, 0, .06, 4.9, 'dark', r2=.04, n=10); m.box(.55, 5.02, 0, 1.2, .05, .05, 'dark', .01); m.box(1.15, 4.98, 0, .62, .07, .24, 'dark', .02, seg=2); m.box(1.18, 4.965, 0, .48, .02, .18, 'lamplight', 0)
@model
def helicopter(m):  # our own shape, nose at +x, standing on its skids
    def loft(rings, mat, seg=20):
        bm = bmesh.new(); V = [[bm.verts.new((x, y + hh * math.copysign(abs(math.sin(q)) ** (2 / n), math.sin(q)), hw * math.copysign(abs(math.cos(q)) ** (2 / n), math.cos(q)))) for q in [2 * math.pi * i / seg for i in range(seg)]] for x, y, hw, hh, n in rings]
        for a, b in zip(V, V[1:]):
            for i in range(seg): bm.faces.new([a[i], a[(i + 1) % seg], b[(i + 1) % seg], b[i]])
        bm.faces.new(V[0][::-1]); bm.faces.new(V[-1]); bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if abs(e.verts[0].co.x - e.verts[1].co.x) > .2], cuts=1, smooth=.8); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); m._add(bm, mat, True)
    loft([(3.05, 1.15, .1, .1, 2), (2.9, 1.18, .42, .34, 2.2), (2.3, 1.32, .78, .66, 2.4), (1.3, 1.5, .95, .92, 2.7), (0, 1.55, .98, .98, 3), (-1.3, 1.62, .92, .9, 2.8), (-2.3, 1.85, .6, .58, 2.4), (-2.9, 2.0, .34, .36, 2)], 'shell'); loft([(2.98, 1.32, .2, .14, 2), (2.62, 1.52, .63, .46, 2.3), (2.12, 1.68, .82, .57, 2.5), (1.37, 1.82, .97, .62, 2.7), (.95, 1.88, .94, .6, 2.7)], 'pane')
    loft([(1.0, 2.5, .3, .1, 2.2), (.5, 2.62, .5, .3, 2.4), (-.8, 2.62, .5, .34, 2.4), (-1.9, 2.4, .32, .26, 2.2), (-2.4, 2.25, .15, .12, 2)], 'shell'); loft([(-2.5, 2.0, .36, .36, 2), (-4, 2.1, .24, .25, 2), (-6.2, 2.25, .15, .17, 2)], 'shell'); loft([(-5.9, 2.35, .16, .3, 2), (-6.3, 2.45, .15, .72, 2.4), (-6.9, 2.55, .13, .8, 2.4), (-7.4, 2.7, .08, .62, 2.2)], 'blue')
    m.box(-7.1, 3.0, 0, .8, 1.2, .1, 'shell', .02, rz=.35); m.box(-5.2, 2.27, 0, .55, .07, 2.3, 'shell', .02); m.cyl(-.1, 2.8, 0, .08, .7, 'dark', n=10); m.cyl(-.1, 3.4, 0, .26, .12, 'dark', n=14)
    for i in range(4): a = .5 + i * math.pi / 2; m.box(-.1 + math.cos(a) * 2.7, 3.44, -math.sin(a) * 2.7, 5.0, .03, .27, 'dark', 0, ry=a)
    for s in (-1, 1):
        m.box(-.15, 1.54, s * .975, 1.5, .62, .04, 'pane', .02); m.box(-.4, 1.15, s * .965, 3.6, .13, .03, 'blue', 0); m.tube([(-1.6, .06, s * 1.05), (1.7, .06, s * 1.05), (2.0, .2, s * 1.05)], .045, 'dark', 8); [m.tube([(x, .06, s * 1.05), (x, .75, s * .75)], .04, 'dark', 6) for x in (1.2, -.7)]
@model
def parkbench(m): [m.box(0, .42, -.12 + i * .14, 1.8, .035, .11, 'oak', .008) for i in range(4)]; [m.box(0, .55 + i * .14, -.22 - i * .02, 1.8, .11, .03, 'oak', .008) for i in range(2)]; [m.box(i * .7, 0, .02, .05, .42, .45, 'dark', .008) for i in (-1, 1)]
@model
def goal(m): m.tube([(1.2, 0, .6), (1.2, 2.4, .6), (1.2, 2.4, -.6), (1.2, 0, -.6)], .06, 'shell', 8); m.tube([(1.2, 2.4, .6), (.2, 2.2, .6), (-1.1, 0, .6)], .03, 'steel'); m.tube([(1.2, 2.4, -.6), (.2, 2.2, -.6), (-1.1, 0, -.6)], .03, 'steel')
# ---- network equipment: generic reference designs, no vendor's face plate -----------------------------------------------------------------
def ports(m, x0, y, z, n, rows, pitch=.0155, k=1.0, lit=.75, seed=1):
    rnd = random.Random(seed)
    for i in range(n):
        for r in range(rows):
            x = x0 + (i + (i // 6) * .35) * pitch * k; yy = y - r * .0165 * k; m.box(x, yy, z, .0125 * k, .0115 * k, .004 * k, 'port', 0)
            if rnd.random() < lit: m.box(x - .004 * k, yy + (.0125 if r == 0 else -.0035) * k, z + .001 * k, .004 * k, .002 * k, .003 * k, 'led' if rnd.random() < .85 else 'amber', 0)
def chassis(m, y, w, h, d, face='gear2', body='gear'):
    m.box(0, y, -d / 2, w, h, d, body, .003); m.box(0, y + .001, .002, w, h - .002, .006, face, .002); [m.box(i * (w / 2 + .012), y + .002, .001, .026, h - .004, .004, 'steel', .001) for i in (-1, 1)]
def unit_switch(m, y, seed=1):
    chassis(m, y, .44, .0435, .3); ports(m, -.195, y + .024, .006, 24, 2, seed=seed); [m.box(.17 + i * .017, y + .008, .006, .014, .012, .005, 'steel', .001) for i in range(2)]; [m.box(.17 + i * .017, y + .024, .006, .014, .012, .005, 'steel', .001) for i in range(2)]
def unit_core(m, y, seed=2):
    chassis(m, y, .44, .088, .45); 
    for b in range(2): ports(m, -.2, y + .068 - b * .042, .006, 20, 2, .0165, seed=seed + b, lit=.9)
    [m.box(.158 + i * .024, y + .012, .006, .02, .064, .006, 'steel', .002) for i in range(3)]
def unit_fw(m, y):
    chassis(m, y, .44, .0435, .32, 'red'); [m.box(-.2 + i * .009, y + .008, .006, .004, .028, .004, 'black', 0) for i in range(16)]; ports(m, -.03, y + .024, .006, 8, 2, seed=8, lit=.9); m.box(.15, y + .012, .006, .06, .02, .003, 'screen', 0)
def unit_patch(m, y, seed, cords=True):
    m.box(0, y, -.02, .44, .0435, .04, 'black', .002); rnd = random.Random(seed)
    for i in range(24): m.box(-.195 + (i + (i // 6) * .35) * .0162, y + .016, .001, .013, .012, .003, 'port', 0)
    if cords:
        for i in range(0, 24, 1):
            if rnd.random() < .8:
                x = -.195 + (i + (i // 6) * .35) * .0162; sag = rnd.uniform(.035, .06); m.tube([(x, y + .022, .003), (x, y + .02, sag * .8), (x + .003, y - .0, sag), (x + .004, y - .022, sag * .75), (x + .004, y - .03, .006)], .0026, rnd.choice(['cableA', 'cableC', 'cableC', 'cableB']), 5)
@model
def netswitch(m): unit_switch(m, 0, 3)
@model
def netcore(m): unit_core(m, 0)
@model
def netfirewall(m): unit_fw(m, 0)
@model
def netpdu(m): m.box(0, 0, -.03, .44, .0435, .06, 'black', .003); [m.box(-.17 + i * .045, .009, .001, .03, .026, .003, 'mid', .003) for i in range(8)]; m.box(.19, .015, .002, .012, .012, .004, 'led', 0)
@model
def netnvr(m): chassis(m, 0, .44, .088, .4); [m.box(-.15 + i * .1, .01 + j * .036, .006, .094, .032, .005, 'mid', .002) for i in range(4) for j in range(2)]; [m.box(-.112 + i * .1, .022 + j * .036, .009, .004, .004, .003, 'led', 0) for i in range(4) for j in range(2)]
@model
def netrack(m):  # 0.6 x 2.0 x 0.8 open-front cabinet with the closet's equipment, patched
    w, h, d = .6, 2.0, .8
    [m.box(i * (w / 2 - .025), .05, j * (d / 2 - .025), .05, h - .05, .05, 'dark', .004) for i in (-1, 1) for j in (-1, 1)]; m.box(0, h - .04, 0, w, .04, d, 'dark', .004); m.box(0, .02, 0, w, .06, d, 'dark', .004); [m.box(i * (w / 2 - .006), .1, 0, .008, h - .16, d - .1, 'gear', 0) for i in (-1, 1)]
    [m.box(i * .245, .1, .34, .03, h - .16, .03, 'steel', 0) for i in (-1, 1)]
    def at(fn, y, *a): 
        n = len(m.parts); fn(m, 0, *a)
        for me in m.parts[n:]: me.transform(Matrix.Translation((0, y, .36)))
    y = 1.86
    for fn, u, a in [(unit_patch, 1, (1,)), (unit_switch, 1, (3,)), (unit_patch, 1, (2,)), (unit_switch, 1, (4,)), (unit_patch, 1, (5,)), (unit_switch, 1, (6,)), (None, 1, ()), (unit_fw, 1, ()), (None, 1, ()), (unit_core, 2, (2,)), (unit_core, 2, (9,))]:
        y -= .0445 * u
        if fn: at(fn, y, *a)
    for k in range(3): m.box(0, .75 + k * .2, 0, .48, .015, .7, 'gear2', 0) if k == 0 else None
    chassis_y = .14
    for k in range(2): n = len(m.parts); chassis(m, 0, .44, .13, .6, 'black'); m.box(-.12, .04, .006, .1, .04, .003, 'screen', 0); [m.box(.02 + .02 * i, .03, .006, .012, .07, .003, 'mid', 0) for i in range(8)]; [me.transform(Matrix.Translation((0, chassis_y + k * .15, .36))) for me in m.parts[n:]]
    [m.tube([(s * .27, 1.8, .37), (s * .275, 1.2, .38), (s * .27, .5, .36)], .012, c, 6) for s, c in ((-1, 'cableC'), (1, 'cableA'))]
@model
def netcab(m):  # the same cabinet for rooms full of them in the browser: a mesh door, status lights and no cabling
    m.box(0, 0, 0, .6, 2, .8, 'dark', .012); m.box(0, .08, .402, .54, 1.84, .006, 'gear', 0); rnd = random.Random(5)
    for k in range(10): m.box(0, .16 + k * .175, .407, .46, .12, .003, 'black' if k % 3 else 'gear2', 0); [m.box(-.19 + i * .1, .21 + k * .175, .41, .022, .01, .002, 'led' if rnd.random() < .85 else 'amber', 0) for i in range(4) if rnd.random() < .6]
@model
def netap(m):  # ceiling access point, 0.22 m; hangs below y = 0 so it sits on the ceiling plane
    def shell(rings, mat, n=56, N=4.5):
        bm = bmesh.new(); R = [[bm.verts.new((r * abs(math.cos(t)) ** (2 / N) * (1 if math.cos(t) >= 0 else -1), y, r * abs(math.sin(t)) ** (2 / N) * (1 if math.sin(t) >= 0 else -1))) for t in (2 * math.pi * i / n for i in range(n))] for y, r in rings]
        for a, b in zip(R, R[1:]): [bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i])) for i in range(n)]
        bm.faces.new(R[0]); bm.faces.new(R[-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); m._add(bm, mat, True)
    shell(((0, .092), (-.008, .1), (-.0125, .1)), 'mid')  # mounting base, seen as a dark seam
    shell(((-.0125, .1085), (-.015, .1105), (-.028, .1105), (-.032, .1095), (-.0345, .1068), (-.0352, .1035), (-.0353, .101), (-.0353, .078)), 'shell')
    shell(((-.0353, .0785), (-.0357, .0785)), 'mid')  # a fine dark line round the centre plate
    shell(((-.0353, .0755), (-.0362, .0755), (-.0366, .0745), (-.0367, .0725)), 'shell')
    m.cyl(0, -.0376, -.058, .005, .0014, 'lamp', n=20)  # one small status light
@model
def netapout(m):  # outdoor access point on a bracket, front at +z
    m.box(0, -.14, .05, .2, .28, .07, 'shell', .03, seg=3); m.box(0, -.09, .086, .02, .008, .004, 'lamp', 0); m.box(0, -.05, -.01, .08, .1, .08, 'steel', .006); [m.cyl(i * .06, -.2, .05, .012, .07, 'dark', n=10) for i in (-1, 0, 1)]; [m.cyl(i * .06, .13, .05, .013, .2, 'shell', n=10) for i in (-1, 1)]
@model
def netcamera(m): m.cyl(0, -.05, 0, .07, .05, 'shell', n=28, bevel=.008); m.dome(0, -.05, 0, .052, .055, 'glass'); m.cyl(0, -.052, 0, .058, .006, 'mid', n=28)
@model
def netsensor(m): m.box(0, -.025, 0, .08, .025, .08, 'shell', .012, seg=3); m.box(0, -.027, .02, .012, .003, .004, 'led', 0)
@model
def netgateway(m): m.box(0, 0, 0, .22, .04, .15, 'shell', .015, seg=3); [m.box(i * .09, .03, -.06, .016, .2, .012, 'dark', .004, rz=-i * .12) for i in (-1, 1)]; [m.box(-.04 + i * .02, .018, .076, .006, .004, .003, 'led', 0) for i in range(4)]

def sharp(me):  # split normals: smooth parts stay smooth, flats stay flat
    me.set_sharp_from_angle(angle=math.radians(38))

def build():
    out = {}
    for name, m in K.items(): me = m.mesh(); sharp(me); out[name] = me
    return out

def ao(me, tree, co, no, floor=True, n=24):
    up = no.normalized(); t = up.orthogonal().normalized(); b = up.cross(t); hit = 0
    for i in range(n):
        u, v = (i + .5) / n, (i * .618034) % 1; r = math.sqrt(u); a = 2 * math.pi * v; d = (t * r * math.cos(a) + b * r * math.sin(a) + up * math.sqrt(max(0, 1 - u))).normalized(); o = co + up * .004 + d * .002
        h = tree.ray_cast(o, d, .8); dist = h[3] if h[0] else None
        if floor and d.y < -.05: q = (o.y + .001) / -d.y; dist = q if q < .8 and (dist is None or q < dist) else dist
        if dist is not None: hit += 1 - dist / .8
    return 1 - hit / n

def data(meshes):
    out = {}
    for name, me in meshes.items():
        me.calc_loop_triangles(); tree = BVHTree.FromPolygons([v.co for v in me.vertices], [p.vertices[:] for p in me.polygons]); verts, idx, seen, cache = [], [], {}, {}; cn = me.corner_normals
        for t in me.loop_triangles:
            if t.area < 1e-10: continue
            mat = MATS[t.material_index]
            for li in t.loops:
                vi = me.loops[li].vertex_index; no = cn[li].vector; nk = tuple(round(c * 40) for c in no); k = (vi, nk, mat)
                if k not in seen: seen[k] = len(verts); verts.append((me.vertices[vi].co.copy(), no.copy(), mat, ao(me, tree, me.vertices[vi].co, no, not name.startswith('netap') and name not in ('netcamera', 'netsensor'))))
                idx.append(seen[k])
        ext = max(max(abs(c) for c in v[0]) for v in verts); P, N, A = bytearray(), bytearray(), bytearray()
        for co, no, mat, o in verts:
            col, ro, met, gl = M[mat]
            for c in co: P += int(round(c / ext * 32767)).to_bytes(2, 'little', signed=True)
            for c in no: N += int(round(c * 127)).to_bytes(1, 'little', signed=True)
            A += bytes([MATS.index(mat), int(min(1, max(0, o)) * 255)])
        assert len(verts) < 65536; I = b''.join(i.to_bytes(2, 'little') for i in idx); e = lambda b: base64.b64encode(bytes(b)).decode()
        out[name] = {'s': round(ext, 5), 'n': len(verts), 'p': e(P), 'd': e(N), 'a': e(A), 'i': e(I)}
    return out

if __name__ == '__main__':
    me = build(); d = data({k: v for k, v in me.items() if k != 'netrack'});  # the patched rack is for renders: 11,000 triangles each
    src = __file__.rsplit('/kit/', 1)[0] if '/kit/' in __file__ else '..'
    mats = [[round(c, 3) for c in M[k][0]] + list(M[k][1:]) for k in MATS]
    open(f'{src}/src/kit-data.js', 'w').write('// Generated by kit/kit.py. Do not edit: change the script and run it again.\nexport const KIT_MATERIALS = ' + json.dumps(mats, separators=(',', ':')) + ';\nexport const KIT = ' + json.dumps(d, separators=(',', ':')) + ';\n')
    tris = {k: len(base64.b64decode(v['i'])) // 6 for k, v in d.items()}; print(sum(tris.values()), 'triangles', tris)
