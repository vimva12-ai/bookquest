"""이 파일이 하는 일: 캐릭터 몸 2장 + 장비 42장(72×112) + 장비 아이콘 42장(32×32)을 코드로 찍어 만든다.

- 캐릭터 B "2등신 책 기사". 디자인과 이 코드는 Codex(GPT)가 만들었다 (2026-12-26).
- 몸 그림과 기준 장비는 scripts/character-source/의 진짜 도트 PNG 4장(남녀 맨몸·장비)에서 가져온다.
- 모든 장비가 같은 몸(남녀 공용 자세)에 맞춰져 있어 화면에서는 그대로 겹치기만 하면 된다.
  겹치는 순서: cloak → base → boots → armor → helmet → shield → weapon
- 투명도는 0 또는 255만. 좌표는 양 끝을 포함한다.

실행:  python3 scripts/build-character-sprites.py --out public/assets/sprites [--preview 폴더]
       (Pillow만 필요. 끝나면 크기·투명도·몸을 덮는지·등급별 외곽선이 다른지 스스로 검사한다)
"""
import argparse
from pathlib import Path
from itertools import product
from PIL import Image, ImageDraw, ImageColor, ImageChops

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT/'character-source'
CHAR = ICON = PRE = None  # main()이 --out·--preview로 정한다
SLOTS = 'helmet armor cloak weapon shield boots'.split()
TIERS = 'iron bronze silver gold platinum master challenger'.split()
ORDER = 'cloak base boots armor helmet shield weapon'.split()
SEX = ['male','female']
SIZE = 72,112
BG = ['#F5F5F2','#171817']
INK = '#260e0b'
# Metal 1-5, binding a-e, fabric u-x, inset gem jkl. Highlights come from above left.
RAMPS = [
'37323a 514d53 737178 aca99e e4dcbc  4b2319 814129 b66b39 ecab61 ffdba1  312027 61372b 935637 d29661  842e16 de7630 ffcc73',
'54222a 8b3931 c46138 f69851 ffda8c  532126 9a4227 da7432 ffac50 ffe39b  0d212c 154047 216868 4baba0  076767 37d5bd c3ffde',
'51404a 836d65 ad9993 dacdc2 fffefa  773624 d18b2e ffca54 ffe997 ffffea  181633 292960 43448a 7779c1  925424 ffbd34 ffffbb',
'7e361c c16a1b f2a621 ffdb4d fff6a2  79331c c17215 ffc52b ffe763 ffffc4  0d2826 15513a 258655 65bc5e  066346 32cc67 d4ff91',
'343764 396292 5caad4 9ce6f5 f4ffff  3a457d 7297cc a6d5fa d7f6ff ffffff  171f4c 254581 3b80bf 6ccfec  115bb4 00e2ff eeffff',
'391844 562672 8a43bf c486f4 f1d4ff  792c45 c5644b f59d42 ffd97b fffab0  211333 401b59 71358d a65bb2  a91b85 ff48cc fff9fb',
'5c1326 9d1524 e53722 ff6842 ffb970  952b14 de6617 ffac17 ffdf55 fffbbe  380e24 79122d ba1c33 f8462a  be1715 ff800d fff5a1']
PALETTES = [dict(zip('12345abcdeuvwxjkl', ['#'+h for h in row.split()]),
                 **{'#':INK,'!':'#fffefa','_':'#00000000'}) for row in RAMPS]

class Pixel:
    def __init__(self,t,size=SIZE):
        self.t = t
        self.p = PALETTES[t]
        self.im = Image.new('RGBA',size)
        self.d = ImageDraw.Draw(self.im)

    def box(self,c,x,y,r=None,b=None):
        self.d.rectangle((x,y,x if r is None else r,y if b is None else b),self.p[c])

    def line(self,c,*points):
        self.d.line(points,self.p[c])

    def stamp(self,x,y,rows,dx=1,dy=1):
        for v,row in enumerate(rows.split('/')):
            for u,c in enumerate(row):
                if c!='.':
                    self.box(c,x+dx*u,y+dy*v)

    def outline(self):
        alpha = self.im.getchannel('A')
        rim = Image.new('L',self.im.size)
        for off in ((0,1),(1,0),(-1,0),(0,-1)):
            rim.paste(alpha,off,alpha)
        self.im.paste(INK,(0,0,*self.im.size),ImageChops.subtract(rim,alpha))
        return self.im

def source(kind,sex):
    return Image.open(SOURCE/f'{kind}_{sex}.png').convert('RGBA')

