# 城市街景背景（「小玩具風」，造型函式跟 icons3d.py 共用）：
#   python scripts/city3d.py <taipei|taichung|tainan> <輸出的絕對路徑.png> 1500 28     （約 2 分鐘，需要 pip install bpy）
#   python scripts/city3d.py webp <街景.png> assets/3d/city-<區域>.webp [夕陽的 x 比例，台中用 .471]
# App 首頁只露出最底下約 125px（寬 400 時，1 單位約 33px）：最下面 FOOT 那段是空的地面，放「場次更新於」那排字；
# 主角要在地面以上 2.5 單位以內才看得到
FOOT = 1.15
import sys, math, os
if sys.argv[1] == 'webp':
    # 縮小、轉 webp；有夕陽的先在後面墊一圈光暈
    import numpy as np
    from PIL import Image
    im = Image.open(sys.argv[2]).convert('RGBA'); W = 1206; im = im.resize((W, round(W * im.height / im.width)), Image.LANCZOS); H = im.height
    if len(sys.argv) > 4:
        u = W / 12; y, x = np.mgrid[0:H, 0:W].astype(float); sx, sy = W * float(sys.argv[4]), H - (.80 + FOOT) * u
        t = np.clip(np.hypot((x - sx) / (5.2 * u), (y - sy) / (2.3 * u)), 0, 1); a = (1 - t) ** 1.25 * .95; a[y > sy + .06 * u] = 0
        k = np.clip(t * 1.3, 0, 1)[..., None]; rgb = np.array([255, 158, 84.]) * (1 - k) + np.array([240, 150, 170.]) * k
        g = Image.fromarray(np.dstack([rgb, a * 255]).astype('uint8'), 'RGBA'); g.alpha_composite(im); im = g
    im.save(sys.argv[3], quality=80, alpha_quality=80, method=6); sys.exit()
CITY, OUTF, WPX, SP = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
sys.argv = ['x', 'star', OUTF, '100', '8']
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'icons3d.py')).read().split('\nyaw, tg, LENS')[0]
exec(src)
import bmesh
from mathutils import Vector

def group(fn, x, y=0, z=0, s=1, yaw=0):
    before = set(bpy.data.objects); fn(); new = [o for o in bpy.data.objects if o not in before]
    e = bpy.data.objects.new('g', None); col.objects.link(e); e.parent = root
    for o in new:
        if o.parent in (None, root): o.parent = e
    e.location = (x, y, z); e.scale = (s, s, s); e.rotation_euler = (0, 0, radians(yaw)); return e

C = lambda n, rgb: mat(n, rgb, .55, .06)
GREEN = C('green', (.24, .47, .27)); GREEN2 = C('green2', (.40, .60, .38)); CREAM = C('cream', (.86, .80, .66)); WHITE = C('white', (.86, .86, .84))
RED = C('red', (.68, .10, .06)); ORANGE = C('orange', (.84, .32, .08)); BLUE = C('blue', (.14, .33, .72)); SKY = C('sky', (.42, .62, .82)); SAND = C('sand', (.78, .62, .42))
PINK = C('pink', (.85, .48, .42)); YEL = C('yel', (.88, .64, .16)); GREY = C('grey', (.55, .58, .62)); GLASS = C('glass', (.10, .24, .30)); BROWN = C('brown', (.36, .20, .11)); BRICK = C('brick', (.62, .24, .14)); FLAME = C('flame', (.85, .20, .06))

def rampmat(name, stops, axis=1, rough=.28):
    """依位置漸層的材質（水面、夕陽）"""
    m = mat(name, (1, 1, 1), rough, .2); nt = m.node_tree; b = nt.nodes['Principled BSDF']
    g = nt.nodes.new('ShaderNodeNewGeometry'); sp = nt.nodes.new('ShaderNodeSeparateXYZ'); mr = nt.nodes.new('ShaderNodeMapRange'); cr = nt.nodes.new('ShaderNodeValToRGB')
    nt.links.new(g.outputs['Position'], sp.inputs[0]); nt.links.new(sp.outputs[axis], mr.inputs[0]); mr.inputs[1].default_value = stops[0][0]; mr.inputs[2].default_value = stops[-1][0]
    nt.links.new(mr.outputs[0], cr.inputs[0]); nt.links.new(cr.outputs[0], b.inputs['Base Color']); a, z = stops[0][0], stops[-1][0]
    for i, (v, c) in enumerate(stops):
        t = (v - a) / (z - a); e = cr.color_ramp.elements[0] if i == 0 else cr.color_ramp.elements[1] if i == len(stops) - 1 else cr.color_ramp.elements.new(t); 
        e.position = t; e.color = (*c, 1)
    return m
