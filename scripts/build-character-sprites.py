"""북 퀘스트 캐릭터 및 장비 스프라이트 생성기.

모든 그림을 코드로 직접 찍는다(외부 원본 이미지 없음). 등급 색·모양을 바꾸려면 PALETTES와 부위별 함수를 고친다.
실행 (저장소 루트에서):
  python3 scripts/build-character-sprites.py --out public/assets/sprites [--preview /tmp/sprite-previews]
결과:
  <out>/character/base_male.png, base_female.png, {slot}_{tier}.png  — 72×72, 남녀 공용 장비, 같은 몸 틀 기준
  <out>/icons/{slot}_{tier}.png                                       — 32×32 상점·장비 목록 아이콘
  --preview: 등급 전체·아이콘·혼합 착용 비교 시트 (커밋하지 않는다)
실행하면 크기·투명도(0/255만) 검사와 등급 간 색 차이(ΔE) 표를 출력한다.
"""
import argparse
import random
from itertools import combinations
from math import dist
from pathlib import Path
from PIL import Image, ImageDraw, ImageColor, ImageStat

# 배지 고정색, 금속 5단계(그림자부터 반사광), 천과 보석 4단계
PALETTES = {
    'iron': ('#9E9E9E', '343339 494A50 56565A 88898B BDBBB4', '43291F 74412B B47142 F0BB80'),
    'bronze': ('#BC8F5A', '763424 A74A28 DC8641 F29C62 FFDBA1', '203435 325957 D74B36 FFAE73'),
    'silver': ('#90A4AE', '576D91 95AEC9 E2EFF9 F6FCFF FFFFFF', '172645 304B86 649BE8 D5FCFF'),
    'gold': ('#FFB300', '91451D D97A11 FFB300 FFDC59 FFF5B4', '233E35 356143 609547 B3D95B'),
    'platinum': ('#29B6F6', '10578F 138CCF 29B6F6 81EAFF F3FFFF', '064657 008E98 36EADB FFFFFF'),
    'master': ('#AB47BC', '452066 762997 9833B5 D580FA FFDFFF', '24143E 482275 EF79FF FFF1FD'),
    'challenger': ('#EF5350', '751627 B51E32 EB2347 FF7352 FFD474', '4D101D 99172B FF930C FFFF85'),
}
COMMON = ('3A2A1F 522C23 80412B AD5C35 DF9050 C77A51 F4AA77 FFCFA1 FFEBBF '
          'AF805B DEB986 FFE7B7 FFF8DF 586577 A1BACA E1F4F2 FFFFFF F48A70 BD4330')
TIERS = list(PALETTES)
SLOTS = ['helmet','armor','cloak','weapon','shield','boots']
ORDER = ['cloak','base','boots','armor','helmet','shield','weapon']
BACKGROUNDS = ['#F5F2ED','#242B24']


def select(tier):
    global colors, rank
    rank = TIERS.index(tier)
    _, metal, cloth = PALETTES[tier]
    # 공통색은 외곽선, 머리, 피부, 종이, 칼날, 볼과 책갈피 순서
    values = (COMMON + ' ' + metal + ' ' + cloth).split()
    colors = dict(zip('kABCDEFGHIJKLMNPQRSabcdefghi', ['#'+v for v in values]))
    if rank != 2:
        colors.update(N=colors['b'], P=colors['d'])


