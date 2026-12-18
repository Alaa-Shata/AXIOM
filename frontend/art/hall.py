"""Draws the waterworks hall behind the entry page: one camera move of 49 pictures. Not needed to build or run AXIOM.

    blender -b --factory-startup -P art/hall.py -- out_dir 49 16 all 1280

Each picture is then graded (soft bloom, vignette, fine grain against banding) and stored as public/hall/NN.webp:

    ffmpeg -i f000.png -filter_complex "[0]format=gbrp,split[a][b];[b]curves=all='0/0 0.55/0 1/1',gblur=sigma=14[g];\\
      [a][g]blend=all_mode=screen:all_opacity=0.55,vignette=angle=PI/5.5,noise=alls=3:allf=t,format=yuv420p" -c:v libwebp -quality 74 00.webp
"""
import bpy, math, sys, random
from mathutils import Vector, Matrix
argv = sys.argv[sys.argv.index('--') + 1:]
OUT, FRAMES, SAMPLES = argv[0], int(argv[1]), int(argv[2])
ONLY = [int(x) for x in argv[3].split(',')] if len(argv) > 3 and argv[3] != 'all' else range(FRAMES)
WIDTH = int(argv[4]) if len(argv) > 4 else 1600
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.preferences.addon_enable(module='cycles')
S = bpy.context.scene
col = S.collection
pi, sin, cos = math.pi, math.sin, math.cos
random.seed(7)

def rgb(h, k=1.0):
    h = h.lstrip('#')
    c = [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]
    return [((x / 12.92) if x <= .04045 else ((x + .055) / 1.055) ** 2.4) * k for x in c] + [1]

# ---------- materials, each fading into warm haze with distance (camera rays only) ----------
HAZE = rgb('#6e4a35', .26)
def material(name, build, haze=True):
    m = bpy.data.materials.new(name); m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    n.clear(); out = n.new('ShaderNodeOutputMaterial')
    shader = build(n, l)
    if haze:
        cam, lp = n.new('ShaderNodeCameraData'), n.new('ShaderNodeLightPath')
        k = n.new('ShaderNodeMath'); k.operation = 'MULTIPLY'; k.inputs[1].default_value = -.0165
        e = n.new('ShaderNodeMath'); e.operation = 'EXPONENT'
        o = n.new('ShaderNodeMath'); o.operation = 'SUBTRACT'; o.inputs[0].default_value = 1
        a = n.new('ShaderNodeMath'); a.operation = 'MULTIPLY'
        em = n.new('ShaderNodeEmission'); em.inputs[0].default_value = HAZE; em.inputs[1].default_value = 1
        mix = n.new('ShaderNodeMixShader')
        l.new(cam.outputs['View Distance'], k.inputs[0]); l.new(k.outputs[0], e.inputs[0]); l.new(e.outputs[0], o.inputs[1])
        l.new(o.outputs[0], a.inputs[0]); l.new(lp.outputs['Is Camera Ray'], a.inputs[1])
        l.new(a.outputs[0], mix.inputs[0]); l.new(shader.outputs[0], mix.inputs[1]); l.new(em.outputs[0], mix.inputs[2])
        shader = mix
    l.new(shader.outputs[0], out.inputs[0])
    return m

