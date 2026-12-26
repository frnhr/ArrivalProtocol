"""Pose solver and key-frame helper: poses are written as body, feet, hands and weapon targets; limbs are solved by two-bone IK."""
from lib import *
from scipy.interpolate import PchipInterpolator, CubicSpline
B = json.load(open(os.path.join(WORK, 'bones.json'))); POS = {b[0]: np.array(b[2]) for b in B}; PAR = {b[0]: b[1] for b in B}
FPS = 30
Rslerp = lambda a, b, t: a if t <= 0 else b if t >= 1 else q2m(slerp(m2q(a), m2q(b), t))
def slerp(a, b, t):
    d = a@b
    if d < 0: b, d = -b, -d
    if d > .9995: r = a+(b-a)*t; return r/np.linalg.norm(r)
    o = np.arccos(d); return (np.sin((1-t)*o)*a+np.sin(t*o)*b)/np.sin(o)
def q2m(q):
    x, y, z, w = q; return np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)], [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)], [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])
def frame(d, pole):
    d = nrm(d); s = nrm(np.cross(pole, d)); return np.stack([s, np.cross(d, s), d], 1)
def ik(o, tgt, a, b, pole):
    """o joint, tgt end, lengths a,b -> mid point, clamped end"""
    v = tgt-o; L = np.linalg.norm(v); d = v/L; L2 = np.clip(L, abs(a-b)+.02, (a+b)*.995); c = (a*a+L2*L2-b*b)/(2*a*L2); s = np.sqrt(max(0, 1-c*c))
    p = nrm(pole-d*(pole@d)); return o+d*a*c+p*a*s, o+d*L2

# grip geometry in the bind hand: centre of a held bar relative to the wrist
GRIP = np.array([0, -.086, .040])
WEAPON = (rot((0,0,1), 90)@rot((1,0,0), -40)).T          # gun axes inside the right hand, constant
D = dict(p=(0,0,0), pr=(0,0,0), c=(0,0,0), h=(0,0,0),              # pelvis offset / pelvis rot / chest rot / head rot   (yaw, pitch, roll)
         fL=(0,0,0), fR=(0,0,0), rL=(0,0,0), rR=(0,0,0), kL=0., kR=0., fl=0., flL=0.,   # ankle offsets, foot rot, knee splay, legs float with the pelvis (all / left only)
         w=(-.035,1.20,.36), wr=(14,28,0), gR=1., gL=1.,             # weapon grip point and rot in chest space; hands on the weapon
         hL=(.30,1.13,.42), hR=(-.30,1.13,.42), aL=(0,0,0), aR=(0,0,0), eL=(.55,-1,-.35), eR=(-.55,-1,-.35),   # free hands, wrist rot, elbow poles
         cuL=(38,38,20), cuR=(38,38,20))                            # finger curl: index, others, thumb
