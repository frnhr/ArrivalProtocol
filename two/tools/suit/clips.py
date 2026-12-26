"""The performance. Units: metres, degrees, seconds. Feet are given in the actor's space; planted boots cancel the root travel exactly."""
from rig import *
CL = {}
TOE = np.array([-.16, .19])     # ball of the boot from the ankle (y, z)
TAU = 2*np.pi
def heel(th):
    """ankle offset when the boot peels off around its toe by th degrees"""
    a = np.radians(th); y, z = -TOE; return np.array([0, y*np.cos(a)-z*np.sin(a)-y, y*np.sin(a)+z*np.cos(a)-z])
def add(name, dur, keys, loop=True, post=None, follow=None, **meta):
    n = int(round(dur*FPS))+1; ts = np.arange(n)/FPS; f = chan(keys, dur, loop); q = {k: np.repeat(np.atleast_1d(np.asarray(v, float))[None], n, 0) for k, v in D.items()}
    for k, g in f.items(): q[k] = np.array([np.atleast_1d(g(t)) for t in ts])
    if post: post(q, ts/dur, ts)
    for k, (fr, da, mix) in (follow or {}).items():
        x = q[k][:-1] if loop else q[k]; y = spring(x, fr, da, loop); y = np.vstack([y, y[:1]]) if loop else y; q[k] = q[k]*(1-mix)+y*mix
    CL[name] = (ts, q, dict(loop=loop, duration=dur, **meta))
def jolt(ph, at, dur, f=5.5, k=9):
    """ring-down after a boot clamps on; periodic"""
    d = ((ph-at) % 1)*dur; return np.exp(-d*k)*np.sin(d*TAU*f)
def gait(q, ph, S, trav, foot, lift, land, height, x=0, peel=26, toe=-14, late=.05, place=None):
    """boot path: locked, heel peels, pops free, swings low, reaches, clamps"""
    mid = ((land+1+lift)/2) if place is None else place; k = 'f'+foot; r = 'r'+foot
    for i, p in enumerate(ph):
        tr = trav(p); 
        def loc(cyc): return (mid+cyc)*S-tr*S
        if lift <= p <= land:
            u = (p-lift)/(land-lift); s = smooth(0, 1, u); s = .35*s+.65*smooth(.0, 1, u**.9); a, b = loc(-1), loc(0); h = np.sin(np.pi*u**.75)**1.3*height
            th = peel*(1-smooth(0, .38, u))+toe*smooth(.35, .8, u)*(1-smooth(.96, 1, u)*0); H = heel(peel)*(1-smooth(0, .5, u))
            hh = np.array([0, .16-.16*np.cos(np.radians(toe)), 0])*smooth(.5, 1, u)+np.array([0, .02, 0])*smooth(.5, .8, u)
            q[k][i] = np.array([x, h, a+(b-a)*s])+H+hh; q[r][i] = [q[r][i][0], th, 0]
        else:
            pp = p if p > land else p+1; z = loc(0) if p > land else loc(-1)
            down = 1-smooth(land, land+late, pp); up = smooth(lift+1-.13, lift+1, pp)**1.6
            q[k][i] = np.array([x, .02*down, z])+heel(peel*up); q[r][i] = [q[r][i][0], toe*down+peel*up, 0]
def cyc(ph, c, k=1): return np.cos(TAU*k*(ph-c))
def travel(name, trav): CL[name][2]['travel'] = [round(float(trav(p)), 5) for p in np.linspace(0, 1, 65)]

# ---------------- crew ----------------
LOW = dict(w=(-.035,1.20,.36), wr=(14,28,0))
STAND = dict(fL=(.02,0,.05), fR=(-.03,0,-.06), rL=(8,0,0), rR=(-12,0,0), p=(0,-.022,-.005), pr=(-3,1,0), c=(2,3,0))
def breathe(q, ph, ts, n=2, a=1.):
    b = np.sin(TAU*n*ph)+.25*np.sin(TAU*2*n*ph+.6); q['c'][:, 1] -= .7*a*b; q['w'][:, 1] += .005*a*b; q['w'][:, 2] += .004*a*b; q['h'][:, 1] += .5*a*b; q['p'][:, 1] += .0015*a*b
    for k, x in (('hL', 1), ('hR', -1)): q[k][:, 1] += .005*a*b; q[k][:, 0] += x*.004*a*b