def pbr(c1, c2, metal, r1, r2, scale=3, bump=.15, detail=8):
    def b(n, l):
        tc = n.new('ShaderNodeNewGeometry')
        nz = n.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = scale; nz.inputs['Detail'].default_value = detail; nz.inputs['Roughness'].default_value = .65
        l.new(tc.outputs['Position'], nz.inputs['Vector'])
        ramp = n.new('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].position = .35; ramp.color_ramp.elements[1].position = .68
        ramp.color_ramp.elements[0].color = rgb(c1); ramp.color_ramp.elements[1].color = rgb(c2)
        rr = n.new('ShaderNodeMapRange'); rr.inputs['From Min'].default_value = .3; rr.inputs['From Max'].default_value = .7; rr.inputs['To Min'].default_value = r1; rr.inputs['To Max'].default_value = r2
        bp = n.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = bump; bp.inputs['Distance'].default_value = .02
        p = n.new('ShaderNodeBsdfPrincipled'); p.inputs['Metallic'].default_value = metal
        l.new(nz.outputs['Fac'], ramp.inputs[0]); l.new(ramp.outputs[0], p.inputs['Base Color'])
        l.new(nz.outputs['Fac'], rr.inputs['Value']); l.new(rr.outputs[0], p.inputs['Roughness'])
        l.new(nz.outputs['Fac'], bp.inputs['Height']); l.new(bp.outputs[0], p.inputs['Normal'])
        return p
    return b

def brick(axis):
    def b(n, l):
        g = n.new('ShaderNodeNewGeometry'); sep = n.new('ShaderNodeSeparateXYZ'); comb = n.new('ShaderNodeCombineXYZ')
        l.new(g.outputs['Position'], sep.inputs[0])
        l.new(sep.outputs[axis], comb.inputs[0]); l.new(sep.outputs['Z'], comb.inputs[1])
        t = n.new('ShaderNodeTexBrick'); t.inputs['Scale'].default_value = 1.0; t.inputs['Brick Width'].default_value = .46; t.inputs['Row Height'].default_value = .15; t.inputs['Mortar Size'].default_value = .012
        t.inputs['Color1'].default_value = rgb('#5a3a2a', .75); t.inputs['Color2'].default_value = rgb('#38241a', .75); t.inputs['Mortar'].default_value = rgb('#14100e')
        nz = n.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = .7; nz.inputs['Detail'].default_value = 6
        l.new(g.outputs['Position'], nz.inputs['Vector'])
        mx = n.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = .85
        l.new(comb.outputs[0], t.inputs['Vector']); l.new(t.outputs['Color'], mx.inputs[6]); l.new(nz.outputs['Fac'], mx.inputs[7])
        bp = n.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = .5; bp.inputs['Distance'].default_value = .02; bp.invert = True
        p = n.new('ShaderNodeBsdfPrincipled'); p.inputs['Roughness'].default_value = .8
        l.new(mx.outputs[2], p.inputs['Base Color']); l.new(t.outputs['Fac'], bp.inputs['Height']); l.new(bp.outputs[0], p.inputs['Normal'])
        return p
    return b

def floor(n, l):
    g = n.new('ShaderNodeNewGeometry')
    t = n.new('ShaderNodeTexBrick'); t.inputs['Scale'].default_value = 1; t.inputs['Brick Width'].default_value = 1.5; t.inputs['Row Height'].default_value = .95; t.inputs['Mortar Size'].default_value = .014
    t.inputs['Color1'].default_value = rgb('#3a2c24', .6); t.inputs['Color2'].default_value = rgb('#261c17', .6); t.inputs['Mortar'].default_value = rgb('#0c0908')
    nz = n.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = .42; nz.inputs['Detail'].default_value = 7
    rr = n.new('ShaderNodeMapRange'); rr.inputs['From Min'].default_value = .42; rr.inputs['From Max'].default_value = .62; rr.inputs['To Min'].default_value = .07; rr.inputs['To Max'].default_value = .5
    bp = n.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = .35; bp.inputs['Distance'].default_value = .02; bp.invert = True
    p = n.new('ShaderNodeBsdfPrincipled')
    l.new(g.outputs['Position'], t.inputs['Vector']); l.new(g.outputs['Position'], nz.inputs['Vector'])
    l.new(t.outputs['Color'], p.inputs['Base Color']); l.new(nz.outputs['Fac'], rr.inputs['Value']); l.new(rr.outputs[0], p.inputs['Roughness'])
    l.new(t.outputs['Fac'], bp.inputs['Height']); l.new(bp.outputs[0], p.inputs['Normal'])
    return p

def emit(color, k):
    def b(n, l):
        e = n.new('ShaderNodeEmission'); e.inputs[0].default_value = rgb(color); e.inputs[1].default_value = k
        return e
    return b

def stained(n, l):
    """Ember glass: brighter in the middle, each pane slightly different."""
    tc = n.new('ShaderNodeTexCoord'); v = n.new('ShaderNodeTexVoronoi'); v.inputs['Scale'].default_value = 1.6
    g = n.new('ShaderNodeVectorMath'); g.operation = 'LENGTH'
    l.new(tc.outputs['Object'], v.inputs['Vector']); l.new(tc.outputs['Object'], g.inputs[0])
    mr = n.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 0; mr.inputs['From Max'].default_value = 5.2; mr.inputs['To Min'].default_value = 1; mr.inputs['To Max'].default_value = 0
    r = n.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].color = rgb('#8a2f22'); r.color_ramp.elements[1].color = rgb('#f0b765')
    r.color_ramp.elements.new(.45).color = rgb('#c45a22')
    ad = n.new('ShaderNodeMath'); ad.operation = 'MULTIPLY_ADD'; ad.inputs[1].default_value = .35
    sep = n.new('ShaderNodeSeparateColor')
    l.new(v.outputs['Color'], sep.inputs[0]); l.new(sep.outputs[0], ad.inputs[0]); l.new(g.outputs['Value'], mr.inputs['Value'])
    sub = n.new('ShaderNodeMath'); sub.operation = 'SUBTRACT'; sub.inputs[1].default_value = .17
    l.new(mr.outputs[0], sub.inputs[0]); l.new(sub.outputs[0], ad.inputs[2]); l.new(ad.outputs[0], r.inputs[0])
    e = n.new('ShaderNodeEmission'); e.inputs[1].default_value = 1.15; l.new(r.outputs[0], e.inputs[0])
    return e

