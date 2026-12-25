"""Rebuilds the art: long arms, three-digit hands, hand-blocked textures. Usage: python remodel.py <original assets> <out dir>   (needs bpy, numpy)"""
import bpy, bmesh, sys, math, numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
SRC, OUT = sys.argv[-2].rstrip('/') + '/', sys.argv[-1].rstrip('/') + '/'
hexc = lambda s: np.array([int(s[i:i+2], 16) for i in (0, 2, 4)], float)
ramp = lambda *c: np.array([hexc(x) for x in c])

# ------------------------------------------------------------ ramps: few tones, cool shadows, warm lights
SKIN = ramp('6e3b45', '99524a', 'c47a58', 'dc9a6c', 'edb989'); HAIR = ramp('2b1a26', '472a2a', '6b3f2d', '8f5a37')
FUR = ramp('2c2a3a', '454052', '6b6068', '9c8c80'); HIDE = ramp('5a2f2c', '8a4a30', 'b56c3a', 'd18d4c'); CLOTH = ramp('8c7f79', 'b9ab94', 'd9cdae', 'eee5c9')
ROPE = ramp('6b4a35', 'a07a48', 'cfa964', 'e6c988'); BONE = ramp('a08d80', 'd9c9a6', 'f3e9cd', 'fffbe9'); RED = ramp('6e2230', 'a5302f', 'cf4a35', 'cf4a35')
STONE = ramp('454a63', '666c82', '8b909c', 'b1b4b4', 'd2d1c4'); MOSS = ramp('3f6b3c', '5d9140', '86b548', 'a9cc58'); WOOD = ramp('3f2632', '6a3f35', '94603f', 'b98352', 'd3a368')
PINE = ramp('17404a', '1f5b50', '2f7a55', '53985a', '7cb560'); GRASS = ramp('3a7a48', '4c8f45', '78b04a', 'acd05c'); WHITE = ramp('b9c0cf', 'e8e6e0', 'fffdf2', 'fffdf2'); GOLD = ramp('b8742c', 'e8a834', 'f7c948', 'f7c948'); POP = ramp('8e2338', 'c9303a', 'ec5145', 'f77a57')

def reset(): bpy.ops.wm.read_factory_settings(use_empty=True)
def load(n):
    bpy.ops.import_scene.gltf(filepath=SRC + n + '.glb')
    for o in [o for o in bpy.data.objects if o.type == 'MESH' and not o.data.materials]: bpy.data.objects.remove(o)
    return {o.name: o for o in bpy.data.objects if o.type == 'MESH'}
def image_of(o): return [n for n in o.data.materials[0].node_tree.nodes if n.type == 'TEX_IMAGE'][0]
def pixels(img): return np.array(img.pixels[:]).reshape(img.size[1], img.size[0], 4)[:, :, :3] * 255
def save(n, objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=OUT + n + '.glb', export_format='GLB', use_selection=True, export_animations=False, export_image_format='AUTO', export_yup=True)