add('idle', 6.0, [(0, {**STAND, **LOW, 'h': (0,-2,0)}), (1.6, dict(p=(.016,-.026,.004), pr=(-4,1,1), c=(4,3,-1), h=(6,3,0), w=(-.03,1.195,.36), wr=(17,30,2))),
                  (3.3, dict(p=(-.010,-.020,.010), pr=(-2,2,-.6), c=(0,4,1), h=(-9,1,-1), w=(-.04,1.205,.355), wr=(11,27,-2))), (4.7, dict(p=(-.016,-.024,-.012), pr=(-2,.5,-1), c=(-1,2,.6), h=(-3,4,0), w=(-.04,1.20,.36), wr=(13,29,0)))],
    post=lambda q, ph, ts: breathe(q, ph, ts, 2), follow=dict(w=(1.1,.8,.6), wr=(.9,.7,.6)))
AL = dict(w=(-.05,1.36,.40), wr=(4,3,0)); CROSS = dict(fL=(.04,0,.13), fR=(-.05,0,-.12), rL=(5,0,0), rR=(-28,0,0), p=(-.005,-.07,.0), pr=(-10,3,0), c=(6,5,0), h=(3,-4,0))
add('idle_alert', 5.0, [(0, {**CROSS, **AL}), (1.0, dict(c=(14,5,0), h=(9,-3,0), p=(.01,-.072,.004), wr=(6,2,0))), (1.9, dict(c=(15,6,0), h=(10,-3,0), p=(.012,-.074,.006), wr=(7,2,0))), (2.8, dict(c=(-4,5,0), h=(-7,-4,0), p=(-.012,-.070,-.004), wr=(1,4,0))), (4.0, dict(c=(-5,6,0), h=(-9,-4,0), p=(-.014,-.074,-.004), wr=(1,3,0)))],
    post=lambda q, ph, ts: breathe(q, ph, ts, 2, 1.1), follow=dict(w=(1.6,.7,.5), wr=(1.4,.6,.7)))
