import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MEDIA_DIR = os.path.join(ROOT, "media")
os.makedirs(MEDIA_DIR, exist_ok=True)


def load_font(candidates, size):
    font_dirs = [
        r"C:\Windows\Fonts",
        "/usr/share/fonts/truetype/dejavu",
        "/System/Library/Fonts",
    ]
    for name in candidates:
        for d in font_dirs:
            path = os.path.join(d, name)
            if os.path.exists(path):
                try:
                    return ImageFont.truetype(path, size)
                except Exception:
                    pass
    return ImageFont.load_default()


MONO_BOLD = ["consolab.ttf", "CascadiaMono.ttf", "DejaVuSansMono-Bold.ttf", "arialbd.ttf"]


def lerp_color(c1, c2, t):
    t = max(0.0, min(1.0, t))
    return tuple(int(c1[i] + (c2[i] - c1[i]) * t) for i in range(len(c1)))


def draw_rounded_gradient_rect(img, box, radius, top_left, bottom_right):
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    grad = Image.new("RGBA", (w, h))
    px = grad.load()
    for y in range(h):
        for x in range(w):
            t = (x / max(1, w - 1) * 0.45) + (y / max(1, h - 1) * 0.55)
            px[x, y] = lerp_color(top_left, bottom_right, t)
    mask = Image.new("L", (w, h), 0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle([0, 0, w - 1, h - 1], radius=radius, fill=255)
    img.paste(grad, (x0, y0), mask)


def generate_icon():
    # Render at 4x (1024x1024) and downsample cleanly to exact 256x256
    S = 1024
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))

    # Dark slate background tile with subtle teal-navy gradient
    draw_rounded_gradient_rect(
        img,
        (28, 28, S - 28, S - 28),
        radius=216,
        top_left=(15, 23, 42, 255),     # slate-900 #0F172A
        bottom_right=(11, 32, 48, 255), # deep slate-teal
    )

    d = ImageDraw.Draw(img)

    # Crisp subtle border ring
    d.rounded_rectangle(
        [32, 32, S - 32, S - 32],
        radius=212,
        outline=(56, 189, 248, 95),
        width=10,
    )

    # Shield outer polygon (centered cleanly)
    shield_pts = [
        (512, 134),
        (838, 244),
        (838, 504),
        (806, 650),
        (712, 776),
        (512, 892),
        (312, 776),
        (218, 650),
        (186, 504),
        (186, 244),
    ]

    # Gradient shield border fill (sky-cyan -> emerald)
    shield_layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    spx = shield_layer.load()
    for y in range(120, 910):
        for x in range(170, 854):
            t = ((x - 170) / 684.0) * 0.45 + ((y - 120) / 790.0) * 0.55
            spx[x, y] = lerp_color((56, 189, 248, 255), (16, 185, 129, 255), t)
    smask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(smask).polygon(shield_pts, fill=255)
    img.paste(shield_layer, (0, 0), smask)

    # Shield dark inner core
    inner_pts = [
        (512, 184),
        (790, 278),
        (790, 498),
        (762, 626),
        (680, 736),
        (512, 836),
        (344, 736),
        (262, 626),
        (234, 498),
        (234, 278),
    ]
    d.polygon(inner_pts, fill=(15, 23, 42, 255))

    # Subtle inner top highlight line inside shield
    d.line([(512, 184), (790, 278)], fill=(125, 211, 252, 80), width=6)
    d.line([(512, 184), (234, 278)], fill=(125, 211, 252, 80), width=6)

    # Crisp ".env" code pill inside shield upper-center
    pill_box = [312, 326, 712, 474]
    d.rounded_rectangle(
        pill_box,
        radius=34,
        fill=(23, 37, 64, 255),
        outline=(56, 189, 248, 175),
        width=8,
    )

    f_env = load_font(MONO_BOLD, 122)
    env_text = ".env"
    bbox = d.textbbox((0, 0), env_text, font=f_env)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    tx = (pill_box[0] + pill_box[2] - tw) // 2 - bbox[0]
    ty = (pill_box[1] + pill_box[3] - th) // 2 - bbox[1] - 4
    d.text((tx, ty), env_text, font=f_env, fill=(241, 245, 249, 255))

    # Centered Emerald Padlock Motif below ".env" inside shield
    # Padlock shackle (thick U-arc)
    cx = 512
    shackle_w = 112
    shackle_top = 524
    shackle_bottom = 620
    d.arc(
        [cx - shackle_w // 2, shackle_top, cx + shackle_w // 2, shackle_top + shackle_w],
        start=180,
        end=360,
        fill=(16, 185, 129, 255),
        width=26,
    )
    # Vertical shackle legs
    leg_half = shackle_w // 2 - 13
    d.rectangle(
        [cx - shackle_w // 2, shackle_top + shackle_w // 2 - 2, cx - shackle_w // 2 + 26, shackle_bottom],
        fill=(16, 185, 129, 255),
    )
    d.rectangle(
        [cx + shackle_w // 2 - 26, shackle_top + shackle_w // 2 - 2, cx + shackle_w // 2, shackle_bottom],
        fill=(16, 185, 129, 255),
    )

    # Padlock body (bright emerald rounded rectangle with dark outline halo)
    body_w = 196
    body_h = 148
    bx0, by0 = cx - body_w // 2, 608
    bx1, by1 = cx + body_w // 2, by0 + body_h
    d.rounded_rectangle(
        [bx0 - 8, by0 - 8, bx1 + 8, by1 + 8],
        radius=34,
        fill=(15, 23, 42, 255),
    )
    d.rounded_rectangle(
        [bx0, by0, bx1, by1],
        radius=28,
        fill=(16, 185, 129, 255),
    )

    # Keyhole inside padlock body
    kh_y = by0 + 58
    d.ellipse([cx - 20, kh_y - 20, cx + 20, kh_y + 20], fill=(11, 17, 32, 255))
    d.polygon(
        [(cx - 12, kh_y + 8), (cx + 12, kh_y + 8), (cx + 18, kh_y + 54), (cx - 18, kh_y + 54)],
        fill=(11, 17, 32, 255),
    )

    # Downsample cleanly to exact 256x256
    icon = img.resize((256, 256), Image.LANCZOS)
    out = os.path.join(MEDIA_DIR, "icon.png")
    icon.save(out, "PNG", optimize=True)
    print(f"Generated {out} ({icon.size}, {os.path.getsize(out)} bytes)")


if __name__ == "__main__":
    generate_icon()
