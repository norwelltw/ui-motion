"""assets/letters.js -> assets/puffs.js : the letters of the pool and of the glass, blown up like floats.
The height of the skin solves a membrane under pressure (laplacian = -1) inside the outline; its square root gives a round shoulder."""
import json, os
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import spsolve
from scipy.spatial import Delaunay
from scipy.ndimage import map_coordinates
H = os.path.dirname(os.path.abspath(__file__)) + "/../assets/"; G = json.loads(open(H + "letters.js").read().split("=", 1)[1].rstrip().rstrip(";"))["g"]
def flat(k, n=9):
    p = []; q = None
    for s in k:
        if s[0] in "ML": q = np.array(s[1:3]); p.append(q); continue
        c = [q] + [np.array(s[i:i + 2]) for i in range(1, len(s), 2)]
        for u in np.linspace(0, 1, n + 1)[1:]:
            b = list(c)
            while len(b) > 1: b = [b[i] * (1 - u) + b[i + 1] * u for i in range(len(b) - 1)]
            p.append(b[0])
        q = c[-1]
    return np.array(p)
def even(p, d): # points at a regular distance along a closed line
    p = np.vstack([p, p[:1]]); l = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]; n = max(12, int(round(l[-1] / d))); t = np.linspace(0, l[-1], n + 1)[:-1]; return np.stack([np.interp(t, l, p[:, 0]), np.interp(t, l, p[:, 1])], 1)
def inside(P, loops):
    r = np.zeros(len(P), bool)
    for p in loops:
        q = np.roll(p, 1, 0)
        for a, b in zip(p, q):
            m = (a[1] > P[:, 1]) != (b[1] > P[:, 1]); r ^= m & (P[:, 0] < (b[0] - a[0]) * (P[:, 1] - a[1]) / (b[1] - a[1] if b[1] != a[1] else 1e-12) + a[0])
    return r
out = {}; c_ = 1 / 220; K = 1.15
for ch in sorted(set("Del’au.Onwatr" "EvIgs")):
    if not G[ch]["p"]: continue
    loops = [even(flat(k), .012) for k in G[ch]["p"]]; allp = np.vstack(loops); lo, hi = allp.min(0) - .03, allp.max(0) + .03; nx, ny = np.ceil((hi - lo) / c_).astype(int)
    X, Y = np.meshgrid(lo[0] + np.arange(nx) * c_, lo[1] + np.arange(ny) * c_); M = inside(np.stack([X.ravel(), Y.ravel()], 1), loops).reshape(ny, nx); idx = -np.ones((ny, nx), int); idx[M] = np.arange(M.sum()); n = M.sum(); jj, ii = np.nonzero(M); r, c, v = [np.arange(n)], [np.arange(n)], [np.full(n, 4.0)]
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)): k = idx[jj + dy, ii + dx]; ok = k >= 0; r.append(np.arange(n)[ok]); c.append(k[ok]); v.append(np.full(ok.sum(), -1.0))
    U = np.zeros((ny, nx)); U[M] = spsolve(coo_matrix((np.concatenate(v), (np.concatenate(r), np.concatenate(c))), shape=(n, n)).tocsr(), np.full(n, c_ * c_)); gy, gx = np.gradient(U, c_)
    at = lambda F, P: map_coordinates(F, [(P[:, 1] - lo[1]) / c_, (P[:, 0] - lo[0]) / c_], order=1)
    from scipy.spatial import cKDTree
    d = .021; a, b = np.meshgrid(np.arange(lo[0], hi[0], d), np.arange(lo[1], hi[1], d * .866)); a = a + (np.arange(b.shape[0]) % 2)[:, None] * d / 2; I = np.stack([a.ravel(), b.ravel()], 1); I = I[inside(I, loops)]; I = I[cKDTree(allp).query(I)[0] > .010]
    P = np.vstack([allp, I]); T = Delaunay(P).simplices; C = P[T].mean(1); T = T[inside(C, loops)]; e1, e2 = P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]; ar = e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]; T = T[np.abs(ar) > 1e-9]; ar = ar[np.abs(ar) > 1e-9]; T[ar < 0] = T[ar < 0][:, ::-1]
    nb = len(allp); u = np.maximum(at(U, P), 0); u[:nb] = 0; h = K * np.sqrt(u)
    Q = P.copy()  # the slope on the edge is read a little inside
    nrm = []; o = 0
    for l in loops: t = np.roll(l, -1, 0) - np.roll(l, 1, 0); t /= np.hypot(*t.T)[:, None]; w = np.stack([-t[:, 1], t[:, 0]], 1); s = np.where(inside(l + w * .004, loops), 1, -1)[:, None]; Q[o:o + len(l)] = l + w * s * .007; nrm.append(-w * s); o += len(l)
    N3 = np.stack([-K * K * at(gx, Q) / 2, -K * K * at(gy, Q) / 2, h], 1); N3[:nb, :2] = np.vstack(nrm); N3[:nb, 2] = 0; N3 /= np.linalg.norm(N3, axis=1)[:, None] + 1e-12
    V = np.vstack([np.c_[P, h], np.c_[P, -h]]); NN = np.vstack([N3, N3 * [1, 1, -1]]); F = np.vstack([T, T[:, ::-1] + len(P)])
    out[ch] = {"v": np.round(V, 4).ravel().tolist(), "n": np.round(NN, 3).ravel().tolist(), "i": F.ravel().tolist()}; print(ch, len(V), "points", len(F), "faces, thick", round(2 * h.max(), 3))
open(H + "puffs.js", "w").write("window.PUFFS=" + json.dumps(out, separators=(",", ":")) + ";"); print(round(os.path.getsize(H + "puffs.js") / 1e3), "KB")
