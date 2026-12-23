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
CJK = '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc'   # 夜市招牌的字（任何有中文的字型檔都可以）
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
# ===== 台南：花園夜市 =====
def txt(ch, size, loc, m, vertical=False):
    """招牌字（面向前方）"""
    n = len(ch)
    for i, c in enumerate(ch):
        cu = bpy.data.curves.new('t', 'FONT'); cu.body = c; cu.font = FONT; cu.size = size; cu.extrude = .012; cu.offset = .004 * size / .3; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'
        x, z = (0, ((n - 1) / 2 - i) * size * 1.08) if vertical else ((i - (n - 1) / 2) * size * 1.08, 0)
        add('t', cu, m, loc=(loc[0] + x, loc[1], loc[2] + z), rot=(pi / 2, 0, 0))
def glow(name, rgb, k):
    m = C(name, rgb); b = m.node_tree.nodes['Principled BSDF']; b.inputs['Emission Color'].default_value = (*rgb, 1); b.inputs['Emission Strength'].default_value = k; return m
def flag(x, y, h, ch, m, tm, w=.44):
    """花園夜市的招牌旗海：高高的直立布條"""
    L = len(ch) * .335 + .16; rod((x - w / 2 - .05, y, 0), (x - w / 2 - .05, y, h + .08), .026, GREY); rod((x - w / 2 - .05, y, h), (x + w / 2, y, h), .018, GREY)
    rbox('f', w, .05, L, .022, m, loc=(x, y - .02, h - L / 2 - .02)); txt(ch, .31, (x, y - .06, h - L / 2 - .02), tm, True)
def stall(x, y, w, a, b, ch, sign, tm, goods=None):
    """攤位：條紋遮雨棚、燈泡、招牌、檯面"""
    rbox('c', w, .62, .56, .05, a, loc=(x, y, .28)); rbox('c', w + .08, .70, .07, .03, CREAM, loc=(x, y, .58)); rbox('bk', w, .06, .8, .02, LAMP, loc=(x, y + .34, .98))
    for s_ in (-1, 1): rod((x + s_ * w * .47, y - .30, 0), (x + s_ * w * .47, y - .30, 1.22), .028, GREY)
    n = 7; sw = (w + .24) / n
    for i in range(n):
        xx = x - (w + .24) / 2 + sw * (i + .5); m = a if i % 2 == 0 else b
        rbox('aw', sw * 1.01, .86, .05, .018, m, loc=(xx, y - .12, 1.30), rot=(radians(20), 0, 0)); ball(xx, y - .53, 1.14, sw * .5, .03, .085, m)
    for i in range(3): ball(x + (i - 1) * w * .3, y - .28, 1.02, .055, .055, .065, BULB)
    rbox('sg', w * .92, .07, .38, .05, sign, loc=(x, y - .02, 1.62)); txt(ch, .27, (x, y - .075, 1.62), tm)
    for i in range(5):
        gx = x + (i - 2) * w * .17
        if goods == 'skewer': rod((gx, y - .22, .62), (gx, y - .22, .90), .012, BROWN); [ball(gx, y - .22, .70 + .075 * k, .045, .045, .04, (RED, ORANGE, YEL)[(i + k) % 3]) for k in range(3)]
        elif goods == 'cup': lathe('cup', [(0, 0, 0), (.045, 0, .01), (.06, .17, .01), (0, .17, 0)], (PINK, YEL, GREEN2, ORANGE, BROWN)[i], seg=28, loc=(gx, y - .2, .62)); rod((gx, y - .2, .78), (gx + .03, y - .2, .90), .010, RED)
        elif goods == 'steam': lathe('st', [(0, 0, 0), (.095, 0, .02), (.095, .09, .02), (0, .10, .02)], SAND, seg=32, loc=(gx, y - .2, .62)); ball(gx, y - .2, .74, .055, .055, .04, WHITE)
        else: ball(gx, y - .2, .66, .07, .07, .055, (YEL, ORANGE, RED, GREEN2, SAND)[i])
