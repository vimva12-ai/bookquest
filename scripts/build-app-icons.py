"""Book Quest 앱 아이콘 생성기 (32×32 픽셀 아트 → 각 크기 PNG / favicon.ico).

사용법:
    python3 scripts/build-app-icons.py            # 선택된 디자인으로 public/icons/*, src/app/favicon.ico, android 런처 아이콘 생성
    python3 scripts/build-app-icons.py --preview DIR  # 시안 3종 미리보기 이미지를 DIR에 저장

픽셀 아트라서 항상 정수 배율 nearest 확대만 한다 (흐려지지 않게).
"""

import sys
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
N = 32  # 원본 격자 크기

# 앱 팔레트 (globals.css와 맞춤)
FOREST = (61, 90, 62)
FOREST_DARK = (45, 67, 46)
IVORY = (245, 242, 237)
DARK_BG = (26, 31, 26)
GOLD = (196, 147, 63)
GOLD_LIGHT = (232, 192, 110)
GOLD_DARK = (150, 106, 38)
PAGE = (250, 247, 240)
PAGE_SHADE = (214, 205, 188)
PAGE_LINE = (190, 180, 160)
COVER = (122, 78, 45)
COVER_DARK = (92, 56, 30)
STEEL = (226, 231, 238)
STEEL_DARK = (150, 158, 170)
GRIP = (90, 58, 34)
RIBBON = (181, 70, 58)
LEAF = (107, 163, 104)
OUTLINE = (24, 30, 24)


def blank():
    return Image.new("RGBA", (N, N), (0, 0, 0, 0))


def draw_book(d, top=13, cover=COVER, cover_dark=COVER_DARK, ribbon=True):
    """정면에서 본 펼친 책. top = 바깥쪽 페이지 윗변 높이."""
    t = top
    # 표지 (페이지보다 1px 크게)
    d.polygon([(4, t + 1), (15, t + 4), (15, t + 13), (4, t + 10)], fill=cover)
    d.polygon([(16, t + 4), (27, t + 1), (27, t + 10), (16, t + 13)], fill=cover)
    d.line([(4, t + 10), (15, t + 13)], fill=cover_dark)
    d.line([(16, t + 13), (27, t + 10)], fill=cover_dark)
    # 페이지
    d.polygon([(5, t), (15, t + 3), (15, t + 12), (5, t + 9)], fill=PAGE)
    d.polygon([(16, t + 3), (26, t), (26, t + 9), (16, t + 12)], fill=PAGE)
    # 가운데 접힌 그림자
    d.line([(15, t + 3), (15, t + 12)], fill=PAGE_SHADE)
    d.line([(16, t + 3), (16, t + 12)], fill=PAGE_SHADE)
    # 글줄
    for k in (3, 5, 7):
        d.line([(7, t + k), (13, t + k + 2)], fill=PAGE_LINE)
        d.line([(18, t + k + 2), (24, t + k)], fill=PAGE_LINE)
    if ribbon:
        d.line([(20, t + 11), (20, t + 15)], fill=RIBBON)
        d.point((19, t + 15), fill=RIBBON)


def outline(img, color=OUTLINE):
    """그림 둘레에 1px 외곽선 (4방향)."""
    px = img.load()
    out = img.copy()
    po = out.load()
    for y in range(N):
        for x in range(N):
            if px[x, y][3]:
                continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < N and 0 <= ny < N and px[nx, ny][3]:
                    po[x, y] = color + (255,)
                    break
    return out


def motif_sword_book():
    """A: 펼친 책에 꽂힌 검."""
    img = blank()
    d = ImageDraw.Draw(img)
    # 칼날 (책 가운데로 들어감)
    d.rectangle([15, 9, 15, 17], fill=STEEL)
    d.rectangle([16, 9, 16, 17], fill=STEEL_DARK)
    # 가드
    d.rectangle([11, 8, 20, 8], fill=GOLD)
    d.rectangle([12, 9, 19, 9], fill=GOLD_DARK)
    d.point((10, 7), fill=GOLD)
    d.point((21, 7), fill=GOLD)
    # 손잡이
    for y in range(4, 8):
        d.rectangle([15, y, 16, y], fill=GRIP if y % 2 else COVER)
    # 폼멜
    d.rectangle([14, 2, 17, 3], fill=GOLD)
    d.point((15, 2), fill=GOLD_LIGHT)
    draw_book(d, top=14)
    # 칼날이 페이지 위로 보이도록 다시 그림 (책 윗선까지)
    d.rectangle([15, 9, 15, 16], fill=STEEL)
    d.rectangle([16, 9, 16, 16], fill=STEEL_DARK)
    return img