# ------------------------------------------------------------ painter: every texel knows where on the model it sits
class Atlas:
    def __init__(s, w, h): s.w, s.h = w, h; s.a = {k: np.zeros((h, w, n)) for k, n in dict(P=3, N=3, F=3, ao=1, z=1, src=3, edge=1).items()}; s.obj = -np.ones((h, w), int); s.comp = np.zeros((h, w), int); s.rgb = np.zeros((h, w, 3)); s.names = []
    def add(s, o, src=None, src_uv=None, faces=None, ao=True, edge_deg=22):
        me = o.data; me.calc_loop_triangles(); oi = len(s.names); s.names.append(o.name)
        co = np.array([o.matrix_world @ v.co for v in me.vertices]); vn = np.array([v.normal for v in me.vertices]); uv = np.array([l.uv for l in me.uv_layers[0].data]); suv = uv if src_uv is None else src_uv
        AO = ambient(co, vn, me) if ao else np.ones(len(co)); comp = islands(me, co); lo, hi = co.min(0), co.max(0)
        edges = {}
        key = lambda i: tuple(np.round(co[i], 4))
        for p in me.polygons:
            for a, b in p.edge_keys: edges.setdefault(tuple(sorted((key(a), key(b)))), []).append(p)
        def sharp(a, b):
            q = edges.get(tuple(sorted((key(a), key(b)))), []); 
            if len(q) != 2: return False
            n1, n2 = q[0].normal, q[1].normal
            return n1.angle(n2, 0) > math.radians(edge_deg) and (q[1].center - q[0].center).dot(n1) < 0
        for t in me.loop_triangles:
            if faces is not None and not faces(co[list(t.vertices)].mean(0)): continue
            T = uv[list(t.loops)] * (s.w, s.h); vi = list(t.vertices); x0, y0 = np.floor(T.min(0) - 1).astype(int); x1, y1 = np.ceil(T.max(0) + 1).astype(int)
            X, Y = np.meshgrid(np.arange(max(0, x0), min(s.w, x1 + 1)), np.arange(max(0, y0), min(s.h, y1 + 1))); 
            if not X.size: continue
            e0, e1 = T[1] - T[0], T[2] - T[0]; D = e0[0] * e1[1] - e0[1] * e1[0]
            if abs(D) < 1e-9: continue
            qx, qy = X + .5 - T[0][0], Y + .5 - T[0][1]; b = (qx * e1[1] - qy * e1[0]) / D; c = (qy * e0[0] - qx * e0[1]) / D; W = np.stack([1 - b - c, b, c], -1)
            H = [abs(D) / max(1e-6, np.linalg.norm(T[(k + 1) % 3] - T[(k + 2) % 3])) for k in range(3)]; dist = W * H      # texels from each edge
            inside = dist.min(-1) > -.75; fresh = (dist.min(-1) >= 0) | (s.obj[Y, X] < 0); m = inside & fresh
            if not m.any(): continue
            y, x = Y[m], X[m]; w = np.clip(W[m], 0, 1); w /= w.sum(1, keepdims=True)
            s.obj[y, x] = oi; s.comp[y, x] = comp[vi[0]]; s.a['P'][y, x] = w @ co[vi]; s.a['N'][y, x] = w @ vn[vi]; s.a['F'][y, x] = np.array(t.normal); s.a['ao'][y, x, 0] = w @ AO[vi]
            s.a['z'][y, x, 0] = (w @ co[vi][:, 2] - lo[2]) / max(1e-6, hi[2] - lo[2])
            e = np.zeros(len(y))
            for k in range(3):
                if sharp(vi[(k + 1) % 3], vi[(k + 2) % 3]): e = np.maximum(e, dist[m][:, k] < 1.1)
            s.a['edge'][y, x, 0] = e
            if src is not None: U = w @ suv[list(t.loops)]; s.a['src'][y, x] = src[np.clip((U[:, 1] * src.shape[0]).astype(int), 0, src.shape[0] - 1), np.clip((U[:, 0] * src.shape[1]).astype(int), 0, src.shape[1] - 1)]
        return oi
    def paint(s, name, fn):
        m = s.obj == s.names.index(name); g = type('T', (), {k: v[m] if v.shape[2] > 1 else v[m][:, 0] for k, v in s.a.items()}); g.comp = s.comp[m]; g.x, g.y, g.Z = g.P.T; s.rgb[m] = fn(g)
    def image(s, node, name):
        rgb, have = s.rgb.copy(), s.obj >= 0
        for _ in range(6):                                               # bleed a little so mip levels stay clean
            for ax, d in ((0, 1), (0, -1), (1, 1), (1, -1)): r, h = np.roll(rgb, d, ax), np.roll(have, d, ax); k = h & ~have; rgb[k] = r[k]; have |= h
        if have.any(): rgb[~have] = rgb[have].mean(0)
        im = bpy.data.images.new(name, s.w, s.h, alpha=False); im.pixels = np.dstack([rgb / 255, np.ones((s.h, s.w))]).ravel().tolist(); im.file_format = 'PNG'; im.pack(); node.image = im
def ambient(co, vn, me):
    t = BVHTree.FromPolygons([Vector(c) for c in co], [list(p.vertices) for p in me.polygons]); R = np.random.default_rng(3); d = R.normal(size=(40, 3)); d /= np.linalg.norm(d, axis=1)[:, None]; size = np.ptp(co, axis=0).max() * .22; out = np.ones(len(co))
    for i, (c, n) in enumerate(zip(co, vn)):
        hit = 0; tot = 0
        for r in d:
            k = r @ n
            if k < 0: r, k = -r, -k
            tot += k; h = t.ray_cast(Vector(c + n * .003 + r * .002), Vector(r), size); hit += k * (h[0] is not None)
        out[i] = 1 - hit / max(tot, 1e-6)
    return out
def islands(me, co):
    ids = {}; par = list(range(len(co)))
    def f(i):
        while par[i] != i: par[i] = par[par[i]]; i = par[i]
        return i
    for i, c in enumerate(co): k = tuple(np.round(c, 4)); par[f(i)] = f(ids.setdefault(k, i))
    for e in me.edges: par[f(e.vertices[0])] = f(e.vertices[1])
    return [f(i) for i in range(len(co))]
