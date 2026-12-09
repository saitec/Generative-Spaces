"""Bake bundle.actors_layer for a scene: metric depth (mm in R/G), sidewalk + road planes, a walkable mask, an automatic
patrol loop along the sidewalk, and light anchors from the light layers. Scene-specific extras come from
scene.json["actors"] (stops, park, away, window spot, light colours, exposure, critter count, paint).

usage: actors_prep.py <scene_dir>
"""
import json, sys
from pathlib import Path
import numpy as np, cv2

sd = Path(sys.argv[1]); z = np.load(sd / "read/moge_raw.npz")
cfg = json.loads((sd / "scene.json").read_text()).get("actors", {})
P = z["points"].astype(np.float32) * np.array([1, -1, 1], np.float32); N = z["normal"].astype(np.float32) * np.array([1, -1, 1], np.float32)
ok = z["mask"].astype(bool) & np.isfinite(P).all(-1); H, W = ok.shape; K = z["intrinsics"]
zz = cv2.resize(np.where(ok, P[..., 2], 60.0), (1376, 768), interpolation=cv2.INTER_NEAREST)
mm = np.clip(zz * 1000, 0, 65535).astype(np.uint32)
img = np.zeros((768, 1376, 3), np.uint8); img[..., 2] = mm >> 8; img[..., 1] = mm & 255
cv2.imwrite(str(sd / "bundle/depth_mm.png"), img)
# byte-exact copy as base64 text (some hosts re-encode PNGs): 1032x576, 2 bytes per pixel (hi, lo) millimetres
import base64
DW, DH = 1032, 576
zs = np.clip(cv2.resize(np.where(ok, P[..., 2], 60.0), (DW, DH), interpolation=cv2.INTER_NEAREST) * 1000, 0, 65535).astype(np.uint16)
(sd / "bundle/depth_mm.b64.txt").write_text(base64.b64encode(np.stack([zs >> 8, zs & 255], -1).astype(np.uint8).tobytes()).decode())


def fit(box):
    u0, v0, u1, v1 = box; m = np.zeros_like(ok); m[int(v0 * H):int(v1 * H), int(u0 * W):int(u1 * W)] = True
    m &= ok & (N[..., 1] > 0.85); pts = P[m][::5]
    for _ in range(5):
        c = pts.mean(0); _, _, vt = np.linalg.svd(pts - c, full_matrices=False); n = vt[2]; n = n if n[1] > 0 else -n
        d = (pts - c) @ n; pts = pts[np.abs(d) < 0.02 + 1.5 * np.std(d)]
    return n.astype(float), float(n @ c)


sn, sdd = fit(cfg.get("sidewalk_fit_uv", [0.05, 0.73, 0.70, 0.80]))
rn, rd = fit(cfg.get("road_fit_uv", [0.05, 0.92, 0.60, 0.99]))
# walkable = on the sidewalk plane (within 4 cm), facing up, and nearer than 25 m
dist = np.nan_to_num(P, nan=1e3, posinf=1e3, neginf=-1e3) @ sn - sdd
walk = ok & (np.abs(dist) < 0.045) & (N[..., 1] > 0.8) & (P[..., 2] < 25)
gw, gh = 138, 77
g = cv2.resize(walk.astype(np.float32), (gw, gh), interpolation=cv2.INTER_AREA) > 0.6
g = cv2.morphologyEx(g.astype(np.uint8), cv2.MORPH_OPEN, np.ones((2, 2), np.uint8)).astype(bool)
gd = cv2.erode(g.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 5))).astype(bool)
g_walk = g; g = gd if gd.sum() > 60 else g
cv2.imwrite(str(sd / "proxy/walk_mask.png"), cv2.resize(g.astype(np.uint8) * 255, (1376, 768), interpolation=cv2.INTER_NEAREST))

# automatic patrol loop: per column, the walkable band; out along 45 % depth, back along 80 %
cols = []
for x in range(gw):
    ys = np.where(g[:, x])[0]
    if len(ys) >= 3:
        # longest run of rows in this column
        runs = np.split(ys, np.where(np.diff(ys) > 1)[0] + 1); r = max(runs, key=len)
        if len(r) >= 3: cols.append((x, r[0], r[-1]))