IRON = material('iron', pbr('#100c0a', '#2a1d17', .85, .34, .62, 5, .25))
PAINT = material('paint', pbr('#3a2219', '#5a3a2a', .55, .3, .6, 2.2, .18))
BRASS = material('brass', pbr('#8a6428', '#d0a552', 1, .16, .38, 4, .05))
EMBER = material('ember paint', pbr('#4a1812', '#8a2f22', .35, .28, .5, 3, .12))
STONE = material('stone', pbr('#2b1f18', '#4a3527', 0, .7, .95, 1.3, .5))
BRICKX, BRICKY = material('brick x', brick('X')), material('brick y', brick('Y'))
FLOOR = material('floor', floor)
GLASS = material('ember glass', stained, False)
LAMP = material('lamp', emit('#ffd596', 20), False)
DIAL = material('dial', emit('#e8d0a0', .34))
LANCET = material('lancet', emit('#8a3a1e', .55), False)

# ---------- geometry helpers ----------
def obj(name, data, mat, at=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    o = bpy.data.objects.new(name, data); col.objects.link(o); o.location = at; o.rotation_euler = rot; o.scale = scale
    if mat and not data.materials: data.materials.append(mat)
    return o
def mesh(name, v, f, smooth=True):
    m = bpy.data.meshes.new(name); m.from_pydata(v, [], f); m.update()
    if smooth:
        for p in m.polygons: p.use_smooth = True
        m.set_sharp_from_angle(angle=math.radians(32))
    return m
def lathe(name, prof, seg=48):
    """prof: (radius, height) pairs, turned around Z."""
    v = [(r * cos(2*pi*i/seg), r * sin(2*pi*i/seg), z) for r, z in prof for i in range(seg)]
    f = [(a*seg+i, a*seg+(i+1) % seg, (a+1)*seg+(i+1) % seg, (a+1)*seg+i) for a in range(len(prof)-1) for i in range(seg)]
    return mesh(name, v, f)
def box(name, sx, sy, sz, bevel=.02):
    x, y, z = sx/2, sy/2, sz/2
    m = mesh(name, [(a*x, b*y, c*z) for a in (-1, 1) for b in (-1, 1) for c in (-1, 1)], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], False)
    return m
def curve(name, lines, depth, res=2, closed=False, extrude=0):
    c = bpy.data.curves.new(name, 'CURVE'); c.dimensions = '3D'; c.bevel_depth = depth; c.bevel_resolution = res; c.extrude = extrude; c.use_fill_caps = True
    for pts in lines:
        s = c.splines.new('POLY'); s.points.add(len(pts) - 1); s.use_cyclic_u = closed; s.use_smooth = True
        for p, q in zip(s.points, pts): p.co = (*q, 1)
    return c
def arch(w, n=18, lancet=1.0):
    """Pointed arch, springing points at (-w,0),(w,0)."""
    R = 2 * w * lancet; cx = R - w; top = math.acos(cx / R)
    L = [(cx - R * cos(top * i / n), R * sin(top * i / n)) for i in range(n + 1)]
    return L + [(-x, z) for x, z in reversed(L[:-1])]