pick = lambda R, t: R[np.clip(np.round(t).astype(int), 0, len(R) - 1)]
form = lambda g: .5 + .32 * g.N[:, 2] + .42 * (g.ao - .72)                # soft top light plus contact shade, roughly 0..1
wob = lambda *a: sum(np.sin(v * f + p) for v, f, p in a) / len(a)        # slow wobble, never noise
hsh = lambda v: np.modf(np.abs(np.sin(v * 127.1 + 11.7) * 43758.5453))[0]
lum = lambda c: c @ (.3, .59, .11)

def wood(g, axis, cross, R=WOOD, base=2, w=.035, L=.45):                 # flat board tone, a few long grain strokes, light edges
    a, c = g.P[:, axis], g.P[:, cross]; row = np.floor(c / w); k = hsh(row + g.comp * .37); seg = np.floor(a / L + k * 7); on = (hsh(row * 3.1 + seg * 5.7) > .55) & (np.modf(np.abs(c / w))[0] < .34)
    t = base + (form(g) - .55) * 1.6 + (hsh(g.comp * .77) - .5) * .8; t = np.round(t) - on; t = np.where(g.edge > 0, np.round(t) + 1, t); return pick(R, t)

# ------------------------------------------------------------ the caveman
ARM, X0, CUT = 1.25, .20, .600                                           # arm stretch, where it starts, where the old hand is cut off
HS = .66                                                                # hand size against the cage below
stretch = lambda x: x if abs(x) < X0 else math.copysign(X0 + (abs(x) - X0) * ARM, x)
WX = stretch(CUT)

def hand_cage(s):
    """Box-modelled hand: broad palm, two heavy fingers, one thumb. x runs down the arm, -y is the thumb side."""
    V, F, W = [], [], []
    def v(x, y, z, **w): V.append((s * (WX + x * HS), .012 + y * HS, .361 + z * HS)); W.append(w); return len(V) - 1
    Y = [(-.049, -.018, .018, .049), (-.066, -.016, .016, .066), (-.088, -.012, .012, .086), (-.092, -.010, .010, .088)]; X = [.020, .055, .115, .178]; T = [.040, .040, .043, .036]; B = [-.036, -.040, -.040, -.030]
    top, bot = [], []
    for i in range(4):
        wt = [dict(Hand=.35, ForeArm=.65), dict(Hand=1), dict(Hand=1), dict(Hand=.6)][i]
        def ww(j): return wt if i < 3 else {**wt, ('Index1' if j < 2 else 'Grip1'): .4}
        crown = [-.010, 0, 0, -.010]; top.append([v(X[i], y, T[i] + crown[j] + (.006 if i == 3 else 0), **ww(j)) for j, y in enumerate(Y[i])]); bot.append([v(X[i], y, B[i] + (.008 if j in (0, 3) else 0), **ww(j)) for j, y in enumerate(Y[i])])
    for i in range(3):
        for j in range(3): F += [(top[i][j], top[i + 1][j], top[i + 1][j + 1], top[i][j + 1]), (bot[i][j], bot[i][j + 1], bot[i + 1][j + 1], bot[i + 1][j])]
        F.append((top[i][3], top[i + 1][3], bot[i + 1][3], bot[i][3]))
        if i != 1: F.append((top[i][0], bot[i][0], bot[i + 1][0], top[i + 1][0]))
    F.append((top[3][1], bot[3][1], bot[3][2], top[3][2]))               # web between the fingers
    def digit(q, secs):
        for sec in secs: n = [v(*p, **sec[1]) for p in sec[0]]; F.extend((q[k], q[(k + 1) % 4], n[(k + 1) % 4], n[k]) for k in range(4)); q = n
        F.append(tuple(q))
    def ring(x, yc, zc, hw, ht, hb): return [(x, yc - hw, zc + ht), (x, yc + hw, zc + ht), (x, yc + hw, zc - hb), (x, yc - hw, zc - hb)]
    for q0, yc, dy, n in ((0, -.053, -.010, 'Index'), (2, .051, .008, 'Grip')):
        q = [top[3][q0], top[3][q0 + 1], bot[3][q0 + 1], bot[3][q0]]; a, b = n + '1', n + '2'
        digit(q, [(ring(.205, yc + dy * .2, .002, .040, .033, .031), {a: 1}), (ring(.248, yc + dy * .7, -.006, .036, .030, .029), {a: .5, b: .5}), (ring(.262, yc + dy, -.010, .038, .033, .028), {a: .2, b: .8}), (ring(.312, yc + dy * 1.4, -.026, .033, .025, .024), {b: 1}), (ring(.330, yc + dy * 1.5, -.034, .022, .014, .015), {b: 1})])
    c0, dr, sd, up = Vector((.082, -.092, -.004)), Vector((.62, -.74, -.26)).normalized(), Vector((.77, .60, 0)).normalized(), Vector((.12, -.12, .98)).normalized()
    def tr(l, hw, h): c = c0 + dr * l; return [tuple(c + sd * hw * a + up * h * b) for a, b in ((1, 1), (-1, 1), (-1, -1), (1, -1))]
    digit([top[2][0], top[1][0], bot[1][0], bot[2][0]], [(tr(.018, .036, .033), dict(Hand=.5, Thumb1=.5)), (tr(.058, .031, .029), dict(Thumb1=.6, Thumb2=.4)), (tr(.074, .033, .030), dict(Thumb2=1)), (tr(.112, .028, .023), dict(Thumb2=1)), (tr(.126, .017, .013), dict(Thumb2=1))])
    return V, F, W