AIM = dict(w=(-.04,1.475,.40), wr=(-2,-3,0), c=(8,4,3), h=(-2,2,-5), eR=(-1,-.75,-.2), eL=(.6,-1,-.1))
add('aim', 3.0, [(0, {**CROSS, **AIM}), (.8, dict(w=(-.036,1.471,.40), wr=(-1.4,-2.6,0))), (1.7, dict(w=(-.043,1.478,.402), wr=(-2.5,-3.3,.4))), (2.4, dict(w=(-.040,1.473,.40), wr=(-1.9,-2.7,-.2)))], post=lambda q, ph, ts: breathe(q, ph, ts, 1, .5))
F0 = {**CROSS, **AIM}
add('fire', .8, [(0, F0), (.033, dict(w=(-.043,1.482,.352), wr=(-3,-9,-2), c=(6,1,3), p=(-.006,-.072,-.012), h=(-2,3,-5))), (.10, dict(w=(-.045,1.502,.345), wr=(-3.5,-12,-3), c=(4.5,-1,4), p=(-.007,-.075,-.022), h=(-2,5,-6))), (.27, dict(w=(-.038,1.470,.408), wr=(-1.4,-1.0,1), c=(8.6,4.6,2.6), p=(-.004,-.071,.003), h=(-2,1.4,-5))), (.48, dict(w=(-.041,1.477,.399), wr=(-2.1,-3.4,0), c=(7.9,3.8,3))), (.8, F0)], loop=False)
CR = dict(p=(-.02,-.405,-.03), pr=(-14,2,0), c=(10,7,0), h=(2,-5,0), fL=(.04,0,.33), rL=(4,0,0), fR=(-.05,0,-.36), rR=(-10,58,0), kL=6, kR=2, w=(-.05,1.32,.37), wr=(6,-8,0))
CR['fR'] = tuple(np.array([-.04, 0, -.30])+heel(58)); 
add('crouch_idle', 5.0, [(0, CR), (1.7, dict(c=(14,8,0), h=(8,-6,0), wr=(9,-9,1), p=(-.014,-.409,-.026))), (3.4, dict(c=(6,7,0), h=(-6,-4,0), wr=(3,-7,-1), p=(-.026,-.403,-.032)))], post=lambda q, ph, ts: breathe(q, ph, ts, 2), follow=dict(w=(1.4,.7,.5)))
CA = {**CR, **AIM, 'c': (14,3,3), 'p': (-.015,-.40,-.01)}
add('crouch_aim', 3.0, [(0, CA), (1.0, dict(w=(-.036,1.471,.40), wr=(-1.4,-2.6,0))), (2.0, dict(w=(-.043,1.478,.402), wr=(-2.5,-3.3,.4)))], post=lambda q, ph, ts: breathe(q, ph, ts, 1, .5))
add('crouch_fire', .8, [(0, CA), (.033, dict(w=(-.043,1.482,.352), wr=(-3,-9,-2), c=(12,0,3))), (.10, dict(w=(-.045,1.502,.345), wr=(-3.5,-12,-3), c=(10.5,-2,4), p=(-.017,-.405,-.024))), (.27, dict(w=(-.038,1.470,.408), wr=(-1.4,-1,1), c=(14.6,3.6,2.6), p=(-.014,-.40,-.007))), (.48, dict(w=(-.041,1.477,.399), wr=(-2.1,-3.4,0), c=(13.9,2.9,3))), (.8, CA)], loop=False)
mid = dict(fR=tuple(np.array([-.04, .015, -.16])+heel(36)), rR=(-12,36,0), fL=(.03,.0,.33), rL=(5,0,0), p=(-.01,-.20,.0), pr=(-10,9,0), c=(4,12,0), h=(2,-9,0), w=(-.04,1.24,.37), wr=(10,12,0))
add('to_crouch', 1.0, [(0, {**STAND, **LOW, 'h': (0,-2,0)}), (.12, dict(p=(.02,-.012,-.012), c=(2,1,0), fL=(.02,.0,.05))), (.30, dict(fL=(.03,.07,.20), rL=(6,-10,0), p=(-.03,-.06,.0), c=(3,8,0))), (.42, dict(fL=(.03,0,.33), rL=(5,0,0))), (.50, mid), (.78, {**CR, 'p': (-.02,-.425,-.028), 'c': (10,11,0), 'w': (-.05,1.29,.37)}), (1.0, CR)], loop=False)
add('from_crouch', 1.1, [(0, CR), (.14, dict(p=(-.01,-.42,.0), c=(8,13,0), h=(2,-10,0))), (.50, {**mid, 'c': (4,14,0)}), (.62, dict(fL=(.03,0,.33), rL=(5,8,0))), (.78, dict(fL=(.03,.06,.18), rL=(6,10,0), p=(-.02,-.03,.0), c=(3,3,0))), (.90, dict(fL=(.02,0,.05), rL=(8,0,0))), (1.1, {**STAND, **LOW, 'h': (0,-2,0)})], loop=False)