BASE = [source('base',s) for s in SEX]
# Separate the original silver study into zones. The brow ornament is entirely
# above the face. Lower zones overlap, so redraw them on the naked pose.
def silver_study():
    armed = [source('armed',s) for s in SEX]
    pieces = {s:Image.new('RGBA',SIZE) for s in SLOTS}
    for y in range(112):
        for x in range(72):
            p = x,y
            if all(a.getpixel(p)==b.getpixel(p) for a,b in zip(armed,BASE)):
                continue
            if y<=35: slot='helmet'
            elif (x>=47 and y<74) or (x>=43 and 74<=y<=77) or (x>=48 and 78<=y<90):
                slot='weapon'
            elif x<29 and 70<=y<=90 and abs(x-23)<=min(7,y-69,91-y):
                slot='shield'
            elif y>=92 and (22<=x<=32 or 39<=x<=49): slot='boots'
            elif y>=83 or (y>=66 and armed[0].getpixel(p)[:3] in
                              ((41,41,96),(67,68,138),(24,22,51))): slot='cloak'
            else: slot='armor'
            pieces[slot].putpixel(p,armed[0].getpixel(p))
    return pieces

STUDY = silver_study()

# Shared motifs. Each sprite has a left and a right mounting point.
FIN = [
 'd/cb',
 '4./54/432/.321',
 '5../54./543/.432/..2',
 '...e/..de/.dx4/dwk3/43b./2b..',
 '....5/...54/..54k/.54k3/54k3/4k3/32',
 '....d/...dc/...c2/..d32/.d431/d431./c31../21',
 '...d../...ec./..edc./.edc.e/.dc2dc/ed3dc./dc2c../cb3...']
def fins(g,left,right,y,pattern=None):
    art=pattern or FIN[g.t]
    g.stamp(left,y,art,-1)
    g.stamp(right,y,art)

def jewel(g,x,y,big=False):
    if big:
        g.stamp(x-2,y-3,'..e../.edc./dlkkc/dkkjc/ckjjb/.bja./..b..')
    else:
        g.stamp(x-1,y-2,'.e./dlc/ckb/bja/.b.')

def crest(g,x,y):
    t=g.t
    if t==0:
        g.stamp(x-2,y-1,'44432/5d3d2/32221')
    elif t==1:
        g.stamp(x-2,y-3,'..5../.543./.43b./5lkj2/.3j2./..2..')
    elif t==2:
        g.stamp(x-3,y-5,'...d.../..edb../.54cb3./.54cb3./.43cb2./edccbbc/..dcb../..ecb../...c...')
    elif t==3:
        g.stamp(x-5,y-8,'.....e...../....edc..../.e..edc..e./.ed.dc3.de./..edc3cde../..d4dcd4c../...cdedc.../..dcdedcc..')
        jewel(g,x,y,True)
    elif t==4:
        g.stamp(x-5,y-10,'.....!...../.....5...../....5k4..../.!..5k4..!./.54.5k3.45./..545k345../..5k5k3k4../...54k33.../....4k3....')
        jewel(g,x,y,True)
    elif t==5:
        g.stamp(x-5,y-9,'..e.....e../..d.....d../..c4...4c../..b34.43b../e..24e42..e/dc..4d4..cd/.dc4dcd4cd./..bc...cb..')
        jewel(g,x,y,True)
    elif t==6:
        g.stamp(x-6,y-12,'.......d...../......dc...../.....edc...../.....ed3..d../..d.ed32..dc./.dc.dc32.dc../.dc3c3eddc2../.dc33eddc32.e/e.dc3edc32.dc/dc.dcddc2.dc./.dc.dedc.dc../..dcdedcdc...')
        jewel(g,x,y,True)