def crest(x, y, span):
    # 상위 장식은 칼날을 가리지 않도록 투구 너비 안쪽에 배치한다.
    if rank == 0:
        box_fill('B', x-2,y,x+2,y+6,0,True)
        for offset in (-8,0,8):
            gem(x+offset,y+10+abs(offset)//2)
        return
    if rank in (1,3):
        leaf(x+1,y)
    if rank == 2:
        for side in (-1,1):
            line('Q',x+side*6,y+2,x+side*10,y+6)
            line('Q',x+side*9,y+2,x+side*11,y+4)
    if rank >= 4:
        for side in (-1,1):
            edge = x+side*span
            if rank == 6:
                polygon('b',edge-side*9,y+7,edge-side*5,y+1,edge-side*4,y+4,
                        edge-side,y-5,edge,y+2,edge+side,y+6,edge-side*2,y+10)
                polygon('h',edge-side*7,y+7,edge-side,y+1,edge-side*2,y+5,
                        edge,y+4,edge-side*2,y+8,outline=False)
            elif rank == 5:
                polygon('a',edge-side*7,y+5,edge-side*2,y+1,edge,y-6,
                        edge+side,y+3,edge-side*3,y+10)
                line('d',edge,y-3,edge-side,y+2,edge-side*5,y+5)
            else:
                tip = edge-side*2
                polygon('h',tip-side*8,y+5,tip,y-5,tip-side,y+2,
                        tip+side*2,y,tip,y+8,tip-side*4,y+10)
                line('i',tip-side*5,y+6,tip-side*2,y+1)
        if rank == 6:
            polygon('c',x-7,y+6,x-5,y-2,x-3,y+1,x,y-7,x+4,y+1,x+6,y-1,x+6,y+6)
            polygon('h',x-4,y+5,x,y-4,x+1,y+2,x+4,y,x+3,y+6,outline=False)
            line('i',x-1,y+4,x,y)
        if rank == 4:
            polygon('h',x-5,y+4,x,y-7,x+5,y+4,x,y+9)
            polygon('i',x-2,y+4,x,y-3,x+1,y+5,x,y+7,outline=False)
    gem(x,y+8)


def chest_detail(x,y):
    if rank == 0:
        line('A',x-7,y-3,x+6,y+4)
        line('B',x-7,y-2,x+5,y+4)
    elif rank >= 4:
        polygon('g',x-4,y-2,x,y,x+4,y-2,x,y+4)
        line('i',x,y,x,y+2)


def shield_detail():
    if rank == 6:
        polygon('h',13,45,14,39,16,41,19,36,20,42,23,39,23,45)
    if rank >= 4:
        for x in (8,28):
            polygon('c',x-2,49,x,41,x+2,49,x,54)
            line('i',x,45,x,50)
        gem(18,42)


## 한 번에 한 레이어만 그린다. 좌표는 양 끝을 포함한다.
def start(n=72):
    global canvas, pen
    canvas = Image.new('RGBA', (n, n))
    pen = ImageDraw.Draw(canvas)

def polygon(c, *xy, outline=True):
    pen.polygon(xy, colors[c], colors['k'] if outline else None)

def line(c, *xy):
    pen.line(xy, colors[c])

def box_fill(c, x, y, u, v, radius=0, outline=False):
    pen.rounded_rectangle((x, y, u, v), radius, colors[c], colors['k'] if outline else None)

def gem(x, y):
    box_fill('b', x - 3, y - 3, x + 3, y + 3, 3, True)
    box_fill('h', x - 2, y - 2, x + 1, y + 1, 2)
    box_fill('i', x - 1, y - 1, x, y)

def leaf(x, y):
    polygon('h', x, y, x - 5, y - 1, x - 7, y - 6, x - 3, y - 6, x, y - 3)
    line('i', x - 5, y - 5, x - 2, y - 3)
    polygon('g', x, y, x + 1, y - 4, x + 6, y - 5, x + 5, y - 1)
    line('i', x + 2, y - 2, x + 4, y - 3)

def boot(x, y, s, metal):
    (a, b, c, h) = 'abcd' if metal else 'AABC'

    def box(col, left, top, right, bot, radius=0, outline=False):
        (u, v) = sorted((x + s * left, x + s * right))
        box_fill(col, u, y + top, v, y + bot, radius, outline)
    box(a, -4, 0, 4, 10, 2, True)
    box(c, -2, 2, 3, 8)
    box(b, -4, 6, 6, 12, 3, True)
    box(c, -2, 7, 5, 10, 2)
    box(h, 0, 7, 3, 8, 1)
    box(b, -5, 0, 5, 5, 2, True)
    box(c, -4, 1, 3, 3, 1)
    box(h, -3, 1, 0, 2)
    if metal:
        box('e', -2, 1, -1, 1)
        box('g', -3, 4, 3, 4)
        if rank >= 4:
            box('i', 1, 2, 2, 4)

def belt():
    box_fill('B', 24, 49, 43, 53, 1, True)
    line('C', 25, 50, 42, 50)
    box_fill('c', 30, 48, 37, 54, 1, True)
    box_fill('A', 32, 50, 35, 52)
    line('e', 31, 49, 35, 49)

def fist(x, y):
    box_fill('F', x - 4, y - 4, x + 4, y + 4, 4, True)
    box_fill('G', x - 3, y - 3, x + 2, y + 2, 3)
    line('H', x - 2, y - 2, x, y - 2)
    line('E', x - 2, y, x - 1, y + 1, x + 1, y + 1)

## 기본 몸체와 표정은 모든 장비의 공통 기준이다.
def base(female):
    if female:
        box_fill('A', 16, 20, 51, 50, 10, True)
        for x in (8, 45):
            box_fill('B', x, 29, x + 14, 58, 6, True)
            strand = x+3 if x==8 else x+11
            line('D',strand,35,strand,43)
            line('D',strand,46,strand,48)
            box_fill('C', x + 5, 34, x + 8, 51, 2)
    box_fill('A', 23, 51, 44, 62, 3, True)
    for (x, s) in [(27, -1), (40, 1)]:
        boot(x, 56, s, False)
    polygon('J', 25, 38, 42, 38, 46, 57, 21, 57)
    box_fill('L', 26, 39, 40, 55)
    line('K', 28, 53, 27, 56)
    for x in (16, 40):
        box_fill('J', x, 39, x + 11, 49, 4, True)
        box_fill('L', x + 2, 40, x + 9, 46, 3)
    line('B', 31, 41, 36, 44)
    line('B', 36, 41, 31, 44)
    belt()
    for x in (18, 49):
        fist(x, 50)
    box_fill('A', 16, 9, 51, 37, 13, True)
    for x in (15, 46):
        box_fill('F', x, 26, x + 6, 33, 3, True)
    box_fill('F', 19, 14, 48, 40, 11, True)
    box_fill('G', 20, 18, 46, 38, 10)
    for x in (26, 39):
        box_fill('k', x, 27, x + 2, 32, 1)
        line('Q', x, 28, x, 28)
        if female:
            line('k', x - 1, 27, x + 2, 27)
    for x in (22, 40):
        box_fill('R', x, 33, x + 4, 34, 1)
    line('k', 32, 34, 33, 35, 35, 35, 36, 34)
    face = canvas.copy()
    box_fill('B', 16, 8, 51, 25, 9, True)
    canvas.paste(face.crop((20, 20, 48, 26)), (20, 20))
    box_fill('C', 18, 10, 47, 22, 7)
    if female:
        polygon('B', 16, 19, 25, 10, 43, 14, 51, 21, 49, 29, 42, 19, 31, 26, 32, 21, 20, 28, 16, 27)
        line('C', 18, 22, 29, 16, 39, 16)
    else:
        polygon('B', 16, 19, 26, 14, 44, 15, 51, 21, 49, 29, 42, 20, 39, 24, 37, 21, 30, 27, 30, 22, 22, 25, 20, 30, 15, 23, 13, 21)
        polygon('C', 24, 13, 22, 6, 32, 9, 39, 5, 40, 10, 46, 12, outline=False)
        line('k', 24, 10, 22, 6, 32, 9, 39, 5, 40, 9)
    polygon('C', 17, 21, 26, 15, 39, 15, 34, 19, 31, 23, 31, 19, 22, 23, outline=False)
    box_fill('D', 22, 14, 27, 15, 1)
    box_fill('D', 29, 12, 31, 13)

def helmet():
    box_fill('b', 13, 6, 54, 27, 12, True)
    box_fill('c', 15, 7, 51, 24, 12)
    box_fill('d', 19, 9, 35, 18, 7)
    box_fill('e', 23, 11, 28, 13, 2)
    pen.polygon((16, 24, 33, 16, 51, 24, 51, 28, 16, 28), fill=(0, 0, 0, 0))
    for x in (14, 47):
        box_fill('b', x, 21, x + 6, 35, 2, True)
        box_fill('c', x + 1, 23, x + 4, 33)
        line('d', x + 1, 24, x + 1, 32)
    polygon('c', 13, 21, 33, 11, 54, 21, 54, 29, 33, 19, 13, 29)
    line('e', 14, 21, 33, 12, 53, 21)
    line('a', 14, 27, 33, 18, 53, 27)
    for x in (18, 23, 28, 38, 43, 48):
        y = 15 + abs(x - 33) // 2
        box_fill('a', x, y, x + 1, y + 2)
    crest(33, 7, 20)
    for x in (16, 51):
        gem(x, 26)

def armor():
    for x in (15, 40):
        box_fill('b', x, 39, x + 12, 46, 3, True)
        box_fill('c', x + 1, 40, x + 10, 44, 3)
        box_fill('d', x + 2, 40, x + 7, 42, 2)
        line('e', x + 3, 40, x + 6, 40)
    polygon('b', 24, 40, 43, 40, 42, 49, 46, 57, 21, 57, 25, 49)
    polygon('c', 25, 41, 41, 41, 40, 48, 44, 55, 23, 55, 26, 48, outline=False)
    line('e', 25, 42, 33, 45, 42, 42)
    box_fill('d', 26, 44, 30, 47, 1)
    chest_detail(33, 44)
    belt()
    polygon('g', 29, 53, 38, 53, 38, 59, 34, 62, 29, 59)
    line('d', 31, 55, 34, 58, 36, 55)

def cloak():
    polygon('f', 9, 63, 10, 39, 22, 35, 45, 35, 57, 39, 58, 63, 51, 66, 33, 62, 19, 66)
    for (x, s) in [(10, 1), (57, -1)]:
        polygon('g', x, 62, x + s * 4, 43, x + s * 9, 42, x + s * 6, 64, outline=False)
        line('d', x, 62, x + s * 5, 64)
        gem(x + s * 2, 39)

def shield():
    polygon('b', 6, 44, 18, 39, 30, 44, 29, 55, 25, 61, 18, 66, 11, 61, 7, 55)
    line('e', 7, 44, 18, 40, 29, 44)
    line('c', 7, 45, 8, 55, 12, 60, 18, 64, 24, 60, 28, 55, 29, 45)
    polygon('g', 8, 46, 18, 42, 28, 46, 27, 55, 24, 59, 18, 63, 12, 59, 9, 55)
    shield_detail()
    line('h', 9, 46, 18, 43, 26, 46)
    polygon('J', 10, 47, 16, 47, 18, 48, 20, 47, 26, 47, 26, 56, 21, 56, 18, 58, 15, 56, 10, 56)
    for x in (11, 19):
        box_fill('L', x, 48, x + 5, 54)
        line('J', x + 1, 50, x + 4, 50)
        line('J', x + 1, 52, x + 3, 52)
    line('S', 20, 54, 20, 58)
    line('d', 16, 59, 18, 61, 20, 59)

def weapon():
    polygon('N', 49, 43, 61, 22, 69, 18, 68, 27, 55, 46)
    polygon('P', 50, 43, 62, 22, 68, 19, 53, 44, outline=False)
    if rank == 6:
        polygon('h',55,41,56,33,57,36,64,28,61,36,59,36)
    line('Q', 51, 42, 62, 23, 67, 20)
    polygon('B', 43, 56, 52, 41, 55, 43, 46, 58)
    polygon('B',41,59,46,51,49,53,44,61)
    gem(42, 60)
    line('D',44,56,46,57)
    line('k', 42, 57, 45, 53)
    polygon('c', 46, 40, 48, 38, 60, 46, 59, 49, 56, 48, 46, 42)
    line('e', 47, 40, 58, 47)
    gem(53, 44)
    box_fill('g', 52, 43, 54, 45, 1)
    fist(49, 50)
    line('A', 46, 53, 48, 50, 51, 50)
    line('H', 47, 49, 50, 49)

def boots():
    boot(27, 56, -1, True)
    boot(40, 56, 1, True)

## 방패와 장화는 원본 픽셀을 그대로 중앙 정렬한다.
def icon(slot):
    start(32)
    if slot == cloak:
        polygon('f', 2, 26, 6, 7, 12, 4, 19, 4, 25, 7, 29, 26, 23, 29, 16, 26, 9, 29)
        polygon('g', 3, 25, 7, 8, 13, 9, 8, 27, outline=False)
        polygon('g', 19, 9, 24, 8, 28, 25, 23, 27, outline=False)
        line('d', 3, 25, 8, 27, 16, 24, 23, 27, 28, 25)
        polygon('h', 5, 10, 9, 4, 15, 8, 22, 4, 26, 10, 16, 14)
        gem(16, 11)
    elif slot == helmet:
        box_fill('b', 3, 7, 28, 27, 7, True)
        box_fill('c', 4, 8, 26, 23, 7)
        box_fill('d', 7, 9, 16, 15, 4)
        pen.polygon((8, 21, 15, 16, 23, 21, 23, 30, 8, 30), fill=(0, 0, 0, 0))
        polygon('c', 2, 16, 15, 10, 29, 16, 29, 23, 15, 17, 2, 23)
        line('e', 3, 16, 15, 11, 28, 16)
        for x in (8, 12, 18, 22):
            y = 13 + abs(x - 15) // 2
            box_fill('a', x, y, x + 1, y + 2)
        gem(5, 22)
        gem(26, 22)
        crest(15, 8, 13)
    elif slot == armor:
        for x in (2, 19):
            box_fill('b', x, 6, x + 10, 15, 4, True)
            box_fill('c', x + 1, 7, x + 9, 12, 3)
            box_fill('e', x + 3, 8, x + 6, 9)
        polygon('c', 8, 6, 15, 9, 23, 6, 22, 19, 26, 26, 5, 26, 9, 19)
        line('e', 9, 10, 15, 13, 22, 10)
        line('b', 9, 15, 15, 18, 22, 15)
        chest_detail(15, 14)
        box_fill('B', 8, 18, 23, 21, 1, True)
        polygon('g', 12, 21, 19, 21, 19, 27, 16, 30, 12, 27)
        gem(16, 20)
    elif slot == weapon:
        polygon('N', 8, 20, 23, 4, 30, 1, 28, 9, 12, 24)
        polygon('P', 9, 20, 24, 4, 29, 2, 11, 22, outline=False)
        line('Q', 10, 20, 26, 4)
        polygon('B', 2, 27, 9, 20, 12, 23, 5, 30)
        gem(4, 27)
        polygon('c', 4, 17, 6, 15, 17, 26, 15, 28)
        gem(10, 21)
        box_fill('g', 9, 20, 11, 22)
    else:
        start()
        slot()
        a = canvas.crop(canvas.getbbox())
        start(32)
        canvas.alpha_composite(a, ((32 - a.width) // 2, (32 - a.height) // 2))

def compose(layers, gender, equipment):
    result = Image.new('RGBA',(72,72))
    for slot in ORDER:
        tier = gender if slot == 'base' else equipment.get(slot)
        if tier:
            result.alpha_composite(layers[slot,tier])
    return result


def sheet(path, rows, labels, size):
    # 각 행마다 확대 배율을 지정하고 배경만 바꿔 두 번 그린다.
    width = len(labels)*size*2
    height = 22 + sum(size*scale for scale, row in rows)
    page = Image.new('RGBA',(width,height*2))
    for index, background in enumerate(BACKGROUNDS):
        y = height*index
        page.paste(background,(0,y,width,y+height))
        draw = ImageDraw.Draw(page)
        for col,label in enumerate(labels):
            draw.text(((2*col+1)*size,y+11),label,anchor='mm',fill=BACKGROUNDS[1-index])
        y += 22
        for scale,row in rows:
            for col,item in enumerate(row):
                side = size*scale
                page.alpha_composite(item.resize((side,side),Image.Resampling.NEAREST),
                                     ((2*col+1)*size-side//2,y))
            y += size*scale
    page.save(path)


def previews(folder,layers,icons,full):
    folder.mkdir(parents=True,exist_ok=True)
    sheet(folder/'tiers_full.png',[(scale,row) for scale in (2,1) for row in full],TIERS,72)
    sheet(folder/'icons.png',[(2,[icons[s,t] for t in TIERS]) for s in SLOTS],TIERS,32)
    rng = random.Random(451)
    combos = []
    for i in range(12):
        gear = {s:rng.choice(TIERS) for s in rng.sample(SLOTS, 2+i%5)}
        combos.append(compose(layers,['male','female'][i%2],gear))
    sheet(folder/'mixed.png',[(2,combos[:6]),(2,combos[6:])],['']*6,72)


def lab(rgb, simulate=False):
    # sRGB 선형화 후 간이 녹색맹 변환, D65 기준 XYZ와 Lab 계산
    def linear(v):
        return v/12.92 if v<=0.04045 else ((v+0.055)/1.055)**2.4
    r,g,b = [linear(v/255) for v in rgb]
    if simulate:
        values = (.367*r+.861*g-.228*b,.280*r+.673*g+.047*b,-.012*r+.043*g+.969*b)
        r,g,b = [min(1,max(0,v)) for v in values]
    def f(v):
        return v**(1/3) if v>(6/29)**3 else v*841/108+4/29
    x = f((.4124*r+.3576*g+.1805*b)/.95047)
    y = f(.2126*r+.7152*g+.0722*b)
    z = f((.0193*r+.1192*g+.9505*b)/1.08883)
    return (116*y-16,500*(x-y),200*(y-z))


def report(full):
    # 투명 영역을 제외한 남녀 완성본의 픽셀 가중 평균
    samples = {}
    for i,t in enumerate(TIERS):
        pair = Image.new('RGBA',(144,72))
        for j,row in enumerate(full):
            pair.paste(row[i],(72*j,0))
        mean = ImageStat.Stat(pair,pair.getchannel('A')).mean[:3]
        metal = ImageColor.getrgb('#'+PALETTES[t][1].split()[2])
        samples[t] = [lab(rgb,sim) for sim in (False,True) for rgb in (metal,mean)]
    print('Lab DE76                 metal    full   deut-metal deut-full   * <20')
    def flag(value):
        return f"{value:8.2f}" + ('*' if value<20 else ' ')
    for a,b in combinations(TIERS,2):
        print(f'{a:11}{b:11}',*(flag(dist(x,y)) for x,y in zip(samples[a],samples[b])))
    print('Grayscale |delta L*|    metal    full')
    for a,b in combinations(['iron','silver','platinum'],2):
        print(f'{a:11}{b:11}',*(flag(abs(x[0]-y[0])) for x,y in zip(samples[a][:2],samples[b][:2])))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--out',required=True,type=Path)
    parser.add_argument('--preview',type=Path)
    args = parser.parse_args()
    layers, icons = {}, {}
    genders = ['male','female']
    select('gold')
    for gender in genders:
        start()
        base(gender=='female')
        layers['base',gender] = canvas
    for tier in TIERS:
        select(tier)
        for slot in (helmet,armor,cloak,weapon,shield,boots):
            start()
            slot()
            layers[slot.__name__,tier] = canvas
            icon(slot)
            icons[slot.__name__,tier] = canvas
    for folder,images,size in [('character',layers,72),('icons',icons,32)]:
        directory = args.out/folder
        directory.mkdir(parents=True,exist_ok=True)
        for (slot,tier),image in images.items():
            if image.size!=(size,size) or any(image.getchannel('A').histogram()[1:255]):
                raise ValueError((slot,tier))
            image.save(directory/f'{slot}_{tier}.png')
        print(folder,len(images),size,'px binary alpha OK')
    full = [[compose(layers,g,dict.fromkeys(SLOTS,t)) for t in TIERS] for g in genders]
    report(full)
    if args.preview:
        previews(args.preview,layers,icons,full)



if __name__ == "__main__":
    main()