def motif_shield_book():
    """B: 금테 방패 안의 책."""
    img = blank()
    d = ImageDraw.Draw(img)
    shield = [(6, 3), (25, 3), (25, 17), (22, 23), (16, 28), (15, 28), (9, 23), (6, 17)]
    d.polygon(shield, fill=GOLD)
    inner = [(8, 5), (23, 5), (23, 17), (20, 22), (16, 26), (15, 26), (11, 22), (8, 17)]
    d.polygon(inner, fill=FOREST)
    d.line([(8, 5), (23, 5)], fill=FOREST_DARK)
    # 방패 하이라이트
    d.line([(7, 4), (7, 16)], fill=GOLD_LIGHT)
    # 작은 책
    d.polygon([(10, 10), (15, 12), (15, 19), (10, 17)], fill=PAGE)
    d.polygon([(16, 12), (21, 10), (21, 17), (16, 19)], fill=PAGE)
    d.line([(15, 12), (15, 19)], fill=PAGE_SHADE)
    d.line([(16, 12), (16, 19)], fill=PAGE_SHADE)
    d.line([(10, 18), (15, 20)], fill=COVER)
    d.line([(16, 20), (21, 18)], fill=COVER)
    for k in (2, 4):
        d.line([(11, 10 + k), (14, 11 + k + 1)], fill=PAGE_LINE)
        d.line([(17, 11 + k + 1), (20, 10 + k)], fill=PAGE_LINE)
    # 별
    d.point((15, 7), fill=GOLD_LIGHT)
    d.point((16, 7), fill=GOLD_LIGHT)
    return img


def motif_magic_book():
    """C: 빛나는 마법서 (반짝이 + 초록 표지)."""
    img = blank()
    d = ImageDraw.Draw(img)
    draw_book(d, top=15, cover=FOREST, cover_dark=FOREST_DARK, ribbon=False)
    # 반짝이 (십자 별)
    def star(cx, cy, r, c, core):
        d.line([(cx - r, cy), (cx + r, cy)], fill=c)
        d.line([(cx, cy - r), (cx, cy + r)], fill=c)
        d.point((cx, cy), fill=core)

    star(16, 7, 3, GOLD, GOLD_LIGHT)
    star(9, 11, 1, GOLD, GOLD_LIGHT)
    star(23, 10, 1, GOLD, GOLD_LIGHT)
    for p in ((12, 4), (20, 4), (6, 7), (26, 6), (13, 14), (19, 13)):
        d.point(p, fill=GOLD_LIGHT)
    return img


DESIGNS = {
    "A": ("sword-book", motif_sword_book, FOREST, OUTLINE),
    "B": ("shield-book", motif_shield_book, IVORY, OUTLINE),
    "C": ("magic-book", motif_magic_book, DARK_BG, (8, 10, 8)),
}

# 최종 선택 (시안 확정 후 이 값만 바꾸면 된다)
SELECTED = "A"


def art(key):
    _, motif, _, line = DESIGNS[key]
    return outline(motif(), line)


def square(key, size, emblem_ratio=1.0, radius_ratio=0.0):
    """배경색 정사각형 + 가운데 엠블럼. emblem_ratio = 엠블럼이 차지하는 비율."""
    _, _, bg, _ = DESIGNS[key]
    scale = max(1, round(size * emblem_ratio / N))
    emblem = art(key).resize((N * scale, N * scale), Image.NEAREST)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    bg_layer = Image.new("RGBA", (size, size), bg + (255,))
    if radius_ratio:
        mask = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * radius_ratio), fill=255)
        canvas.paste(bg_layer, (0, 0), mask)
    else:
        canvas = bg_layer
    off = (size - emblem.width) // 2
    canvas.alpha_composite(emblem, (off, off))
    return canvas


