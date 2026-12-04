#!/usr/bin/env python3
"""GemDeck icon generator — Light Pearl Gem-Deck app icon & crisp tray assets."""
import math
import os
import sys
from PIL import Image, ImageDraw, ImageFilter


def make_squircle_mask(size, exponent=4.75, inset=2.0, feather=1.5, ss=2):
    """Build an anti-aliased continuous superellipse alpha mask."""
    hi = size * ss
    half = (size / 2.0) - inset
    cx = (hi - 1) / 2.0
    cy = (hi - 1) / 2.0
    inv_half = 1.0 / (half * ss)
    feather_norm = (feather * ss) * inv_half

    mask = Image.new('L', (hi, hi), 0)
    px = mask.load()
    for y in range(hi):
        v = abs((y - cy) * inv_half)
        vp = v ** exponent
        for x in range(hi):
            u = abs((x - cx) * inv_half)
            d = (u ** exponent + vp) ** (1.0 / exponent)
            if d <= 1.0 - feather_norm:
                px[x, y] = 255
            elif d < 1.0:
                t = (1.0 - d) / feather_norm
                # Smoothstep for clean anti-aliased corner transition
                t = t * t * (3.0 - 2.0 * t)
                px[x, y] = int(round(255 * t))
    return mask.resize((size, size), Image.Resampling.LANCZOS)


def build_app_icon(build_dir):
    src_path = os.path.join(build_dir, 'icon-source.jpg')
    if not os.path.exists(src_path):
        raise FileNotFoundError(f'Missing icon source image: {src_path}')

    src = Image.open(src_path).convert('RGBA')
    # Squircle in 1024x1024 source sits cleanly at [128..896]; inset crop avoids backdrop bleed
    crop_box = (130, 130, 894, 894)
    tile = src.crop(crop_box)
    tile_w = tile.width
    mask = make_squircle_mask(tile_w, exponent=4.75, inset=3.0, feather=1.6, ss=2)
    tile.putalpha(mask)

    canvas_size = 512
    dock_tile_size = 432
    scaled_tile = tile.resize((dock_tile_size, dock_tile_size), Image.Resampling.LANCZOS)

    offset_x = (canvas_size - dock_tile_size) // 2
    offset_y = (canvas_size - dock_tile_size) // 2 - 2

    # Subtle macOS Dock drop shadow beneath the pearl squircle
    shadow_alpha = scaled_tile.getchannel('A').point(lambda a: int(a * 0.24))
    shadow_layer = Image.new('RGBA', (canvas_size, canvas_size), (0, 0, 0, 0))
    shadow_tint = Image.new('RGBA', (dock_tile_size, dock_tile_size), (15, 23, 42, 255))
    shadow_tint.putalpha(shadow_alpha)
    shadow_layer.paste(shadow_tint, (offset_x, offset_y + 6))
    shadow_layer = shadow_layer.filter(ImageFilter.GaussianBlur(radius=10))

    canvas = Image.new('RGBA', (canvas_size, canvas_size), (0, 0, 0, 0))
    canvas.alpha_composite(shadow_layer)
    canvas.alpha_composite(scaled_tile, (offset_x, offset_y))

    out_path = os.path.join(build_dir, 'icon.png')
    canvas.save(out_path, format='PNG', optimize=True)
    print('wrote', out_path)


