#!/usr/bin/env python3
"""캐릭터에 장비를 '입힌' 레이어 스프라이트를 만든다.

원본 아이콘(public/assets/sprites/{slot}_{tier}.png)은 상점·장비 목록 아이콘으로 그대로 두고,
캐릭터 위에 겹칠 레이어를 public/assets/sprites/fitted/{gender}/ 에 새로 만든다.

  base.png            — 정리한 캐릭터 (가이드선·흰 테두리 제거, 가운데 정렬)
  {slot}_{tier}.png   — 장비 레이어. 모두 base.png와 같은 정사각형 캔버스라서
                        PixelCharacter는 레이어를 그냥 겹치기만 하면 위치가 맞는다.

장비별 맞춤 방식
  armor  — 캐릭터 옷(셔츠·바지·소매) 영역에 맞춰 늘린 뒤 그 윤곽대로 잘라 낸다
  boots  — 아이콘을 왼발/오른발로 나눠 각 다리 윤곽에 맞춘다
  helmet — 머리 윤곽에 맞추고 얼굴 부분은 뚫어 얼굴이 보이게 한다
  cloak  — 어깨~발목 크기로 몸 뒤에 둔다 (몸에 가려지고 양옆만 보임)
  weapon — 오른손(화면 기준)에 손잡이를 맞추고, 손가락이 손잡이를 감싸도록 손 부분을 비운다
  shield — 왼손(화면 기준)에 맞춘다

새 등급/부위 스프라이트를 추가했거나 원본을 고쳤다면 다시 실행한다:
  python3 scripts/build-fitted-sprites.py
필요: Python 3 + Pillow
"""
from __future__ import annotations

import os
from collections import deque

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "public", "assets", "sprites")
OUT = os.path.join(SRC, "fitted")

GENDERS = ["male", "female"]
TIERS = ["iron", "bronze", "silver", "gold", "platinum", "master", "challenger"]
SLOTS = ["helmet", "armor", "cloak", "weapon", "shield", "boots"]


# ─── 마스크 유틸 (numpy 없이 Pillow + 순수 파이썬) ─────────────────────────
class Mask:
    def __init__(self, w: int, h: int, data: bytearray | None = None):
        self.w, self.h = w, h
        self.d = data if data is not None else bytearray(w * h)

    def get(self, x: int, y: int) -> bool:
        return 0 <= x < self.w and 0 <= y < self.h and self.d[y * self.w + x] != 0

    def set(self, x: int, y: int, v: bool = True) -> None:
        self.d[y * self.w + x] = 1 if v else 0

    def copy(self) -> "Mask":
        return Mask(self.w, self.h, bytearray(self.d))

    def points(self):
        w = self.w
        for i, v in enumerate(self.d):
            if v:
                yield i % w, i // w

    def count(self) -> int:
        return sum(self.d)

    def bbox(self):
        xs, ys = [], []
        for x, y in self.points():
            xs.append(x)
            ys.append(y)
        if not xs:
            return None
        return min(xs), min(ys), max(xs) + 1, max(ys) + 1

    def __and__(self, o: "Mask") -> "Mask":
        return Mask(self.w, self.h, bytearray(a & b for a, b in zip(self.d, o.d)))

    def __or__(self, o: "Mask") -> "Mask":
        return Mask(self.w, self.h, bytearray(a | b for a, b in zip(self.d, o.d)))

    def __sub__(self, o: "Mask") -> "Mask":
        return Mask(self.w, self.h, bytearray(a & (1 - b) for a, b in zip(self.d, o.d)))

    def rows(self, y0: int, y1: int) -> "Mask":
        m = Mask(self.w, self.h)
        for x, y in self.points():
            if y0 <= y < y1:
                m.set(x, y)
        return m


def mask_from(img: Image.Image, pred) -> Mask:
    w, h = img.size
    px = img.load()
    m = Mask(w, h)
    for y in range(h):
        for x in range(w):
            if pred(*px[x, y]):
                m.set(x, y)
    return m