def ball(x, y, z, a, b, c, m):
    me = bpy.data.meshes.new('ball'); bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=64, v_segments=40, radius=1)
    for f in bm.faces: f.smooth = True
    bm.to_mesh(me); bm.free(); o = add('ball', me, m, loc=(x, y, z)); o.scale = (a, b, c); return o
def rod(p, q, r, m):
    cu = bpy.data.curves.new('rod', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = 6; cu.use_fill_caps = True
    s = cu.splines.new('POLY'); s.points.add(1); s.points[0].co = (*p, 1); s.points[1].co = (*q, 1); return add('rod', cu, m)
def path(pts, r, m, closed=False):
    cu = bpy.data.curves.new('path', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = 8; cu.use_fill_caps = True
    s = cu.splines.new('POLY'); s.points.add(len(pts) - 1); s.use_cyclic_u = closed
    for a, b in zip(s.points, pts): a.co = (*b, 1)
    return add('path', cu, m)
def ground(y0, y1, near, far):
    """地面：近的（畫面底）到遠的顏色漸層"""
    me = bpy.data.meshes.new('gr'); me.from_pydata([(-9, y0, 0), (9, y0, 0), (9, y1, 0), (-9, y1, 0)], [], [(0, 1, 2, 3)]); add('ground', me, rampmat('ground', [(y0 * .6, near), (y1, far)], rough=.8))
def tree(x, y, s=1, m=GREEN2):
    rod((x, y, 0), (x, y, .45 * s), .05 * s, BROWN); ball(x, y, .62 * s, .32 * s, .32 * s, .36 * s, m)
def cloud(x, z, s=1, y=5):
    for dx, dz, r in ((-.55, 0, .30), (-.15, .16, .42), (.32, .06, .36), (.68, -.04, .24)): ball(x + dx * s, y, z + dz * s, r * s, r * s, r * s * .86, WHITE)
def block(x, y, w, h, m, cols=3, rows=5, win=WHITE, d=.9):
    rbox('blk', w, d, h, .09, m, loc=(x, y, h / 2))
    for i in range(cols):
        for j in range(rows):
            rbox('w', w / cols * .52, .05, h / rows * .46, .022, win, loc=(x - w / 2 + w / cols * (i + .5), y - d / 2, h * .06 + h * .90 / rows * (j + .5)))
def roof(W, Dp, H, x, y, z, rx, ry, m, up=.16, th=.10, rg=CREAM):
    """往上翹的四面坡屋頂"""
    me = bpy.data.meshes.new('roof'); bm = bmesh.new(); n = 60; g = []
    zf = lambda q, c: H * (1 - q) ** 1.4 + up * c * q ** 3
    for j in range(n + 1):
        row = []
        for i in range(n + 1):
            u, v = 2*i/n - 1, 2*j/n - 1; q = max(abs(u), abs(v)); ku = u / q if q else 0; kv = v / q if q else 0
            row.append(bm.verts.new((ku * (rx + (W - rx) * q), kv * (ry + (Dp - ry) * q), zf(q, min(abs(ku), abs(kv)) ** 5))))
        g.append(row)
    for j in range(n):
        for i in range(n): bm.faces.new((g[j][i], g[j][i+1], g[j+1][i+1], g[j+1][i])).smooth = True
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4); bm.to_mesh(me); bm.free()
    o = add('roof', me, m, loc=(x, y, z)); s = o.modifiers.new('s', 'SOLIDIFY'); s.thickness = th; s.offset = -1
    b = o.modifiers.new('b', 'BEVEL'); b.width = th * .4; b.segments = 5; b.limit_method = 'ANGLE'; b.angle_limit = radians(50)
    for sx in (-1, 1): path([(x + sx * (rx + (W - rx) * q), y - (ry + (Dp - ry) * q), z + zf(q, 1) + .015) for q in [k / 12 for k in range(13)]], .032, rg)
    path([(x - rx, y, z + H + .02), (x + rx, y, z + H + .02)], .05, rg)

# ===== 台北（含新北）=====
def ferris():
    R, h = 1.05, 1.42; n = 12
    for y in (-.13, .13):
        path([(R * cos(2*pi*k/72), y, h + R * sin(2*pi*k/72)) for k in range(72)], .040, WHITE, True)
        for s in (-1, 1): rod((0, y * 2.2, h), (s * .62, y * 3.2, 0), .05, GREY)
    for k in range(n):
        a = 2 * pi * k / n; rod((0, 0, h), (R * cos(a), 0, h + R * sin(a)), .018, WHITE)
        ball(R * cos(a), 0, h + R * sin(a) - .10, .125, .125, .135, (RED, YEL, SKY)[k % 3])
    ball(0, -.1, h, .14, .2, .14, RED)
def grand():
    """圓山大飯店"""
    rbox('b', 3.0, 1.1, .22, .06, CREAM, loc=(0, 0, .11)); rbox('b', 2.60, .9, 1.25, .06, CREAM, loc=(0, 0, .80))
    for i in range(3): rbox('f', 2.72, 1.0, .07, .03, RED, loc=(0, 0, .56 + i * .36))
    for i in range(8): rod((-1.22 + i * 2.44 / 7, -.52, .2), (-1.22 + i * 2.44 / 7, -.52, 1.44), .062, RED)
    roof(1.62, .84, .30, 0, 0, 1.46, 1.10, .40, ORANGE); rbox('b', 2.0, .62, .26, .05, RED, loc=(0, 0, 1.80)); roof(1.32, .70, .50, 0, 0, 1.92, .86, .02, ORANGE)
def bridge():
    """淡水情人橋"""
    rod((-1.7, 0, .42), (1.7, 0, .42), .085, WHITE)
    arc = [(-1.45 + 2.9 * k / 40, 0, .42 + 1.55 * math.sin(pi * k / 40) ** .9) for k in range(41)]; path(arc, .080, WHITE)
    for k in range(5, 36, 3): rod((arc[k][0], 0, .42), arc[k], .016, WHITE)
    for x in (-1.45, 1.45): rod((x, 0, 0), (x, 0, .42), .10, WHITE)
# ===== 台南 =====
def fort():
    """安平古堡瞭望塔"""
    rbox('b', 2.5, 1.2, .62, .07, BRICK, loc=(0, 0, .31)); rbox('b', 2.62, 1.32, .10, .04, CREAM, loc=(0, 0, .64))
    rbox('b', 1.25, .85, .62, .06, WHITE, loc=(-.35, 0, .98)); roof(.80, .58, .30, -.35, 0, 1.30, .42, .02, ORANGE, up=0)
    rbox('t', .62, .62, 2.35, .07, WHITE, loc=(.55, 0, 1.82)); rbox('t', .74, .74, .09, .035, CREAM, loc=(.55, 0, 2.62))
    for z in (1.35, 1.95, 2.35): rbox('w', .18, .05, .28, .025, GLASS, loc=(.55, -.31, z))
    roof(.52, .52, .62, .55, 0, 3.02, .01, .01, RED, up=0, th=.08); rod((.55, 0, 3.6), (.55, 0, 3.95), .022, GREY)
def chimei():
    """奇美博物館"""
    rbox('b', 3.5, 1.2, .16, .05, CREAM, loc=(0, 0, .08)); rbox('b', 3.2, .9, .98, .05, WHITE, loc=(0, .1, .62)); rbox('b', 3.36, 1.06, .12, .04, CREAM, loc=(0, .05, 1.14))
    for x in [-1.42 + .285 * i for i in range(3)] + [1.42 - .285 * i for i in range(3)]: rbox('w', .14, .05, .46, .03, GLASS, loc=(x, -.36, .62))
    for i in range(6): rod((-.55 + i * .22, -.52, .16), (-.55 + i * .22, -.52, 1.08), .052, WHITE)
    me = bpy.data.meshes.new('ped'); bm = bmesh.new(); f = bm.faces.new([bm.verts.new(p) for p in ((-.74, 0, 0), (.74, 0, 0), (0, 0, .40))]); r = bmesh.ops.extrude_face_region(bm, geom=[f]); bmesh.ops.translate(bm, vec=(0, .5, 0), verts=[v for v in r['geom'] if isinstance(v, bmesh.types.BMVert)]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    o = add('ped', me, CREAM, loc=(0, -.62, 1.20)); b = o.modifiers.new('b', 'BEVEL'); b.width = .035; b.segments = 5
    lathe('drum', [(0, 0, 0), (.52, 0, .03), (.52, .42, .03), (0, .42, 0)], WHITE, seg=80, loc=(0, .15, 1.20)); lathe('dome', [(0, 0, 0), (.56, 0, .03), (.50, .42, .3), (.10, .66, .1), (0, .68, 0)], SKY, seg=80, loc=(0, .15, 1.60)); ball(0, .15, 2.36, .07, .07, .13, YEL)
def poinciana(x, y, s):
    """鳳凰木：傘形樹冠、橘紅色的花"""
    rod((x, y, 0), (x, y, 1.0 * s), .075 * s, BROWN); rod((x, y, .7 * s), (x - .4 * s, y, 1.15 * s), .045 * s, BROWN); rod((x, y, .7 * s), (x + .4 * s, y, 1.15 * s), .045 * s, BROWN)
    for dx, dz, r in ((0, 1.38, .52), (-.52, 1.22, .42), (.52, 1.22, .42), (-.25, 1.18, .40), (.26, 1.16, .40)): ball(x + dx * s, y, dz * s, r * s, r * s, r * s * .55, FLAME)
    for dx, dz in ((-.6, 1.05), (.1, 1.02), (.62, 1.06)): ball(x + dx * s, y - .1, dz * s, .26 * s, .26 * s, .12 * s, GREEN)

# ===== 台中：高美濕地 =====
EL = 6   # 相機往下看的角度
def windmill(x, y, h, L, a0, r=1):
    """高美濕地的白色風機：柱子、機艙、三片葉片"""
    lathe('t', [(0, 0, 0), (.085 * r, 0, .02), (.045 * r, h, .02), (0, h, 0)], WHITE, seg=40, loc=(x, y, 0))
    o = ball(x, y - .06, h, .075 * r, .17 * r, .075 * r, WHITE); ball(x, y - .22 * r, h, .075 * r, .08 * r, .075 * r, WHITE)
    for k in range(3):
        a = radians(a0 + 120 * k); o = ball(x + cos(a) * L * .52, y - .24 * r, h + sin(a) * L * .52, L * .50, .022, .062 * r, WHITE); o.rotation_euler = (0, -a, 0)
def sedge(x, y, s=1):
    """濕地的草叢"""
    for k in range(9):
        a = -40 + 10 * k; s_ = s * .72; L = (.30 + .07 * ((k * 5) % 3)) * s_; t = radians(a)
        o = ball(x + math.sin(t) * L * .8 + (k - 4) * .035 * s_, y - .04 * (k % 3), math.cos(t) * L * .8, .034 * s_, .034 * s_, L, GREEN2 if k % 2 else GREEN); o.rotation_euler = (0, t, 0)
def walk(p, q, w=.62):
    """木棧道"""
    p, q = Vector((*p, 0)), Vector((*q, 0)); d = q - p; n = int(d.length / .17); ang = math.atan2(d.y, d.x); u = d.normalized(); v = Vector((-u.y, u.x, 0))
    for k in range(n + 1):
        c = p + d * k / n; rbox('pl', .145, w, .06, .02, PLANK if k % 2 else PLANK2, loc=(c.x, c.y, .24), rot=(0, 0, ang))
        if k % 5 == 0:
            for s in (-1, 1): e = c + v * s * w * .42; rod((e.x, e.y, -.05), (e.x, e.y, .24), .035, BROWN)
def peg(x, y, m, s=1):
    """木棧道上的小人"""
    lathe('p', [(0, 0, 0), (.085 * s, 0, .03), (.055 * s, .22 * s, .04), (0, .24 * s, 0)], m, seg=32, loc=(x, y, .27)); ball(x, y, .27 + .30 * s, .075 * s, .075 * s, .075 * s, SAND)
def lighthouse(x, y, s=1):
    """高美燈塔：紅白相間"""
    z = 0
    for i in range(5):
        a, b = .34 - i * .028, .34 - (i + 1) * .028; lathe('l', [(0, 0, 0), (a, 0, .01), (b, .30, .01), (0, .30, 0)], RED if i % 2 == 0 else WHITE, seg=48, loc=(x, y, z)); z += .30
    lathe('l', [(0, 0, 0), (.31, 0, .02), (.31, .06, .02), (0, .06, 0)], WHITE, seg=48, loc=(x, y, z)); lathe('l', [(0, 0, 0), (.16, 0, .02), (.16, .22, .02), (0, .22, 0)], GLASS, seg=48, loc=(x, y, z + .06)); lathe('l', [(0, 0, 0), (.21, 0, .02), (.05, .17, .03), (0, .19, 0)], RED, seg=48, loc=(x, y, z + .27))
def wetland(sunx):
    global PLANK, PLANK2, EL
    EL = 8; PLANK = C('plank', (.66, .42, .24)); PLANK2 = C('plank2', (.58, .35, .19))
    WATER = rampmat('water', [(-1.2, (.50, .62, .86)), (1.8, (.92, .60, .62)), (5.2, (1.0, .47, .20))])
    me = bpy.data.meshes.new('w'); me.from_pydata([(-9, -12, 0), (9, -12, 0), (9, 5.2, 0), (-9, 5.2, 0)], [], [(0, 1, 2, 3)]); add('water', me, WATER)
    SUN = rampmat('sun', [(-.5, (1.0, .30, .10)), (.9, (1.0, .66, .16))], 2, .5); SUN.node_tree.nodes['Principled BSDF'].inputs['Emission Color'].default_value = (1, .45, .12, 1); SUN.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = .35
    ball(sunx, 8, -.42, .80, .80, .80, SUN)
    GLOW = C('glow', (1.0, .80, .48)); GLOW.node_tree.nodes['Principled BSDF'].inputs['Emission Color'].default_value = (1, .7, .35, 1); GLOW.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = .3
    for y, w, dx in ((4.85, 1.35, 0), (4.25, 1.05, .10), (3.6, 1.20, -.08), (2.9, .82, .08), (2.1, .95, -.04), (1.3, .55, .06), (.5, .66, -.03)): rbox('g', w, .26, .03, .012, GLOW, loc=(sunx + dx, y, .01))
HH = 5.6
if CITY == 'taipei':
    ground(-20, 3.2, (.50, .60, .46), (.46, .66, .44))
    for x, a, c, m in ((-5.2, 2.6, .75, GREEN), (-1.6, 3.4, 1.15, GREEN2), (3.4, 3.0, .80, GREEN), (6.4, 2.2, 1.0, GREEN2)): ball(x, 7, 0, a, 1.5, c, m)
    group(taipei, 1.75, .2, 1.24, .765, -32); group(ferris, -4.55, .3, 0, .88, 14); group(grand, -1.75, -.3, 0, .86, 8); group(bridge, 4.55, -.2, 0, .86, -8)
    for x, y, w, h, m, r_ in ((-5.75, 2.2, .75, 1.35, PINK, 4), (-3.35, 2.0, .80, 1.65, SKY, 5), (-.15, 2.2, .78, 1.80, SAND, 5), (.62, 2.6, .72, 1.40, PINK, 4), (2.90, 1.8, .80, 1.60, PINK, 5), (3.72, 2.4, .76, 1.25, YEL, 4), (5.35, 2.4, .85, 1.75, SKY, 5)): block(x, y, w, h, m, 3, r_)
    for x, s in ((-3.35, .72), (.15, .78), (.62, .60), (2.72, .75), (3.05, .58), (-5.75, .8), (5.95, .65)): tree(x, -.9, s)
    cloud(-3.3, 2.15, .5); cloud(3.6, 2.0, .55)
elif CITY == 'taichung':
    # 高美濕地的夕陽：風機、木棧道、高美燈塔
    wetland(-.35)
    ball(4.9, 3.6, -.03, 1.7, 1.5, .20, GREEN2); lighthouse(4.75, 3.2, 1); tree(5.6, 3.0, .7); tree(4.05, 3.1, .5)
    for x, y, h, L, a, r_ in ((-5.3, 4.5, 1.16, .68, 100, 1.05), (-3.95, 4.7, 1.06, .61, 50, .95), (-2.75, 4.85, .93, .54, 15, .85), (-1.75, 5.0, .80, .46, 80, .75), (1.15, 5.0, .80, .46, 40, .75), (2.15, 4.85, .93, .54, 105, .85), (3.3, 4.7, 1.06, .61, 70, .95)): windmill(x, y, h, L, a, r_)
    walk((-7.0, -2.1), (-1.3, 3.2)); peg(-3.35, 1.4, RED); peg(-3.0, 1.62, SKY); peg(-2.05, 2.55, YEL, .85); peg(-4.4, .35, WHITE)
    for x, y, s_ in ((-5.5, 2.2, .9), (-2.2, .2, 1.0), (.9, .3, .85), (2.7, .9, 1.0), (1.7, 2.7, .6), (5.3, .4, 1.0), (-4.7, 2.9, .6), (3.7, 1.9, .7), (-.6, 1.6, .55)): sedge(x, y, s_)
else:
    ground(-20, 3.2, (.62, .55, .45), (.80, .66, .48))
    for x, a, c, m in ((-5.0, 3.0, .9, GREEN2), (0, 4.0, 1.2, GREEN), (5.2, 3.0, .95, GREEN2)): ball(x, 7, 0, a, 1.5, c, m)
    group(temple, -.10, 0, 1.52, 1.15, -18); group(fort, -3.95, .5, 0, .98, 12); group(chimei, 3.75, .7, 0, .98, -8)
    poinciana(-2.15, -.5, .95); poinciana(5.65, -.5, .85); poinciana(1.95, -.2, .80)
    block(-5.55, 2.4, .85, 1.7, SAND, 3, 4); block(-1.9, 2.8, .8, 2.0, YEL, 3, 5); block(2.0, 3.0, .85, 2.2, PINK, 3, 5)
    for x, s in ((-5.6, .8), (-4.9, .6), (3.0, .55), (4.5, .55)): tree(x, -.9, s)
    cloud(-1.9, 4.3, .95); cloud(2.6, 4.0, 1.0); cloud(5.0, 4.6, .6)

bpy.context.view_layer.update()
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); col.objects.link(cam); sc.camera = cam
cam.data.type = 'ORTHO'; cam.data.ortho_scale = 12.0; el = radians(EL); tgt = Vector((0, 0, HH / 2 - .1 - FOOT / 2 / cos(el))); cam.data.clip_end = 200
cam.location = tgt + Vector((0, -40 * cos(el), 40 * sin(el))); cam.rotation_euler = (tgt - cam.location).to_track_quat('-Z', 'Y').to_euler()
def area(loc, size, power, to=(0, 0, 1)):
    l = bpy.data.lights.new('a', 'AREA'); l.shape = 'DISK'; l.size = size; l.energy = power
    o = bpy.data.objects.new('a', l); col.objects.link(o); o.location = loc; o.rotation_euler = (Vector(to) - o.location).to_track_quat('-Z', 'Y').to_euler()
area((-10, -18, 14), 9, 5200); area((14, -12, 6), 10, 900)
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .55
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = SP; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 4
sc.render.film_transparent = True; sc.view_settings.view_transform = 'Standard'
sc.render.resolution_x = WPX; sc.render.resolution_y = round(WPX * (HH + FOOT) / 12)
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'; sc.render.filepath = OUTF
bpy.ops.render.render(write_still=True)
