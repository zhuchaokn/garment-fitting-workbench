"""Generate the size-100 quilted barn jacket sample, in millimetres."""
import json
import math

from shapely.geometry import LineString, Polygon, box
from shapely.ops import linemerge, unary_union

from ..config import load_json
from ..illustrator import IllustratorSheet
from ..pattern import InputError, number, validate
from types import SimpleNamespace
import re

STYLE_DEFAULTS = {
    "id": "barn-jacket-100", "title": "斜向绗棉外套", "size": "童装 100 码",
    "chestMm": 720, "bodyLengthMm": 415, "sleeveLengthMm": 345,
    "shoulderSpanMm": 274, "shoulderDropMm": 26, "sleeveCapHeightMm": 75,
    "backCollarDepthMm": 34, "frontCollarDepthMm": 35, "cornerLeadMm": 12,
}

STYLE_RANGES = {
    "chestMm": (680, 760), "bodyLengthMm": (385, 440), "sleeveLengthMm": (315, 370),
    "shoulderSpanMm": (248, 288), "shoulderDropMm": (20, 36), "sleeveCapHeightMm": (65, 85),
    "backCollarDepthMm": (24, 42), "frontCollarDepthMm": (24, 45), "cornerLeadMm": (5, 18),
}


def load_style(path):
    values = load_json(path) if path.is_file() else {}
    if unknown := set(values) - set(STYLE_DEFAULTS):
        raise InputError("unknown style fields: " + ", ".join(sorted(unknown)))
    style = {**STYLE_DEFAULTS, **values}
    if not isinstance(style["id"], str) or not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,63}", style["id"]):
        raise InputError("style.id must be a lowercase slug")
    for field in ("title", "size"):
        if not isinstance(style[field], str) or not style[field].strip():
            raise InputError(f"style.{field} cannot be empty")
    for field, (low,high) in STYLE_RANGES.items():
        value = number(style[field], f"style.{field}")
        if not low <= value <= high or int(value)!=value:
            raise InputError(f"style.{field} needs a whole number from {low} to {high} mm")
        style[field] = int(value)
    return style


def curve(a, b, c, d, count=24):
    return [tuple((1-t)**3*a[i] + 3*t*(1-t)**2*b[i] + 3*t*t*(1-t)*c[i] + t**3*d[i]
                  for i in range(2)) for t in (j/count for j in range(count+1))]


def length(points):
    return sum(math.dist(a,b) for a,b in zip(points, points[1:]))


def calibrate(make, target, low, high):
    assert length(make(low)) < target < length(make(high)), target
    for _ in range(45):
        mid = (low+high)/2
        if length(make(mid)) < target:
            low = mid
        else:
            high = mid
    return make((low+high)/2)


def mirror(points):
    return [(-x,y) for x,y in points]


def resample(points):
    rail = LineString(points)
    samples = [tuple(rail.interpolate(i/24,normalized=True).coords[0]) for i in range(25)]
    return [points[0], *samples[1:-1], points[-1]]