N8 = [(-1, -1), (0, -1), (1, -1), (-1, 0), (1, 0), (-1, 1), (0, 1), (1, 1)]
N4 = [(0, -1), (-1, 0), (1, 0), (0, 1)]


def erode(m: Mask, nb=N8) -> Mask:
    r = Mask(m.w, m.h)
    for x, y in m.points():
        if all(m.get(x + dx, y + dy) for dx, dy in nb):
            r.set(x, y)
    return r


def dilate(m: Mask, nb=N8, times: int = 1) -> Mask:
    r = m
    for _ in range(times):
        n = r.copy()
        for x, y in r.points():
            for dx, dy in nb:
                if 0 <= x + dx < m.w and 0 <= y + dy < m.h:
                    n.set(x + dx, y + dy)
        r = n
    return r


def components(m: Mask, nb=N8) -> list[Mask]:
    seen = Mask(m.w, m.h)
    comps = []
    for sx, sy in m.points():
        if seen.get(sx, sy):
            continue
        c = Mask(m.w, m.h)
        q = deque([(sx, sy)])
        seen.set(sx, sy)
        while q:
            x, y = q.popleft()
            c.set(x, y)
            for dx, dy in nb:
                nx, ny = x + dx, y + dy
                if m.get(nx, ny) and not seen.get(nx, ny):
                    seen.set(nx, ny)
                    q.append((nx, ny))
        comps.append(c)
    comps.sort(key=lambda c: -c.count())
    return comps


def fill_holes(m: Mask) -> Mask:
    """테두리에서 닿지 않는 빈 칸을 채운다."""
    outside = Mask(m.w, m.h)
    q = deque()
    for x in range(m.w):
        for y in (0, m.h - 1):
            if not m.get(x, y) and not outside.get(x, y):
                outside.set(x, y)
                q.append((x, y))
    for y in range(m.h):
        for x in (0, m.w - 1):
            if not m.get(x, y) and not outside.get(x, y):
                outside.set(x, y)
                q.append((x, y))
    while q:
        x, y = q.popleft()
        for dx, dy in N4:
            nx, ny = x + dx, y + dy
            if 0 <= nx < m.w and 0 <= ny < m.h and not m.get(nx, ny) and not outside.get(nx, ny):
                outside.set(nx, ny)
                q.append((nx, ny))
    return Mask(m.w, m.h, bytearray(1 - v for v in outside.d))


# ─── 색 분류 ─────────────────────────────────────────────────────────────
def is_skin(r, g, b, a=255):
    return a > 0 and r >= 170 and g >= 110 and r > g > b and r - b >= 45


def is_cloth(r, g, b, a=255):
    """셔츠·바지 — 채도가 낮은 밝은 회색/흰색."""
    return a > 0 and min(r, g, b) >= 120 and max(r, g, b) - min(r, g, b) <= 28


def is_halo(r, g, b, a=255):
    """배경 제거 때 남은 흰 테두리."""
    return a > 0 and min(r, g, b) >= 0xE0 and max(r, g, b) - min(r, g, b) <= 24


# ─── 1. 캐릭터 정리 ───────────────────────────────────────────────────────
CANVAS = 144                     # 모든 레이어 공통 정사각형 캔버스 (px)
CLOTH_FILL = (240, 240, 238, 255)  # 비어 있던 셔츠·바지 안쪽을 채울 색