def walk(name, S, T, L, R, h, y, lean, cl, sway, wpn, peel=26, amp=1., tr=.020, width=0, heavy=1.):
    trav = lambda p: p+tr*np.sin(TAU*2*(p-L[1]+.02))
    def post(q, ph, ts):
        gait(q, ph, S, trav, 'L', *L, h, width, peel); gait(q, ph, S, trav, 'R', *R, h, -width, peel)
        ml, mr = (L[0]+L[1])/2, (R[0]+R[1])/2
        q['p'][:, 0] += -sway*cyc(ph, ml); q['p'][:, 1] += y+.016*amp*cyc(ph, ml+.02, 2); q['p'][:, 2] += lean*.0035+.012*amp*cyc(ph, L[1], 2)
        q['pr'][:, 0] += -7*amp*cyc(ph, L[1]+.03); q['pr'][:, 2] += 2.6*amp*cyc(ph, ml-.03); q['pr'][:, 1] += lean*.4+1.5*amp*cyc(ph, L[0], 2)
        q['c'][:, 0] += 8.5*amp*cyc(ph, L[1]+.08); q['c'][:, 1] += lean*.6+1.6*amp*cyc(ph, L[1]+.10, 2); q['c'][:, 2] += -2.2*amp*cyc(ph, ml+.03)
        q['h'][:, 0] += -2.5*amp*cyc(ph, L[1]+.1); q['h'][:, 1] += -lean*.75
        for at in (L[1], R[1]):
            j = jolt(ph, at+.012, T)*heavy; q['p'][:, 1] -= .010*j; q['c'][:, 1] += 2.0*j; q['h'][:, 1] += 1.8*jolt(ph, at+.035, T, 5, 8)*heavy; q['w'][:, 1] -= .013*jolt(ph, at+.03, T, 4.2, 6)*heavy; q['wr'][:, 1] += 2.2*jolt(ph, at+.04, T, 4, 6)*heavy
        q['w'][:, 0] += -.018*amp*cyc(ph, L[1]+.14); q['w'][:, 1] += .010*amp*cyc(ph, ml+.1, 2); q['wr'][:, 0] += 5*amp*cyc(ph, L[1]+.15); q['wr'][:, 2] += 3*amp*cyc(ph, ml+.1)
    add(name, T, [(0, {**wpn, **cl})], post=post, follow=dict(c=(2.6,.55,.5), h=(2.4,.5,.5)), stride=S); travel(name, trav)
walk('walk', .84, 1.6, (.05,.41), (.55,.91), .075, -.034, 5, {}, .032, LOW)
walk('run', 1.36, 1.0, (.03,.47), (.53,.97), .15, -.100, 14, dict(c=(0,2,0)), .022, dict(w=(-.03,1.26,.36), wr=(22,14,0)), peel=38, amp=1.45, tr=.012, heavy=1.3)
walk('crouch_walk', .60, 1.5, (.05,.42), (.55,.92), .07, -.235, 24, dict(h=(0,-6,0)), .035, dict(w=(-.05,1.33,.38), wr=(6,-14,0)), peel=22, amp=.8, width=.02, heavy=.6)
walk('walk_alert', .70, 1.5, (.05,.41), (.55,.91), .06, -.06, 6, {}, .028, AL, peel=22, amp=.6, heavy=.7)

add('melee', 1.25, [(0, {**CROSS, **AL}), (.10, dict(w=(-.06,1.34,.38), c=(4,4,0))), (.34, dict(w=(-.13,1.36,.30), wr=(42,-6,-30), c=(-24,1,-4), pr=(-20,1,0), p=(-.02,-.06,-.07), h=(18,-2,0), eR=(-1,-.6,-.6))), (.41, dict(w=(-.13,1.37,.31), wr=(46,-8,-34), c=(-26,1,-4), p=(-.02,-.06,-.075))),
    (.53, dict(w=(.03,1.44,.47), wr=(62,-10,-20), c=(24,13,4), pr=(4,9,0), p=(.02,-.10,.13), h=(-22,-8,0), eR=(-1,-.2,-.3), fR=tuple(np.array([-.05,0,-.12])+heel(16)), rR=(-24,16,0))), (.66, dict(w=(.035,1.42,.455), wr=(64,-6,-18), c=(27,16,5), p=(.02,-.105,.14))), (.95, dict(w=(-.02,1.35,.39), wr=(16,6,-4), c=(8,7,0), pr=(-8,4,0), p=(-.004,-.08,.02), h=(2,-5,0), eR=(-.6,-1,-.35), fR=(-.05,0,-.12), rR=(-28,0,0))), (1.25, {**CROSS, **AL, 'eR': (-.55,-1,-.35)})], loop=False)
