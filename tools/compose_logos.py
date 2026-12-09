"""Paint the real ShopOS / Sloosh logos onto the generated sign areas of plate + helpers (same pixels in all three, so the
light split stays exact). Live parts (Sloosh pupils, ShopOS asterisk) are cut out and handed to the actor layer."""
import json, sys
from pathlib import Path
import numpy as np, cv2

L = Path('/home/claude/logos'); R = Path('/home/claude/open-scenes/scenes')
lin = lambda s: np.where(s <= 0.04045, s / 12.92, ((s + 0.055) / 1.055) ** 2.4)
srgb = lambda l: np.where(np.clip(l, 0, 1) <= 0.0031308, np.clip(l, 0, 1) * 12.92, 1.055 * np.clip(l, 0, 1) ** (1 / 2.4) - 0.055)
rd = lambda p: lin(cv2.imread(str(p)).astype(np.float32)[..., ::-1] / 255)
wr = lambda p, x: cv2.imwrite(str(p), (srgb(x) * 255 + 0.5).astype(np.uint8)[..., ::-1], [cv2.IMWRITE_JPEG_QUALITY, 96])
files = lambda sd: {'plate': sd / 'plate/plate.jpg', 'wall_off': sd / 'plate/helpers/wall_off.jpg', 'all_off': sd / 'plate/helpers/all_off.jpg'}
H, W = 1536, 2752

def keep_src(sd):
    for k, p in files(sd).items():
        o = p.with_name(p.stem + '_gen.jpg')
        if not o.exists(): o.write_bytes(p.read_bytes())
        else: p.write_bytes(o.read_bytes())

# ---------------- ShopOS ----------------
sd = R / '05s-shopos-office'; keep_src(sd)
logo = cv2.cvtColor(cv2.imread(str(L / 'shopos_white.png'), cv2.IMREAD_UNCHANGED), cv2.COLOR_BGRA2RGBA).astype(np.float32) / 255
n, lab, st, cen = cv2.connectedComponentsWithStats((logo[..., 3] > 0.5).astype(np.uint8))
ast_id = [i for i in range(1, n) if st[i, 0] == 1635][0]
ast_mask = cv2.dilate((lab == ast_id).astype(np.uint8), np.ones((9, 9), np.uint8)).astype(bool)
x0, y0, aw, ah = st[ast_id, :4]
ast = logo[max(0, y0 - 6):y0 + ah + 6, x0 - 6:x0 + aw + 6].copy(); cv2.imwrite(str(sd / 'bundle/logo_asterisk.png'), cv2.cvtColor((ast * 255).astype(np.uint8), cv2.COLOR_RGBA2BGRA))
logo_live = logo.copy()   # asterisk stays baked; the live sprite only covers it while it spins
PW, PH = 1400, 615; canv = np.zeros((PH, PW, 4), np.float32)
lw = int(PW * 0.84); lh = int(lw * logo.shape[0] / logo.shape[1]); lx, ly = (PW - lw) // 2, (PH - lh) // 2
canv[ly:ly + lh, lx:lx + lw] = cv2.resize(logo_live, (lw, lh), interpolation=cv2.INTER_AREA)
face = np.float32([[1322, 314], [1666, 350], [1666, 482], [1322, 465]])
Hm = cv2.getPerspectiveTransform(np.float32([[0, 0], [PW, 0], [PW, PH], [0, PH]]), face)
warp = cv2.warpPerspective(canv, Hm, (W, H), flags=cv2.INTER_LINEAR)
fmask = np.zeros((H, W), np.float32); cv2.fillConvexPoly(fmask, face.astype(np.int32), 1.0); fmask = cv2.GaussianBlur(fmask, (0, 0), 0.8)
a = warp[..., 3:4]; col = lin(warp[..., :3])
glow = cv2.GaussianBlur(a[..., 0], (0, 0), 7)[..., None]
off = rd(files(sd)['all_off']); panel = np.median(off[fmask > 0.9], 0)
rng = np.random.default_rng(3); grain = rng.normal(0, 0.0025, (H, W, 1)).astype(np.float32)
for k, p in files(sd).items():
    im = rd(p); lit = k != 'all_off'
    pan = panel * 0.85 + grain * 0.5 + (glow * 0.02 if lit else 0)
    im = im * (1 - fmask[..., None]) + pan * fmask[..., None]
    letter = col * (1.0 if lit else 0.22)
    im = im * (1 - a) + letter * a
    if lit: im = im + cv2.GaussianBlur(a[..., 0], (0, 0), 3)[..., None] * 0.05 * (1 - fmask[..., None] * 0.5)
    wr(p, im)