def draw_tray_template(size):
    """Monochrome GemDeck notched diamond + cursor bar silhouette for macOS menu bar."""
    ss = 4
    hi = size * ss
    img = Image.new('RGBA', (hi, hi), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Shifted slightly left/up to visually balance the bottom-right cursor bar
    cx, cy = hi * 0.45, hi * 0.47
    r = hi * 0.37
    diamond = [
        (cx, cy - r),
        (cx + r, cy),
        (cx, cy + r),
        (cx - r, cy),
    ]
    draw.polygon(diamond, fill=(0, 0, 0, 255))

    # Punch out clean '>' terminal chevron through the right-center of the diamond
    cut_w = hi * 0.115
    p1 = (cx - hi * 0.055, cy - hi * 0.165)
    p2 = (cx + hi * 0.115, cy)
    p3 = (cx - hi * 0.055, cy + hi * 0.165)
    # Draw thick chevron stroke in transparent ink using a cutout mask
    cut_mask = Image.new('L', (hi, hi), 255)
    cut_draw = ImageDraw.Draw(cut_mask)
    cut_draw.line([p1, p2, p3], fill=0, width=max(4, int(round(cut_w))), joint='curve')
    # Round endpoints for the chevron notch
    cap_r = cut_w * 0.48
    for pt in (p1, p2, p3):
        cut_draw.ellipse([pt[0] - cap_r, pt[1] - cap_r, pt[0] + cap_r, pt[1] + cap_r], fill=0)

    r_ch, g_ch, b_ch, a_ch = img.split()
    from PIL import ImageChops
    img = Image.merge('RGBA', (r_ch, g_ch, b_ch, ImageChops.multiply(a_ch, cut_mask)))

    # Crisp horizontal cursor bar '_' at bottom-right
    draw = ImageDraw.Draw(img)
    bar_x0 = hi * 0.61
    bar_x1 = hi * 0.89
    bar_y0 = hi * 0.77
    bar_y1 = hi * 0.875
    bar_rad = (bar_y1 - bar_y0) / 2.0
    draw.rounded_rectangle([bar_x0, bar_y0, bar_x1, bar_y1], radius=bar_rad, fill=(0, 0, 0, 255))

    return img.resize((size, size), Image.Resampling.LANCZOS)


def draw_tray_color(size):
    """Color GemDeck tray icon matching Concept B for non-macOS / fallback."""
    ss = 4
    hi = size * ss
    img = Image.new('RGBA', (hi, hi), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    margin = hi * 0.06
    tile_box = [margin, margin, hi - margin, hi - margin]
    tile_bg = (0x14, 0x1B, 0x2D, 255)
    draw.rounded_rectangle(tile_box, radius=hi * 0.22, fill=tile_bg)

    cx, cy = hi * 0.47, hi * 0.48
    r = hi * 0.285
    # Four-facet diamond gem
    draw.polygon([(cx, cy - r), (cx - r, cy), (cx, cy)], fill=(0x42, 0x85, 0xF4, 255))
    draw.polygon([(cx, cy - r), (cx + r, cy), (cx, cy)], fill=(0x34, 0xD5, 0xEB, 255))
    draw.polygon([(cx - r, cy), (cx, cy + r), (cx, cy)], fill=(0x8B, 0x5C, 0xF6, 255))
    draw.polygon([(cx + r, cy), (cx, cy + r), (cx, cy)], fill=(0xEC, 0x6A, 0x7C, 255))

    # Dark sapphire '>' chevron cutout
    cut_w = max(4, int(round(hi * 0.088)))
    p1 = (cx - hi * 0.045, cy - hi * 0.125)
    p2 = (cx + hi * 0.09, cy)
    p3 = (cx - hi * 0.045, cy + hi * 0.125)
    draw.line([p1, p2, p3], fill=tile_bg, width=cut_w)
    cap_r = cut_w * 0.45
    for pt in (p1, p2, p3):
        draw.ellipse([pt[0] - cap_r, pt[1] - cap_r, pt[0] + cap_r, pt[1] + cap_r], fill=tile_bg)

    # Luminous cyan cursor bar
    bar_x0 = hi * 0.59
    bar_x1 = hi * 0.80
    bar_y0 = hi * 0.725
    bar_y1 = hi * 0.795
    draw.rounded_rectangle(
        [bar_x0, bar_y0, bar_x1, bar_y1],
        radius=(bar_y1 - bar_y0) / 2.0,
        fill=(0x7C, 0xE8, 0xFF, 255),
    )

    return img.resize((size, size), Image.Resampling.LANCZOS)


def main():
    build_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'build')
    os.makedirs(build_dir, exist_ok=True)

    build_app_icon(build_dir)

    for name, fn, sz in (
        ('tray.png', draw_tray_color, 32),
        ('tray@2x.png', draw_tray_color, 64),
        ('trayTemplate.png', draw_tray_template, 32),
        ('trayTemplate@2x.png', draw_tray_template, 64),
    ):
        out_path = os.path.join(build_dir, name)
        fn(sz).save(out_path, format='PNG', optimize=True)
        print('wrote', out_path)


if __name__ == '__main__':
    sys.exit(main())