add('hit', 1.3, [(0, {**STAND, **LOW, 'gL': 1, 'h': (0,-2,0)}), (.07, dict(c=(-16,-10,-7), h=(9,10,4), p=(-.02,-.03,-.05), w=(-.08,1.22,.36))), (.20, dict(c=(-24,-17,-10), h=(-6,-12,-6), pr=(-9,-7,-3), p=(-.04,-.05,-.13), w=(-.14,1.33,.35), wr=(-14,2,-24), gL=0, hL=(.47,1.42,.27), aL=(0,-20,0), cuL=(12,10,5))), (.42, dict(c=(-10,2,-3), h=(6,6,2), pr=(-6,3,-1), p=(-.01,-.075,-.02), w=(-.09,1.18,.37), wr=(4,24,-8), hL=(.40,1.26,.36))), (.66, dict(c=(6,12,3), h=(1,-4,0), pr=(-2,4,1), p=(.01,-.07,.035), w=(-.03,1.17,.36), wr=(16,32,3), gL=.6, hL=(.20,1.15,.45))), (.86, dict(gL=1, cuL=(38,38,20))), (.95, dict(c=(1,1,-1), p=(0,-.018,-.012), w=(-.04,1.21,.355))), (1.3, {**STAND, **LOW, 'h': (0,-2,0)})], loop=False)
add('use_panel', 5.0, [(0, dict(STAND, gL=0, w=(-.27,1.02,.30), wr=(6,62,0), hL=(.10,1.30,.50), aL=(0,-34,0), cuL=(8,58,30), c=(4,7,0), h=(2,9,0), eL=(.9,-.8,-.2))), (.35, dict(hL=(.09,1.335,.52))), (.50, dict(hL=(.09,1.345,.553), c=(5,7.6,0))), (.62, dict(hL=(.09,1.34,.52))), (1.05, dict(hL=(.17,1.30,.51))), (1.2, dict(hL=(.17,1.295,.55), h=(5,10,0))), (1.32, dict(hL=(.17,1.295,.51))), (1.9, dict(hL=(.13,1.27,.47), c=(3,5,0), h=(1,2,0))), (2.7, dict(hL=(.13,1.268,.468), h=(0,1,0), p=(.012,-.026,0))), (3.05, dict(hL=(.06,1.37,.515), h=(1,8,0), c=(3,7,0))), (3.2, dict(hL=(.06,1.375,.553))), (3.75, dict(hL=(.155,1.375,.553), c=(6,8,0))), (3.95, dict(hL=(.155,1.37,.51)))], post=lambda q, ph, ts: breathe(q, ph, ts, 2, .6), follow=dict(c=(1.5,.7,.5)))
add('throw', 1.7, [(0, {**STAND, **LOW, 'gL': 1, 'h': (0,-2,0)}), (.18, dict(gL=1, c=(4,6,0))), (.34, dict(gL=0, hL=(.30,1.22,.36), cuL=(60,60,40), eL=(1,-.7,-.3))), (.62, dict(hL=(.46,1.66,.05), aL=(0,30,0), c=(34,-7,5), pr=(16,-3,0), p=(.03,-.05,-.08), h=(-34,2,-3), w=(-.12,1.20,.34), wr=(2,24,-6), eL=(1,-.3,-.8))), (.74, dict(hL=(.465,1.665,.035), c=(36,-8,5), p=(.03,-.05,-.085), cuL=(62,62,40))), (.88, dict(hL=(.30,1.66,.42), aL=(0,-10,0), c=(-2,8,-2), pr=(2,5,0), p=(.0,-.07,.05), h=(2,-6,0), cuL=(10,10,6), eL=(1,-.5,-.1))), (1.02, dict(hL=(.10,1.32,.52), aL=(0,-24,0), c=(-20,17,-5), pr=(-10,8,0), p=(-.01,-.08,.09), h=(16,-10,0), cuL=(4,4,4))), (1.30, dict(hL=(.12,1.16,.47), c=(-4,7,0), pr=(-4,2,0), p=(0,-.03,.01), h=(2,0,0), gL=.6, cuL=(30,30,20))), (1.45, dict(gL=1)), (1.7, {**STAND, **LOW, 'h': (0,-2,0)})], loop=False, release=.90)
# death: the body goes slack, one boot stays locked and holds it like weed on a rock
SL = dict(fL=(.02,0,.05), rL=(8,0,0), rR=(0,28,0), hL=(.42,1.45,.40), hR=(-.42,1.36,.44), eL=(.9,-.7,-.4), eR=(-.9,-.7,-.4), aL=(0,24,0), aR=(0,24,0), cuL=(30,34,16), cuR=(22,40,16), gL=0, gR=0)
PEEL = dict(fL=tuple(np.array([.02,0,.05])+heel(24)), rL=(8,24,0))      # only the toe magnet still holds
DE = dict(SL, p=(.075,-.012,-.17), pr=(10,-21,-7), c=(4,13,-3), h=(-7,10,8), fl=0) | PEEL
add('die', 4.2, [(0, {**STAND, **LOW, 'gL': 1, 'gR': 1, 'fl': 0, 'h': (0,-2,0)}), (.08, dict(c=(-14,-12,-6), h=(6,12,4), p=(-.01,-.03,-.05))), (.26, dict(c=(-20,-16,-9), h=(-10,-14,-8), pr=(-8,-9,-4), p=(-.03,-.05,-.13), gL=0, gR=1, hL=(.46,1.36,.32))), (.75, dict(c=(-8,14,-4), h=(2,18,3), pr=(-2,4,-1), p=(.0,-.12,-.04), gR=.35, hR=(-.36,1.12,.44), hL=(.38,1.12,.42), cuL=(40,40,20), fR=(-.03,0,-.06), rR=(-12,0,0))), (1.15, dict(gR=0, fL=(.02,0,.05), rL=(8,0,0), c=(-2,20,-2), h=(0,22,6), p=(.01,-.10,-.01), fR=tuple(np.array([-.03,0,-.06])+heel(14)), rR=(-12,14,0))),
    (2.0, dict(PEEL, p=(.035,-.045,-.05), pr=(4,-4,-3), c=(2,19,-2), h=(-4,13,8), hL=(.40,1.28,.44), hR=(-.40,1.22,.46), fR=(-.04,.17,-.02), rR=(-4,34,0))), (3.1, dict(PEEL, p=(.065,-.02,-.135), pr=(8,-15,-6), c=(4,15,-3), h=(-6,11,8), hL=(.42,1.42,.41), hR=(-.42,1.33,.45), fR=(-.05,.30,.10), rR=(0,26,0))), (4.2, DE | dict(fR=(-.05,.33,.14)))], loop=False)