def build_body(o, skin):
    side = {1: 'L', -1: 'R'}; me = o.data; bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    for s in (1, -1): bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(s * CUT, 0, 0), plane_no=(s, 0, 0), clear_outer=True, dist=1e-5)
    dl = bm.verts.layers.deform.verify(); gi = {g.name: g.index for g in o.vertex_groups}
    for v in bm.verts:                                                   # a flat base to sit on, at z = 0
        if v.co.z < -.022: v.co.z = 0
        elif v.co.z < 0: v.co.x *= 1.5; v.co.y = .004 + (v.co.y - .004) * 1.5; v.co.z = 0
    for v in bm.verts:
        x = v.co.x; v.co.x = stretch(x)
        if abs(x) > X0 + .02: k = min(1, (abs(x) - X0 - .02) / .12); f = 1 - .14 * k; v.co.y = .012 + (v.co.y - .012) * f; v.co.z = .362 + (v.co.z - .362) * f
    for s in (1, -1):
        cv, cf, cw = hand_cage(s); m = bpy.data.meshes.new('h'); m.from_pydata(cv, [], cf); q = bmesh.new(); q.from_mesh(m); bmesh.ops.recalc_face_normals(q, faces=q.faces); q.to_mesh(m); q.free(); h = bpy.data.objects.new('h', m); bpy.context.scene.collection.objects.link(h)
        names = sorted({k for w in cw for k in w}); [h.vertex_groups.new(name=n) for n in names]
        for i, w in enumerate(cw):
            for n, k in w.items(): h.vertex_groups[n].add([i], k, 'REPLACE')
        h.modifiers.new('s', 'SUBSURF').levels = 1; ev = h.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); hv = []
        for q in ev.vertices:
            n = bm.verts.new(q.co); hv.append(n)
            for g in q.groups:
                if g.weight > .001: n[dl][gi[names[g.group] + '.' + side[s]]] = g.weight
        for p in ev.polygons: bm.faces.new([hv[i] for i in p.vertices])
        bm.edges.ensure_lookup_table(); loops = [e for e in bm.edges if e.is_boundary and all(abs(abs(v.co.x) - WX) < .032 and v.co.x * s > 0 for v in e.verts)]
        bmesh.ops.bridge_loops(bm, edges=loops); bpy.data.objects.remove(h)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); me.validate()
    if me.has_custom_normals: bpy.context.view_layer.objects.active = o; bpy.ops.mesh.customdata_custom_splitnormals_clear()
    me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(48))
    # uv: old islands move to the left half; both arms share a fresh square-pixel layout on the right
    uv = me.uv_layers[0].data; D = 150; old = np.array([l.uv for l in uv]); shelf = {}
    co = np.array([v.co for v in me.vertices]); groups = {n: i for n, i in gi.items()}; inv = {i: n for n, i in gi.items()}; owner = []
    for v in me.vertices: w = max(v.groups, key=lambda g: g.weight, default=None); owner.append(inv[w.group].split('.')[0].rstrip('12') if w else '')
    armface = {}
    for p in me.polygons:
        c = np.mean([co[i] for i in p.vertices], 0)
        if abs(c[0]) < .26:
            for l in p.loop_indices: uv[l].uv = (old[l][0] * .5, old[l][1])
            continue
        n = p.normal
        if abs(c[0]) < WX + .024 and abs(n.x) < .8:                      # sleeve: rolled out flat, seam underneath
            r = .055; ca = math.atan2(c[1] - .012, c[2] - .362); pts = []
            for i in p.vertices: a = math.atan2(co[i][1] - .012, co[i][2] - .362); a -= round((a - ca) / math.tau) * math.tau; pts.append((abs(co[i][0]), a * r))
            armface[p.index] = ('sleeve', pts)
        else:
            own = [owner[i] for i in p.vertices]; d = max(set(own), key=own.count); d = d if d in ('Index', 'Grip', 'Thumb') else 'Hand'; ax = max(range(3), key=lambda k: abs(n[k]) * (1.25 if k == 2 else 1)); sg = n[ax] > 0; keep = [k for k in range(3) if k != ax]
            armface[p.index] = ((d, ax, sg if ax else 0), [(abs(co[i][keep[0]]) if keep[0] == 0 else co[i][keep[0]], co[i][keep[1]]) for i in p.vertices])
    for k, pts in armface.values(): a = np.array(pts); b = shelf.setdefault(k, [a.min(0), a.max(0)]); b[0] = np.minimum(b[0], a.min(0)); b[1] = np.maximum(b[1], a.max(0))
    x = y = 2; row = 0; at = {}
    for k in sorted(shelf, key=lambda k: -(shelf[k][1] - shelf[k][0])[1]):
        w, h = np.ceil((shelf[k][1] - shelf[k][0]) * D).astype(int) + 4
        if x + w > 254: x = 2; y += row; row = 0
        at[k] = (x, y); x += w; row = max(row, h)
    assert y + row < 256, 'arm atlas full'
    for f, (k, pts) in armface.items():
        for l, q in zip(me.polygons[f].loop_indices, pts): uv[l].uv = ((256 + at[k][0] + 1 + (q[0] - shelf[k][0][0]) * D) / 512, (at[k][1] + 1 + (q[1] - shelf[k][0][1]) * D) / 256)
    return old