# ---------- architecture ----------
BAY, BAYS, HW, SPR = 6, 11, 6.2, 6.6
Y0, Y1 = -12, -12 + BAY * BAYS
obj('floor', mesh('floor', [(-14, Y0-6, 0), (14, Y0-6, 0), (14, Y1, 0), (-14, Y1, 0)], [(0, 1, 2, 3)], False), FLOOR)
# vault shell
prof = arch(HW + .25, 28)
v = [(x, y, SPR + z) for y in (Y0 - 6, Y1) for x, z in prof]; n = len(prof)
obj('vault', mesh('vault', v, [(i, i+1, n+i+1, n+i) for i in range(n - 1)]), BRICKY)
# arcade wall with pointed openings
aw = bpy.data.curves.new('arcade', 'CURVE'); aw.dimensions = '2D'; aw.fill_mode = 'BOTH'; aw.extrude = .4; aw.bevel_depth = .05
def poly2(c, pts):
    s = c.splines.new('POLY'); s.points.add(len(pts) - 1); s.use_cyclic_u = True
    for p, q in zip(s.points, pts): p.co = (q[0], q[1], 0, 1)
poly2(aw, [(-3, 0), (3, 0), (3, SPR + .4), (-3, SPR + .4)])
poly2(aw, [(-2.1, .02)] + [(x, 2.75 + z) for x, z in arch(2.1)] + [(2.1, .02)])
rib = curve('rib', [[(x, 0, z) for x, z in arch(HW, 22)]], .2, 3)
rib2 = curve('rib thin', [[(x, 0, z) for x, z in arch(HW - .18, 22)]], .085, 2)
diag = curve('diag', [[(x, (x / HW) * BAY / 2 * s, z) for x, z in arch(HW, 22)] for s in (1, -1)], .12, 2)
trim = curve('trim', [[(x, 0, 2.75 + z) for x, z in arch(2.15)]], .1, 2)
column = lathe('column', [(0, 0), (.62, 0), (.62, .35), (.5, .42), (.5, .6), (.36, .72), (.3, .8), (.3, 2.9), (.36, 2.95), (.36, 3.1), (.28, 3.16), (.27, 5.6), (.33, 5.66), (.33, 5.8), (.29, 5.86), (.42, 6.25), (.6, 6.5), (.6, 6.72), (0, 6.72)], 24)
for i in range(BAYS + 1):
    y = Y0 + i * BAY
    obj('rib', rib, IRON, (0, y, SPR)); obj('rib2', rib2, BRASS if 0 else IRON, (0, y - .22, SPR)); obj('rib2', rib2, IRON, (0, y + .22, SPR))
    for s in (-1, 1): obj('col', column, IRON, (s * (HW - .25), y, 0))
for i in range(BAYS):
    y = Y0 + (i + .5) * BAY
    obj('diag', diag, IRON, (0, y, SPR))
    for s in (-1, 1):
        obj('arcade', aw, BRICKY, (s * (HW + .25), y, 0), (pi / 2, 0, pi / 2))
        obj('trim', trim, STONE, (s * (HW - .18), y, 0), (0, 0, pi / 2))
ridge = curve('ridge', [[(0, Y0 - 6, 0), (0, Y1, 0)]], .13, 2); obj('ridge', ridge, IRON, (0, 0, SPR + HW * math.sqrt(3) - .05))
# aisles: outer walls with lancets of dim light
for s in (-1, 1):
    obj('outer', mesh('outer', [(s*11, Y0-6, 0), (s*11, Y1, 0), (s*11, Y1, 9), (s*11, Y0-6, 9)], [(0, 1, 2, 3)], False), BRICKY)
    obj('aisle roof', mesh('ar', [(s*6, Y0-6, 7), (s*11, Y0-6, 7), (s*11, Y1, 7), (s*6, Y1, 7)], [(0, 1, 2, 3)], False), BRICKX)
lan = bpy.data.curves.new('lancet', 'CURVE'); lan.dimensions = '2D'; lan.fill_mode = 'BOTH'
poly2(lan, [(-.5, 1.6)] + [(x, 4 + z) for x, z in arch(.5, 10, 1.3)] + [(.5, 1.6)])
for i in range(BAYS):
    for s in (-1, 1): obj('lancet', lan, LANCET, (s * 10.95, Y0 + (i + .5) * BAY, 0), (pi / 2, 0, pi / 2))

