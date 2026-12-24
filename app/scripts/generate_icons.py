# -*- coding: utf-8 -*-
"""Generate anti-aliased PNG icons for iOS PWA / Home Screen (pure stdlib).

Outputs opaque square PNGs (iOS turns transparency black and applies rounded mask):
  - app/public/apple-touch-icon.png (180x180)
  - app/public/icon-192.png (192x192)
  - app/public/icon-512.png (512x512)
"""

import math
import struct
import zlib
from pathlib import Path

OUT_DIR = Path(__file__).resolve().parents[1] / "public"


def write_png(path: Path, width: int, height: int, rgba_bytes: bytes) -> None:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw_rows = bytearray()
    stride = width * 4
    for y in range(height):
        raw_rows.append(0)  # filter type None
        raw_rows.extend(rgba_bytes[y * stride : (y + 1) * stride])

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw_rows), 9)) + chunk(b"IEND", b"")
    path.write_bytes(png)


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def blend(bg: tuple, fg: tuple, alpha: float) -> tuple:
    return (
        lerp(bg[0], fg[0], alpha),
        lerp(bg[1], fg[1], alpha),
        lerp(bg[2], fg[2], alpha),
    )


def in_droplet(u: float, v: float) -> bool:
    """Mathematically tangent-smooth teardrop in normalized [0, 1] coords."""
    cx, cy, r = 0.5, 0.60, 0.235
    ay = 0.15  # apex y
    # Tangent line from (cx, ay) to circle (cx, cy, r)
    # Distance from apex to center = d = cy - ay
    # At tangent point: sin(alpha) = r / d, cos(alpha) = sqrt(d^2 - r^2) / d
    # Tangent y = cy - r * (r / d) = cy - r^2 / d
    d = cy - ay
    yt = cy - (r * r) / d
    du = abs(u - cx)
    # Lower circular arc
    if v >= yt:
        return (du * du + (v - cy) * (v - cy)) <= r * r
    # Upper tangent cone (exact C1 continuity with circle!)
    if ay <= v < yt:
        # Tangent half-width at yt is r * sqrt(1 - (r/d)^2)
        xt = r * math.sqrt(1.0 - (r * r) / (d * d))
        half_w = xt * ((v - ay) / (yt - ay))
        return du <= half_w
    return False


def in_book(u: float, v: float) -> tuple:
    """Returns ('none' | 'cover' | 'spine' | 'line') for minimalist open law book."""
    du = abs(u - 0.5)
    if du > 0.125:
        return "none"
    # Curved top and bottom edges of open book pages
    curve = -0.022 * math.sin((du / 0.125) * math.pi)
    top_y = 0.57 + curve
    bot_y = 0.695 + curve
    if not (top_y <= v <= bot_y):
        return "none"
    if du < 0.008:
        return "spine"
    # Subtle white text lines on each page
    if 0.028 <= du <= 0.098:
        if abs(v - (0.618 + curve)) < 0.007 or abs(v - (0.654 + curve)) < 0.007:
            return "line"
    return "cover"


def sample_pixel(u: float, v: float) -> tuple:
    # Deep water-blue diagonal radial gradient background
    t = max(0.0, min(1.0, 0.55 * u + 0.65 * v - 0.08))
    c_top = (15.0, 110.0, 173.0)   # #0F6EAD
    c_mid = (10.0, 77.0, 124.0)    # #0A4D7C
    c_bot = (6.0, 48.0, 82.0)      # #063052
    if t < 0.55:
        k = t / 0.55
        bg = (lerp(c_top[0], c_mid[0], k), lerp(c_top[1], c_mid[1], k), lerp(c_top[2], c_mid[2], k))
    else:
        k = (t - 0.55) / 0.45
        bg = (lerp(c_mid[0], c_bot[0], k), lerp(c_mid[1], c_bot[1], k), lerp(c_mid[2], c_bot[2], k))

    # Subtle bright halo behind top-left
    hd = math.hypot(u - 0.25, v - 0.18)
    if hd < 0.48:
        glow = ((1.0 - hd / 0.48) ** 2) * 0.22
        bg = blend(bg, (125.0, 211.0, 252.0), glow)

    if in_droplet(u, v):
        # Soft vertical gradient inside white droplet
        dt = max(0.0, min(1.0, (v - 0.16) / 0.68))
        drop_col = (lerp(255.0, 210.0, dt), lerp(255.0, 236.0, dt), lerp(255.0, 252.0, dt))
        # Inner accent circle (above book)
        if math.hypot(u - 0.5, v - 0.47) <= 0.032:
            return (2.0, 132.0, 199.0)  # #0284C7
        bk = in_book(u, v)
        if bk == "cover":
            return (10.0, 77.0, 124.0)
        if bk == "spine":
            return (203.0, 232.0, 250.0)
        if bk == "line":
            return (248.0, 252.0, 255.0)
        return drop_col

    return bg


def render_icon(size: int, ss: int = 2) -> bytes:
    out = bytearray(size * size * 4)
    inv_ss2 = 1.0 / (ss * ss)
    idx = 0
    for y in range(size):
        for x in range(size):
            r_acc = g_acc = b_acc = 0.0
            for sy in range(ss):
                for sx in range(ss):
                    u = (x + (sx + 0.5) / ss) / size
                    v = (y + (sy + 0.5) / ss) / size
                    r, g, b = sample_pixel(u, v)
                    r_acc += r
                    g_acc += g
                    b_acc += b
            out[idx] = max(0, min(255, int(round(r_acc * inv_ss2))))
            out[idx + 1] = max(0, min(255, int(round(g_acc * inv_ss2))))
            out[idx + 2] = max(0, min(255, int(round(b_acc * inv_ss2))))
            out[idx + 3] = 255
            idx += 4
    return bytes(out)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    specs = [
        ("apple-touch-icon.png", 180, 3),
        ("icon-192.png", 192, 3),
        ("icon-512.png", 512, 2),
    ]
    for name, size, ss in specs:
        data = render_icon(size, ss)
        out_path = OUT_DIR / name
        write_png(out_path, size, size, data)
        print(f"Generated {out_path.name}: {size}x{size} ({out_path.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