def rig_bones(arm):
    bpy.context.view_layer.objects.active = arm; bpy.ops.object.mode_set(mode='EDIT'); E = arm.data.edit_bones; off = Vector((0, 0, 0))
    for b in E: b.use_connect = False
    for S, s in (('L', 1), ('R', -1)):
        def put(n, head, tail=None):
            b = E[n + '.' + S]; roll = b.z_axis.copy(); d = b.tail - b.head; h = Vector(head); t = h + d if tail is None else Vector(tail); b.head, b.tail = h, t; b.align_roll(roll)
        p = lambda x, y, z: (s * (WX + x * HS), .012 + y * HS, .361 + z * HS); L = lambda n: E[n + '.' + S]
        for n in ('UpperArm', 'ForeArm'): b = L(n); put(n, (stretch(b.head.x), b.head.y, b.head.z), (stretch(b.tail.x), b.tail.y, b.tail.z))
        put('Hand', p(.03, 0, 0), p(.12, 0, 0)); L('ForeArm').tail = L('Hand').head
        put('Index1', p(.186, -.055, .002), p(.255, -.061, -.008)); put('Index2', p(.255, -.061, -.008), p(.325, -.067, -.030)); put('Grip1', p(.186, .052, .002), p(.255, .058, -.008)); put('Grip2', p(.255, .058, -.008), p(.325, .063, -.030))
        put('Thumb1', p(.086, -.096, -.005), p(.122, -.139, -.020)); put('Thumb2', p(.122, -.139, -.020), p(.16, -.185, -.036)); put('HandSocket', p(.120, 0, -.036))
    bpy.ops.object.mode_set(mode='OBJECT')