def sway(q, ph, ts):
    for i, (k, a) in enumerate((('hL', .022), ('hR', .026))): q[k][:, 1] += a*np.sin(TAU*ph-1.1-i*.5); q[k][:, 2] += a*np.cos(TAU*ph-1.6-i)
    q['h'][:, 1] += 3*np.sin(TAU*ph-1.4); q['h'][:, 0] += 2*np.sin(TAU*ph+.5)
DE2 = DE | dict(fR=(-.05,.33,.14))
add('dead_float', 9.0, [(0, DE2), (3.0, dict(p=(.095,-.020,-.150), pr=(15,-18,-9), c=(6,14,-2))), (6.0, dict(p=(.060,-.010,-.180), pr=(7,-23,-5), c=(2,11,-4), fR=(-.05,.35,.17)))], post=sway)
add('dead_drift', 10.0, [(0, dict(SL, fl=1, rL=(6,34,0), rR=(-4,30,0), fL=(.03,.10,.20), fR=(-.05,.14,.06), kL=8, p=(0,.35,0), pr=(0,8,0), c=(5,12,2), h=(-6,14,7))), (3.3, dict(pr=(5,12,4), p=(.02,.37,0), c=(3,15,1), fL=(.03,.12,.23))), (6.6, dict(pr=(-3,5,-3), p=(-.01,.34,.01), c=(6,10,3), fR=(-.05,.12,.03)))], post=sway)