# ---------- end wall with the rose window ----------
ROSE, RZ = 4.3, 10.4
ew = bpy.data.curves.new('end', 'CURVE'); ew.dimensions = '2D'; ew.fill_mode = 'BOTH'; ew.extrude = .5
poly2(ew, [(-14, 0), (14, 0), (14, 22), (-14, 22)])
poly2(ew, [(ROSE * cos(2*pi*i/64), RZ + ROSE * sin(2*pi*i/64)) for i in range(64)])
for x in (-2.7, 0, 2.7): poly2(ew, [(x - .85, .8)] + [(x + px, 3.2 + z) for px, z in arch(.85, 10, 1.15)] + [(x + .85, .8)])
obj('end', ew, BRICKX, (0, Y1, 0), (pi / 2, 0, 0))
obj('glass', mesh('glass', [(-5, 0, -5), (5, 0, -5), (5, 0, 5), (-5, 0, 5)], [(0, 1, 2, 3)], False), GLASS, (0, Y1 + .5, RZ))
obj('glass low', mesh('glass2', [(-4, 0, -2.6), (4, 0, -2.6), (4, 0, 2.2), (-4, 0, 2.2)], [(0, 1, 2, 3)], False), GLASS, (0, Y1 + .5, 3.4))
def ring(r, n=72): return [(r * cos(2*pi*i/n), 0, r * sin(2*pi*i/n)) for i in range(n)]
def tracery(petals, r0, r1, r2):
    """Pointed petals between two rings: the figure shared by the window and the handwheel."""
    out = []
    for k in range(petals):
        a = 2 * pi * k / petals; half = pi / petals
        for s in (-1, 1):
            pts = []
            for j in range(13):
                t = j / 12; r = r0 + (r2 - r0) * t
                pts.append((r, a + s * half * .96 * (1 - t ** 2.2) ** .8 if r < r2 else a))
            out.append([(r * cos(b), 0, r * sin(b)) for r, b in pts])
        b = a + half; out.append([(r0 * cos(b), 0, r0 * sin(b)), (r1 * cos(b), 0, r1 * sin(b))])
    return out
obj('tr rings', curve('tr', [ring(ROSE), ring(ROSE * .93), ring(1.15), ring(.55)], .13, 2, True), STONE, (0, Y1 - .1, RZ))
obj('tr', curve('tr2', tracery(12, 1.15, ROSE * .93, ROSE * .8), .085, 2), STONE, (0, Y1 - .1, RZ))

# ---------- pipelines ----------
def pipe_prof(L, r, flange, every):
    p = [(r, 0)]; y = every / 2
    while y < L:
        p += [(r, y - .16), (r + .05, y - .15), (flange, y - .13), (flange, y - .015), (flange - .03, y), (flange, y + .015), (flange, y + .13), (r + .05, y + .15), (r, y + .16)]; y += every
    return p + [(r, L)]
bolt = lathe('bolt', [(0, -.2), (.05, -.2), (.05, .2), (0, .2)], 6)
def bolts(center, axis, r, n):
    for i in range(n):
        a = 2 * pi * (i + .5) / n
        if axis == 'Y': obj('bolt', bolt, BRASS, (center[0] + r * cos(a), center[1], center[2] + r * sin(a)), (pi / 2, 0, 0))
        else: obj('bolt', bolt, BRASS, (center[0], center[1] + r * cos(a), center[2] + r * sin(a)), (0, pi / 2, 0))
big = lathe('big pipe', pipe_prof(Y1 - Y0 + 6, .95, 1.2, 4.5), 56)
small = lathe('small pipe', pipe_prof(Y1 - Y0 + 6, .26, .36, 3), 24)
saddle = box('saddle', 1.7, .55, 1.0)
for s in (-1, 1):
    obj('main', big, PAINT, (s * 4.0, Y0 - 6, 1.75), (-pi / 2, 0, 0))
    obj('aux', small, BRASS if s < 0 else IRON, (s * 5.2, Y0 - 6, 3.3), (-pi / 2, 0, 0))
    obj('aux2', small, IRON, (s * 2.7, Y0 - 6, .42), (-pi / 2, 0, 0), (.6, .6, 1))
    y = Y0 - 6 + 2.25
    while y < 30:
        bolts((s * 4.0, y, 1.75), 'Y', 1.1, 14); y += 4.5
    for i in range(14): obj('saddle', saddle, STONE, (s * 4.0, Y0 + i * 4.5 - 1.5, .42))