def caveman():
    reset(); O = load('caveman'); arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]; body = O['Caveman_Body']; sk, hr, ge = (pixels(image_of(O[n]).image) for n in ('Caveman_Body', 'Caveman_Hair', 'Gear_FurPelt'))
    old = build_body(body, sk)
    for n, o in O.items():
        if not n.startswith('Gear'): continue
        c = 0
        if 'ArmWrap' in n: c = sum(v.co.x for v in o.data.vertices) / len(o.data.vertices)
        for v in o.data.vertices:
            if c: v.co.x = stretch(c) + (v.co.x - c) * 1.15 - math.copysign(.035, c); v.co.y = .012 + (v.co.y - .012) * .88; v.co.z = .362 + (v.co.z - .362) * .88
            else: v.co.x = stretch(v.co.x)
            if 'Fur' in n: v.co.z = max(v.co.z, .006)
    rig_bones(arm)
    A = Atlas(512, 256); A.add(body, sk, old)
    def skin(g):
        t = 2.55 + (form(g) - .55) * 3.0; ax = np.abs(g.x); head = (g.Z > .50) & (ax < .2); face = head & (g.y < -.03); arm_ = ax > .26
        rosy = np.zeros(len(t), bool); rosy |= face & ((ax / .024) ** 2 + ((g.Z - .596) / .017) ** 2 < 1); rosy |= head & (ax > .118) & (g.Z > .56)
        hx = (ax - WX) / HS; hy = .012 + (g.y - .012) / HS; back = g.N[:, 2] > .25; palm = (g.N[:, 2] < -.25) & (hx > .02)
        t = np.where(arm_, 3, t); c = pick(SKIN, np.where(palm, 3, t))
        knuckle = back & (np.abs(hx - .255) < .0036) & (np.abs(np.abs(hy - .012) - .058) < .024) | back & (np.abs(hx - .186) < .0036) & (np.abs(np.abs(hy - .012) - .052) < .016);
        c[rosy] = pick(ramp('8a4048', 'b3594e', 'd57a5f', 'e08a6a'), t[rosy] - .3)
        c[knuckle] = SKIN[2]
        nail = (g.N[:, 2] > .3) & (hx > .298) & (hx < .321) & (np.abs(np.abs(hy - .012) - .063) < .016); c[nail] = hexc('f0c79c'); thumb = (np.hypot(hx - .150, hy + .160) < .019) & (g.N[:, 2] > .3); c[thumb] = hexc('f0c79c')
        crown = head & (g.Z > .705 - .10 * np.clip(g.y + .06, 0, .2) / .1) | head & (g.y > .02) & (ax < .115) & (g.Z > .52); c[crown] = SKIN[1]
        chin = head & (g.Z < .562 + .022 * np.clip((ax - .05) / .05, 0, 1)) & (g.y < .02) & ~((ax < .044) & (np.abs(g.Z - .545) < .014)); c[chin] = SKIN[1]
        # eyes, brows and mouth keep their drawn shapes, in flat colour
        S = g.src; L = lum(S); eye = face & (np.abs(g.Z - .627) < .026) & (np.abs(ax - .054) < .034); wht = eye & (np.abs(g.Z - .627) < .014) & (L > 150) & (S[:, 2] > 115); irs = eye & (S[:, 0] > 90) & (S[:, 0] < 175) & (S[:, 2] < 75) & (L < 118) & (np.abs(ax - .053) < .013); lid = eye & (L < 52); c[wht] = hexc('fff7e4'); c[irs] = hexc('8a4a20'); c[lid] = hexc('2b1a26')
        brow = face & (g.Z > .648 + .14 * (ax - .02)) & (g.Z < .69) & (L < 95) & (ax > .024); c[brow] = HAIR[1]
        mouth = face & (ax < .045) & (np.abs(g.Z - .546) < .02); c[mouth & (S[:, 0] > 1.35 * S[:, 1])] = hexc('b5584c'); c[mouth & (L < 50)] = hexc('4a1c2a')
        war = face & (np.abs(ax - .066) < .020) & (np.abs(g.Z - .592) < .0048); c[war] = hexc('f4ecd8')
        return c
    A.paint('Caveman_Body', skin); A.image(image_of(body), 'Caveman_Skin')
    H = Atlas(256, 128)
    for n in ('Caveman_Hair', 'Caveman_Beard'):
        H.add(O[n]); 
        def hair(g, n=n):
            a = np.arctan2(g.x, -g.y); strand = np.floor(a * 9 + 1.2 * np.sin(g.Z * 22)); t = 1.55 + (form(g) - .5) * 2.4 + (hsh(strand) > .72) * 1.0 - (hsh(strand + 40) > .8) * .9
            return pick(HAIR, t)
        H.paint(n, hair)
    H.image(image_of(O['Caveman_Hair']), 'Caveman_Hair')
    G = Atlas(256, 256)
    for n in [n for n in O if n.startswith('Gear')]: G.add(O[n], ge)
    def fur(g):
        a = np.arctan2(g.x, -g.y) * .17; r = .044; tooth = np.abs(np.modf(np.abs(a / .030 + np.floor(g.Z / r) * .5))[0] - .5) * 2; f = np.modf((g.Z + 1) / r + tooth * .55)[0]; t = 1 + (form(g) - .5) * 1.5; t = np.round(t) + np.where(f < .20, 1, np.where(f > .78, -1, 0)); c = pick(FUR, t)
        L = lum(g.src); strap = (g.src[:, 0] > 1.7 * g.src[:, 2]) & (L > 45); c[strap] = pick(HIDE, 1 + form(g)[strap]); return c
    def hide(g):
        t = 1.9 + (form(g) - .5) * 1.6; hem = g.Z < -.045 + .018 * wob((g.x, 40, 0), (g.y, 47, 1)); t = np.where(hem, np.round(t) - 1, t); c = pick(HIDE, t); front = g.y < 0
        c[front & (np.abs(np.abs(g.x) - .072) < .0045) & (np.modf((g.Z + 1) / .026)[0] < .6)] = CLOTH[3]; d = np.hypot(g.x, (g.Z - .035) * 1.0); c[front & (np.abs(d - .033) < .0052)] = RED[2]; c[front & (np.abs(g.x) < .0052) & (np.abs(g.Z - .035) < .034)] = RED[2]; return c
    def wrap(g):
        c0 = np.abs(g.x).mean(); u = (np.abs(g.x) - c0 + .10) + .10 * (g.y - .012) * 1.0; b = u / .034; f = np.modf(b + 5)[0]; t = 2 + (form(g) - .55) * 1.8; t = np.where(f < .20, np.round(t) - 1, np.round(t)); c = pick(CLOTH, t); r = np.floor(b + 5) == 9; c[r] = pick(RED, 2 + (f[r] > .2) * 1 - 1.0); return c
    def bones(g):
        L = lum(g.src); iv = {k: L[g.comp == k].mean() > 105 for k in np.unique(g.comp)}; i = np.array([iv[k] for k in g.comp]); return np.where(i[:, None], pick(BONE, 2 + (form(g) - .5) * 2.2), pick(HIDE, .8 + form(g)))
    def rope(g):
        pouch = {k: np.ptp(g.Z[g.comp == k]) for k in np.unique(g.comp)}; S = g.src; mean = {k: S[g.comp == k].mean(0) for k in pouch}; leather = np.array([mean[k][1] < .62 * mean[k][0] for k in g.comp]) | (g.x < -.165) & (g.Z < .10); a = np.arctan2(g.x, -g.y) * .17
        tw = np.modf((a + g.Z * .9 + 2) / .026)[0]; c = pick(ROPE, np.where(tw < .3, 1, 2) + (form(g) > .74)); c[leather] = pick(HIDE, .9 + 2 * (form(g)[leather] - .3)); return c
    for n in G.names: G.paint(n, fur if 'Fur' in n else hide if 'Hide' in n else wrap if 'Wrap' in n else bones if 'Bone' in n else rope)
    G.image(image_of(O['Gear_FurPelt']), 'Gear_Atlas')
    for o in O.values():
        nd = image_of(o); nd.interpolation = 'Closest'
    print('BODY tris', sum(len(p.vertices) - 2 for p in body.data.polygons)); save('caveman', [arm, *O.values()])