def helmet(t,icon=False):
    g=Pixel(t,(32,32) if icon else SIZE)
    if t==2 and not icon:
        # The male reference also shifts the hairline by three skin pixels.
        # Keep only the tiara, and restore contours shared with dark hair.
        g.im.paste(STUDY['helmet'])
        g.box('_',39,30,41,30)
        g.box('#',41,29)
        g.box('#',42,30,43,30)
        g.box('#',44,31,45,31)
        g.box('#',24,27)
        g.box('#',49,27)
        return g.im
    x,y=(15,18) if icon else (36,28)
    if icon: y+=(-3,-2,-1,0,1,1,2)[t]
    # The raised band turns down over the temples, clear of both brows.
    for s in [-1,1]:
        if icon:
            g.stamp(x,y-2,'.......12333/.....12344443/...1233.....2/..12',s)
        for i in range(13):
            off=(0,0,0,0,0,0,1,1,2,3,3,3,2)[i]
            xx=x+s*i
            yy=y+off
            if t==0:
                g.stamp(xx,yy-1,'c/b/a')
                if i in (5,10): g.stamp(xx,yy-1,'4/3/2')
            else:
                g.stamp(xx,yy-1,('5/4/2' if s==-1 else '4/3/1'))
                if t>=3: g.box('d' if s<0 else 'c',xx,yy+1)
            if i==11: g.stamp(xx,yy,'4/3/2/1')
    if t>=1:
        if t==5:
            horn='....d/....dc/....c2/...d31/...431/..5421/.5431/4431/332/21'
            fins(g,x-8,x+8,y-8,horn)
        elif t==6:
            fins(g,x-8,x+8,y-5)
        else:
            fins(g,x-9,x+9,y+3-len(FIN[t].split('/')))
    crest(g,x,y)
    return g.outline()

# Each left-side pattern is drawn from outside in, mirrored at x=35.5.
def pair(g,x,y,art):
    g.stamp(x,y,art)
    g.stamp(g.im.width-1-x,y,art,-1)

def armor(t):
    g=Pixel(t)
    # Underarm and fitted lining
    pair(g,32,55,'vx/uw/uvv/uvvv/uvvv/uvvv')
    pair(g,29,59,'vvvvvvv/uvvvvvv/uvvvvvv/uvvvvvv/uvvvvvv/.uvvvvv/.uvvvvv/..uvvvv/..uvvvv')
    pair(g,21,61,'....wwvv/....xwvv/...wwvv/...wvv/..wwvv/..xwv/..wvu/..111/..wvv/.wvvv/.vvu/.vv/vvv/vv/vv')
    # Sleeves, bracers, fingers
    pair(g,20,64,'.....542/....432/...321/...#u/..5432/..4321/.dcbba/.#111/.543/.431/4321/321/1ba')
    pair(g,19,77,'.4321/54432/33221/1#543/.321')
    # Shoulder plates
    shoulder=[
    '...44333/..433333/.4333321/3333211/2c2222/.1111',
    '...55433/..544332/.5433321/5433221/2dddcb/.2111/..432',
    '...4554/..544444/55444432/43222211/#####/544432/4321',
    '....55/...55443/..544432/.5443321/5433221/4dddcbb/##1111/.54432/.4321',
    '.....5/....54/...54k4/..54k432/.54k4332/54k4332/33322c/..5543/.5432/.32',
    '..d/...c.44/..c4544/..b54432/.5434332/5443332/43ddcb/2b1111/.54332/..32',
    '.....e/...d.d4/..dc544/..c54433/.5443332/5433321/3eddcb/2c1111/.d5432/.cb32']
    pair(g,[24,23,24,23,23,23,23][t],[58,57,57,56,55,55,55][t],shoulder[t])
    if t>=3:
        fins(g,25,46,[0,0,0,56,54,53,53][t])
    # Cuirass and articulated faulds
    pair(g,30,58,'.a3333/a45444/245555/134544/.23444/.12334/.12233/..1222/..3444/..2333/..1111')
    pair(g,30,59,'..1111/..3444/...455/...344/....34')
    if t==0:
        g.line('a',(39,58),(32,67))
        g.line('b',(38,58),(31,67))
        g.line('c',(37,58),(31,66))
        pair(g,29,59,'dc/ba')
    else:
        pair(g,29,58,'.dc/edcb/cba./.1c/..c/...c/....c/.....b')
        if t>=3: jewel(g,36,62)
        if t>=4: pair(g,31,66,'.54d/.32c')
    # Leather belt framing a book clasp. Keep the leather-bound book from base.
    g.stamp(31,68,'1111111111/bbbacddcab/aaabc#cbaa/###abcb###')
    pair(g,29,72,'.321/.432/5432/4321/2cba')
    # Sloped tunic under the belt, ending in the same diagonal as the base.
    for y,(lo,hi) in enumerate([(33,36),(33,36),(33,36),(33,36),(33,36),
                                (29,38),(29,38),(29,38),(28,38),(27,39),
                                (27,38),(26,35),(26,34),(25,32),(25,30),
                                (25,28),(26,26)],72):
        g.box('v',lo,y,hi,y)
        g.box('w',lo,y,min(hi,lo+1),y)
        g.box('u',hi,y)
    g.line('b' if t==0 else 'c',(33,77),(29,86))
    g.line('a' if t==0 else 'd',(26,88),(38,82))
    if t>=3: g.line('x',(26,86),(37,80))
    if t>=4: pair(g,28,73,'..54/.543/5432/321b/1b')
    # Separate book in its original position, bound to the right hip.
    g.stamp(36,72,'######/#dcccb/#c11cb/#c11cb/#bccba/..####/...#ddcb/...#c55cb/...#c555b/...#cuuub/...#cwwvb/...#cwcvb/...#cvvvb/...#cbbbb')
    return g.outline()