# ---------- the great valve: crosses between the mains in front of the window ----------
VY, VZ = 14.0, 1.75
obj('cross', lathe('cross', [(.8, -3.2), (.8, -1.3), (.86, -1.28), (1.24, -1.24), (1.24, -1.05), (1.2, -1.03), (1.24, -1.01), (1.24, -.82), (.98, -.78), (1.16, -.5), (1.22, 0), (1.16, .5), (.98, .78), (1.24, .82), (1.24, 1.01), (1.2, 1.03), (1.24, 1.05), (1.24, 1.24), (.86, 1.28), (.8, 1.3), (.8, 3.2)], 64), EMBER, (0, VY, VZ), (0, pi / 2, 0))
for x in (-1.03, 1.03): bolts((x, VY, VZ), 'X', 1.12, 16)
obj('bonnet', lathe('bonnet', [(.72, .9), (.72, 1.35), (.86, 1.38), (.86, 1.55), (.82, 1.57), (.86, 1.59), (.86, 1.76), (.5, 1.82), (.4, 2.1), (.36, 2.6), (.44, 2.66), (.44, 2.8), (.3, 2.86), (0, 2.86)], 48), EMBER, (0, VY, VZ))
for i in range(12):
    a = 2 * pi * i / 12; obj('bolt', bolt, BRASS, (.77 * cos(a), VY + .77 * sin(a), VZ + 1.57))
# yoke: a pointed arch that carries the gearbox
obj('yoke', curve('yoke', [[(x * 1, 0, z * 1.15) for x, z in arch(.72, 16, 1.0)]], .1, 3), IRON, (0, VY, VZ + 1.75))
obj('spindle', lathe('spindle', [(.085, 1.5), (.085, 4.6), (0, 4.62)], 20), BRASS, (0, VY, VZ))
WZ = VZ + 3.75
obj('gearbox', lathe('gearbox', [(0, -.5), (.42, -.5), (.5, -.42), (.5, .25), (.42, .34), (.24, .4), (.2, .62), (0, .62)], 40), IRON, (0, VY, WZ), (pi / 2, 0, 0))
for i in range(10):
    a = 2 * pi * i / 10; obj('gb', bolt, BRASS, (.44 * cos(a), VY - .28, WZ + .44 * sin(a)), (pi / 2, 0, 0), (.6, .6, .5))
wheel = bpy.data.objects.new('wheel', None); col.objects.link(wheel); wheel.location = (0, VY - .72, WZ)
def on_wheel(o): o.parent = wheel; return o
WR = 1.55
on_wheel(obj('rim', curve('rim', [ring(WR)], .085, 4, True), BRASS)); on_wheel(obj('rim2', curve('rim2', [ring(WR * .86)], .035, 2, True), BRASS))
on_wheel(obj('spokes', curve('spokes', tracery(8, .34, WR * .98, WR * .84), .042, 2), BRASS))
on_wheel(obj('hub', lathe('hub', [(0, -.16), (.2, -.16), (.34, -.08), (.34, .12), (.22, .2), (0, .2)], 32), IRON, (0, 0, 0), (pi / 2, 0, 0)))
on_wheel(obj('nut', lathe('nut', [(0, .18), (.13, .18), (.13, .34), (0, .34)], 6), BRASS, (0, 0, 0), (pi / 2, 0, 0)))
for k in range(8):
    a = 2 * pi * (k + .5) / 8; on_wheel(obj('grip', lathe('grip', [(0, -.08), (.07, -.08), (.09, 0), (.07, .08), (0, .08)], 14), BRASS, (WR * cos(a), 0, WR * sin(a)), (pi / 2, 0, 0)))
# pressure dials on the bonnet
for x, r in ((-1.75, .36), (1.75, .36)):
    obj('riser', lathe('riser', [(.05, .7), (.05, 1.75)], 12), BRASS, (x, VY - .1, VZ))
    obj('case', lathe('case', [(0, -.12), (r, -.12), (r, .1), (r - .03, .13), (r - .06, .1)], 40), BRASS, (x, VY - .16, VZ + 2.05), (pi / 2, 0, 0))
    obj('face', lathe('face', [(0, .085), (r - .05, .085)], 40), DIAL, (x, VY - .16, VZ + 2.05), (pi / 2, 0, 0))
    obj('needle', curve('needle', [[(-.06, 0, -.06), (.2, 0, .18)]], .014, 1), IRON, (x, VY - .27, VZ + 2.05))
    obj('ticks', curve('ticks', [[(cos(a) * (r - .13), 0, sin(a) * (r - .13)), (cos(a) * (r - .08), 0, sin(a) * (r - .08))] for a in [math.radians(-40 + i * 26) for i in range(11)]], .008, 1), IRON, (x, VY - .255, VZ + 2.05))
