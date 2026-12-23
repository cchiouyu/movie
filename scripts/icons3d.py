# 「小玩具風」立體圖示：用 Blender（pip install bpy）算圖，輸出去背 PNG，再裁邊、縮小、轉成 assets/3d/*.webp
#   python scripts/icons3d.py <圖示> <輸出的絕對路徑.png> <邊長 px> <取樣數> [metal]
#   例：放映機（金銅）camera /絕對路徑/camera.png 760 48 metal；獎牌 rankred1 … 460 64 metal；其他 popcorn … 760 48
#   圖示：camera seat screenx popcorn clapper clock star fire、rankred1~3（另有 rankblue、ranknum、glasses 備用）
# 造型、顏色、燈光的規則寫在 CLAUDE.md
import bpy, math, sys, mathutils
from math import pi, sin, cos, radians
argv = sys.argv[1:]
WHAT, OUT, RES, SPP = argv[0], argv[1], int(argv[2]), int(argv[3])
COL, BG = 'blue', 'light'
FIN = argv[4] if len(argv) > 4 else ''   # 放映機的材質：matte 霧面金銅、metal 金屬金銅
COLORS = {'blue': (0.062, 0.215, 0.66), 'yellow': (0.86, 0.60, 0.13), 'red': (0.70, 0.075, 0.045)}
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
col = sc.collection
root = bpy.data.objects.new('root', None); col.objects.link(root)

def mat(name, rgb, rough=.40, coat=.18):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Coat Roughness'].default_value = .3
    return m
ENAMEL = mat('enamel', COLORS[COL])
if FIN == 'matte':
    COLORS['blue'] = (.47, .225, .062); ENAMEL = mat('bronze', COLORS['blue'], .40, .22)
if FIN in ('metal', 'satin'):
    COLORS['blue'] = (.30, .15, .05); ENAMEL = mat('bronze', (.80, .47, .20), .34, .25)
    ENAMEL.node_tree.nodes['Principled BSDF'].inputs['Metallic'].default_value = .88
    if FIN == 'satin':
        b_ = ENAMEL.node_tree.nodes['Principled BSDF']; b_.inputs['Metallic'].default_value = .55; b_.inputs['Roughness'].default_value = .5; b_.inputs['Base Color'].default_value = (.70, .40, .15, 1); b_.inputs['Coat Weight'].default_value = .12
DARK = mat('dark', tuple(c * .10 for c in COLORS[COL]), .42, 0)

def add(name, mesh, m=ENAMEL, loc=(0, 0, 0), rot=(0, 0, 0)):
    o = bpy.data.objects.new(name, mesh); col.objects.link(o); o.parent = root
    o.location = loc; o.rotation_euler = rot
    o.data.materials.clear(); o.data.materials.append(m)
    return o

def fillet(pts):
    """[(r,z,radius)] → 圓角輪廓"""
    out = []
    for i, (x, y, rad) in enumerate(pts):
        if rad <= 0 or i in (0, len(pts) - 1): out.append((x, y)); continue
        P = mathutils.Vector((x, y)); A = mathutils.Vector(pts[i-1][:2]); B = mathutils.Vector(pts[i+1][:2])
        a = (A - P).normalized(); b = (B - P).normalized()
        ang = a.angle(b); d = min(rad / math.tan(ang / 2), (A-P).length * .49, (B-P).length * .49)
        s, e = P + a * d, P + b * d
        for k in range(13):
            t = k / 12; q = s.lerp(P, t).lerp(P.lerp(e, t), t); out.append((q.x, q.y))
    return out

def lathe(name, pts, m=ENAMEL, seg=160, **kw):
    prof = fillet(pts); vs, fs = [], []; n = len(prof)
    for s in range(seg):
        a = 2 * pi * s / seg
        vs += [(r * cos(a), r * sin(a), z) for r, z in prof]
    for s in range(seg):
        t = (s + 1) % seg
        fs += [(s*n+i, t*n+i, t*n+i+1, s*n+i+1) for i in range(n - 1)]
    me = bpy.data.meshes.new(name); me.from_pydata(vs, [], fs); me.validate()
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    o = add(name, me, m, **kw)
    bpy.context.view_layer.objects.active = o
    import bmesh
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    return o

def rbox(name, sx, sy, sz, r, m=ENAMEL, **kw):
    import bmesh
    me = bpy.data.meshes.new(name); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts: v.co = (v.co.x * sx, v.co.y * sy, v.co.z * sz)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=r, segments=24, profile=.5, affect='EDGES')
    for f in bm.faces: f.smooth = True
    bm.to_mesh(me); bm.free()
    o = add(name, me, m, **kw)
    w = o.modifiers.new('wn', 'WEIGHTED_NORMAL'); w.keep_sharp = False
    return o

def pillow(name, a, b, c, n, m=ENAMEL, **kw):
    """超橢圓體：每個面都微微鼓起，像琺瑯壺身"""
    import bmesh
    me = bpy.data.meshes.new(name); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=2)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=70, use_grid_fill=True)
    for v in bm.verts:
        p = mathutils.Vector([math.tan(q * pi / 4) for q in v.co])
        k = (abs(p.x)**n[0] + abs(p.y)**n[0])**(n[1]/n[0]) + abs(p.z)**n[1]
        p *= k ** (-1 / n[1]); v.co = (p.x * a, p.y * b, p.z * c)
    for f in bm.faces: f.smooth = True
    bm.to_mesh(me); bm.free()
    return add(name, me, m, **kw)