def balloons(x, y, w):
    """射氣球攤"""
    rbox('c', w, .5, .5, .05, SKY, loc=(x, y - .05, .25)); rbox('p', w + .1, .08, 1.30, .05, BLUE, loc=(x, y + .3, 1.0))
    for i in range(6):
        for j in range(3): ball(x + (i - 2.5) * w / 6.2, y + .2, .74 + j * .30, .105, .075, .125, (RED, YEL, PINK, SKY, GREEN2, WHITE)[(i * 2 + j) % 6])
    rbox('sg', w * .92, .07, .38, .05, YEL, loc=(x, y + .22, 1.80)); txt('射氣球', .27, (x, y + .165, 1.80), RED)
def gate(x, y):
    """入口的大招牌"""
    for s_ in (-1, 1): rbox('g', .17, .17, 1.72, .04, RED, loc=(x + s_ * 1.42, y, .86)); ball(x + s_ * 1.42, y - .02, 1.42, .17, .17, .19, LANT); rbox('lc', .13, .13, .04, .01, YEL, loc=(x + s_ * 1.42, y - .02, 1.61))
    rbox('g', 3.16, .16, .80, .09, RED, loc=(x, y, 2.04)); rbox('g', 2.98, .10, .64, .06, YEL, loc=(x, y - .06, 2.04)); rbox('g', 2.86, .10, .54, .05, RED2, loc=(x, y - .09, 2.04))
    txt('花園夜市', .56, (x, y - .16, 2.04), CREAM2)
    for i in range(15): ball(x - 1.5 + 3.0 * i / 14, y - .06, 2.45, .045, .045, .045, BULB)
def lights(x0, x1, z, sag, y, n):
    """一串燈泡"""
    P = [(x0 + (x1 - x0) * k / 30, y, z - sag * (1 - (2 * k / 30 - 1) ** 2)) for k in range(31)]; path(P, .010, GREY)
    for i in range(n): k = (i + .5) / n; ball(x0 + (x1 - x0) * k, y, z - sag * (1 - (2 * k - 1) ** 2) - .05, .050, .050, .060, BULB)
def folk(x, y, m, s=1.0):
    lathe('p', [(0, 0, 0), (.13 * s, 0, .04), (.09 * s, .36 * s, .06), (0, .40 * s, 0)], m, seg=32, loc=(x, y, 0)); ball(x, y, .50 * s, .115 * s, .115 * s, .115 * s, SKIN); ball(x, y + .02, .545 * s, .118 * s, .118 * s, .09 * s, HAIR)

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
elif CITY == 'tainan':
    EL = 6; root.scale = (.90, .90, .90); FONT = bpy.data.fonts.load(CJK); LAMP = glow('lamp', (1.0, .66, .28), .75); BULB = glow('bulb', (1.0, .70, .22), 1.7); LANT = glow('lant', (1.0, .17, .05), .9)
    RED2 = C('red2', (.76, .09, .05)); CREAM2 = glow('cream2', (1.0, .88, .56), .9); SKIN = C('skin', (.90, .66, .48)); HAIR = C('hair', (.14, .09, .07)); PURP = C('purp', (.42, .28, .62)); TEAL = C('teal', (.10, .46, .44))
    ground(-20, 7, (.17, .15, .30), (.36, .27, .42))
    # 後排：旗海
    for x, y, h, ch, m, t in ((-6.35, 3.6, 2.36, '烤肉', ORANGE, CREAM2), (-5.62, 3.0, 2.30, '炸雞', YEL, RED2), (-4.98, 3.6, 2.40, '滷味', RED, CREAM2), (-4.32, 3.0, 2.32, '魷魚', TEAL, CREAM2), (-3.68, 3.6, 2.42, '牛排', BLUE, CREAM2), (-3.02, 3.0, 2.30, '玉米', GREEN, CREAM2), (-2.36, 3.6, 2.38, '羊肉', PURP, CREAM2),
                              (2.10, 3.0, 2.28, '豆花', PINK, CREAM2), (2.76, 3.6, 2.40, '雞排', RED, CREAM2), (3.42, 3.0, 2.32, '剉冰', SKY, RED2), (4.08, 3.6, 2.42, '地瓜', PURP, CREAM2), (4.78, 3.6, 2.46, '撈魚', BLUE, CREAM2), (5.56, 3.4, 2.32, '香腸', YEL, RED2), (6.25, 3.6, 2.36, '冰品', TEAL, CREAM2)): flag(x, y, h, ch, m, t)
    gate(0, 1.6)
    stall(-4.72, .5, 1.62, RED, WHITE, '蚵仔煎', CREAM, RED2, 'steam'); stall(-2.72, .7, 1.62, YEL, WHITE, '臭豆腐', RED2, CREAM2, 'food'); stall(2.72, .7, 1.62, TEAL, WHITE, '珍珠奶茶', CREAM, TEAL, 'cup'); balloons(4.75, .6, 1.70)
    stall(-6.72, .3, 1.62, TEAL, WHITE, '烤魷魚', CREAM, TEAL, 'skewer'); stall(6.80, .4, 1.62, RED, WHITE, '棺材板', CREAM, RED2, 'food')
    lights(-6.9, -1.5, 2.50, .22, .2, 12); lights(1.5, 6.9, 2.50, .22, .2, 12)
    for x, y, m, s_ in ((-3.75, -.6, SKY, .95), (-3.42, -.75, PINK, .80), (-1.30, .2, GREEN2, .95), (-.55, -.5, YEL, 1.0), (-.20, -.62, RED, .72), (.62, .3, BLUE, .95), (1.45, -.5, WHITE, 1.0), (1.78, -.35, ORANGE, .95), (3.72, -.55, PURP, .95), (5.25, -.7, RED, .78), (-5.70, -.7, WHITE, .95), (.05, 2.6, PINK, .9), (-.7, 3.4, SKY, .85), (.75, 3.2, YEL, .85)): folk(x, y, m, s_)