u_lo, u_hi = cfg.get("patrol_u", [0.03, 0.97])
cols = [c for c in cols if u_lo <= (c[0] + 0.5) / gw <= u_hi]
step = max(1, len(cols) // 9)
pick = cols[::step]
fwd = [[(x + 0.5) / gw, (y0 + (y1 - y0) * 0.42 + 0.5) / gh] for x, y0, y1 in pick]
back = [[(x + 0.5) / gw, (y0 + (y1 - y0) * 0.82 + 0.5) / gh] for x, y0, y1 in pick[::-1]]
patrol = cfg.get("patrol_uv") or (fwd + back[1:-1])

b = json.loads((sd / "bundle/bundle.json").read_text()); air = b["air"]
# Measured light on the sidewalk, per channel, so actors are lit like the pavement they stand on:
#   irradiance-as-sky colour = sidewalk radiance / sidewalk albedo (0.28), for base (lights off), wall and far layers.
_lin = lambda x: np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)
_rd = lambda f: cv2.resize(cv2.imread(str(sd / "bundle" / f)), (W, H), interpolation=cv2.INTER_AREA).astype(np.float32)[..., ::-1] / 255
_g = b.get("light_gamma", 2.0); _m = walk
amb = {"base": (np.median(_lin(_rd("base.jpg"))[_m], 0) / 0.28).tolist(),
       "wall": (np.mean((_rd("light_wall.jpg") ** _g)[_m], 0) / 0.28).tolist(),
       "far": (np.mean((_rd("light_far.jpg") ** _g)[_m], 0) / 0.28).tolist()}
print("ambient", {k: [round(x, 3) for x in v] for k, v in amb.items()})
def lp(name, default):
    return cfg.get(name, default)
def _cal(lights):
    """Give each configured light a measured strength: the sidewalk radiance its channel produces, turned back into
    a point-light intensity at the light's own position (radiance / albedo * distance^2 / cosine)."""
    up_ = sn / np.linalg.norm(sn); out = []
    for ch in ("wall", "far", "sky"):
        ls = [l for l in lights if l.get("channel") == ch]
        if not ls: continue
        if ch == "sky":
            ys, xs = np.where(walk); k = len(ys) // 2; order = np.argsort(xs); y0, x0 = ys[order[k]], xs[order[k]]; E = np.array(amb["base"]) * 0.9
        else:
            L = (_rd("light_%s.jpg" % ch) ** _g); lum = cv2.GaussianBlur(L.sum(-1) * walk, (0, 0), 9); y0, x0 = np.unravel_index(lum.argmax(), lum.shape)
            E = L[max(0, y0 - 8):y0 + 9, max(0, x0 - 8):x0 + 9].reshape(-1, 3).mean(0) / 0.28
        Pg = P[y0, x0]
        for l in ls:
            d = np.array(l["p"]) - Pg; r2 = float(d @ d); cos = max(float(up_ @ d) / np.sqrt(r2), 0.3)
            out.append({"p": l["p"], "channel": ch, "c": [float(v) for v in np.maximum(E, 1e-4) * (r2 + 0.35) / cos / len(ls)]})
    return out
lights = _cal(cfg["lights"]) if cfg.get("lights") else [
    {"p": air["lamp_wall_m"], "c": [x * 0.9 for x in air["k_wall"]], "channel": "wall"},
    {"p": air["lamp_far_m"], "c": [max(x, 0.05) * 4 for x in air["k_far"]], "channel": "far"},
]
out = {
    "depth_mm": "depth_mm.png", "depth_b64": {"file": "depth_mm.b64.txt", "w": DW, "h": DH}, "fx": float(K[0, 0]), "fy": float(K[1, 1]),
    "sidewalk": {"n": sn.tolist(), "d": sdd}, "road": {"n": rn.tolist(), "d": rd},
    "walk_grid": [gw, gh, "".join("1" if v else "0" for v in g.ravel())],
    "lit_cal": True,
    "walk_uv": cfg.get("walk_uv", [0.0, 0.0, 1.0, 1.0]),
    "patrol_uv": [[round(a, 4), round(c, 4)] for a, c in patrol],
    "stops_uv": cfg.get("stops_uv", []), "park_uv": cfg.get("park_uv", patrol[len(patrol) // 4]),
    "away_uv": cfg.get("away_uv", patrol[-1]), "window_spot_uv": cfg.get("window_spot_uv"), "window_face_uv": cfg.get("window_face_uv"),
    "lights": lights, "sky": cfg.get("sky", [float(x) * 1.4 for x in air["ambient"]]), "ground_bounce": cfg.get("ground_bounce", [float(x) * 0.5 for x in air["ambient"]]),
    "exposure": cfg.get("exposure", 1.0), "critters": cfg.get("critters", 2), "paint": cfg.get("paint", 0),
    "ui": cfg.get("ui", {}), "amb": amb, "antenna": cfg.get("antenna", True), "logo_fx": cfg.get("logo_fx"), "bead": cfg.get("bead", [1.0, 0.45, 0.25]),
}
b["actors_layer"] = out; (sd / "bundle/bundle.json").write_text(json.dumps(b, indent=1))
print(json.dumps({k: v for k, v in out.items() if k != "walk_grid"}, indent=1)[:2500])
print("walkable cells", int(g.sum()))