def reel(name, R, th, holes, hr, hd, **kw):
    """圓盤輪廓（帶洞）擠出再做圓邊"""
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'
    cu.extrude = th / 2 - .05; cu.bevel_depth = .05; cu.bevel_resolution = 10; cu.offset = -.05; cu.resolution_u = 64
    def circ(x, y, r):
        s = cu.splines.new('BEZIER'); s.bezier_points.add(3); s.use_cyclic_u = True; k = .5523 * r
        for p, (dx, dy) in zip(s.bezier_points, [(1, 0), (0, 1), (-1, 0), (0, -1)]):
            p.co = (x + dx*r, y + dy*r, 0); p.handle_left = (x + dx*r + dy*k, y + dy*r - dx*k, 0); p.handle_right = (x + dx*r - dy*k, y + dy*r + dx*k, 0)
    circ(0, 0, R)
    for i in range(holes):
        a = pi/2 + 2*pi*i/holes; circ(hd*cos(a), hd*sin(a), hr)
    return add(name, cu, **kw)

FRONT = (pi/2, 0, 0)          # 圓盤面向鏡頭（-Y）

def cam_obj():
    # 機身：胖胖的圓角方塊
    pillow('body', 1.34, .84, .92, (3.0, 2.9), loc=(0, 0, 0))
    # 兩個底片盤：雙片夾一層，厚實的
    def film_reel(x, z, R, y=0):
        for dy in (-.27, .27): reel('disc', R, .17, 5, R*.2, R*.56, loc=(x, y+dy, z), rot=FRONT)
        lathe('core', [(0, -.2, 0), (R*.8, -.2, 0), (R*.8, .2, 0), (0, .2, 0)], loc=(x, y, z), rot=FRONT)
        # 中心圓鈕（像壺蓋的鈕）
        lathe('hub', [(0, 0, 0), (R*.2, 0, .02), (R*.2, .12, .05), (0, .12, 0)], loc=(x, y-.33, z), rot=FRONT)
    film_reel(-.62, 1.42, .80)
    film_reel(.86, 1.27, .62)
    # 鏡頭：從機身往左張開的喇叭口（像壺嘴）
    LEFT = (0, -pi/2, 0)
    lathe('mount', [(0, 0, 0), (.47, 0, 0), (.47, .30, .08), (0, .30, 0)], loc=(-1.20, 0, 0), rot=LEFT)
    lathe('horn', [(0, 0, 0), (.34, 0, 0), (.35, .20, .12), (.64, .60, .10), (.66, .80, .05), (.565, .80, .045), (.53, .58, .02), (0, .58, 0)], loc=(-1.40, 0, 0), rot=LEFT)
    lathe('glass', [(0, .17, 0), (.18, .16, .2), (.40, .09, .2), (.53, 0, 0), (0, -.02, 0)], DARK, loc=(-1.985, 0, 0), rot=LEFT)
    # 側面：旋鈕
    lathe('knob', [(0, 0, 0), (.27, 0, 0), (.27, .15, .06), (0, .15, 0)], loc=(.58, -.80, -.16), rot=FRONT)
    lathe('knob2', [(0, 0, 0), (.10, 0, 0), (.10, .09, .04), (0, .09, 0)], loc=(.10, -.83, -.16), rot=FRONT)
    # 後方觀景窗
    lathe('finder', [(0, 0, 0), (.20, 0, 0), (.20, .22, .1), (.29, .30, .04), (.29, .44, .06), (.2, .44, .03), (.17, .36, 0), (0, .36, 0)], loc=(1.22, 0, .22), rot=(0, pi/2, 0))
    # 腳架底座
    lathe('foot', [(0, 0, 0), (.62, 0, .05), (.62, .16, .07), (.30, .2, .06), (.30, .42, 0), (0, .42, 0)], loc=(0, 0, -1.16))

    root.scale.x = -1                      # 鏡頭朝右，像壺嘴
    return -24, (.33, 0, .50), 134

RED = mat('red', (0.68, .085, .055)); WHITE = mat('white', (.88, .88, .89), .42); CREAM = mat('cream', (.93, .72, .33), .55, .05)
CREAM2 = mat('cream2', (.95, .82, .52), .55, .05); BLACK = mat('black', (.018, .018, .021), .42, .3); YEL = mat('yel', (.86, .60, .13))
BLUE = ENAMEL

def seat():
    # 影城座椅：胖胖的椅背、坐墊、兩側扶手
    T = radians(-9)
    pillow('back', .86, .30, 1.06, (3.4, 3.2), RED, loc=(0, .56, .74), rot=(T, 0, 0))
    pillow('head', .62, .22, .27, (2.6, 2.6), RED, loc=(0, .36, 1.36), rot=(T, 0, 0))
    pillow('cushion', .80, .74, .30, (3.6, 2.6), RED, loc=(0, -.18, -.10), rot=(radians(5), 0, 0))
    for sx in (-1, 1):
        pillow('arm', .20, .80, .17, (3.2, 2.6), RED, loc=(sx*.99, -.10, .40))
        pillow('side', .15, .62, .62, (3.6, 3.6), RED, loc=(sx*.99, .0, -.18))
    rbox('base', 1.84, .92, .52, .12, RED, loc=(0, .06, -.50))
    return -27, (0, 0, .40), 176

def glasses():
    def outline(pts, name, th, bev, m, **kw):
        cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'
        cu.extrude = th/2 - bev; cu.bevel_depth = bev; cu.bevel_resolution = 10; cu.offset = -bev
        for poly in pts:
            sp = cu.splines.new('POLY'); sp.points.add(len(poly)-1); sp.use_cyclic_u = True
            for q, (x, y) in zip(sp.points, poly): q.co = (x, y, 0, 1)
        o = add(name, cu, m, **kw)
        for sp in cu.splines: sp.use_smooth = True
        return o
    def rounded(P):
        n = len(P); return fillet([P[-1]] + P + [P[0]])[1:-1]
    half = [(.10, .50, .12), (1.42, .60, .24), (1.36, -.34, .42), (.52, -.50, .40), (.27, -.02, .22), (0.0, .10, 0)]
    left = [(-x, y, r) for x, y, r in half[::-1]][1:]
    outer = rounded(half + left)
    lens = [(.24, .36, .13), (1.20, .42, .16), (1.15, -.22, .30), (.58, -.33, .28)]
    LR = rounded(lens); LL = [(-x, y) for x, y in LR][::-1]
    outline([outer, LR, LL], 'frame', .24, .075, WHITE, rot=FRONT)
    grow = lambda poly, k: [((x-(.79 if x > 0 else -.79))*k + (.79 if x > 0 else -.79), (y-.05)*k+.05) for x, y in poly]
    outline([grow(LL, 1.06)], 'lensL', .07, .02, mat('lr', (.72, .05, .035), .16, .8), loc=(0, .02, 0), rot=FRONT)
    outline([grow(LR, 1.06)], 'lensR', .07, .02, mat('lb', (.05, .20, .72), .16, .8), loc=(0, .02, 0), rot=FRONT)
    for sx in (-1, 1):
        rbox('temple', .13, 1.75, .24, .06, WHITE, loc=(sx*1.33, .86, .38), rot=(0, 0, radians(sx*3)))
        rbox('tip', .12, .62, .22, .055, WHITE, loc=(sx*1.29, 1.86, .25), rot=(radians(-26), 0, radians(sx*3)))
    root.rotation_euler = (0, radians(-7), 0)
    return 24, (-.12, .5, .10), 142