def solve(q):
    R, T = {}, {}; g = lambda k: np.asarray(q[k], float)
    e = lambda k: euler(*g(k))
    R['root'] = np.eye(3); pp = POS['pelvis']+g('p'); R['pelvis'] = e('pr'); at = {'pelvis': pp}
    def child(b):
        p = PAR[b]; at[b] = at[p]+R[p]@(POS[b]-POS[p])
    child('chest'); R['chest'] = R['pelvis']@e('c'); child('head'); R['head'] = R['chest']@e('h')
    ch = lambda v: at['chest']+R['chest']@(np.asarray(v, float)-POS['chest'])
    # weapon and the two grips
    Rw = R['chest']@e('wr'); wp = ch(g('w'))
    for s, x in (('L', 1), ('R', -1)):
        child('arm'+s); child('leg'+s)
        # ---- arm ----
        Rg = Rw@rot((0,0,1), -90*x)@rot((1,0,0), -40)
        gc = wp if s == 'R' else wp+Rw@np.array([0, .0, .150]); wg = gc-Rg@GRIP
        k = float(q['g'+s]); free = ch(g('h'+s)); tg = free*(1-k)+wg*k
        a, b, c = POS['arm'+s], POS['fore'+s], POS['hand'+s]; la, lb = np.linalg.norm(b-a), np.linalg.norm(c-b)
        pole = R['chest']@g('e'+s); m, end = ik(at['arm'+s], tg, la, lb, pole)
        rp = np.array([x*.35, -1, -.3])
        R['arm'+s] = frame(m-at['arm'+s], pole)@frame(b-a, rp).T; Rf = frame(end-m, pole)@frame(c-b, rp).T
        Rh = Rslerp(Rf@e('a'+s), Rg, k)
        # share the wrist roll with the forearm
        rel = m2q(Rf.T@Rh); ax = nrm(c-b); tw = 2*np.degrees(np.arctan2(rel[:3]@ax, rel[3])); tw = (tw+180) % 360-180
        Rf = Rf@rot(ax, tw*.62); R['fore'+s] = Rf; R['hand'+s] = Rh; at['fore'+s] = m; at['hand'+s] = end
        cu = g('cu'+s); cw = np.array([24, 62, 34]) if s == 'R' else np.array([60, 62, 34]); cu = cu*(1-k)+cw*k
        for f, v in (('index', cu[0]), ('mid', cu[1]), ('ring', cu[1]*1.04), ('pinky', cu[1]*1.08)):
            R[f+'1'+s] = Rh@rot((1,0,0), v*.75-26); R[f+'2'+s] = R[f+'1'+s]@rot((1,0,0), v*1.0)
        R['thumb1'+s] = Rh@rot((0,1,0), x*cu[2]*.6)@rot((0,0,1), x*cu[2]*.5); R['thumb2'+s] = R['thumb1'+s]@rot((0,0,1), x*cu[2]*.9)
        # ---- leg ----
        a, b, c = POS['leg'+s], POS['shin'+s], POS['foot'+s]; fw = c+g('f'+s); Rt = e('r'+s)
        fl = max(float(q['fl']), float(q['flL']) if s == 'L' else 0.)
        fw = fw*(1-fl)+(at['pelvis']+R['pelvis']@(c+g('f'+s)-POS['pelvis']))*fl; Rt = Rslerp(Rt, R['pelvis']@Rt, fl)
        pole = R['pelvis']@euler(yaw=x*(8+float(q['k'+s])))@np.array([0, .0, 1.]); pole = pole+np.array([0, .25, 0])*(1-fl)
        m, end = ik(at['leg'+s], fw, np.linalg.norm(b-a), np.linalg.norm(c-b), pole); rp = np.array([x*.14, .1, 1.])
        R['leg'+s] = frame(m-at['leg'+s], pole)@frame(b-a, rp).T; R['shin'+s] = frame(end-m, pole)@frame(c-b, rp).T; R['foot'+s] = Rt
    for s in 'LR':
        for h, a, b in (('elbow', 'arm', 'fore'), ('knee', 'leg', 'shin')): R[h+s] = Rslerp(R[a+s], R[b+s], .5)
    R['weapon'] = R['handR']@WEAPON
    return {b[0]: m2q((R[PAR[b[0]]].T if PAR[b[0]] else np.eye(3))@R[b[0]]) for b in B if b[0] in R}, pp
def chan(keys, dur, loop):
    """keys: [(t, {channel: value})...] -> function(t) -> full pose"""
    ch = {}
    for t, d in keys:
        for k, v in d.items(): ch.setdefault(k, []).append((t, np.asarray(v, float)))
    f = {}
    for k, v in ch.items():
        v.sort(key=lambda a: a[0]); t = np.array([a[0] for a in v], float); y = np.array([np.atleast_1d(a[1]) for a in v])
        if len(t) == 1: f[k] = (lambda y: (lambda s: y))(y[0]); continue
        if loop:
            if t[-1] < dur-1e-6: t = np.append(t, t[0]+dur); y = np.vstack([y, y[:1]])
            n = len(t)-1; t = np.concatenate([t[:-1]-dur, t[:-1], t+dur]); y = np.concatenate([y[:-1], y[:-1], y])
        p = PchipInterpolator(t, y, axis=0, extrapolate=False); lo, hi = t[0], t[-1]
        f[k] = (lambda p, lo, hi: (lambda s: p(np.clip(s, lo, hi))))(p, lo, hi)
    return f
def spring(x, freq, damp, loop, dt=1/FPS):
    """second order follow-through on (n,k) samples"""
    w = 2*np.pi*freq; n = len(x); y = x[0].copy(); v = np.zeros_like(y); o = np.zeros_like(x)
    for rep in range(4 if loop else 1):
        for i in range(n):
            for _ in range(4):
                v += ((x[i]-y)*w*w-2*damp*w*v)*dt/4; y = y+v*dt/4
            o[i] = y
    return o