bpy.context.view_layer.update()
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); col.objects.link(cam); sc.camera = cam
cam.data.type = 'ORTHO'; cam.data.ortho_scale = 12.0; el = radians(EL); tgt = Vector((0, 0, HH / 2 - .1 - FOOT / 2 / cos(el))); cam.data.clip_end = 200
cam.location = tgt + Vector((0, -40 * cos(el), 40 * sin(el))); cam.rotation_euler = (tgt - cam.location).to_track_quat('-Z', 'Y').to_euler()
def area(loc, size, power, to=(0, 0, 1)):
    l = bpy.data.lights.new('a', 'AREA'); l.shape = 'DISK'; l.size = size; l.energy = power
    o = bpy.data.objects.new('a', l); col.objects.link(o); o.location = loc; o.rotation_euler = (Vector(to) - o.location).to_track_quat('-Z', 'Y').to_euler()
if CITY == 'tainan':
    # 夜晚：月光很弱、偏藍；攤位和招牌前面各打一盞暖黃燈
    def lamp(x, y, z, p, rgb=(1, .66, .34), rad=.35):
        l = bpy.data.lights.new('p', 'POINT'); l.energy = p; l.color = rgb; l.shadow_soft_size = rad; o = bpy.data.objects.new('p', l); col.objects.link(o); o.location = (x, y, z)
    area((-10, -18, 14), 9, 1500); bpy.data.lights[0].color = (.62, .70, 1)
    for x in (-6.05, -4.25, -2.45, 2.45, 4.28, 6.1): lamp(x, -1.5, 1.75, 46); lamp(x, 1.9, 2.0, 26)
    lamp(0, -.6, 1.75, 60, (1, .60, .30)); lamp(0, 2.6, 1.3, 40)
else:
    area((-10, -18, 14), 9, 5200); area((14, -12, 6), 10, 900)
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (.56, .60, 1, 1) if CITY == 'tainan' else (1, 1, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .30 if CITY == 'tainan' else .55
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = SP; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 4
sc.render.film_transparent = True; sc.view_settings.view_transform = 'Standard'
sc.render.resolution_x = WPX; sc.render.resolution_y = round(WPX * (HH + FOOT) / 12)
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'; sc.render.filepath = OUTF
bpy.ops.render.render(write_still=True)