def popcorn():
    import random, bmesh
    random.seed(7)
    # 紙桶：上寬下窄，紅白直條
    N, prof, seg = 16, fillet([(0, -1.05, 0), (.70, -1.05, .07), (.98, .62, 0)]), 192
    vs, fs, mi = [], [], []
    n = len(prof)
    for s_ in range(seg):
        a = 2*pi*s_/seg; vs += [(r*cos(a), r*sin(a), z) for r, z in prof]
    for s_ in range(seg):
        t = (s_+1) % seg
        for i in range(n-1): fs.append((s_*n+i, t*n+i, t*n+i+1, s_*n+i+1)); mi.append((s_*N//seg) % 2)
    me = bpy.data.meshes.new('bucket'); me.from_pydata(vs, [], fs); me.polygons.foreach_set('use_smooth', [True]*len(fs))
    o = add('bucket', me, RED); me.materials.append(WHITE); me.polygons.foreach_set('material_index', mi)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    bpy.ops.mesh.primitive_torus_add(major_radius=.985, minor_radius=.062, major_segments=128, minor_segments=24, location=(0, 0, .62))
    tor = bpy.context.object; tor.parent = root; tor.data.materials.append(WHITE); bpy.ops.object.shade_smooth()
    # 爆米花：每顆是幾個圓球黏在一起
    def kernel(x, y, z, r, k):
        bm = bmesh.new()
        for j in range(6):
            d = mathutils.Vector([random.gauss(0, 1) for _ in range(3)]).normalized() * r * (.62 if j else 0)
            bmesh.ops.create_icosphere(bm, subdivisions=3, radius=r*random.uniform(.52, .72), matrix=mathutils.Matrix.Translation(d))
        me = bpy.data.meshes.new('k'); bm.to_mesh(me); bm.free()
        o = add('k', me, CREAM if k % 3 == 0 else CREAM2, loc=(x, y, z))
        rm = o.modifiers.new('r', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = r*.075; rm.use_smooth_shade = True
        sm = o.modifiers.new('s', 'SMOOTH'); sm.factor = .6; sm.iterations = 6
    k = 0
    for ring, (R, z, cnt) in enumerate([(.70, .82, 12), (.48, 1.03, 8), (.23, 1.21, 4), (0, 1.36, 1)]):
        for i in range(cnt):
            a = 2*pi*i/cnt + ring*.4 + random.uniform(-.1, .1); rr = R*random.uniform(.94, 1.05)
            kernel(rr*cos(a), rr*sin(a), z+random.uniform(-.05, .07), random.uniform(.235, .28), k); k += 1
    lathe('fill', [(0, .7, 0), (.9, .6, 0)], CREAM)
    return 12, (0, 0, .22), 168

def clapper():
    # 場記板：黑色板子＋斜紋拍板
    rbox('board', 2.5, .34, 1.62, .13, BLACK, loc=(0, 0, -.30))
    def stick(z, ang, piv):
        st = bpy.data.objects.new('st', None); col.objects.link(st); st.parent = root; st.location = piv; st.rotation_euler = (0, radians(-ang), 0)
        L, H = 2.5, .36
        b_ = rbox('bar', L, .36, H, .11, BLACK, loc=(L/2, 0, z)); b_.parent = st
        for i in range(4):
            x = .28 + i*.60; w, sk = .27, .17; h = H/2 - .035
            me = bpy.data.meshes.new('s'); y0, y1 = -.192, -.15
            P = [(x-sk/2, -h), (x+w-sk/2, -h), (x+w+sk/2, h), (x+sk/2, h)]
            P = fillet([(*P[-1], 0)] + [(*q, .03) for q in P] + [(*P[0], 0)])[1:-1]; n = len(P)
            me.from_pydata([(px, y0, pz) for px, pz in P] + [(px, y1, pz) for px, pz in P], [], [tuple(range(n))] + [(i_, i_+n, (i_+1) % n+n, (i_+1) % n) for i_ in range(n)])
            o = add('s', me, WHITE, loc=(0, 0, z)); o.parent = st
    stick(.20, 0, (-1.25, 0, .52)); stick(.20, 17, (-1.25, 0, .90))
    # 板面：片名欄三條線＋藍色圓點
    def bar(x, z, w, m): rbox('l', w, .05, .10, .024, m, loc=(x, -.18, z))
    bar(-.36, .06, 1.30, WHITE); bar(-.61, -.28, .80, mat('g', (.30, .30, .31))); bar(-.46, -.62, 1.10, mat('g', (.30, .30, .31)))
    lathe('dot', [(0, 0, 0), (.27, 0, 0), (.27, .09, .04), (0, .09, 0)], YEL, loc=(.76, -.14, -.40), rot=FRONT)
    return 20, (0, 0, .28), 128

def clock():
    GREEN = mat('green', (.10, .50, .16)); 
    lathe('shell', [(0, -.42, 0), (1.02, -.42, .16), (1.20, -.05, .3), (1.20, .30, .14), (1.0, .30, .06), (.98, .16, 0), (0, .16, 0)], GREEN, rot=FRONT)
    lathe('face', [(0, .20, 0), (.985, .20, .02), (.985, .10, 0), (0, .10, 0)], WHITE, rot=FRONT)
    for i in range(12):
        a = 2*pi*i/12; big = i % 3 == 0
        lathe('tick', [(0, .18, 0), (.055 if big else .03, .18, .01), (.055 if big else .03, .225, .01), (0, .225, 0)], BLACK, loc=(.80*sin(a), 0, .80*cos(a)), rot=FRONT)
    def hand(L, w, deg, y, m):
        h = rbox('hand', w, .05, L, min(w, .05)*.45, m); a = radians(deg); h.location = (sin(a)*L*.42, y, cos(a)*L*.42); h.rotation_euler = (0, a, 0)
    hand(.62, .11, -58, -.25, BLACK); hand(.80, .085, 52, -.29, BLACK)
    lathe('pin', [(0, .2, 0), (.10, .2, 0), (.10, .36, .04), (0, .36, 0)], RED, rot=FRONT)
    for sx in (-1, 1):
        lathe('bell', [(0, .34, 0), (.30, .28, .2), (.43, 0, .04), (0, 0, 0)], GREEN, loc=(sx*.72, .04, 1.08), rot=(0, radians(sx*34), 0))
        rbox('leg', .20, .24, .52, .09, GREEN, loc=(sx*.72, .04, -1.10), rot=(0, radians(-sx*30), 0))
    rbox('knob', .34, .22, .20, .08, GREEN, loc=(0, .04, 1.28)); 
    return -20, (0, 0, .06), 158

def star():
    P = []
    for i in range(10):
        a = pi/2 + 2*pi*i/10; r = 1.36 if i % 2 == 0 else .74
        P.append((r*cos(a), r*sin(a), .26 if i % 2 == 0 else .16))
    pts = fillet([P[-1]] + P + [P[0]])[1:-1]
    cu = bpy.data.curves.new('star', 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'
    cu.extrude = .06; cu.bevel_depth = .25; cu.bevel_resolution = 16; cu.offset = -.25
    sp = cu.splines.new('POLY'); sp.points.add(len(pts)-1); sp.use_cyclic_u = True; sp.use_smooth = True
    for q, (x, y) in zip(sp.points, pts): q.co = (x, y, 0, 1)
    o = add('tmp', cu, YEL, rot=FRONT); bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o)
    o = add('star', me, YEL, rot=FRONT)
    rm = o.modifiers.new('r', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = .022; rm.use_smooth_shade = True
    sm = o.modifiers.new('s', 'SMOOTH'); sm.factor = .7; sm.iterations = 45
    root.rotation_euler = (0, radians(-9), 0)
    return -22, (0, 0, .04), 178

def fire():
    def smooth(P, k=14):
        out = []; n = len(P)
        for i in range(n):
            p0, p1, p2, p3 = (mathutils.Vector(P[(i+j) % n]) for j in (-1, 0, 1, 2))
            for q in range(k):
                t = q/k; out.append(tuple(.5*((2*p1) + (p2-p0)*t + (2*p0-5*p1+4*p2-p3)*t*t + (3*p1-p0-3*p2+p3)*t**3)))
        return out
    def puff(name, P, ext, bev, m, y, it):
        cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'
        cu.extrude = ext; cu.bevel_depth = bev; cu.bevel_resolution = 14; cu.offset = -bev*.8
        pts = smooth(P); sp = cu.splines.new('POLY'); sp.points.add(len(pts)-1); sp.use_cyclic_u = True
        for q, (x, z) in zip(sp.points, pts): q.co = (x, z, 0, 1)
        o = add('tmp', cu, m, rot=FRONT); bpy.context.view_layer.update()
        me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o)
        o = add(name, me, m, rot=FRONT, loc=(0, y, 0))
        r = o.modifiers.new('r', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = .022; r.use_smooth_shade = True
        sm = o.modifiers.new('s', 'SMOOTH'); sm.factor = .7; sm.iterations = it
    puff('outer', [(0, -1.25), (.62, -1.10), (1.02, -.58), (1.02, .02), (.80, .56), (.55, .22), (.38, .82), (-.18, 1.55), (-.22, .92), (-.62, .42), (-1.0, -.12), (-1.02, -.62), (-.62, -1.10)], .10, .26, mat('fire', (.83, .135, .03)), 0, 22)
    puff('inner', [(0, -1.02), (.38, -.92), (.54, -.60), (.40, -.24), (.06, .30), (-.20, -.10), (-.50, -.42), (-.50, -.72), (-.36, -.92)], .05, .15, mat('fire2', (.93, .58, .09)), -.36, 14)
    return -16, (0, 0, .14), 172

def rank(n, style):
    METAL = {1: (1.0, .66, .13), 2: (.86, .89, .94), 3: (.84, .40, .17)}[n]
    INK = {1: (.13, .055, .008), 2: (.035, .045, .07), 3: (.085, .025, .008)}[n]
    met = mat('met%d' % n, METAL, .30, .25); met.node_tree.nodes['Principled BSDF'].inputs['Metallic'].default_value = .66
    ink = mat('ink%d' % n, INK, .35, .2)
    def digit(size, ext, bev, m, loc, vox, it):
        cu = bpy.data.curves.new('d', 'FONT'); cu.body = str(n); cu.font = bpy.data.fonts.load(FONT); cu.size = size
        cu.align_x = 'CENTER'; cu.align_y = 'CENTER'; cu.extrude = ext; cu.bevel_depth = bev; cu.bevel_resolution = 10; cu.offset = -bev*.35
        o = add('tmp', cu, m, rot=FRONT); bpy.context.view_layer.update()
        me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o)
        xs = [v.co.x for v in me.vertices]; ys = [v.co.y for v in me.vertices]; cx, cy = (min(xs)+max(xs))/2, (min(ys)+max(ys))/2
        for v in me.vertices: v.co.x -= cx; v.co.y -= cy
        o = add('digit', me, m, rot=FRONT, loc=loc)
        r = o.modifiers.new('r', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = vox; r.use_smooth_shade = True
        sm = o.modifiers.new('s', 'SMOOTH'); sm.factor = .6; sm.iterations = it
        return o
    if style == 'num':
        digit(3.1, .16, .20, met, (0, 0, 0), .025, 12)
        return -18, (0, 0, 0), 190
    lathe('coin', [(0, .08, 0), (.86, .08, .05), (.92, .24, .06), (1.14, .24, .10), (1.20, .02, .12), (1.12, -.20, .10), (0, -.20, 0)], met, rot=FRONT, loc=(0, 0, -.42))
    digit(2.02, .06, .06, ink, (0, -.14, -.42), .015, 4)
    rib = mat('rib', COLORS['red'] if style == 'red' else (0.062, 0.215, 0.66), .5, .1); wht = mat('ribw', (.86, .85, .83), .5, .1)
    for s_ in (-1, 1):
        for k, (w_, y_, m_) in enumerate(((.60, .10, rib), (.17, .065, wht))):
            o = rbox('rib', w_*1.12, .10, 1.15, .035, m_, loc=(s_*.42, y_ + (.03 if s_ > 0 else 0), .86)); o.rotation_euler = (0, radians(s_*27), 0)
    return -14, (0, 0, -.08), 176

FONT = '/usr/share/fonts/opentype/inter/Inter-Black.otf'
_rk = {'rank%s%d' % (st, n): (lambda st=st, n=n: rank(n, st)) for st in ('red', 'blue', 'num') for n in (1, 2, 3)}
def frustum(name, wb, wt, h, r, m=ENAMEL, **kw):
    """上下寬度不同的圓角方塊（底在 z=0）"""
    import bmesh
    me = bpy.data.meshes.new(name); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        w = wt if v.co.z > 0 else wb; v.co = (v.co.x * w, v.co.y * w, (v.co.z + .5) * h)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=r, segments=16, profile=.5, affect='EDGES')
    for f in bm.faces: f.smooth = True
    bm.to_mesh(me); bm.free()
    o = add(name, me, m, **kw); w = o.modifiers.new('wn', 'WEIGHTED_NORMAL'); w.keep_sharp = False
    return o
def taipei():
    """台北 101"""
    J = mat('jade', (.035, .30, .235), .36, .3); L = mat('jade2', (.30, .62, .50), .38, .25); Y = mat('gold', COLORS['yellow'], .36, .3)
    z = -1.62
    frustum('base', 1.30, .92, .66, .09, J, loc=(0, 0, z)); z += .60
    for i in range(6):
        w = 1.02 - i * .035
        frustum('seg', w * .84, w * 1.08, .345, .06, J, loc=(0, 0, z))
        rbox('trim', w * 1.06, w * 1.06, .075, .035, L, loc=(0, 0, z + .335)); z += .345
    frustum('neck', .56, .50, .26, .07, J, loc=(0, 0, z)); z += .24
    frustum('neck2', .36, .30, .20, .05, L, loc=(0, 0, z)); z += .18
    lathe('spire', [(0, 0, 0), (.085, 0, .02), (.05, .42, .04), (0, .46, 0)], Y, loc=(0, 0, z))
    # 正面的金色圓飾
    for a in (0, pi/2): lathe('coin', [(0, 0, 0), (.15, 0, .02), (.15, .07, .03), (0, .07, 0)], Y, loc=(.0 if a == 0 else -.51, -.51 if a == 0 else 0, -1.24), rot=(pi/2, 0, -a))
    return -32, (0, 0, .02), 158

CJK = '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc'
def wrap_text(ch, size, R, z, m, ang=0, ext=.022, bev=.012, fat=.004):
    """把字貼到圓柱面上（鏡頭方向 -Y）"""
    import bmesh
    cu = bpy.data.curves.new('t', 'FONT'); cu.body = ch; cu.font = bpy.data.fonts.load(CJK, check_existing=True); cu.size = size
    cu.align_x = 'CENTER'; cu.align_y = 'CENTER'; cu.extrude = ext; cu.bevel_depth = bev; cu.bevel_resolution = 4; cu.offset = fat; cu.resolution_u = 8
    o = add('tmp', cu, m); bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o)
    bm = bmesh.new(); bm.from_mesh(me)
    xs = [v.co.x for v in bm.verts]; ys = [v.co.y for v in bm.verts]; cx, cy = (min(xs)+max(xs))/2, (min(ys)+max(ys))/2
    for v in bm.verts:
        a = (v.co.x - cx) / R + ang; r = R + v.co.z; v.co = (r * sin(a), -r * cos(a), z + v.co.y - cy)
    bm.to_mesh(me); bm.free(); return add('txt', me, m)
def band(R, h, z, m, a0, a1, th=.035, cr=.10):
    """貼在瓶身上的標籤：一段圓弧，邊角倒圓"""
    import bmesh
    me = bpy.data.meshes.new('band'); bm = bmesh.new(); n = 72; rows = []
    w = (a1 - a0) * R
    for i in range(n + 1):
        t = i / n; x = t * w; e = min(x, w - x); d = cr - math.sqrt(max(0, cr**2 - (cr - e)**2)) if e < cr else 0
        a = a0 + t * (a1 - a0); rows.append([bm.verts.new((R * sin(a), -R * cos(a), z + s_ * (h/2 - d))) for s_ in (-1, 1)])
    for i in range(n): bm.faces.new((rows[i][0], rows[i+1][0], rows[i+1][1], rows[i][1])).smooth = True
    bm.to_mesh(me); bm.free(); o = add('band', me, m)
    s = o.modifiers.new('s', 'SOLIDIFY'); s.thickness = th; s.offset = 1
    b = o.modifiers.new('b', 'BEVEL'); b.width = th * .4; b.segments = 4; b.limit_method = 'ANGLE'
    return o
def sauce():
    """東泉辣椒醬：細長錐形瓶、紅蓋，標籤黃底、藍帶、白框「東泉」、辣椒"""
    S_ = mat('sauce', (.40, .014, .008), .26, .35); CAP = mat('cap', (.78, .035, .035), .36, .3); GL = mat('glass', (.74, .20, .075), .26, .4)
    Y = mat('ly', (.90, .72, .05), .46, .12); B = mat('lb', (.045, .36, .82), .46, .12); W = mat('lw', (.88, .87, .85), .46, .12); INK = mat('li', (.66, .02, .025), .42, .15); G = mat('lg', (.05, .36, .10), .42, .2); CH = mat('lc', (.74, .03, .02), .30, .4)
    z = -1.95; R = .62
    prof = [(0, 0, 0), (R, 0, .10), (R, 1.86, .30), (.262, 3.02, .30), (.245, 3.30, .02), (0, 3.30, 0)]
    lathe('bottle', prof, S_, loc=(0, 0, z))
    lathe('neck', [(0, 3.07, 0), (.272, 3.07, .01), (.262, 3.32, .02), (0, 3.32, 0)], GL, loc=(0, 0, z))
    # 瓶蓋：一圈直條紋
    lathe('cap', [(0, 0, 0), (.335, 0, .03), (.325, .50, .07), (0, .50, 0)], CAP, loc=(0, 0, z + 3.28))
    for k in range(26):
        a = 2 * pi * k / 26; o = rbox('rib', .042, .036, .36, .016, CAP, loc=(.332 * cos(a), .332 * sin(a), z + 3.49)); o.rotation_euler = (0, 0, a + pi / 2)
    a0, a1 = radians(-105), radians(135); mid = radians(17); r1 = R + .004
    band(r1, 1.74, z + .97, W, a0, a1, th=.030, cr=.05)
    band(r1, 1.56, z + .955, Y, a0, a1, th=.040, cr=.04)
    band(r1, .50, z + .50, B, a0, a1, th=.048, cr=.02)
    band(r1, .44, z + 1.44, INK, mid - .74, mid + .74, th=.058, cr=.21)
    band(r1, .35, z + 1.44, W, mid - .67, mid + .67, th=.070, cr=.17)
    wrap_text('東泉', .36, R + .074, z + 1.44, INK, mid, ext=.012, bev=.008, fat=.004)
    for k in range(12): wrap_text('辣椒醬', .40, R + .054 + .0004 * k, z + .50 + .034 * sin(k * pi / 6), W, mid + .034 / R * cos(k * pi / 6), ext=.012, bev=0, fat=0)   # 白邊
    wrap_text('辣椒醬', .40, R + .080, z + .50, INK, mid, ext=.012, bev=.004, fat=.003)
    # 兩根辣椒
    def chili(p0, p1, sag, r, flip):
        cu = bpy.data.curves.new('ch', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = 1; cu.bevel_resolution = 10; cu.use_fill_caps = True; cu.resolution_u = 10
        s = cu.splines.new('NURBS'); n = 12; s.points.add(n); s.use_endpoint_u = True; s.order_u = 4; q = []
        for k in range(n + 1):
            t = k / n; a = mid + p0[0] + (p1[0] - p0[0]) * t; h = p0[1] + (p1[1] - p0[1]) * t + sag * sin(pi * t); q.append((a, h))
            s.points[k].co = ((R + .07) * sin(a), -(R + .07) * cos(a), z + h, 1); s.points[k].radius = r * (math.sqrt(max(0, 1 - (1 - min(1, t / .16)) ** 2)) * .9 + .1) * (1 - .80 * t ** 1.8)
        add('chili', cu, CH)
        a, h = q[0]; d = -1 if p1[0] > p0[0] else 1
        pillow('stem', .10, .062, .062, (2.3, 2.3), G, loc=((R + .075) * sin(a + d * .06), -(R + .075) * cos(a + d * .06), z + h), rot=(0, 0, a))
    chili((-.62, .98), (.50, 1.12), -.07, .088, 1)
    chili((.66, .97), (-.40, 1.15), .03, .082, 1)
    return -17, (0, 0, .0), 138


def temple():
    """台南孔廟：紅牆、兩層翹簷屋頂、石階"""
    ST = mat('stone', (.72, .69, .63), .5, .1); WALL = mat('wall', (.60, .085, .05), .44, .2); TILE = mat('tile', (.80, .27, .055), .36, .3); RG = mat('ridge', (.86, .80, .68), .42, .2); D = mat('door', (.10, .035, .025), .5, .1); Y = mat('gold', COLORS['yellow'], .36, .3)
    import bmesh
    def roof(W, Dp, H, z, rx, ry=.0, up=.20, th=.13):
        """四面坡、往上翹的屋頂；rx、ry 是頂端的半寬"""
        me = bpy.data.meshes.new('roof'); bm = bmesh.new(); n = 96; g = []
        for j in range(n + 1):
            row = []
            for i in range(n + 1):
                u, v = 2*i/n - 1, 2*j/n - 1; s = max(abs(u), abs(v)); q = s ** 1.0
                ku = u / s if s else 0; kv = v / s if s else 0
                x = ku * (rx + (W - rx) * q); y = kv * (ry + (Dp - ry) * q)
                corner = min(abs(ku), abs(kv)) ** 5
                zz = H * (1 - q) ** 1.45 + up * corner * q ** 3 + .05 * q ** 6
                row.append(bm.verts.new((x, y, zz)))
            g.append(row)
        for j in range(n):
            for i in range(n): bm.faces.new((g[j][i], g[j][i+1], g[j+1][i+1], g[j+1][i])).smooth = True
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4); bm.to_mesh(me); bm.free()
        o = add('roof', me, TILE, loc=(0, 0, z)); s = o.modifiers.new('s', 'SOLIDIFY'); s.thickness = th; s.offset = -1
        b = o.modifiers.new('b', 'BEVEL'); b.width = th * .42; b.segments = 8; b.limit_method = 'ANGLE'; b.angle_limit = radians(50)
        def zf(q, c): return H * (1 - q) ** 1.45 + up * c * q ** 3 + .05 * q ** 6
        # 四條戧脊
        for sx in (-1, 1):
            for sy in (-1, 1): tube([(sx*(rx+(W-rx)*q), sy*(ry+(Dp-ry)*q), z + zf(q, 1) + .02) for q in [k/14*.995 for k in range(15)]], .05, RG)
    def tube(pts, r, m, taper=None):
        cu = bpy.data.curves.new('tube', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = 10; cu.use_fill_caps = True; cu.resolution_u = 12
        s = cu.splines.new('NURBS'); s.points.add(len(pts) - 1)
        for p, c in zip(s.points, pts): p.co = (*c, 1)
        s.use_endpoint_u = True; s.order_u = 4
        o = add('tube', cu, m)
        for c in (pts[0], pts[-1]):
            me = bpy.data.meshes.new('cap'); b2 = bmesh.new(); bmesh.ops.create_uvsphere(b2, u_segments=24, v_segments=16, radius=r)
            for f in b2.faces: f.smooth = True
            b2.to_mesh(me); b2.free(); add('cap', me, m, loc=c)
    z = -1.32
    rbox('base', 2.94, 2.30, .24, .09, ST, loc=(0, 0, z + .12)); rbox('base2', 2.60, 1.98, .18, .07, ST, loc=(0, 0, z + .30))
    for i, (d_, h_) in enumerate(((.42, .13), (.22, .26))): rbox('step', .80, d_ * 2, h_, .05, ST, loc=(0, -1.13, z + h_ / 2))
    rbox('wall', 2.10, 1.50, .92, .08, WALL, loc=(0, 0, z + .80))
    for x in (-.62, 0, .62): rbox('door', .40 if x == 0 else .30, .10, .58 if x == 0 else .34, .05, D, loc=(x, -.745, z + (.68 if x == 0 else .80)))
    for y in (-.36, .36): rbox('win', .10, .34, .34, .05, D, loc=(-1.045, y, z + .80))
    roof(1.60, 1.24, .52, z + 1.24, .72, .42)
    rbox('wall2', 1.46, .92, .40, .06, WALL, loc=(0, 0, z + 1.72))
    roof(1.22, .92, .62, z + 1.90, .74, .02, up=.18)
    # 正脊：兩端往上翹
    tube([(x, 0, z + 2.56 + .20 * abs(x / .92) ** 3.2) for x in [(-.92 + 1.84 * k / 20) for k in range(21)]], .075, RG)
    lathe('pearl', [(0, 0, 0), (.10, .02, .05), (.13, .12, .08), (.05, .28, .04), (0, .33, 0)], Y, loc=(0, 0, z + 2.60))
    return -26, (0, 0, .14), 132

def screenx():
    # 特殊廳：ScreenX 那種正面＋左右兩側的三面環繞銀幕（黑底、從中間往外衝的光束，一路連到側面），前面兩排小紅座椅
    import tempfile, os
    from PIL import Image, ImageDraw, ImageFilter
    W, H, SW, SH, Y, Z, a = 2.24, 1.56, 1.24, 2.10, .62, .62, radians(50)      # 正面寬高、側面寬、側面外緣高（近的那邊比較高）、正面的前後位置和高度、側面往前折的角度
    k = 2; iw, ih = 1000 * k, 354 * k; im = Image.new('RGB', (iw, ih), (6, 7, 12)); d = ImageDraw.Draw(im); c = (iw / 2, ih * .40); n = 30
    for i in range(n):
        t = 2 * pi * (i + .5) / n; w = (.050, .030, .040)[i % 3]; rgb = ((96, 176, 255), (232, 246, 255), (40, 112, 240))[i % 3]; L = 1500 * k
        d.polygon([(c[0] + 46 * k * cos(t), c[1] + 34 * k * sin(t)), (c[0] + L * cos(t - w), c[1] + L * .62 * sin(t - w)), (c[0] + L * cos(t + w), c[1] + L * .62 * sin(t + w))], fill=rgb)
    glow = Image.new('L', (iw, ih), 0); ImageDraw.Draw(glow).ellipse((c[0] - 52 * k, c[1] - 52 * k, c[0] + 52 * k, c[1] + 52 * k), fill=255); im.paste((255, 255, 255), (0, 0), glow.filter(ImageFilter.GaussianBlur(20 * k)))
    fp = os.path.join(tempfile.gettempdir(), f'screenx-{os.getpid()}.png'); im.save(fp)
    pic = mat('pic', (1, 1, 1), .34, .25); nt = pic.node_tree; tx = nt.nodes.new('ShaderNodeTexImage'); tx.image = bpy.data.images.load(fp); b = nt.nodes['Principled BSDF']; nt.links.new(tx.outputs[0], b.inputs['Base Color']); nt.links.new(tx.outputs[0], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = .30
    FR = mat('frame', (.050, .052, .060), .42, .2)
    def panel(w, h0, h1, u0, u1, m0, m1, loc, rot):                          # 寬 w、左右兩邊高 h0／h1 的梯形銀幕；m0／m1 是左右外框的粗細（銀幕相接的那邊細）
        e = bpy.data.objects.new('p', None); col.objects.link(e); e.parent = root; e.location = loc; e.rotation_euler = (0, 0, rot); rr = lambda m: .13 if m > .07 else .04
        P = [(0, -h0 / 2, rr(m0)), (w, -h1 / 2, rr(m1)), (w, h1 / 2, rr(m1)), (0, h0 / 2, rr(m0))]; out = fillet([P[-1]] + P + [P[0]])[1:-1]
        cu = bpy.data.curves.new('f', 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'; cu.extrude = .05; cu.bevel_depth = .03; cu.bevel_resolution = 10; cu.offset = -.03
        sp = cu.splines.new('POLY'); sp.points.add(len(out) - 1); sp.use_cyclic_u = True
        for q, (x, y) in zip(sp.points, out): q.co = (x, y, 0, 1)
        add('frame', cu, FR, rot=FRONT).parent = e
        n = 160; vs, uv = [], []; hh = lambda x: (h0 + (h1 - h0) * x / w) / 2 - .075
        for i in range(n + 1):
            x = m0 + (w - m0 - m1) * i / n; q, m = min((x - m0, m0), (w - m1 - x, m1)); r = .09 if m > .07 else .02; c_ = r - math.sqrt(max(0, r * r - max(0, r - q) ** 2))
            for j in (-1, 1): vs.append((x, -.083, j * (hh(x) - c_))); uv.append((u0 + (u1 - u0) * i / n, (j * (1 - c_ / hh(x)) + 1) / 2))
        me = bpy.data.meshes.new('s'); me.from_pydata(vs, [], [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(n)]); me.uv_layers.new()
        for l in me.loops: me.uv_layers[0].data[l.index].uv = uv[l.vertex_index]
        add('screen', me, pic).parent = e
    s = SW * .82 / (W + 2 * SW * .82); IN, EX = .058, .075
    panel(W, H, H, s, 1 - s, IN, IN, (-W / 2, Y, Z), 0)
    panel(SW, H, SH, 1 - s, 1, IN, EX, (W / 2, Y, Z), -a); panel(SW, SH, H, 0, s, EX, IN, (-W / 2 - SW * cos(a), Y - SW * sin(a), Z), a)
    def row(n, y, z, q=.62, p=.42):                                          # 從後面看的一排座椅：n 個、前後位置、高度、大小、間距
        for i in range(n):
            x = (i - (n - 1) / 2) * p
            pillow('back', .29 * q, .15 * q, .36 * q, (3.4, 3.2), RED, loc=(x, y, z), rot=(radians(8), 0, 0)); pillow('head', .20 * q, .115 * q, .11 * q, (2.6, 2.6), RED, loc=(x, y + .05 * q, z + .37 * q), rot=(radians(8), 0, 0)); pillow('cushion', .29 * q, .30 * q, .13 * q, (3.6, 2.6), RED, loc=(x, y + .28 * q, z - .22 * q))
        for i in range(n + 1): pillow('arm', .062 * q, .28 * q, .30 * q, (3.4, 3.0), RED, loc=((i - n / 2) * p, y + .18 * q, z - .13 * q))
        rbox('base', n * p + .12, .40, .11, .05, RED, loc=(0, y + .12, z - .36 * q - .04))
    row(5, -.42, -.02); row(6, -.98, -.22)
    return 0, (0, 0, .50), 146

yaw, tg, LENS = {**_rk, 'sauce': sauce, 'temple': temple, 'taipei': taipei, 'fire': fire, 'clock': clock, 'star': star, 'camera': cam_obj, 'seat': seat, 'glasses': glasses, 'popcorn': popcorn, 'clapper': clapper, 'screenx': screenx}[WHAT]()
root.rotation_euler = (root.rotation_euler.x, root.rotation_euler.y, radians(yaw))
bpy.context.view_layer.update()

# 相機：長焦、略高於水平，跟茶壺那張同樣的角度
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); col.objects.link(cam); sc.camera = cam
cam.data.lens = LENS
tgt = mathutils.Vector(tg); d, el = 17.6, radians(10)
cam.location = tgt + mathutils.Vector((0, -d*cos(el), d*sin(el)))
cam.rotation_euler = (tgt - cam.location).to_track_quat('-Z', 'Y').to_euler()

def area(loc, size, power, rgb=(1, 1, 1), to=(0, 0, .4)):
    l = bpy.data.lights.new('a', 'AREA'); l.shape = 'DISK'; l.size = size; l.energy = power; l.color = rgb
    o = bpy.data.objects.new('a', l); col.objects.link(o); o.location = loc
    o.rotation_euler = (mathutils.Vector(to) - o.location).to_track_quat('-Z', 'Y').to_euler()
area((-3.6, -7.0, 5.2), 3.4, 720)                 # 主燈：左前上方柔光箱
area((6.5, -4, 2.0), 5, 70)                    # 右側補光
area((1, 6, 6), 5, 380)                         # 背後輪廓光
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1)
w.node_tree.nodes['Background'].inputs[1].default_value = .34 if BG == 'light' else .20

if FIN in ('metal', 'satin'):
    nt = w.node_tree; tc = nt.nodes.new('ShaderNodeTexCoord'); sp = nt.nodes.new('ShaderNodeSeparateXYZ'); rp = nt.nodes.new('ShaderNodeValToRGB')
    nt.links.new(tc.outputs['Generated'], sp.inputs[0]); mp = nt.nodes.new('ShaderNodeMapRange'); mp.inputs['From Min'].default_value = -1; nt.links.new(sp.outputs['Z'], mp.inputs[0]); nt.links.new(mp.outputs[0], rp.inputs[0])
    cr = rp.color_ramp; cr.elements[0].position = .25; cr.elements[0].color = (.16, .15, .14, 1); cr.elements[1].position = .85; cr.elements[1].color = (1, 1, 1, 1); e = cr.elements.new(.52); e.color = (.42, .40, .38, 1)
    nt.links.new(rp.outputs[0], nt.nodes['Background'].inputs[0]); nt.nodes['Background'].inputs[1].default_value = .95
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = SPP
sc.cycles.use_denoising = True; sc.cycles.max_bounces = 8
sc.render.film_transparent = True
sc.view_settings.view_transform = 'AgX' if False else 'Standard'
sc.render.resolution_x = sc.render.resolution_y = RES
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
sc.render.filepath = OUT
bpy.ops.render.render(write_still=True)