def clean_character(img: Image.Image) -> tuple[Image.Image, Mask]:
    """가이드선·흰 테두리를 지우고, 비어 있는 옷 안쪽을 채운 뒤 캔버스 가운데에 놓는다."""
    img = img.convert("RGBA")
    m0 = mask_from(img, lambda r, g, b, a: a > 0)
    # 2px 이하 두께의 가이드선 제거 (열기 연산) → 가장 큰 덩어리만 남김
    opened = dilate(erode(m0)) & m0
    body = components(opened)[0]
    # 윤곽에 붙은 흰 테두리 2겹 제거
    px = img.load()
    for _ in range(2):
        inner = erode(body, N4)
        for x, y in list((body - inner).points()):
            if is_halo(*px[x, y]):
                body.set(x, y, False)
        body = components(body)[0]

    # 원본은 셔츠·바지 안쪽이 투명해서 배경색이 비친다 (다크모드에서 옷이 검게 보임) → 채운다
    holes = fill_holes(body) - body
    fill = Mask(body.w, body.h)
    for c in components(holes, N4):
        if c.count() >= 40:  # 머리카락-팔 사이 같은 작은 틈은 그대로 둔다
            fill = fill | c

    x0, y0, x1, y1 = body.bbox()
    ox = (CANVAS - (x1 - x0)) // 2 - x0
    oy = (CANVAS - 2) - y1
    out = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    op = out.load()
    moved = Mask(CANVAS, CANVAS)
    for x, y in body.points():
        op[x + ox, y + oy] = px[x, y]
        moved.set(x + ox, y + oy)
    for x, y in fill.points():
        op[x + ox, y + oy] = CLOTH_FILL
        moved.set(x + ox, y + oy)
    return out, moved


def clean_icon(img: Image.Image) -> Image.Image:
    """아이콘 가장자리에 붙은 가이드선(긴 회색 직선)과 자잘한 점을 지우고 내용 크기로 자른다."""
    img = img.convert("RGBA")
    w, h = img.size
    px = img.load()

    def gray(p):
        r, g, b, a = p
        return a > 0 and max(r, g, b) - min(r, g, b) <= 16 and 140 <= r <= 240

    kill = []
    for y in range(h):
        if not (y <= 1 or y >= h - 8):
            continue
        # 가이드선이 아이콘에 가려 여러 토막으로 끊겨 있을 수 있어 토막을 모두 모은다
        runs, x = [], 0
        while x < w:
            if gray(px[x, y]):
                s = x
                while x < w and gray(px[x, y]):
                    x += 1
                if x - s >= 3:
                    runs.append((s, x))
            else:
                x += 1
        if max((e - s for s, e in runs), default=0) >= w * 0.4 or sum(e - s for s, e in runs) >= w * 0.5:
            for s, e in runs:
                kill += [(i, y) for i in range(s, e)]
    for x in range(w):
        if not (x <= 5 or x >= w - 6):
            continue
        y = 0
        while y < h:
            if gray(px[x, y]):
                s = y
                while y < h and gray(px[x, y]):
                    y += 1
                if y - s >= h * 0.4:
                    kill += [(x, i) for i in range(s, y)]
            else:
                y += 1
    for x, y in kill:
        px[x, y] = (0, 0, 0, 0)
    m = mask_from(img, lambda r, g, b, a: a > 0)
    for c in components(m):
        if c.count() < 10:
            for x, y in c.points():
                px[x, y] = (0, 0, 0, 0)
                m.set(x, y, False)
    # 배경 제거 때 밝은 하이라이트까지 지워져 생긴 작은 구멍을 주변 색으로 메운다
    # (구멍으로 머리카락·피부가 비쳐 보이는 문제). 부츠 사이 같은 큰 틈은 그대로 둔다.
    holes = fill_holes(m) - m
    small = Mask(w, h)
    for c in components(holes, N4):
        if c.count() <= w * h * 0.03:
            small = small | c
    _fill_from_neighbors(px, small, w, h)
    return img.crop(img.getbbox())


def _fill_from_neighbors(px, region: Mask, w: int, h: int, rounds: int = 8) -> None:
    for _ in range(rounds):
        todo = [(x, y) for x, y in region.points() if px[x, y][3] == 0]
        if not todo:
            return
        for x, y in todo:
            for dx, dy in N4:
                nx, ny = x + dx, y + dy
                if 0 <= nx < w and 0 <= ny < h and px[nx, ny][3]:
                    px[x, y] = px[nx, ny]
                    break


# ─── 2. 해부학 기준점 ─────────────────────────────────────────────────────
class Anatomy:
    pass


