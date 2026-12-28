"""Corben Bold (OFL) -> assets/letters.js : outlines in em units, advances, kerning, and the round dots taken out as balls."""
import json,os
from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.boundsPen import BoundsPen
H=os.path.dirname(os.path.abspath(__file__)); f=TTFont(H+'/Corben-Bold.ttf'); gs=f.getGlyphSet(); cm=f.getBestCmap(); U=f['head'].unitsPerEm
chars="".join(sorted(set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789àâçéèêëîïôûùü.,!?'’-:/")))
out={}
for c in chars:
    g=cm.get(ord(c)); 
    if not g: print('MISSING',c); continue
    p=DecomposingRecordingPen(gs); gs[g].draw(p); cs=[];cur=[]
    for op,a in p.value:
        if op=='moveTo': cur=[['M',*a[0]]]
        elif op=='lineTo': cur.append(['L',*a[0]])
        elif op=='qCurveTo':
            pts=list(a)
            if pts[-1] is None:
                pts=pts[:-1]; s=((pts[0][0]+pts[-1][0])/2,(pts[0][1]+pts[-1][1])/2); cur=[['M',*s]]; pts.append(s)
            for i in range(len(pts)-1):
                q=pts[i]; e=pts[i+1] if i==len(pts)-2 else ((pts[i][0]+pts[i+1][0])/2,(pts[i][1]+pts[i+1][1])/2); cur.append(['Q',*q,*e])
        elif op=='curveTo': cur.append(['C',*a[0],*a[1],*a[2]])
        elif op in('closePath','endPath'): cs.append(cur)
    dots=[];keep=[]
    for k in cs:
        xs=[v for s in k for v in s[1::2]]; ys=[v for s in k for v in s[2::2]]; w=max(xs)-min(xs);h=max(ys)-min(ys); cy=(max(ys)+min(ys))/2
        round_=c in 'i.!' and .75<w/h<1.35 and (c!='i' or min(ys)>.5*U)
        (dots if round_ else keep).append(k if not round_ else [ (max(xs)+min(xs))/2/U, cy/U, (w+h)/4/U ])
    out[c]={'a':gs[g].width/U,'p':[[[s[0]]+[round(v/U,4) for v in s[1:]] for s in k] for k in keep],'d':dots}
    if c in 'i.!xEnpgç': 
        b=BoundsPen(gs); gs[g].draw(b); print(c,[round(v/U,3) for v in b.bounds],'adv',round(gs[g].width/U,3),'dots',dots)
kern={}
if 'GPOS' in f:
    for l in f['GPOS'].table.LookupList.Lookup:
        for st in l.SubTable:
            if st.LookupType==9: st=st.ExtSubTable
            if st.LookupType!=2: continue
            cov=st.Coverage.glyphs
            for A in chars:
                a=cm.get(ord(A))
                if a not in cov: continue
                for B in chars:
                    b=cm.get(ord(B)); v=None
                    if st.Format==1:
                        for r in st.PairSet[cov.index(a)].PairValueRecord:
                            if r.SecondGlyph==b and r.Value1: v=r.Value1.XAdvance
                    else:
                        r=st.Class1Record[st.ClassDef1.classDefs.get(a,0)].Class2Record[st.ClassDef2.classDefs.get(b,0)]
                        if r.Value1: v=getattr(r.Value1,'XAdvance',0)
                    if v and A+B not in kern: kern[A+B]=round(v/U,4)
open(H+'/../assets/letters.js','w').write('window.LETTERS='+json.dumps({'g':out,'k':kern},separators=(',',':'),ensure_ascii=False)+';'); print(len(out),'glyphs',len(kern),'pairs')