def boots(t,icon=False):
    g=Pixel(t,(32,32) if icon else SIZE)
    # Knee, overlapping greave, instep strap and toe. Outer edge on the left.
    def drawboot(x,y,dx,dy=1):
        def art(u,v,rows):
            g.stamp(x+dx*u,y+v*dy,rows,dx,dy)
        art(0,0,'......4432/.....54432/.....43221/.....32221/....143321/....435321/....435321/....234321/.....3421/.....3421/.....3321/....dcbba/....11111/..4543321/.55443221/.44332211/.dccbbbaa')
        if t==0:
            art(4,1,'.cbbba/.abaaa')
            art(4,5,'ccbbba/dbaa4a')
        else:
            art(4,0,'..dcb/.d54cb/.43221/..321/..cb')
        if t==1:
            art(4,5,'xwwvv/dcbaa')
            art(3,0,'..554/.5432/5433/32')
        if t>=2:
            art(5,-1,'..4../.d5c./d543b/23421/.232/.1c')
            if t==2: art(4,-1,'..55/.543/d43/32')
        if t>=3:
            art(4,-2,'...5/..545/.d4k3b/.4kj32/.32j1/..cb')
            art(1,13,'...c5/.54c4/44b3')
            art(1,16,'edddccbb')
            art(6,6,'5c/4b/3a')
            art(4,3,'dc/ab')
            spur={3:'..d/.d4/d43/42',4:'...5/..54/..54/.5k3/543/32',
                  5:'...d/...c/..c3/..43/543/32',6:'..d/..ed/.dc3/.d3d/d3dc/dcb/32'}[t]
            g.stamp(x+dx*5,y+dy*(4-len(spur.split('/'))),spur,-dx,dy)
        if t>=5:
            art(3,8,'.dc/.cb/.b')
            art(1,12,'..dc/.dc/eb')
    if icon:
        # Stagger sabatons so the two silhouettes read as one pair.
        for x,y in [(17,7),(3,11)]:
            drawboot(x,y,1)
            g.stamp(x+8,y+1,'43/32/21/32/32/32/21/21/21/21/ba/11/21/21/21/ba')
            g.stamp(x+4,y+5,'5/5/4')
            g.stamp(x-1,y+13,'..54/.554/4433/ccb')
            if t>=3:
                g.stamp(x+6,y-2,'.e./edc/dkc/ckb/bja')
            if t==0:
                g.stamp(x+4,y,'554443/4cccba/dbaada')

            if t==2: g.stamp(x+3,y+2,'.d/54/32')

    else:
        drawboot(22,93,1)
        drawboot(49,93,-1)
    return g.outline()