def analyze(base: Image.Image, body: Mask) -> Anatomy:
    x0, top, x1, bottom = body.bbox()
    a = Anatomy()
    a.top, a.bottom = top, bottom
    a.cx = (x0 + x1) // 2
    a.body = body
    a.skin = mask_from(base, is_skin) & body
    a.cloth = mask_from(base, is_cloth) & body

    # 목: 머리 아래에서 가운데 열에 옷 색이 처음 나오는 줄
    a.neck = next(
        y for y in range(top + 30, bottom)
        if sum(1 for x in range(a.cx - 6, a.cx + 7) if a.cloth.get(x, y)) >= 4
    )
    # 다리 사이: 가운데 근처에서 바닥부터 위로 가장 길게 비어 있는 열
    best = (0, a.cx, bottom)
    for x in range(a.cx - 8, a.cx + 9):
        y = bottom - 1
        while y > a.neck and not body.get(x, y):
            y -= 1
        if bottom - 1 - y > best[0]:
            best = (bottom - 1 - y, x, y + 1)
    _, a.crotch_x, a.leg_top = best

    # 손: 몸통 줄(목~다리 시작)에 있는 피부 덩어리 중 왼쪽/오른쪽 끝
    hands = [c for c in components(a.skin.rows(a.neck, a.leg_top + 2)) if c.count() >= 12]
    hands.sort(key=lambda c: c.bbox()[0])
    a.hand_l, a.hand_r = hands[0], hands[-1]

    # 다리: 가랑이 기준 왼쪽/오른쪽
    legs = body.rows(a.leg_top - 1, bottom)
    a.leg_l = Mask(body.w, body.h)
    a.leg_r = Mask(body.w, body.h)
    for x, y in legs.points():
        (a.leg_l if x < a.crotch_x else a.leg_r).set(x, y)

    # 얼굴: 머리 줄의 피부를 구멍까지 채운 영역(눈·입 포함). 한쪽 귀만 붙는 경우가 있어
    # 좌우 대칭으로 겹치는 부분만 남긴다.
    face = components(fill_holes(a.skin.rows(top, a.neck)))[0]
    fx0, _, fx1, _ = face.bbox()
    mid = (fx0 + fx1 - 1) / 2
    sym = Mask(body.w, body.h)
    for x, y in face.points():
        if face.get(int(round(2 * mid - x)), y):
            sym.set(x, y)
    a.face = sym
    # 머리 윗부분(얼굴 위) 너비 = 투구 너비 기준
    fy0 = a.face.bbox()[1]
    hx = [x for x, y in body.points() if top <= y < fy0]
    a.head_x0, a.head_x1 = min(hx), max(hx) + 1
    return a


# ─── 3. 장비 레이어 ───────────────────────────────────────────────────────
OUTLINE = (28, 22, 20, 255)


def resize(icon: Image.Image, w: int, h: int) -> Image.Image:
    """픽셀아트 축소: LANCZOS 후 알파를 0/255로 잘라 테두리를 또렷하게."""
    r = icon.resize((max(1, w), max(1, h)), Image.LANCZOS)
    px = r.load()
    for y in range(r.height):
        for x in range(r.width):
            p = px[x, y]
            px[x, y] = (p[0], p[1], p[2], 255 if p[3] >= 128 else 0)
    return r


def blank() -> Image.Image:
    return Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))


def clip(layer: Image.Image, keep: Mask) -> Image.Image:
    px = layer.load()
    for y in range(CANVAS):
        for x in range(CANVAS):
            if px[x, y][3] and not keep.get(x, y):
                px[x, y] = (0, 0, 0, 0)
    return layer


def alpha_mask(layer: Image.Image) -> Mask:
    return mask_from(layer, lambda r, g, b, a: a > 0)


def outline_inside(layer: Image.Image) -> Image.Image:
    """잘라 낸 가장자리에 1px 윤곽선을 그려 옷처럼 보이게 한다."""
    m = alpha_mask(layer)
    edge = m - erode(m, N4)
    px = layer.load()
    for x, y in edge.points():
        px[x, y] = OUTLINE
    return layer