ac = np.float32([[x0 + aw / 2 - x0 + 0, 0]])  # placeholder (centre computed below)
c_logo = np.array([lx + (x0 + aw / 2) * lw / logo.shape[1], ly + (y0 + ah / 2) * lh / logo.shape[0], 1.0])
cp = Hm @ c_logo; cp = cp[:2] / cp[2]
sz = aw * lw / logo.shape[1] * (face[1, 0] - face[0, 0]) / PW
fx05 = {"kind": "spin", "c": [cp[0] / W, cp[1] / H], "size_px": [float(sz) / W, float(sz) * (ah / aw) / H], "tex": "logo_asterisk.png", "bg": [float(v) for v in srgb(panel * 0.85)], "skew": float((face[1, 1] - face[0, 1]) / (face[1, 0] - face[0, 0]))}
print('shopos asterisk', fx05)

# ---------------- Sloosh ----------------
sd = R / '06l-sloosh-office'; keep_src(sd)
wm = cv2.cvtColor(cv2.imread(str(L / 'sloosh-wordmark.png'), cv2.IMREAD_UNCHANGED), cv2.COLOR_BGRA2RGBA).astype(np.float32) / 255
rgb = wm[..., :3] * 255; pup = (wm[..., 3] > 0.75) & (rgb.sum(-1) < 140)
pup = cv2.dilate(pup.astype(np.uint8), np.ones((7, 7), np.uint8)).astype(bool)
wm_live = wm.copy(); wm_live[pup, :3] = 1.0          # eyeballs only; pupils go live
# close the antialiased seam between the white eyeballs and their yellow ring (it showed the dark facade through)
white = ((wm_live[..., 3] > 0.75) & (wm_live[..., :3].min(-1) > 0.88)).astype(np.uint8)
seam = cv2.dilate(white, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (29, 29))).astype(bool) & (wm_live[..., 3] > 0.03)
yel = np.median(wm[(wm[..., 3] > 0.95) & (wm[..., 2] < 0.4)][:, :3], 0)
aa = wm_live[..., 3:4]; wm_live[..., :3] = np.where(seam[..., None], wm_live[..., :3] * aa + yel * (1 - aa), wm_live[..., :3]); wm_live[..., 3] = np.where(seam, 1.0, wm_live[..., 3])
X0, Y0, WW = 1105, 192, 540; s = WW / wm.shape[1]; HH = int(wm.shape[0] * s)
place = np.zeros((H, W, 4), np.float32); place[Y0:Y0 + HH, X0:X0 + WW] = cv2.resize(wm_live, (WW, HH), interpolation=cv2.INTER_AREA)
a = place[..., 3:4]; col = lin(place[..., :3])
box = (slice(170, 430), slice(990, 1770))
for k, p in files(sd).items():
    im = rd(p); lit = k != 'all_off'
    y0_, y1_, x0_, x1_ = 198, 432, 985, 1775
    patch = im[y0_:y1_, 850:985]
    tile = np.concatenate([patch, patch[:, ::-1]] * 8, 1)[:, :x1_ - x0_]
    # keep the row-wise brightness of the original surroundings (soft glow falloff) but none of the old letters
    ref = np.median(np.concatenate([im[y0_:y1_, 960:985], im[y0_:y1_, 1775:1800]], 1), 1, keepdims=True)
    tile = tile * (ref / np.maximum(np.median(patch, 1, keepdims=True), 1e-4))
    fm = np.zeros((H, W), np.float32); fm[y0_ + 6:y1_ - 6, x0_ + 6:x1_ - 6] = 1; fm = cv2.GaussianBlur(fm, (0, 0), 6)[..., None]
    full = im.copy(); full[y0_:y1_, x0_:x1_] = tile
    im = im * (1 - fm) + full * fm
    # channel-letter depth: a soft cast shadow down-right of the letters on the facade
    sh = cv2.GaussianBlur(np.roll(np.roll(a[..., 0], 9, 0), 7, 1), (0, 0), 5)[..., None]
    im = im * (1 - sh * (0.55 if not lit else 0.25))
    letter = col * (1.0 if lit else 0.30)
    im = im * (1 - a) + letter * a
    if lit:
        gl_ = cv2.GaussianBlur(a[..., 0], (0, 0), 18)[..., None] * np.array([1.0, 0.72, 0.08], np.float32) * 0.22
        im = im + gl_ * (1 - a)
    wr(p, im)
eyes = []
for pc, ec, sem in [((1369.8, 464.7), (1220.8, 465.5), (245, 404)), ((1957.2, 466.2), (1815.4, 464.2), (242, 404))]:
    eyes.append({"c": [(X0 + ec[0] * s) / W, (Y0 + ec[1] * s) / H], "r": [sem[0] * s / W, sem[1] * s / H], "pupil": 92 * s / W})
fx06 = {"kind": "googly", "eyes": eyes, "lid": [float(v) for v in srgb(lin(yel))]}
print('sloosh eyes', fx06)
json.dump({"05s-shopos-office": fx05, "06l-sloosh-office": fx06}, open('/home/claude/logos/logo_fx.json', 'w'), indent=1)