def cloak(t,icon=False):
    g=Pixel(t,(32,32) if icon else SIZE)
    # Draw from the centre out. pleat boundaries travel outward along the bias.
    span=[15,17,19,20,21,22,23][t]
    length=[35,36,39,40,40,41,41][t]
    hems=[
        [0,0,0,0,0,0,0,0,1,1,1,2,2,2,2,1],
        [0,0,0,1,1,1,2,1,1,1,0,0,0,1,2,3,2,1],
        [0,0,1,1,1,1,2,2,2,1,1,0,0,1,2,3,4,3,2,1],
        [1,1,1,2,2,3,2,1,1,0,0,1,1,2,3,4,5,5,4,3,1],
        [2,2,3,4,5,4,3,2,3,4,3,2,1,2,3,4,5,6,7,5,3,2],
        [3,3,4,4,3,2,1,0,1,2,3,5,6,5,4,2,1,2,4,6,7,6,4],
        [4,4,3,2,1,2,4,5,6,5,4,2,1,2,4,6,7,6,4,3,4,7,8,6]]
    y0=58
    if icon:
        y0=5
        length=18
    width=13 if icon else span
    for i in range(width+1):
        j=round(i*span/width)
        hem=hems[t][j]
        bottom=y0+length+(round(hem*.65) if icon else hem)
        start=y0+max(0,round((j-7)*length/(span-7)))
        if icon: start=y0+max(0,round((i-6)*length/7))
        for y in range(start,bottom+1):
            f=i/max(1,7+(width-7)*min(1,(y-y0)/length))
            c=('v' if f<.23 else 'u' if f<.39 else 'v' if f<.62 else
               'w' if f<.72 else 'u' if f<.8 else 'v' if f<.91 else 'w')
            if .58<f<.68 and y>y0+length//2: c='w'
            if f>.92: c='x' if t<3 else 'c'
            if icon and i==0 and bottom-y<length//2: c='w'
            h=bottom-y
            if h==0: c='c'
            if h==1: c='u' if t==0 else ('d' if f>.5 else 'b')
            if t>=3 and h==2: c='u'
            if t>=4 and h==4: c='x'
            for x in (g.im.width//2-1-i,g.im.width//2+i):
                g.box(c,x,y)
    if t==0:
        pair(g,5 if icon else 23,y0+length-3,'dc/ba')
    if t>=2:
        bx=(5 if icon else 36-span+3)
        by=y0+length-(3 if icon else 4)
        if t==2: pair(g,bx,by,'d/c')
        if t==3: pair(g,bx-1,by-1,'d./dc/.dc/..b')
        if t==4: pair(g,bx-1,by-1,'.5/5k4/.4/.3')
        if t==5: pair(g,bx-1,by-1,'.d/dkd/.c/.b')
        if t==6: pair(g,bx-1,by-2,'..d/.dc/.d3/d3d/dc/c')
    if icon:
        pair(g,9,3,'..wwwwx/.xwwvvv/xwvvvvv/wwuuuuu/vuu####')
        pair(g,7,5,'..xwwv/.wvvv/wvuu/vu')
        g.line('b',(10,6),(15,9),(21,6))
        g.line('d',(10,5),(15,8),(21,5))
        jewel(g,15,8,t>=4)
    return g.outline()

def book(g,x,y,large):
    if large:
        g.stamp(x-7,y-5,'.######.######./#55!554#455!55#/#5edddc#cddde5#/#edcccb#bcccde#/#eddddc#cdddde#/#edcccb#bcccde#/#eddddc#cdddde#/#dccccb#bccccd#/#bbbbbc#cbbbbb#/.######c######./......#b#')
    else:
        g.stamp(x-5,y-3,'.####.####./#5eec#cee5#/#edcc#ccde#/#eddc#cdde#/#dccb#bccd#/#bbbacaabb#/.####b####.')
def shield(t,icon=False):
    g=Pixel(t,(32,32) if icon else SIZE)
    x,y=(15,16) if icon else (21,80)
    # Width profile from top to point, for the seven different escutcheons.
    profiles=[
        [3,5,6,6,6,6,6,6,6,6,5,5,4,3,2,1],
        [4,6,7,7,7,7,7,7,7,7,7,6,6,5,4,3,1],
        [0,2,4,6,7,7,7,7,7,7,7,7,7,6,6,5,4,3,2,1,0],
        [0,1,3,5,7,8,8,8,8,8,8,8,8,8,7,7,6,6,5,4,3,2,1,0],
        [0,1,2,4,6,8,8,8,8,8,8,8,8,8,8,7,6,5,4,3,2,1,0],
        [1,2,4,6,7,8,8,8,8,8,8,8,8,8,7,7,7,6,6,5,4,3,2,2,1],
        [0,1,2,4,6,7,8,8,8,8,8,8,8,8,8,8,7,7,6,6,5,4,3,2,1,0]]
    profile=profiles[t]
    if icon:
        h=[22,23,25,26,26,27,27][t]
        profile=[round(profile[round(i*(len(profile)-1)/(h-1))]*1.42) for i in range(h)]
    wide=max(profile)
    top=y-len(profile)//2
    for i,w in enumerate(profile):
        yy=top+i
        for j in range(-w,w+1):
            thick=2 if icon or t>=3 else 1
            side=abs(j)
            c='w' if j<-2 else 'v' if j<=3 else 'u'
            if t==2: c='v' if side<wide-2 else 'w'
            if side==0 and t>0: c='c'
            if side>=w-thick+1 or i<thick:
                c=('5' if j<0 else '3') if t<=1 or t==4 else ('d' if j<=0 else 'b')
                if side==w-1 and i>=thick: c='3' if t<=1 or t==4 else 'c'
            g.box(c,x+j,yy)
    if t<2:
        for s in (-1,1):
            g.box('e',x+s*(wide-2),top+2)
            g.box('c',x+s*(wide-2),y+len(profile)//2-5)
    if t==1:
        fins(g,x-wide+1,x+wide-1,top,'5/54/432/32')
    if t>=2:
        if t>=3:
            if t==3:
                # Laurels enclosing the open book
                fins(g,x-wide+3,x+wide-3,top+1,'..e/.ed/ewd/4k3/d3.e/..dc/.dc')
            elif t==5:
                fins(g,x-wide+3,x+wide-3,top-1,'...d/...dc/..d32/..c32/.c431/d431/321')
            else:
                fins(g,x-wide+3,x+wide-3,top)
            if t==4:
                fins(g,x-wide+1,x+wide-1,y+2,'54/543/43/3')
            if t==6:
                fins(g,x-wide+1,x+wide-1,y+1,'..d/.dc/ed3/d32/c2/b')
        jewel(g,x,y-(7 if icon else 6))
        if t>=4: jewel(g,x,y+(8 if icon else 6))
        else: g.stamp(x-1,y+(6 if icon else 4),'.d./dcd/.b.')
    book(g,x,y,icon)
    return g.outline()

def sword_icon(t):
    # Work directly in diagonal coordinates. d measures distance from
    # crossguard, k is offset across the fuller, both in half-steps.
    g=Pixel(t,(32,32))
    tip=[30,32,34,36,36,36,36][t]
    for y in range(1,31):
        for x in range(1,31):
            d=x-y+12
            k=x+y-32
            if -11<=d<=0 and abs(k)<=2:
                g.box('a' if k>0 else 'c' if d%4==0 else 'b',x,y)
            if not 1<=d<=tip: continue
            w=[3,4,3,4,5,5,5][t]
            if t==1 and d<19: w=3
            if t==3 and d<9: w=2
            if t==4 and d<13: w=6
            if t==5 and 16<d<24: w=3
            if t==6 and d%10<5: w=6
            w=min(w,(tip-d+1)//2)
            if abs(k)>w: continue
            if t==0: c='5443322'[k+3]
            elif k<=-w+1: c='!' if t in (2,3,4) else '5'
            elif k<0: c='5' if d%17<5 else '4'
            elif k==0: c='k' if t>3 else '4'
            else: c='3' if k<w-1 else '2'
            if t==6 and abs(k)>=w-1: c='d' if k<0 else 'b'
            g.box(c,x,y)
    if t==5:
        g.line('d',(11,13),(14,17),(19,20))
        g.line('c',(11,14),(14,18),(18,20))
    if t==6:
        g.line('d',(13,10),(14,15),(17,18),(22,19))
        g.line('c',(12,12),(13,15),(17,19),(20,20))
    if t<2: g.stamp(3,26,'543/432/321')
    else: jewel(g,4,27)
    for sign in [-1,1]:
        for i in range([5,5,6,6,7,7,8][t]+1):
            bend=0 if t in (0,2) else max(0,(i-3)//2)
            xx,yy=10+sign*i+bend,22+sign*i-bend
            g.stamp(xx-1,yy-1,'54./432/.21' if t<2 or t==4 else 'ed./dcb/.ba')
    if t>=2: jewel(g,10,22,t>=4)
    else: g.stamp(9,21,'dcb/c3b/ba1')
    return g.outline()

def weapon(t,icon=False):
    if icon: return sword_icon(t)
    g=Pixel(t)
    x,guard=50,73
    length=[21,24,25,29,32,34,37][t]
    for h in range(1,length+1):
        dist=length-h
        y=guard-h
        # The taller swords lean out past the temple.
        cx=x+(h*[0,1,0,4,5,6,7][t]+length//2)//length
        half=[1,2,1,2,2,2,2][t]
        if t==1 and dist>4 and h>6: half=1
        if t==3 and h<6: half=1
        if t==4 and 3<=h<=8: half=3
        if t==5 and (4<=h<=7 or 5<=dist<=7): half=3
        if t==6 and h<=length-5: half=3 if h%8<5 else 2
        if dist==0: half=0
        elif dist<=2: half=1
        elif dist<=4: half=min(2,half)
        strip=['5','542','5' + ('4k3' if t>=4 else '443')+'2','543k432'][half]
        if t==0: strip=['4','432'][half]
        if t==2: strip=['!','!43'][half]
        if t==3 and half==2: strip='!5432' if h%14<4 else '55432'
        if t==4 and half==2 and h%11<4: strip='!5k42'
        if t==6 and half>=2: strip=['','','ed43b','ed4k32c'][half]
        g.stamp(cx-half,y,strip)
    if t==5:
        g.box('2',x+5,guard-3)
        g.stamp(x-2,guard-9,'d.....d/c4...4c/.c4.4c./..ckc../...b...')
    if t==6:
        g.stamp(x-2,guard-12,'d.......d/dc.....ec/.dc...ec./.d3c.dc3./..3dc33../..c3c3c../...3k3...')
    # Handle and pommel. Fingers occupy the gap, even without gauntlets.
    g.box('a',x-1,guard+1,x+1,guard+10)
    g.box('b',x,guard+1,x,guard+10)
    if t<2:
        g.stamp(x-1,guard+11,'543/321')
    else:
        jewel(g,x,guard+12)
    for s in [-1,1]:
        arm=[
          '544433/322211',
          '....54/544432/32221',
          'edddddd/cccccbb',
          '......e/....edc/eddddc/cccbb',
          '.......5/......54/....5543/5554k33/43322',
          '.......d/.......c/......c3/..dddd3/edcb32/bb..1',
          '......d../......c.d/.....d3dc/...edcdc./eddc3cb../ccbb.....'][t]
        g.stamp(x,guard-len(arm.split('/'))+2,arm,s)
    if t==2: g.stamp(x-1,guard-1,'.d./e!c/dcb/.b.')
    elif t>=3: jewel(g,x,guard)
    else: g.stamp(x-1,guard,'dcb/ba1')
    g.stamp(x-1,guard+3,'cba')
    g.stamp(x-1,guard+9,'bba/cba')
    g.outline()
    g.box('_',47,77,53,81)
    return g.im

def cuirass_icon(t):
    g=Pixel(t,(32,32))
    # Hollow neck opening, belted waist and two overlapping shoulder lames.
    pair(g,7,6,'...5443/...4www/..34uvvvv/.23wuvvvv/132vvuuuu/1232vvvvv/12321vvww/..1232111/..w123321/..v123333/..u123444/..v123332/..v123211/..u123332/..v123443/..v123332/..1111111/.34432211/.44332211/5433211vv/43221vvww/3211vvwww')
    pair(g,9,9,'32/432/2345433/1234555/1233455/1233344/1233344/1223334/.122333/.111222/.234441/.122233/.123344/.111222')
    pair(g,9,11,'54/453/234/.23c/..2c/...3c/....3c/.....3c')
    g.stamp(9,22,'11111111111111/bbbbbedccbbbbb/aaaabc##cbaaaa/1111abccba1111')
    pauldron=[
        '....43333/...443333/..4433322/.44333221/.3333221/2c2222d1/1111111',
        '....55443/...544433/..5444332/.54433321/54333321/4ddccbb/211111/..432',
        '....55443/...554444/..5444443/.54444332/43333221/1111111/544432/43221',
        '.....5544/....55443/...554432/..5444321/.5443321/5433321/4ddccb/21111/54432/4321',
        '.....5/....545/...54k44/..54k3443/.54k34432/54k34432/4k34432/334432/..543/5432/432',
        '....d/...dc.4/...c4544/..c454443/..b544432/.54443321/54433321/43ddccb/2b1111/54332/4321',
        '.....e/...d.d4/..dc5544/..c554443/.55444332/54433321/43eddcb/3dc111/2b5432/.d432/.cb32']
    pair(g,3,14-len(pauldron[t].split('/'))+2,pauldron[t])
    if t==0:
        g.line('a',(20,10),(10,22))
        g.line('b',(19,10),(9,22))
        g.line('c',(18,10),(9,21))
    else:
        pair(g,9,9,'.dc/edcb/bca/.a')
    if t>=3:
        fins(g,6,25,2)
        jewel(g,15,15,True)
    return g.outline()

DRAW = dict(helmet=helmet,armor=armor,cloak=cloak,weapon=weapon,shield=shield,boots=boots)

def draw_icon(slot,t):
    if slot=='armor': return cuirass_icon(t)
    return DRAW[slot](t,True)

def compose(sex,gear,layers):
    im=Image.new('RGBA',SIZE)
    for s in ORDER:
        if s=='base': im.alpha_composite(BASE[sex])
        elif s in gear: im.alpha_composite(layers[s,gear[s]])
    return im

def sheet(name,rows):
    w,h=rows[0][0].size
    half=len(rows)*h
    im=Image.new('RGB',(w*len(rows[0]),2*half),BG[0])
    im.paste(BG[1],(0,half,im.width,2*half))
    for j,row in enumerate(rows):
        for i,cell in enumerate(row):
            for off in (0,half):
                im.paste(cell,(i*w,j*h+off),cell)
    im.resize((im.width*3,im.height*3),Image.Resampling.NEAREST).save(PRE/(name+'.png'))

def previews(layers,icons):
    def wear(sex,gear): return compose(sex,gear,layers)
    sheet('tiers',[[wear(n,dict.fromkeys(SLOTS,t)) for t in range(7)] for n in range(2)])
    sheet('icons',[[icons[s,t] for t in range(7)] for s in SLOTS])
    combos=['012345','563401','246035','054163','416502','630254',
            '240561','601423','315206','162350','503614','426130']
    mixed=[wear((i+i//6)%2,dict(zip(SLOTS,map(int,seq)))) for i,seq in enumerate(combos)]
    sheet('mixed',[mixed[:6],mixed[6:]])
    sheet('single',[[wear((i+j)%2,{s:t}) for j,s in enumerate(SLOTS)]
                    for i,t in enumerate([0,3,6])])

def validate():
    names={f'{s}_{t}.png' for s,t in product(SLOTS,TIERS)}
    bases={f'base_{sex}.png' for sex in SEX}
    assert len(names)==42 and len(bases)==2
    for path,files,size in [(CHAR,names|bases,SIZE),(ICON,names,(32,32))]:
        assert {p.name for p in path.glob('*.png')}==files, path
        for name in sorted(files):
            with Image.open(path/name) as im:
                assert im.mode=='RGBA' and im.size==size, name
                a=im.getchannel('A')
                assert a.getbbox() and set(a.getdata())=={0,255}, name
                if size==SIZE:
                    if name.startswith('helmet'):
                        assert not a.crop((20,36,51,49)).getbbox(),name
                    if name.startswith('armor'):
                        # The male base supplies a hair-free map of the shared body.
                        for y in range(57,89):
                            for x in range(72):
                                px=BASE[0].getpixel((x,y))
                                if px[3] and px[:3] not in ((38,14,11),(54,39,41),(91,70,66)):
                                    assert a.getpixel((x,y)),(name,x,y)
                    if name.startswith('boots'):
                        for base in BASE:
                            assert not ImageChops.subtract(base.getchannel('A'),a).crop((0,97,72,112)).getbbox(),name
                    if name.startswith('weapon'):
                        assert not a.crop((49,78,52,82)).getbbox(),name
                        assert not a.crop((20,35,48,54)).getbbox(),name
                        assert a.getpixel((50,76)) and a.getpixel((50,83)),name
    # Silhouettes must remain distinct, even without their colours.
    for slot in SLOTS:
        masks=set()
        for t in TIERS:
            with Image.open(CHAR/f'{slot}_{t}.png') as im:
                masks.add(im.getchannel('A').tobytes())
                skin={(255,204,153),(231,141,86),(255,223,181),(247,174,105)}
                assert not {rgb[:3] for rgb in im.getdata()} & skin,(slot,t)
        assert len(masks)==len(TIERS),slot
    for name,w,h in [] if PRE is None else [('tiers',504,224),('icons',224,192),('mixed',432,224),('single',432,336)]:
        with Image.open(PRE/f'{name}.png') as im:
            assert im.size==(w*3,h*6),name
            for i,bg in enumerate(BG):
                assert im.getpixel((0,i*h*3))==ImageColor.getrgb(bg),name
    print('OK: 몸 2장, 장비 42장, 아이콘 42장'+('' if PRE is None else ', 미리보기 4장'))

def main():
    global CHAR,ICON,PRE
    args=argparse.ArgumentParser()
    args.add_argument('--out',type=Path,required=True,help='character/·icons/ 폴더를 만들 곳')
    args.add_argument('--preview',type=Path,help='미리보기 시트를 저장할 폴더 (없으면 만들지 않음)')
    args=args.parse_args()
    CHAR,ICON,PRE=args.out/'character',args.out/'icons',args.preview
    for d in (CHAR,ICON,PRE):
        if d: d.mkdir(parents=True,exist_ok=True)
    for sex,base in zip(SEX,BASE): base.save(CHAR/f'base_{sex}.png')
    layers,icons={},{}
    for s,t in product(SLOTS,range(7)):
        name=f'{s}_{TIERS[t]}.png'
        layers[s,t]=DRAW[s](t)
        icons[s,t]=draw_icon(s,t)
        layers[s,t].save(CHAR/name)
        icons[s,t].save(ICON/name)
    if PRE: previews(layers,icons)
    validate()

if __name__=='__main__':
    main()