# ---------------- the suit with nobody in it ----------------
PU = dict(fL=(-.015,0,.012), fR=(.015,0,-.012), p=(0,-.004,0), pr=(0,0,0), c=(0,0,0), h=(5,3,8), gL=0, gR=0, hL=(.335,.985,.17), hR=(-.345,1.03,.235), eL=(.7,-.3,-1), eR=(-.8,-.3,-1), aL=(0,-8,0), aR=(0,22,0), cuL=(30,30,14), cuR=(16,10,2))
tw = lambda t, d: [(t, {}), ]
add('puppet_idle', 8.0, [(0, PU), (2.9, dict(cuR=(16,10,2))), (2.96, dict(cuR=(44,10,2))), (3.06, dict(cuR=(40,10,2))), (3.13, dict(cuR=(16,10,2))), (4.6, dict(h=(5,3,8), c=(0,0,0))), (4.70, dict(h=(-15.5,3,5))), (4.76, dict(h=(-13.4,3,5.4))), (4.82, dict(h=(-14.2,3,5.2))), (6.9, dict(h=(-14.2,3,5.2), hR=(-.345,1.03,.235))), (7.02, dict(h=(6,3,8.4), hR=(-.348,1.043,.245))), (7.08, dict(h=(5,3,8), hR=(-.345,1.03,.235)))])
def pw(q, ph, ts):
    S, T = .72, 2.2; trav = puppet_trav; gait(q, ph, S, trav, 'L', .03, .19, .10, -.015, 6, -4, .012, place=.64); gait(q, ph, S, trav, 'R', .46, .80, .012, .02, 22, 10, .02, place=1.14)
    a = smooth(.04, .15, ph)-smooth(.48, .80, ph); q['p'][:, 0] += .030-.062*a; q['p'][:, 1] += -.045-.012*jolt(ph, .19, T, 9, 14)-.006*jolt(ph, .80, T, 9, 14)
    q['pr'][:, 2] += -3.5+6*a; q['pr'][:, 0] += 4-9*a; q['pr'][:, 1] += 2
    j = jolt(ph, .19, T, 9, 12)+.7*jolt(ph, .80, T, 9, 12); q['c'][:, 1] += 1.2*j; q['hL'][:, 2] += .035*(1-a)+.02*jolt(ph, .22, T, 1.6, 2.2); q['hR'][:, 1] += .012*j; q['hR'][:, 2] += .012*jolt(ph, .22, T, 1.5, 2.0)
    lock = euler(4, 3, 7)                    # the head keeps one heading in the world whatever the body does
    for i in range(len(ph)):
        m = (euler(*q['pr'][i])@euler(*q['c'][i])).T@lock; q['h'][i] = [np.degrees(np.arctan2(m[0,2], m[2,2])), np.degrees(np.arcsin(-m[1,2])), np.degrees(np.arctan2(m[1,0], m[1,1]))]
puppet_trav = lambda p: float(.46*smooth(.03, .24, p)+.54*smooth(.44, .88, p))
add('puppet_walk', 2.2, [(0, PU)], post=pw, stride=.72); travel('puppet_walk', puppet_trav)
def trem(q, ph, ts):
    m = smooth(.52, .60, ts)*(1-smooth(1.15, 1.3, ts)); n = np.sin(ts*TAU*11)+.6*np.sin(ts*TAU*7.3+1)
    q['hL'][:, 0] += .006*n*m; q['hR'][:, 1] += .007*n*m; q['c'][:, 2] += .7*n*m