def make_draft(project, output):
    output.mkdir(parents=True, exist_ok=True)
    config = load_json(project/"inputs"/"release.json")
    version = config.get("version")
    if not isinstance(version, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.-]{0,31}",version):
        raise InputError("release.version must be a short file-safe version")
    style = load_style(project/"inputs"/"style.json")
    body_length, sleeve_length = style["bodyLengthMm"], style["sleeveLengthMm"]
    width_delta = (style["chestMm"]-720)/4 if style["chestMm"]!=720 else 0
    def lower_y(y):
        return 153+(y-153)*(body_length-153)/262 if body_length!=415 else y
    snaps = (79,183,287,391) if body_length==415 else [79+(body_length-103)*i/3 for i in range(4)]

    # Sew the collar all the way to the bound opening, including the 14 mm lap.
    opening_top=(-14,52)
    neck_f = resample([opening_top,*curve((0,52),(25,52),(51,35),(57,0),72)])
    neck_b = resample(curve((0,18),(26,18),(46,12),(57,0),72))
    span = style["shoulderSpanMm"]
    tip = (span/2 if span%2 else span//2, style["shoulderDropMm"])
    shoulder_shift, drop_shift = tip[0]-137, tip[1]-26
    shoulder = [(57,0),tip]
    arm_f = resample(curve(tip,(131+shoulder_shift,69+drop_shift),(147+shoulder_shift/2,145),
                           (180+width_delta,153),72))
    arm_b = resample(curve(tip,(137+shoulder_shift,74+drop_shift),(151+shoulder_shift/2,142),
                           (180+width_delta,153),72))
    side = curve((180+width_delta,153),(177+width_delta,lower_y(225)),
                 (181+width_delta,lower_y(359)),(183+width_delta,body_length))
    corner = curve((2,body_length),(-8,body_length),(-14,body_length-7),(-14,body_length-16),12)
    front = {
        'neck':neck_f, 'shoulder':shoulder, 'arm':arm_f, 'side':side,
        'hem':[(183+width_delta,body_length),(2,body_length)], 'corner':corner, 'opening':[(-14,body_length-16),opening_top]
    }
    back_half = {
        'neck':neck_b, 'shoulder':shoulder, 'arm':arm_b, 'side':side,
        'hem':[(183+width_delta,body_length),(0,body_length)], 'fold':[(0,body_length),(0,18)]
    }
    back = {key+'_l':val for key,val in back_half.items() if key != 'fold'}
    back.update({key+'_r':mirror(val[::-1]) for key,val in reversed(back_half.items()) if key != 'fold'})
    cap_height = style["sleeveCapHeightMm"]
    cap_scale = cap_height/75
    cap_f = calibrate(lambda w:resample(curve((0,0),(-.59*w,0),(-.65*w,71*cap_scale),(-w,cap_height),72)),
                      length(arm_f)+.8, 50, 155)
    cap_b = calibrate(lambda w:resample(curve((0,0),(.54*w,cap_scale),(.72*w,73*cap_scale),(w,cap_height),72)),
                      length(arm_b)+.8, 50, 155)
    under_f, under_b = cap_f[-1], cap_b[-1]
    cuff_center = (under_f[0]+under_b[0])/2
    cuff_f, cuff_b = (cuff_center-87,sleeve_length),(cuff_center+87,sleeve_length)
    sleeve = {'cap_front':cap_f[::-1], 'cap_back':cap_b, 'under_back':[under_b,cuff_b],
              'cuff':[cuff_b,cuff_f], 'under_front':[cuff_f,under_f]}

    # Curve the net collar root away from the top edge to give the stand room to flare.
    # Use the sampled seam lengths, so the shoulder match still walks onto the neckline.
    def stand_rail(start, start_angle, end_angle, seam_length):
        segments = 24
        step = (end_angle-start_angle)/segments
        radius = seam_length/(2*segments*math.sin(step/2))
        points = []
        for i in range(segments+1):
            angle = start_angle+step*i
            x = start[0] + radius*(math.sin(angle)-math.sin(start_angle))
            y = start[1] + radius*(math.cos(angle)-math.cos(start_angle))
            points.append(((x,y),angle))
        return points


    stand_depth = style["backCollarDepthMm"]
    front_depth = style["frontCollarDepthMm"]
    front_lead = style["cornerLeadMm"]
    shoulder_angle = math.radians(15)
    back_rail = stand_rail((0,0),0,shoulder_angle,length(neck_b))
    join = back_rail[-1][0]
    front_rail = stand_rail(join,shoulder_angle,math.radians(49),length(neck_f))
    root = front_rail[-1][0]
    collar_back = [point for point,_ in back_rail]
    collar_front = [point for point,_ in front_rail]
    collar_top = []
    for i,((x,y),angle) in enumerate(back_rail+front_rail[1:]):
        front_fraction = max(0,(i-24)/24)
        flare = front_fraction**2*(3-2*front_fraction)
        depth = stand_depth+(front_depth-stand_depth)*flare
        lead = front_lead*flare
        collar_top.append((x+depth*math.sin(angle)+lead*math.cos(angle),
                           y+depth*math.cos(angle)-lead*math.sin(angle)))
    collar_half = {
        'neck_back':collar_back, 'neck_front':collar_front,
        'end':[root,collar_top[-1]],
        'top':collar_top[::-1],
        'fold':[(0,stand_depth),(0,0)]
    }
    collar = {key+'_l':val for key,val in collar_half.items() if key != 'fold'}
    collar.update({key+'_r':mirror(val[::-1]) for key,val in reversed(collar_half.items()) if key != 'fold'})

    panels = {'back':back, 'collar_outer':collar}
    seams, opens = [], []
    tags = {}


    def sew(name, a, b, ease=0, reverse_a=False, reverse_b=False, notch=True):
        refs = []
        for (panel,key), reverse in ((a,reverse_a),(b,reverse_b)):
            points = panels[panel][key]
            indices = [0,len(points)-1] if len(points)==2 or not notch else [0,len(points)//2,len(points)-1]
            if reverse:
                indices.reverse()
            tags[panel,key] = [{'id':name+f'-{i+1}','index':n} for i,n in enumerate(indices)]
            refs.append([{'panel':panel,'edge':key,'reverse':reverse}])
        seams.append({'id':name,'a':refs[0],'b':refs[1],'easeMm':ease,'toleranceMm':2.0})


    for hand in ('l','r'):
        flip = hand=='r'
        f, s = 'front_'+hand, 'sleeve_'+hand
        # Mirroring the coordinates is kept as a cutting instruction. The sewing rails use the same paper coordinates.
        panels[f],panels[s] = front,sleeve
        sew('shoulder-'+hand,(f,'shoulder'),('back','shoulder_'+hand),reverse_b=flip)
        sew('side-'+hand,(f,'side'),('back','side_'+hand),reverse_b=flip)
        sew('arm-front-'+hand,(f,'arm'),(s,'cap_front'),.8,reverse_b=True)
        sew('arm-back-'+hand,('back','arm_'+hand),(s,'cap_back'),.8,reverse_a=flip)
        sew('sleeve-under-'+hand,(s,'under_back'),(s,'under_front'),reverse_b=True)
        sew('neck-front-'+hand,(f,'neck'),('collar_outer','neck_front_'+hand),reverse_a=True,reverse_b=flip)
        sew('neck-back-'+hand,('back','neck_'+hand),('collar_outer','neck_back_'+hand),reverse_a=flip,reverse_b=flip)

    panels['collar_inner'] = collar
    for hand in ('l','r'):
        for name in ('end','top'):
            key = name+'_'+hand
            sew('collar-'+key,('collar_outer',key),('collar_inner',key))


    def purpose(key):
        if key.startswith('hem') or key in ('cuff','corner','opening'):
            return 'bias binding'
        return 'inner stand root turned under and topstitched over neckline'


    pattern = {'units':'mm','seamAllowanceMm':8,'panels':{},'seams':seams,'openEdges':opens}
    for pid, edges in panels.items():
        spec = pattern['panels'][pid] = {'label':pid,'edges':{}}
        for name, points in edges.items():
            spec['edges'][name] = {'points':[[round(x,5),round(y,5)] for x,y in points],
                                   'notches':tags.get((pid,name),[])}
            if (pid,name) not in tags:
                opens.append({'panel':pid,'edge':name,'purpose':purpose(name)})

    report = validate(pattern)
    (output/'pattern.json').write_text(json.dumps(pattern,ensure_ascii=False,indent=2)+'\n')
    (output/'seam-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
    if not report['ok']:
        raise ValueError(report['issues'])


    def outline(edges):
        return [point for segment in edges.values() for point in segment[:-1]]


    def rect(width,height):
        return [(0,0),(width,0),(width,height),(0,height)]


    # Copy the neckline up to x=40, the opening and its lower corner exactly for the facing.
    section = next(i for i,(x,y) in enumerate(neck_f) if x>40)
    facing = dict(neck=neck_f[:section+1], inner=[neck_f[section],(36,92),(36,body_length)],
        lower=[(36,body_length),(2,body_length)],corner=corner,opening=front['opening'])
    pocket = [(0,0),(108,0),(108,105),(99,117),(9,117),(0,105)]
    flap = [(0,0),(116,0),(116,27),(58,38),(0,27)]
    flap_origin = (41,body_length-158)
    flap_top = flap[:2]
    flap_binding_width = 4
    flap_binding_length = math.ceil(length(flap_top)) + 16
    front_binding_len = math.ceil(length(front["opening"])) + 16
    hem_len = 2*(length(front['hem'])+length(corner)+length(back_half['hem']))
    assert Polygon(outline(front)).covers(Polygon([(x+45,y+body_length-149) for x,y in pocket]))

    file = output / f'{style["id"]}-{version.lower()}-a0.ai'
    file.parent.mkdir(parents=True, exist_ok=True)
    sheet = IllustratorSheet()
    label = sheet.label


    def header(notes):
        label(f'BARN JACKET / {version} SAMPLE PATTERN',18,23,31)
        label('QUILTED SHELL / STAND COLLAR / SNAP FRONT',18,39,16)
        label('A0 LANDSCAPE / 100% ACTUAL SIZE / MM',18,50,12)
        for i,note in enumerate(notes):
            label(note,18,727+8*i,14)
        label('Solid: CUT   |   Dashed: STITCH   |   Grey: placement / fold   |   Circles: match points',18,795,13)
        label('50 mm / measure both sides',1101,814,11)
        sheet.path("Marks", [(1101,755),(1151,755),(1151,805),(1101,805)], closed=True)
        label('1 / 1',18,818,13)


    positioned = []
    web_pieces = {}
    def piece(name, cloth, points, anchor, grain, marks=(), fold=False, bindings=(),
              places=(), marks_dots=(), mouth=False):
        x0,y0 = anchor
        net = Polygon(points)
        assert net.is_valid and net.area>0, name
        if bindings:
            border = LineString(list(net.exterior.coords))
            sewn = border.difference(unary_union([LineString(edge) for edge in bindings]))
            if sewn.geom_type == 'MultiLineString':
                sewn = linemerge(sewn)
            cut = net.union(sewn.buffer(8,cap_style='flat',join_style=2,mitre_limit=2))
        else:
            cut = net.buffer(8,join_style=2,mitre_limit=2)
        if mouth:
            cut = cut.union(box(-8,-20,116,0))
        if fold:
            cut = cut.intersection(box(0,-2000,2000,2000))
        assert cut.geom_type=='Polygon' and cut.is_valid, name
        shift = lambda ps:[(x+x0,y+y0) for x,y in ps]
        page_shape = Polygon(shift(list(cut.exterior.coords)))
        assert box(15,56,1174,707).covers(page_shape), name
        assert all(p.distance(page_shape)>4 for p in positioned), name
        positioned.append(page_shape)
        web_pieces[name[:2]] = dict(net=points, cut=list(cut.exterior.coords), grain=grain, fold=fold,
                                       match=marks, placement=places, snaps=marks_dots)
        sheet.path("Cut", page_shape.exterior.coords, closed=True)
        sheet.path("Stitch", shift(net.exterior.coords), closed=True)
        for mark in places:
            sheet.path("Marks", shift(mark))
        for px,py in marks_dots:
            sheet.circle("Marks", px+x0, py+y0, 1.9)
        for px,py in marks:
            sheet.circle("Marks", px+x0, py+y0, 1.0)
        (gx,gy),(tx,ty)=grain
        sheet.path("Marks",shift(grain))
        angle=math.atan2(ty-gy,tx-gx)
        for point,target in (((gx,gy),angle),((tx,ty),angle+math.pi)):
            bx,by=point
            sheet.path("Marks",shift([(bx+5*math.cos(target-.5),by+5*math.sin(target-.5)),point,
                                      (bx+5*math.cos(target+.5),by+5*math.sin(target+.5))]))
        cx,cy,_,_=cut.bounds
        label(name,x0+cx,y0+cy-16,14)
        label(cloth,x0+cx,y0+cy-10,11)
        if fold:
            label('FOLD / 0 mm', x0+3, y0+net.centroid.y,10)


    header([
        f'Finished chest {style["chestMm"]} / HPS length {body_length} / sleeve from cap {sleeve_length}.',
        'Quilted composite shell. 8 mm on joined seams. Front opening, hem and cuff are bound at the cut edge, with 0 mm allowance.',
        'Front overlap 28 mm. Match the centre-front lines before setting both halves of four snaps.',
        'One dot = front sleeve cap. Two dots = back sleeve cap. Shoulder tip is matched to sleeve crown.',
        f'Flared stand, net depth {stand_depth} mm at CB. Fuse light woven interfacing to the plain inner stand. Pocket turnback 20 mm.'
    ])
    def match_points(edges, edge, idxs):
        return [edges[edge][i] for i in idxs]

    piece('01  FRONT','Quilted shell / cut 2 mirrored',outline(front),(48,118),((93,85),(93,231)),
          marks=match_points(front,'arm',(12,))+[neck_f[12],shoulder[0],shoulder[-1]],
          bindings=(front['hem'],corner,front['opening']),
          places=[[(0,52),(0,body_length-1)],[(x+flap_origin[0],y+flap_origin[1]) for x,y in flap_top],[(x+45,y+body_length-149) for x,y in pocket+[pocket[0]]]],
          marks_dots=[(0,y) for y in snaps])
    piece('02  BACK','Quilted shell / cut 1 on fold',outline(back_half),(292,118),((75,90),(75,340)),
          marks=match_points(back_half,'arm',(11,13))+[neck_b[12],shoulder[0],shoulder[-1]],
          fold=True,bindings=(back_half['hem'],))
    piece('03  SLEEVE','Quilted shell / cut 2 mirrored',outline(sleeve),(615,144),((0,92),(0,289)),
          marks=[(0,0),cap_f[12],cap_b[11],cap_b[13]],bindings=(sleeve['cuff'],))
    piece('04  OUTER STAND','Quilted shell / cut 1 on fold',outline(collar_half),(48,635),((17,16),(91,-1)),
          marks=[collar_back[12],join,collar_front[12],root],fold=True)
    piece('05  INNER STAND','Plain brown + woven interfacing / cut 1 each on fold',outline(collar_half),(301,635),((17,16),(91,-1)),
          marks=[collar_back[12],join,collar_front[12],root],fold=True)
    piece('06  FRONT FACING','Contrast / cut 2 mirrored',outline(facing),(813,144),((13,95),(13,330)),
          bindings=(facing['lower'],facing['corner'],facing['opening']),
          places=[[(0,60),(0,body_length-11)]],marks_dots=[(0,y) for y in snaps])
    piece('07  PATCH POCKET','Quilted shell / cut 2',pocket,(951,151),((54,47),(54,100)),
          mouth=True, marks_dots=[(54,18)])
    piece('08  POCKET FLAP','Shell face + thin lining / cut 2 each',flap,(951,344),((14,18),(100,18)),
          marks_dots=[(58,27)])
    piece('09  CUFF BINDING','Bias / cut 2 / 194 x 42 mm',rect(194,42),(578,591),((15,22),(177,22)),
          bindings=([(0,0),(194,0)],[(194,0),(194,42)],[(194,42),(0,42)],[(0,42),(0,0)]))
    # Hem binding template shows exact width. Measure the full length along the bias.
    piece('10  HEM BINDING GAUGE',f'Bias / width 42 mm / cut length {math.ceil(hem_len+24)} mm',
          rect(214,42),(578,663),((15,22),(197,22)),
          bindings=([(0,0),(214,0)],[(214,0),(214,42)],[(214,42),(0,42)],[(0,42),(0,0)]))
    piece('11  FRONT OPENING BINDING',f'Brown bias / cut 2 / {front_binding_len} x 24 mm / finish 3 mm',
          rect(206,24),(828,599),((15,12),(190,12)),
          bindings=([(0,0),(206,0)],[(206,0),(206,24)],[(206,24),(0,24)],[(0,24),(0,0)]))
    piece('12  FLAP TOP BINDING',f'Brown bias / cut 2 / {flap_binding_length} x 24 mm / finish {flap_binding_width} mm',
          rect(flap_binding_length,24),(828,651),((12,12),(flap_binding_length-12,12)),
          bindings=([(0,0),(flap_binding_length,0)],[(flap_binding_length,0),(flap_binding_length,24)],
                    [(flap_binding_length,24),(0,24)],[(0,24),(0,0)]))
    sheet.write(file)
    return SimpleNamespace(release_config=config, version=version, style=style, file=file, report=report,
                           pattern=pattern, front=front, back_half=back_half, sleeve=sleeve,
                           collar_half=collar_half, facing=facing, neck_f=neck_f, neck_b=neck_b,
                           web_pieces=web_pieces, pocket=pocket, flap=flap, flap_top=flap_top,
                           flap_origin=flap_origin, pocket_origin=(45,body_length-149), snaps=snaps,
                           front_lead=front_lead, front_binding_len=front_binding_len,
                           flap_binding_width=flap_binding_width, flap_binding_length=flap_binding_length,
                           hem_len=math.ceil(hem_len+24))
