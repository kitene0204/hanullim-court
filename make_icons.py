from PIL import Image, ImageDraw, ImageFont
import os
GREEN=(31,107,74); LIME=(214,232,74); INK=(27,42,34); CREAM=(244,241,232); WHITE=(255,255,255)
def icon(size):
    s=size; im=Image.new('RGBA',(s,s),GREEN+(255,)); d=ImageDraw.Draw(im)
    m=int(s*0.14); w=max(2,int(s*0.025))
    d.rectangle([m,m,s-m,s-m],outline=WHITE,width=w)
    d.line([m,s//2,s-m,s//2],fill=WHITE,width=w)
    d.line([s//2,m,s//2,s//2],fill=WHITE,width=w)
    # 공(노랑) + 체크
    r=int(s*0.24); cx,cy=int(s*0.5),int(s*0.62)
    d.ellipse([cx-r,cy-r,cx+r,cy+r],fill=LIME)
    p=[(cx-r*0.5,cy+r*0.02),(cx-r*0.1,cy+r*0.4),(cx+r*0.55,cy-r*0.38)]
    d.line(p,fill=INK,width=max(3,int(s*0.05)),joint='curve')
    return im
os.makedirs('.',exist_ok=True)
i512=icon(512); i512.save('icon-512.png'); i512.resize((180,180),Image.LANCZOS).save('apple-touch-icon.png'); i512.resize((32,32),Image.LANCZOS).save('favicon-32x32.png')
# OG
W,H=1200,630; og=Image.new('RGB',(W,H),GREEN); d=ImageDraw.Draw(og)
d.rounded_rectangle([40,40,W-40,H-40],radius=36,outline=WHITE,width=6)
og.paste(i512.resize((300,300),Image.LANCZOS),(110,165))
fb=ImageFont.truetype('C:/Windows/Fonts/malgunbd.ttf',120); fr=ImageFont.truetype('C:/Windows/Fonts/malgunbd.ttf',44); fs=ImageFont.truetype('C:/Windows/Fonts/malgun.ttf',36)
d.text((470,170),'코트콕',font=fb,fill=LIME)
d.text((474,330),'한울림 코트 예약 인증',font=fr,fill=WHITE)
d.text((474,410),'월례대회 예약 인증샷, 올렸나요?',font=fs,fill=CREAM)
d.text((474,465),'실시간으로 누가 올렸는지 확인해요',font=fs,fill=CREAM)
og.save('og-image.png')
