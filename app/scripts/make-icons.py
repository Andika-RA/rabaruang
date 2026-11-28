# Renders the RabaRuang logo (geometry traced from the original logo) into the
# Expo icon and splash assets. Usage: python3 scripts/make-icons.py assets
# The same path is drawn in the app by Logo in src/ui/icons.tsx.
import sys
from PIL import Image, ImageDraw

NAVY, TILE_DARK, BLUE, TEAL, WHITE = (15, 23, 42), (30, 41, 59), (37, 99, 235), (20, 184, 166), (255, 255, 255)
STROKE, DOT, RING = 10, 7.2, 3  # tile units (tile = 100)
PEAK = (59.1, 24.1)


def bez(p0, p1, p2, p3, n=400):
    return [tuple((1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d for a, b, c, d in zip(p0, p1, p2, p3)) for t in (i / n for i in range(n + 1))]


def curve(x_from, x_to):
    left = bez((-2, 68.6), (20, 67.4), (35.5, 24.1), PEAK)
    right = bez(PEAK, (77.3, 24.1), (91, 55.3), (102, 57.4))
    # Beyond the tile the line keeps its end slope (for the adaptive icon bleed).
    pts = [(x_from, 68.6 + (x_from + 2) * (-1.2 / 22))] + left + right[1:] + [(x_to, 57.4 + (x_to - 102) * (2.1 / 11))]
    return pts


def render(size, tile_px, offset, tile_color, rounded, parts=("tile", "fill", "line", "dot"), mono=False):
    """tile_px: pixels per 100 tile units; offset: pixel position of tile origin."""
    ss = 4
    S, k, o = size * ss, tile_px * ss / 100, offset * ss
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    P = lambda x, y: (o + x * k, o + y * k)
    lo, hi = -o / k, (S - o) / k
    pts = [P(x, y) for x, y in curve(lo - 5, hi + 5)]
    white = WHITE if not mono else WHITE
    if "tile" in parts:
        box = [P(0, 0), P(100, 100)] if rounded else [(0, 0), (S, S)]
        if rounded:
            d.rounded_rectangle(box, radius=22 * k, fill=tile_color)
        else:
            d.rectangle(box, fill=tile_color)
    if "fill" in parts:
        d.polygon(pts + [(pts[-1][0], S + 10), (pts[0][0], S + 10)], fill=WHITE if mono else BLUE)
    if "line" in parts:
        # A round pen stamped along the path every pixel: a clean, even stroke.
        r = STROKE * k / 2
        ink = WHITE if not mono else (0, 0, 0, 0)
        for (ax, ay), (bx, by) in zip(pts, pts[1:]):
            n = max(1, int(((bx - ax) ** 2 + (by - ay) ** 2) ** 0.5))
            for i in range(n):
                x, y = ax + (bx - ax) * i / n, ay + (by - ay) * i / n
                d.ellipse([x - r, y - r, x + r, y + r], fill=ink)
    if "dot" in parts:
        cx, cy = P(*PEAK)
        r_out, r_in = (DOT + RING / 2) * k, (DOT - RING / 2) * k
        d.ellipse([cx - r_out, cy - r_out, cx + r_out, cy + r_out], fill=WHITE)
        if not mono:
            d.ellipse([cx - r_in, cy - r_in, cx + r_in, cy + r_in], fill=TEAL)
    if rounded and "tile" in parts:
        # Clip everything to the rounded tile.
        mask = Image.new("L", (S, S), 0)
        ImageDraw.Draw(mask).rounded_rectangle([P(0, 0), P(100, 100)], radius=22 * k, fill=255)
        img.putalpha(Image.composite(img.getchannel("A"), Image.new("L", (S, S), 0), mask))
    return img.resize((size, size), Image.LANCZOS)


out = sys.argv[1]
# Store and legacy icon: the full square tile (the system rounds it).
render(1024, 1024, 0, NAVY, False).convert("RGB").save(f"{out}/icon.png")
# Adaptive icon, 108 dp canvas: the tile is the middle 78 dp, just past what a
# launcher mask shows (72 dp), so the mask frames the logo. The line
# and the blue fill bleed to the edges, as they leave the tile in the logo.
fg = 512
render(fg, fg * 78 / 108, fg * 15 / 108, NAVY, False, parts=("fill", "line", "dot")).save(f"{out}/android-icon-foreground.png")
Image.new("RGB", (fg, fg), NAVY).save(f"{out}/android-icon-background.png")
mono = 432
render(mono, mono * 78 / 108, mono * 15 / 108, NAVY, False, parts=("fill", "line", "dot"), mono=True).save(f"{out}/android-icon-monochrome.png")
# Splash: the tile on the app's navy, lifted with the same #1E293B as in the app.
render(1024, 1024, 0, TILE_DARK, True).save(f"{out}/splash-icon.png")
render(48, 48, 0, NAVY, True).save(f"{out}/favicon.png")
print("ok")
