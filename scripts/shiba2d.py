# 首頁右上的柴犬：直接用 logo（icon-512.png）的臉換成淺棕色，再用同樣的平面畫法補身體和雙手
#   python scripts/shiba2d.py icon-512.png assets/3d（要裝 numpy pillow scipy scikit-image）
#   pet-shiba.webp 是平常顯示的整張圖；pet-body2／body1（少左手）／arm（舉起來的左手）／head／headop（睜眼）是點了會動時用的分層，畫布寬 512、上下跟整張圖一樣
import sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from skimage.segmentation import flood
LOGO, OUT = sys.argv[1], sys.argv[2]; K = 3                       # K：放大倍率（1 單位＝logo 的 1px）
FUR, FUR2, CREAM, DARK = (227, 174, 117), (205, 148, 92), (253, 230, 188), (92, 48, 32)
im = Image.open(LOGO).convert('RGB').resize((512 * K, 512 * K), Image.LANCZOS); A = np.asarray(im, float); L = A @ (.299, .587, .114)
yy, xx = np.mgrid[0:512 * K, 0:512 * K] / K
# 臉的外框：黑毛的外緣＋下巴的弧線，從四個角落往內填色，填不到的就是頭
wall = Image.fromarray(((L < 130) * 255).astype('uint8')); d = ImageDraw.Draw(wall); P = [(x, 433 - 27.5 * abs((x - 257) / 112) ** 2.1) for x in range(143, 372)]; d.line([(x * K, y * K) for x, y in P], fill=255, width=2)
out = flood(np.asarray(wall), (4, 4)) & (np.asarray(wall) == 0); head = nd.binary_opening(~out, iterations=2 * K); lab, n = nd.label(head); head = lab == lab[256 * K, 257 * K]
al = nd.gaussian_filter(head.astype(float), 1.1 * K / 2); al = np.clip((al - .5) * 2.2 + .42, 0, 1)
# 換毛色：黑 → 淺棕（鼻子、嘴巴不動）
nose = ((xx - 257) / 46) ** 2 + ((yy - 253) / 31) ** 2 < 1; mouth = (abs(xx - 257) < 74) & (yy > 283) & (yy < 390); face = nose | mouth
t = np.clip((188 - L) / 100, 0, 1) * ~face; t = np.where(nd.distance_transform_edt(head) < 2.2 * K, np.where((yy > 400) & (abs(xx - 257) < 108), t, 1), t)
rng = np.random.default_rng(3)
def paper(h, w):
    """跟 logo 一樣淡淡的紙紋"""
    a, b = nd.gaussian_filter(rng.normal(size=(h, w)), 5 * K), nd.gaussian_filter(rng.normal(size=(h, w)), 1.3 * K); return 1 + .013 * a / a.std() + .009 * b / b.std()
grain = paper(512 * K, 512 * K)
base = np.where((t > .02)[..., None], np.array(CREAM, float), A); C = base * (1 - t[..., None]) + np.array(FUR, float) * t[..., None] * grain[..., None]
D = C.copy()
for s in (-1, 1):
    ex, ey = 257 + s * 77, 213
    erase = np.clip((44 - np.hypot(xx - ex, (yy - ey) * 1.35)) / 3, 0, 1) * ((xx - 257) * s > 46) * (yy < 236)
    D = D * (1 - erase[..., None]) + (np.array(FUR, float) * grain[..., None]) * erase[..., None]
    e = np.clip((1 - np.hypot((xx - ex) / 15.5, (yy - ey) / 19)) * 15, 0, 1); D = D * (1 - e[..., None]) + np.array(DARK, float) * e[..., None]
    e = np.clip((5.6 - np.hypot(xx - ex + 5, yy - ey + 7)) * 1.5, 0, 1); D = D * (1 - e[..., None]) + 255 * e[..., None]
# 眼睛：奶油色的弧線在淺棕底上看不清楚，改深棕色
for s in (-1, 1):
    X = (xx - 257) * s; box = (X > 48) & (X < 106) & (yy > 196) & (yy < 232); e = np.clip((L - 90) / 90, 0, 1) * box; lb, m = nd.label(e > .15)
    if m: keep = lb == (1 + np.argmax([(e * (lb == i)).sum() for i in range(1, m + 1)])); e = e * nd.binary_dilation(keep, iterations=2)
    C = C * (1 - e[..., None]) + np.array(DARK, float) * e[..., None]
headim = Image.fromarray(np.dstack([np.clip(C, 0, 255), al * 255]).astype('uint8'), 'RGBA')
headop = Image.fromarray(np.dstack([np.clip(D, 0, 255), al * 255]).astype('uint8'), 'RGBA')

# 身體和雙手（畫布 512×700，卡片上緣在 EDGE）
W, H, EDGE, S = 512, 700, 494, .90      # 下巴在 440，露出的身體＝EDGE − 440
def layer(fn):
    q = 2; m = Image.new('L', (W * K * q, H * K * q), 0); fn(ImageDraw.Draw(m), K * q); return m.resize((W * K, H * K), Image.LANCZOS)