obj('plinth', box('plinth', 2.6, 2.2, .7), STONE, (0, VY, .3)); obj('plinth2', box('plinth2', 3.1, 2.7, .25), STONE, (0, VY, .1))
# signal cable: from the actuator to a small cabinet at the column
obj('cable', curve('cable', [[(.5, VY - .1, WZ - .1), (1.1, VY - .1, WZ - .25), (1.1, VY - .5, 3.0), (2.3, VY - .9, 3.0), (2.3, VY - .9, .12), (2.3, -4, .12)]], .035, 2), BRASS)

# ---------- lamps ----------
cage = curve('cage', [ring(.2, 24)] , .014, 1, True)
def lamp(x, y, z, power, chain=True):
    obj('bulb', lathe('bulb', [(0, -.16), (.09, -.12), (.12, 0), (.08, .12), (0, .15)], 14), LAMP, (x, y, z))
    obj('cap', lathe('cap', [(0, .5), (.04, .48), (.07, .26), (.24, .17), (.22, .15), (0, .16)], 20), IRON, (x, y, z))
    for k in range(6):
        a = 2*pi*k/6; obj('bar', curve('bar', [[(.2*cos(a), .2*sin(a), .16), (.22*cos(a), .22*sin(a), -.1), (.08*cos(a), .08*sin(a), -.26)]], .009, 1), IRON, (x, y, z))
    if chain: obj('chain', curve('ch', [[(0, 0, .5), (0, 0, 9)]], .016, 1), IRON, (x, y, z))
    L = bpy.data.lights.new('lamp', 'POINT'); L.energy = power; L.color = rgb('#ffcf9a')[:3]; L.shadow_soft_size = .16
    o = bpy.data.objects.new('lamp', L); col.objects.link(o); o.location = (x, y, z - .05)
for i in range(BAYS - 1):
    y = Y0 + (i + 1) * BAY
    for s in (-1, 1): lamp(s * 3.3, y, 6.1, 95 if y < 30 else 60)

# ---------- key lights ----------
def area(loc, look, size, power, color):
    L = bpy.data.lights.new('area', 'AREA'); L.energy = power; L.size = size; L.color = rgb(color)[:3]
    o = bpy.data.objects.new('area', L); col.objects.link(o); o.location = loc
    o.rotation_euler = (Vector(look) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); o.visible_camera = False; return o
area((0, Y1 - 1.5, RZ), (0, 10, 2), 7, 4200, '#ff9d5c')       # the window throws ember light down the nave
area((-3.5, 5, 8.5), (0, VY, 4.2), 1.8, 420, '#f7dfba')        # a warm key on the valve
area((5, 9, 7.5), (0, VY, 4), 1.4, 170, '#dfd9d2')
W = bpy.data.worlds.new('w'); S.world = W; W.use_nodes = True; W.node_tree.nodes['Background'].inputs[0].default_value = rgb('#14100e'); W.node_tree.nodes['Background'].inputs[1].default_value = .35