# ------------------------------------------------------------ props
def stone(g, moss=True, R=STONE):
    n = g.F; t = 2 + n[:, 2] * 1.15 + n[:, 0] * -.45 + (g.z - .5) * .7; t = np.round(t); t = np.where(g.edge > 0, t + 1, t); c = pick(R, t)
    if moss: h = g.N[:, 2] + .16 * wob((g.x, 7, 0), (g.y, 9, 2), (g.Z, 6, 1)); m = h > .62; c[m] = pick(MOSS, 1 + (h[m] > .84) + (g.edge[m] > 0)); lip = (h > .56) & ~m; c[lip] = MOSS[0]
    return c
def green(g, R, base=1.2): return pick(R, base + form(g) * 1.6)
def world():
    reset(); O = load('world'); src = pixels(image_of(O['Log']).image); A = Atlas(1024, 512); foliage = ('Grass', 'Daisy', 'Poppy', 'Fern')
    for n, o in O.items(): A.add(o, src, ao=not n.startswith(foliage))
    def pine(g):
        S = g.src; r = np.hypot(g.x, g.y); u, ci = np.unique(g.comp, return_inverse=True); trunk = np.array([S[ci == k][:, 0].mean() > S[ci == k][:, 1].mean() for k in range(len(u))])[ci]; far = np.array([np.percentile(r[ci == k], 99) for k in range(len(u))])[ci]; a = np.arctan2(g.y, g.x); k = r / np.maximum(far, .05); saw = np.abs(np.modf(np.abs(a / math.tau * 26) + .0)[0] - .5) * 2
        t = np.floor(.3 + 4.2 * np.clip(k + (saw - .5) * .20, 0, 1)); t = np.where(g.F[:, 2] < 0, t - 1, t); c = pick(PINE, t); br = trunk; c[br] = pick(WOOD, 1 + (np.modf(np.abs(a * 2.2 + .3 * np.sin(g.Z * 3)))[0] > .62)[br] * 1.0 - (g.Z[br] > .85) * .6); return c
    def log(g):
        a = np.arctan2(g.y, g.Z - .2); end = np.abs(g.F[:, 0]) > .75; r = np.hypot(g.y, g.Z - .2); row = np.floor(a * 3.2); c = pick(WOOD, 1.2 + (form(g) - .4) * 1.4 - ((np.modf(np.abs(a * 3.2))[0] < .22) & (hsh(row + np.floor(g.x * 1.7 + hsh(row) * 5) * 3) > .3))); c[end] = pick(WOOD, np.where(np.modf(r / .062)[0] < .32, 2, 4))[end]
        h = g.N[:, 2] + .2 * wob((g.x, 5, 0), (g.y, 11, 1)); m = (h > .86) & ~end; c[m] = MOSS[1]; return c
    def blades(R):
        def f(g): hh = g.Z.max(); b = hsh(g.comp * .13); return pick(R, np.floor(np.clip(g.Z / hh, 0, .999) * 3.4 + (b - .5) * .7))
        return f
    def flower(R):
        def f(g):
            S = g.src; grn = (S[:, 1] > S[:, 0] * 1.03); c = pick(GRASS, 1 + (g.z > .5)); p = ~grn & (g.z > .4); ctr = p & (((S[:, 0] > 1.5 * S[:, 2]) & (S[:, 1] > 100)) | (lum(S) < 45)); c[p] = pick(R, 1.6 + (hsh(g.comp[p] * .3) - .5) * 1.4); c[ctr] = GOLD[1] if R is WHITE else hexc('3a1a2c'); return c
        return f
    def fern(g): r = np.hypot(g.x, g.y); return pick(GRASS, .2 + 2.9 * np.clip(r / .75, 0, 1))
    def sign(g): post = {k: np.ptp(g.Z[g.comp == k]) > .5 for k in np.unique(g.comp)}; m = np.array([post[k] for k in g.comp]); return np.where(m[:, None], wood(g, 2, 0, base=1), wood(g, 0, 2, base=1.4, w=.045))
    for n in O: A.paint(n, pine if n.startswith('Pine') else stone if n.startswith('Boulder') else log if n == 'Log' else sign if n == 'Sign' else fern if n == 'Fern' else flower(WHITE) if n == 'Daisy' else flower(POP) if n == 'Poppy' else blades(GRASS))
    nd = image_of(O['Log']); A.image(nd, 'World_Atlas'); nd.interpolation = 'Closest'; save('world', O.values())