def fill_gaps(layer: Image.Image, region: Mask) -> Image.Image:
    """아이콘의 투명한 틈(목 구멍 등)이 옷 영역 안에 생기면 가까운 색으로 메운다."""
    _fill_from_neighbors(layer.load(), region, CANVAS, CANVAS, rounds=6)
    return layer


def split_pair(icon: Image.Image) -> tuple[Image.Image, Image.Image]:
    """부츠 아이콘(한 켤레)을 왼쪽/오른쪽 한 짝씩 나눈다."""
    w, h = icon.size
    px = icon.load()
    cols = [sum(1 for y in range(h) if px[x, y][3]) for x in range(w)]
    mid = min(range(w // 3, 2 * w // 3), key=lambda x: (cols[x], abs(x - w // 2)))
    left = icon.crop((0, 0, mid, h))
    right = icon.crop((mid, 0, w, h))
    return left.crop(left.getbbox()), right.crop(right.getbbox())


def build_armor(a: Anatomy, icon: Image.Image) -> Image.Image:
    # 옷(셔츠·소매·바지) 영역 그대로 — 손·머리카락은 빠지므로 그 위로 보인다
    region = a.cloth_or_fill.rows(a.neck - 1, a.leg_top + 1)
    # 바지 가랑이의 어두운 점까지 덮는다
    for y in range(a.leg_top - 4, a.leg_top + 1):
        for x in range(a.crotch_x - 3, a.crotch_x + 4):
            if a.body.get(x, y) and not a.skin.get(x, y):
                region.set(x, y)
    x0, y0, x1, y1 = region.bbox()
    layer = blank()
    layer.alpha_composite(resize(icon, x1 - x0, y1 - y0), (x0, y0))
    fill_gaps(layer, region)
    return outline_inside(clip(layer, region))


def fit_rows(part: Image.Image, region: Mask) -> Image.Image:
    """part를 region 높이에 맞춘 뒤, 줄마다 아이콘의 가로 범위를 region의 가로 범위로 늘려 붙인다.
    옆에서 본 부츠(발등이 한쪽으로 튀어나온 모양)를 정면 다리 윤곽에 빈틈 없이 입히기 위함."""
    x0, y0, x1, y1 = region.bbox()
    src = resize(part, part.width, y1 - y0)
    sp = src.load()
    spans = []
    for y in range(src.height):
        xs = [x for x in range(src.width) if sp[x, y][3]]
        spans.append((min(xs), max(xs) + 1) if xs else None)
    layer = blank()
    lp = layer.load()
    for y in range(y0, y1):
        row = [x for x in range(x0, x1) if region.get(x, y)]
        if not row:
            continue
        rx0, rx1 = min(row), max(row) + 1
        sy = y - y0
        k = 0
        while spans[sy] is None and k < src.height:  # 비어 있는 줄은 가까운 줄을 쓴다
            k += 1
            sy = min(src.height - 1, max(0, (y - y0) + (k if k % 2 else -k)))
        if spans[sy] is None:
            continue
        sx0, sx1 = spans[sy]
        for x in row:
            u = sx0 + int((x - rx0 + 0.5) * (sx1 - sx0) / (rx1 - rx0))
            p = sp[min(u, sx1 - 1), sy]
            if p[3]:
                lp[x, y] = p
    return layer


def build_boots(a: Anatomy, icon: Image.Image) -> Image.Image:
    # 아이콘의 두 짝이 겹쳐 그려진 등급(iron·master)이 있어 오른짝 하나만 쓰고 왼발은 좌우 반전한다
    _, right = split_pair(icon)
    left = right.transpose(Image.FLIP_LEFT_RIGHT)
    layer = blank()
    for leg, part in ((a.leg_l, left), (a.leg_r, right)):
        layer.alpha_composite(fit_rows(part, dilate(leg, [(-1, 0), (1, 0)])))
    return outline_inside(layer)


def build_helmet(a: Anatomy, icon: Image.Image) -> Image.Image:
    w = (a.head_x1 - a.head_x0) + 6
    h = round(w * icon.height / icon.width)
    x0 = (a.head_x0 + a.head_x1) // 2 - w // 2
    y0 = a.top - 4
    layer = blank()
    layer.alpha_composite(resize(icon, w, h), (x0, y0))
    keep = Mask(CANVAS, CANVAS, bytearray([1]) * (CANVAS * CANVAS)).rows(0, a.neck) - a.face
    return outline_inside(clip(layer, keep))


def build_cloak(a: Anatomy, icon: Image.Image) -> Image.Image:
    # 몸(팔 포함) 너비보다 양옆으로 넓게, 어깨부터 발목까지. 몸 뒤에 깔리므로 양옆·다리 사이로 보인다
    x0, _, x1, _ = a.body.rows(a.neck, a.leg_top).bbox()
    w = (x1 - x0) + 12
    y0 = a.neck - 8
    h = (a.bottom - 5) - y0
    layer = blank()
    layer.alpha_composite(resize(icon, w, h), ((x0 + x1) // 2 - w // 2, y0))
    return layer


def build_weapon(a: Anatomy, icon: Image.Image) -> Image.Image:
    # 칼은 손잡이가 왼쪽 아래, 날이 오른쪽 위. 손잡이(아이콘의 약 15%, 85% 지점)를 오른손 중앙에 맞춘다.
    w = round((a.body.bbox()[2] - a.body.bbox()[0]) * 0.72)
    h = round(w * icon.height / icon.width)
    hx0, hy0, hx1, hy1 = a.hand_r.bbox()
    gx, gy = (hx0 + hx1) // 2, (hy0 + hy1) // 2
    layer = blank()
    layer.alpha_composite(resize(icon, w, h), (gx - round(w * 0.15), gy - round(h * 0.85)))
    # 손가락이 손잡이를 감싸 보이도록 손 부분은 비운다
    hand = a.hand_r
    px = layer.load()
    for x, y in hand.points():
        px[x, y] = (0, 0, 0, 0)
    return layer


def build_shield(a: Anatomy, icon: Image.Image) -> Image.Image:
    h = round((a.bottom - a.top) * 0.30)
    w = round(h * icon.width / icon.height)
    hx0, hy0, hx1, hy1 = a.hand_l.bbox()
    cx, cy = (hx0 + hx1) // 2 - 3, (hy0 + hy1) // 2 - 2
    layer = blank()
    layer.alpha_composite(resize(icon, w, h), (cx - w // 2, cy - h // 2))
    return layer


BUILDERS = {
    "armor": build_armor, "boots": build_boots, "helmet": build_helmet,
    "cloak": build_cloak, "weapon": build_weapon, "shield": build_shield,
}


def main(debug_dir: str | None = None) -> None:
    for g in GENDERS:
        base, body = clean_character(Image.open(os.path.join(SRC, f"char_{g}.png")))
        a = analyze(base, body)
        a.cloth_or_fill = a.cloth | (mask_from(base, lambda r, g_, b, al: (r, g_, b, al) == CLOTH_FILL))
        out_dir = os.path.join(OUT, g)
        os.makedirs(out_dir, exist_ok=True)
        base.save(os.path.join(out_dir, "base.png"), optimize=True)
        print(f"{g}: neck={a.neck} leg_top={a.leg_top} crotch_x={a.crotch_x} "
              f"hand_l={a.hand_l.bbox()} hand_r={a.hand_r.bbox()} face={a.face.bbox()}")
        for slot in SLOTS:
            for tier in TIERS:
                icon = clean_icon(Image.open(os.path.join(SRC, f"{slot}_{tier}.png")))
                BUILDERS[slot](a, icon).save(os.path.join(out_dir, f"{slot}_{tier}.png"), optimize=True)
    print("done →", os.path.relpath(OUT, ROOT))


if __name__ == "__main__":
    main()