def bez(p, n=60): a, b, c, d_ = map(np.array, p); u = np.linspace(0, 1, n)[:, None]; return (1 - u) ** 3 * a + 3 * (1 - u) ** 2 * u * b + 3 * (1 - u) * u * u * c + u ** 3 * d_
def stroke(P, w0, w1):
    def f(d, k):
        for i, (x, y) in enumerate(P): r = (w0 + (w1 - w0) * i / (len(P) - 1)) / 2; d.ellipse(((x - r) * k, (y - r) * k, (x + r) * k, (y + r) * k), fill=255)
    return f
def poly(P): return lambda d, k: d.polygon([(x * k, y * k) for x, y in P], fill=255)
G = paper(H * K, W * K)
cv = Image.new('RGBA', (W * K, H * K), (0, 0, 0, 0))
def paint(m, rgb, clip=None):
    m = np.asarray(m, float) / 255
    if clip is not None: m = m * clip
    c = np.clip(np.array(rgb, float) * G[..., None], 0, 255); cv.alpha_composite(Image.fromarray(np.dstack([c, m * 255]).astype('uint8'), 'RGBA'))
Y = np.mgrid[0:H * K, 0:W * K][0] / K; above = np.clip((EDGE - Y) * K + .5, 0, 1)
h = headim.resize((round(512 * K * S), round(512 * K * S)), Image.LANCZOS); at = lambda dy: (round((257 - 257 * S) * K), round((440 - 433 * S + dy) * K))
def body(arms):
    global cv
    cv = Image.new('RGBA', (W * K, H * K), (0, 0, 0, 0))
    side = bez(((178, 380), (150, 430), (128, 470), (126, 560))); torso = np.vstack([side, np.array([514, 0]) * (1, 0) + side[::-1] * (-1, 1)])
    paint(layer(poly(torso)), FUR, above)
    paint(layer(lambda d, k: d.ellipse(((257 - 74) * k, 432 * k, (257 + 74) * k, 670 * k), fill=255)), CREAM, above)     # 胸口
    sh = layer(lambda d, k: d.ellipse(((257 - 138) * k, 300 * k, (257 + 138) * k, 460 * k), fill=255)); tm = np.asarray(layer(poly(torso)), float) / 255
    paint(sh, tuple(int(v * .86) for v in FUR2), tm)                                          # 下巴的影子
    for s in arms:
        m = lambda P: np.array([(257 + s * (x - 257), y) for x, y in P]); arm = m(bez(((345, 442), (398, 436), (431, 472), (434, 537))))
        paint(layer(stroke(arm + (-s * 5, 8), 80, 94)), FUR2, tm * above)      # 手臂下面的影子，手才跟身體分得開
        paint(layer(stroke(arm, 78, 92)), FUR)
        paint(layer(lambda d, k: d.ellipse([v * k for v in (257 + s * 178 - 35, 505, 257 + s * 178 + 35, 574)], fill=255)), CREAM)       # 手掌，外圈留一圈毛色，跟 logo 的臉一樣
        for i in (-1, 1): x = 257 + s * 178 + i * 11.5; paint(layer(lambda d, k: (d.line((x * k, 548 * k, x * k, 562 * k), fill=255, width=int(5 * k)), d.ellipse(((x - 2.5) * k, 545.5 * k, (x + 2.5) * k, 550.5 * k), fill=255))), (190, 128, 78))
    sh = Image.new('L', cv.size, 0); sh.paste(h.getchannel('A'), at(9)); paint(sh, FUR2, (np.asarray(cv.getchannel('A')) / 255) * ~((abs(np.mgrid[0:H * K, 0:W * K][1] / K - 257) < 50)))     # 頭落在手臂上的影子，臉和手才分得開
    return cv

b2 = body((-1, 1)); full = b2.copy(); full.alpha_composite(h, at(0)); b = full.getbbox(); y0, y1 = b[1], b[3]
b1 = body((1,))
# 舉起來的左手（手心朝前）
cv = Image.new('RGBA', (W * K, H * K), (0, 0, 0, 0)); arm = bez(((176, 456), (120, 470), (70, 440), (54, 362)))
paint(layer(stroke(arm, 78, 90)), FUR)
E = lambda x, y, rx, ry: layer(lambda d, k: d.ellipse(((x - rx) * k, (y - ry) * k, (x + rx) * k, (y + ry) * k), fill=255))
paint(E(53, 357, 34, 34), CREAM); PAD = (222, 140, 128)
paint(E(54, 368, 14, 11), PAD)
for x, y in ((34, 353), (47, 341), (62, 342), (75, 355)): paint(E(x, y, 5.6, 6.8), PAD)
up = cv
def hl(img): c = Image.new('RGBA', (W * K, H * K), (0, 0, 0, 0)); c.alpha_composite(img.resize(h.size, Image.LANCZOS), at(0)); return c
def out(n, q, w): q = q.resize((w, round(w * q.height / q.width)), Image.LANCZOS); q.save(f'{OUT}/pet-{n}.webp', quality=88, method=6); print(n, q.size)
out('shiba', full.crop(b), 330)
for n, m in dict(body2=b2, body1=b1, arm=up, head=hl(headim), headop=hl(headop)).items(): out(n, m.crop((0, y0, W * K, y1)), 300)
print('卡片上緣', (EDGE * K - y0) / (y1 - y0), '整張圖在分層畫布的左右', b[0] / K / W, b[2] / K / W)