def small(n):
    reset(); O = load(n); o = next(iter(O.values())); nd = image_of(o); src = pixels(nd.image); A = Atlas(128, 128); A.add(o, src)
    if n == 'rock': A.paint(o.name, lambda g: stone(g, False))
    else:
        def bar(g):
            S = g.src; L = lum(S); mean = {k: S[g.comp == k].mean(0) for k in np.unique(g.comp)}; m = np.array([mean[k] for k in g.comp]); c = wood(g, 0, 2, base=1.8, w=.020, L=.12); bone = lum(m) > 140; rope = ~bone & (m[:, 1] > .68 * m[:, 0]) & (np.abs(g.x) > .25)
            cup = np.zeros(len(L), bool)
            for i in range(6): d = np.hypot(g.x - (i - 2.5) * .086, g.Z); cup |= (d < .0285) & (g.N[:, 1] < -.6)
            c[cup] = WOOD[0]; c[rope] = pick(ROPE, 1 + (np.modf((g.Z + g.x * .6 + 1) / .013)[0] > .35) + (form(g) > .75))[rope]; c[bone] = pick(BONE, 1.6 + form(g))[bone]
            return c
        A.paint(o.name, bar)
    A.image(nd, o.name + '_Tex'); nd.interpolation = 'Closest'; save(n, [o])

def tiles():
    """Seamless 4 m ground tiles, 128 px. Two flat tones and a scatter of drawn marks."""
    R = np.random.default_rng(5); n = 128; yy, xx = np.mgrid[:n, :n]; w = lambda f, g, p: np.sin(math.tau * (xx * f + yy * g) / n + p)
    def png(name, a): im = bpy.data.images.new(name, n, n, alpha=False); im.pixels = np.dstack([a[::-1] / 255, np.ones((n, n))]).ravel().tolist(); im.filepath_raw = OUT + name + '.png'; im.file_format = 'PNG'; im.save()
    a = np.empty((n, n, 3)); a[:] = hexc('5f9a45'); b = w(2, 1, 0) + w(-1, 2, 1.3) + w(3, -2, 2.1) * .7; a[b > 1.25] = hexc('649f47'); a[b < -1.3] = hexc('5a9445')
    pts = []
    while len(pts) < 46:                                                # little three-stroke tufts, spaced by hand rule not by dice
        p = R.integers(0, n, 2)
        if all(np.hypot(*np.minimum(abs(p - q), n - abs(p - q))) > 13 for q in pts): pts.append(p)
    for k, (y, x) in enumerate(pts):
        for dx, hh in ((-2, 2), (0, 4), (2, 3)):
            for i in range(hh): a[(y - i) % n, (x + dx + (np.sign(dx) if i == hh - 1 else 0)) % n] = hexc('7fb851' if k % 3 else '47803f')
    png('ground_grass', a)
    a[:] = hexc('a8744d'); a[b > 1.2] = hexc('ae7a52'); a[b < -1.3] = hexc('a16d49')
    for k, (y, x) in enumerate(pts[:26]):
        r = 1 + k % 3; 
        for i in range(-r, r + 1):
            for j in range(-r, r + 1):
                if abs(i) + abs(j) <= r + (r > 1): a[(y + i) % n, (x + j) % n] = hexc('7d5044' if i == r else 'd0a372' if i < 0 else 'be8d62')
    png('ground_dirt', a)
if __name__ == '__main__': caveman(); world(); small('rock'); small('toolbar'); reset(); tiles()