add('puppet_attack', 1.9, [(0, PU), (.10, dict(h=(5,3,8))), (.17, dict(h=(0,-6,0))), (.30, {**PU, 'h': (0,-6,0)}), (.42, dict(hL=(.27,1.60,.50), hR=(-.25,1.66,.47), aL=(0,-30,0), aR=(0,-30,0), cuL=(4,4,2), cuR=(4,4,2), c=(0,-4,0), p=(0,-.012,-.02), eL=(1,-.5,0), eR=(-1,-.5,0))), (.52, dict(p=(0,-.055,.24), pr=(0,15,0), c=(0,9,0), h=(0,-22,0), hL=(.16,1.63,.56), hR=(-.15,1.68,.555), cuL=(50,52,30), cuR=(50,52,30), fL=tuple(np.array([-.015,0,.012])+heel(16)), fR=tuple(np.array([.015,0,-.012])+heel(20)), rL=(0,16,0), rR=(0,20,0))), (.60, dict(p=(0,-.05,.225), pr=(0,14,0))), (1.2, dict(p=(0,-.05,.225), pr=(0,14,0), c=(0,9,0), h=(0,-22,0), hL=(.14,1.60,.53), hR=(-.13,1.65,.52), cuL=(58,60,34), cuR=(58,60,34), fL=tuple(np.array([-.015,0,.012])+heel(16)), fR=tuple(np.array([.015,0,-.012])+heel(20)), rL=(0,16,0), rR=(0,20,0))), (1.55, {**PU, 'rL': (0,0,0), 'rR': (0,0,0), 'hL': (.33,1.10,.30), 'hR': (-.33,1.12,.33)}), (1.9, PU)], loop=False, post=trem, strike=.52)
add('puppet_hit', .9, [(0, PU), (.05, dict(c=(-11,-5,-6), h=(22,-9,20), p=(0,-.004,-.045))), (.12, dict(c=(-12,-6,-6), h=(26,-6,24), p=(0,-.004,-.05))), (.45, dict(c=(-12,-6,-6), h=(26,-6,24), p=(0,-.004,-.05))), (.62, dict(c=(0,0,0), p=(0,-.004,0))), (.70, dict(h=(26,-6,24))), (.80, dict(h=(4,3,8))), (.9, PU)], loop=False)
PD = dict(p=(.02,.0,.125), pr=(-6,20,5), c=(-4,18,4), h=(9,19,14), hL=(.36,1.24,.46), hR=(-.36,1.16,.48), aL=(0,30,0), aR=(0,40,0), cuL=(22,20,8), cuR=(18,14,6), eL=(.9,-.7,-.4), eR=(-.9,-.7,-.4), fL=tuple(np.array([-.015,0,.012])+heel(20)), rL=(0,20,0), fR=(.015,.09,-.12), rR=(-4,42,0))
add('puppet_die', 3.6, [(0, PU), (.06, dict(c=(9,4,5), h=(-20,6,-12))), (.14, dict(c=(-6,-3,-4), h=(18,-5,16))), (.22, dict(c=(4,2,2), h=(-9,6,-4))), (.5, dict(c=(0,3,0), h=(4,16,6), p=(0,-.012,.0), cuL=(30,30,14), cuR=(16,10,2), hL=(.335,.985,.17), hR=(-.345,1.03,.235))), (1.1, dict(c=(-1,12,1), h=(6,17,11), p=(.005,-.03,.03), pr=(-1,6,1))), (2.2, dict(p=(.014,-.01,.085), pr=(-4,15,4), c=(-3,18,3), h=(9,20,14), hL=(.36,1.13,.41), hR=(-.36,1.09,.44), fL=tuple(np.array([-.015,0,.012])+heel(12)), rL=(0,12,0), fR=tuple(np.array([.015,.03,-.05])+heel(20)), rR=(-2,24,0))), (3.6, PD)], loop=False)
