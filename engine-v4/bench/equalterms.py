"""V4.1 against V4 L at equal terms on the final test's worker cuts: right suggestions at the same number of false activations, and at the
same number of words shown. Limits are read off the test itself, so this compares models, not products.

  python equalterms.py FINAL_DIR OUT.json      FINAL_DIR: OUT_DIR of final41.sh, after `segments.py cut` on its streams
"""
import sys,json,os,numpy as np
ROOT=os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)),'../..'))+'/';sys.path[:0]=[ROOT+'engine-v4/train',ROOT+'engine-v4/bench']
from livecurve import *; from offline import logits; from data import vocabulary
R=sys.argv[1].rstrip('/')+'/';ix={c:i for i,c in enumerate(vocabulary()[0])};out={};B=4000
def outcome(tr,S,best,s,th):  # right / false per person at one score limit
    U=sorted({p for _,p,*_ in S});u={p:i for i,p in enumerate(U)};m=np.zeros((len(U),3));hit=set();bad=0
    for c,p,*_ in S: m[u[p],0]+=c>=0
    for k in np.nonzero(s>th)[0]:
        g=[i for i,l in tr[k] if l==best[k]]
        if g: hit.add(g[0])
        elif tr[k]: m[u[S[tr[k][0][0]][1]],2]+=1
    for i in hit: m[u[S[i][1]],1]+=1
    return m
for sp in ('aslc_h5','pop_h5','wlasl_h4'):
    spec,seg,X,V,M=load(R+'st/'+sp);tr,S=truth(spec,seg,ix);asp=aspects(tr,S,json.load(open(R+f'cache/{sp}.json')));ok=M.sum(1)>0;res={}
    for n,m in (('V4L','engine-v4/models/v4.0-l1'),('V41','engine-v4/models/v4.1-l1')):
        z=logits(R+'st/'+sp,ROOT+m,asp);L=z[2];np.savez(R+f'st/{sp}.{n}.npz',L=L,E=z[3],P=z[4],**z[1])
        T=json.load(open(f'{ROOT}{m}/policy.json'))['temperature'];q=np.exp(L/T-(L/T).max(1,keepdims=True));q/=q.sum(1,keepdims=True);b=q[:,:C].argmax(1);s=np.where(ok,q[np.arange(len(b)),b]*(1-q[:,C]),-np.inf);res[n]=(b,s)
    known=sum(c>=0 for c,*_ in S);r={}
    for f in (.02,.035,.05,.1):
        ms={}
        for n,(b,s) in res.items():
            lo,hi=0,len(s);c=np.sort(s[np.isfinite(s)])[::-1]
            while lo<hi-1:
                mid=(lo+hi)//2
                if mid<len(c) and outcome(tr,S,b,s,c[mid])[:,2].sum()<=f*known: lo=mid
                else: hi=mid
            ms[n]=outcome(tr,S,b,s,c[lo])
        a,b2=ms['V4L'],ms['V41'];w=np.random.default_rng(0).integers(0,len(a),(B,len(a)));g=lambda m,i=1:100*m[...,i].sum(-1)/m[...,0].sum(-1);d=g(b2[w])-g(a[w]);r[f]={'V4L':round(g(a),1),'V41':round(g(b2),1),'difference':[round(float(x),1) for x in (g(b2)-g(a),*np.quantile(d,[.025,.975]))]}
    out[sp]={'right_at_same_false_activations':r};cov={}
    for share in (.3,.4,.5):
        for n,(b,s) in res.items(): k=int(share*known);t=np.sort(s)[::-1][k];m=outcome(tr,S,b,s,t);cov.setdefault(share,{})[n]=[round(100*m[:,1].sum()/known,1),int(m[:,2].sum())]
    out[sp]['right_pct_and_false_when_words_shown_equal_share_of_known']=cov;print(sp,json.dumps(out[sp]))
json.dump(out,open(sys.argv[2],'w'),indent=1)