# ---------- shafts of light from the rose window: additive, no noisy volume ----------
def shaft(n, l):
    tc = n.new('ShaderNodeTexCoord'); sep = n.new('ShaderNodeSeparateXYZ'); l.new(tc.outputs['UV'], sep.inputs[0])
    def ramp(sock, pts):
        r = n.new('ShaderNodeValToRGB'); e = r.color_ramp.elements
        e[0].position, e[0].color = pts[0][0], [pts[0][1]]*3 + [1]; e[1].position, e[1].color = pts[-1][0], [pts[-1][1]]*3 + [1]
        for p, c in pts[1:-1]: e.new(p).color = [c]*3 + [1]
        l.new(sock, r.inputs[0]); return r
    a = ramp(sep.outputs[0], [(0, 0), (.5, 1), (1, 0)]); b = ramp(sep.outputs[1], [(0, 0), (.55, .25), (1, 1)])
    m = n.new('ShaderNodeMath'); m.operation = 'MULTIPLY'; l.new(a.outputs[0], m.inputs[0]); l.new(b.outputs[0], m.inputs[1])
    k = n.new('ShaderNodeMath'); k.operation = 'MULTIPLY'; k.inputs[1].default_value = .075; l.new(m.outputs[0], k.inputs[0])
    e = n.new('ShaderNodeEmission'); e.inputs[0].default_value = rgb('#e08a45'); l.new(k.outputs[0], e.inputs[1])
    t = n.new('ShaderNodeBsdfTransparent'); ad = n.new('ShaderNodeAddShader'); l.new(e.outputs[0], ad.inputs[0]); l.new(t.outputs[0], ad.inputs[1]); return ad
SHAFT = material('shaft', shaft, False)
for i, (x0, x1, w) in enumerate([(-2.6, -5.0, 1.5), (-1.2, -2.2, 1.1), (.4, .6, 1.4), (1.6, 3.4, 1.2), (3.0, 5.4, 1.6)]):
    m = mesh('shaft', [(x1 - w * 1.6, 12, .1), (x1 + w * 1.6, 12, .1), (x0 + w / 2, Y1 - .8, RZ + 1), (x0 - w / 2, Y1 - .8, RZ + 1)], [(0, 1, 2, 3)], False)
    uv = m.uv_layers.new(); [setattr(uv.data[k], 'uv', c) for k, c in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)])]
    o = obj('shaft', m, SHAFT); o.visible_diffuse = o.visible_glossy = o.visible_shadow = False

# ---------- camera ----------
cam = bpy.data.cameras.new('cam'); C = bpy.data.objects.new('cam', cam); col.objects.link(C); S.camera = C
KEYS = [ # t, position, look at, lens, horizontal shift
    (0.00, (0.25, -7.5, 1.75), (0, 14, 5.15), 27, .085),
    (0.36, (-3.0, 5.6, 2.9), (0.1, 14, 3.9), 27, .1),
    (0.70, (1.35, 10.1, 4.9), (0.0, 13.6, 5.45), 25, .1),
    (1.00, (0, 12.4, 8.6), (0, Y1, 9.6), 24, .1),
]
def smooth(t): return t * t * (3 - 2 * t)
def at(t):
    for a, b in zip(KEYS, KEYS[1:]):
        if t <= b[0] or b is KEYS[-1]:
            k = smooth((t - a[0]) / (b[0] - a[0])); mix = lambda p, q: p + (q - p) * k
            return Vector(a[1]).lerp(Vector(b[1]), k), Vector(a[2]).lerp(Vector(b[2]), k), mix(a[3], b[3]), mix(a[4], b[4])

R = S.render; R.engine = 'CYCLES'; R.resolution_x = WIDTH; R.resolution_y = WIDTH * 9 // 16; R.image_settings.file_format = 'PNG'; R.use_persistent_data = True
cy = S.cycles; cy.device = 'CPU'; cy.samples = SAMPLES; cy.use_denoising = True; cy.denoiser = 'OPENIMAGEDENOISE'; cy.max_bounces = 5; cy.diffuse_bounces = 2; cy.glossy_bounces = 3; cy.transparent_max_bounces = 8
cy.sample_clamp_indirect = 4; cy.caustics_reflective = cy.caustics_refractive = False; cy.use_adaptive_sampling = True; cy.adaptive_threshold = .04
cy.use_light_tree = True; R.threads_mode = 'FIXED'; R.threads = 6
S.view_settings.view_transform = 'AgX'; S.view_settings.look = 'AgX - Medium High Contrast'; S.view_settings.exposure = .55
for f in ONLY:
    t = f / max(1, FRAMES - 1)
    p, q, lens, shift = at(t)
    C.location = p; C.rotation_euler = (q - p).to_track_quat('-Z', 'Y').to_euler(); cam.lens = lens; cam.shift_x = shift; cam.clip_end = 200
    wheel.rotation_euler = (0, math.radians(270) * smooth(min(1, max(0, (t - .08) / .75))), 0)
    R.filepath = f'{OUT}/f{f:03d}.png'
    bpy.ops.render.render(write_still=True); print('FRAME', f, flush=True)