def preview(out_dir: Path):
    out_dir.mkdir(parents=True, exist_ok=True)
    tile = 220
    sheet = Image.new("RGBA", (tile * 3 + 40 * 4, tile * 2 + 140), (236, 236, 236, 255))
    d = ImageDraw.Draw(sheet)
    for i, key in enumerate(DESIGNS):
        x = 40 + i * (tile + 40)
        # 안드로이드 런처 (원형 마스크, 가장자리까지 배경)
        maskable = square(key, tile, emblem_ratio=0.62)
        m = Image.new("L", (tile, tile), 0)
        ImageDraw.Draw(m).ellipse([0, 0, tile - 1, tile - 1], fill=255)
        sheet.paste(maskable, (x, 30), m)
        # 둥근 사각형 (브라우저 설치·바로가기)
        rounded = square(key, tile, emblem_ratio=0.87, radius_ratio=0.22)
        sheet.alpha_composite(rounded, (x, 30 + tile + 20))
        # 실제 크기 favicon (32px)과 2배
        fav = square(key, 32)
        sheet.alpha_composite(fav, (x, tile * 2 + 70))
        sheet.alpha_composite(fav.resize((64, 64), Image.NEAREST), (x + 50, tile * 2 + 54))
        d.text((x + tile - 20, tile * 2 + 70), key, fill=(40, 40, 40, 255))
        square(key, 512, emblem_ratio=0.87, radius_ratio=0.22).save(out_dir / f"icon-{key}.png")
    sheet.save(out_dir / "icon-candidates.png")
    print(out_dir / "icon-candidates.png")


def build():
    icons = ROOT / "public" / "icons"
    icons.mkdir(parents=True, exist_ok=True)
    key = SELECTED
    # any: 둥근 사각형 배경 (브라우저 설치, 바로가기)
    for size in (192, 512):
        square(key, size, emblem_ratio=0.87, radius_ratio=0.22).save(icons / f"icon-{size}.png")
    # maskable: 가장자리까지 배경, 엠블럼은 안전 영역(지름 80%) 안
    for size in (192, 512):
        square(key, size, emblem_ratio=0.62).save(icons / f"maskable-{size}.png")
    # iOS 홈 화면 (iOS가 직접 둥글게 자르므로 사각형 그대로)
    square(key, 180, emblem_ratio=0.87).convert("RGB").save(ROOT / "src" / "app" / "apple-icon.png")
    # 위젯·알림용 단색 실루엣은 Android 쪽에서 만든다
    # favicon.ico (16/32/48)
    fav = square(key, 32)
    fav.save(
        ROOT / "src" / "app" / "favicon.ico",
        sizes=[(16, 16), (32, 32), (48, 48)],
        append_images=[square(key, 16), square(key, 48)],
    )
    print("icons written:", key)


def build_android():
    """android/app/src/main/res 아래 런처·스플래시·위젯 이미지."""
    res = ROOT / "android" / "app" / "src" / "main" / "res"
    emblem = art(SELECTED)
    # 적응형 아이콘 전경: 108dp 캔버스, 엠블럼은 안전 영역(지름 66dp) 안에 들어가게 59% 크기
    for density, canvas, scale in (("mdpi", 108, 2), ("hdpi", 162, 3), ("xhdpi", 216, 4), ("xxhdpi", 324, 6), ("xxxhdpi", 432, 8)):
        d = res / f"mipmap-{density}"
        d.mkdir(parents=True, exist_ok=True)
        big = emblem.resize((N * scale, N * scale), Image.NEAREST)
        fg = Image.new("RGBA", (canvas, canvas), (0, 0, 0, 0))
        off = (canvas - big.width) // 2
        fg.alpha_composite(big, (off, off))
        fg.save(d / "ic_launcher_foreground.png")
        # 테마 아이콘(안드로이드 13+): 모양만 쓰는 단색 실루엣
        mono = Image.new("RGBA", fg.size, (0, 0, 0, 0))
        mono.putalpha(fg.getchannel("A"))
        mono.save(d / "ic_launcher_monochrome.png")
    drawable = res / "drawable"
    drawable.mkdir(parents=True, exist_ok=True)
    # 앱을 열 때 잠깐 보이는 스플래시 그림 (배경색은 colors.xml)
    emblem.resize((N * 8, N * 8), Image.NEAREST).save(drawable / "splash.png")
    # 위젯 머리줄 아이콘
    emblem.resize((N * 3, N * 3), Image.NEAREST).save(drawable / "widget_icon.png")
    print("android icons written:", SELECTED)


if __name__ == "__main__":
    if len(sys.argv) > 2 and sys.argv[1] == "--preview":
        preview(Path(sys.argv[2]))
    else:
        build()
        if (ROOT / "android").exists():
            build_android()
