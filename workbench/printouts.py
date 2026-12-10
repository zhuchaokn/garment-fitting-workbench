from math import cos, radians, sin
from pathlib import Path

from PIL import Image, ImageDraw
from shapely.geometry import Polygon, box

from .illustrator import A0, IllustratorSheet
from .mesh import panel_path
from .pattern import InputError


def mirror(points):
    return [(-x, y) for x, y in points]


def rectangle(width, height):
    return [(0, 0), (width, 0), (width, height), (0, height)]


def move(points, dx, dy):
    return [(x+dx, y+dy) for x, y in points]


def print_pieces(pattern, bands):
    panels = pattern["panels"]
    panel = lambda key: panel_path(panels[key])
    items = [
        ("Back x1", panel("back"), False),
        ("Front x2 mirrored", panel("front_left"), False),
        ("Sleeve x2 mirrored", panel("sleeve_left"), False),
        ("Front facing x2 mirrored", pattern["facings"]["front"], False),
        ("Back facing x1 on fold", pattern["facings"]["back"], True),
        ("Collar x2 on fold", panel("collar_left"), True),
        ("Hem casing x1 on fold", rectangle(bands["hem"]["cutMm"]/2, 2*bands["hem"]["widthMm"]), True),
        ("Cuff casing x2", rectangle(bands["cuff"]["cutMm"], 2*bands["cuff"]["widthMm"]), False)
    ]
    labels = {"pocket": "Pocket x2", "flap": "Pocket flap x4", "chest": "Chest tab x2"}
    for piece in pattern["accessories"]:
        outline = piece["outline"]
        items.append((labels[piece["role"]], move(outline, -min(x for x, _ in outline), -min(y for _, y in outline)), False))
    return items


def artwork_sheets(pattern, bands):
    width, height = A0
    allowance = pattern["seamAllowanceMm"]
    sources = {"Back x1": "back", "Front x2 mirrored": "front_left",
               "Sleeve x2 mirrored": "sleeve_left", "Collar x2 on fold": "collar_left"}

    def new_sheet(number):
        sheet = IllustratorSheet()
        sheet.label("GARMENT FITTING WORKBENCH / A0 CUTTING PATTERN", 20, 24, 17)
        sheet.label(f"Actual size (1:1). Solid: cut. Dashed: stitch. Sheet {number}", 20, 38)
        sheet.path("Marks", move(rectangle(50, 50), 20, height-73), closed=True)
        sheet.label("50 mm", 34, height-46)
        sheet.label(f"Seam allowance: {allowance:g} mm. Fold: 0 mm. Circles: match marks.", 88, height-42)
        return sheet

    sheets = [new_sheet(1)]
    x, y, row = 20, 57, 0
    for label, points, fold in print_pieces(pattern, bands):
        seam = Polygon(points)
        cut = seam.buffer(allowance, join_style=2, mitre_limit=2)
        if fold:
            cut = cut.intersection(box(0, -height, width, height))
        if cut.is_empty or cut.geom_type != "Polygon":
            raise InputError(f"cannot generate a continuous cut outline for {label}")
        left, top, right, bottom = cut.bounds
        w, h = right-left, bottom-top
        if w > width-40 or h > height-155:
            raise InputError(f"{label} does not fit on a single A0 sheet")
        if x+w > width-20:
            x, y, row = 20, y+row+14, 0
        if y+h > height-90:
            x, y, row = 20, 57, 0
            sheets.append(new_sheet(len(sheets)+1))
        sheet = sheets[-1]
        dx, dy = x-left, y-top
        sheet.path("Cut", move(cut.exterior.coords, dx, dy), closed=True)
        sheet.path("Stitch", move(seam.exterior.coords, dx, dy), closed=True)
        if label in sources:
            for edge in pattern["panels"][sources[label]]["edges"].values():
                for notch in edge["notches"]:
                    i = notch["index"]
                    if 0 < i < len(edge["points"])-1:
                        nx, ny = edge["points"][i]
                        sheet.circle("Marks", nx+dx, ny+dy, 1.2)
        mark = seam.representative_point()
        sheet.label(label, mark.x+dx-8, mark.y+dy, 9)
        x += w+12
        row = max(row,h)
    return sheets


def generate_ai(directory, filename, pattern, bands, *, text_assets=False):
    """Return the ordered Illustrator filenames for a validated pattern."""
    directory.mkdir(parents=True, exist_ok=True)
    sheets = artwork_sheets(pattern, bands)
    stem = Path(filename).stem
    files = [filename] if len(sheets) == 1 else [f"{stem}-{i:02d}.ai" for i in range(1,len(sheets)+1)]
    for sheet, name in zip(sheets, files, strict=True):
        sheet.write(directory / (name + ".txt" if text_assets else name))
    return files


def image_for(items, path, size=(850, 650)):
    coords = [p for values, _ in items for p in values]
    min_x, min_y, max_x, max_y = (fn(p[axis] for p in coords) for fn, axis in ((min,0),(min,1),(max,0),(max,1)))
    w, h = size
    scale = min((w-80)/(max_x-min_x), (h-70)/(max_y-min_y))
    def position(point):
        return (w/2+scale*(point[0]-(min_x+max_x)/2), h/2+scale*(point[1]-(min_y+max_y)/2))

    image = Image.new("RGB", size, "#f7f8fa")
    pen = ImageDraw.Draw(image)
    grid = 20*scale
    for i in range(1+int(w/grid)):
        x=i*grid
        pen.line((x,0,x,h), fill="#e9edf2")
    for i in range(1+int(h/grid)):
        y=i*grid
        pen.line((0,y,w,y), fill="#e9edf2")
    for points, fill in items:
        values = [position(point) for point in points]
        if fill:
            pen.polygon(values, fill=fill)
        pen.line(values+[values[0]] if fill else values, fill="#455d75", width=3, joint="curve")
    image.save(path)


def generate_pngs(directory, pattern, bands):
    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    pieces = pattern["panels"]
    front = panel_path(pieces["front_left"])
    back = panel_path(pieces["back"])
    sleeve = panel_path(pieces["sleeve_left"])
    collar = panel_path(pieces["collar_left"])
    shoulder = pieces["front_left"]["edges"]["shoulder"]["points"][-1]
    angle = radians(-24)
    fitted_sleeve = [(x*cos(angle)-y*sin(angle)+shoulder[0], x*sin(angle)+y*cos(angle)+shoulder[1]) for x,y in sleeve]
    cuff_color="#a4b6c1"
    wings=[(fitted_sleeve,cuff_color),(mirror(fitted_sleeve),cuff_color)]
    accessories = [(entry["outline"], "#bdc9d5") for entry in pattern["accessories"]]
    pockets = [(mirror(shape), tone) for shape,tone in accessories[:2]]+accessories
    neck=pieces["front_left"]["edges"]["neck"]["points"]
    centre, shoulder_neck=neck[0],neck[-1]
    leaf=[shoulder_neck, (shoulder_neck[0]+6,shoulder_neck[1]+15),
          (centre[0]+35,centre[1]+27),centre]
    back_neck=pieces["back"]["edges"]["neckL"]["points"]
    back_collar=move(back_neck,0,-23)+list(reversed(back_neck))
    leaves=[(leaf,"#b6c5d4"),(mirror(leaf),"#b6c5d4")]
    back_collar_pieces=[(back_collar,"#b6c5d4"),(mirror(back_collar),"#b6c5d4")]
    table={
        "flat-front":wings+[(front,"#cedae5"),(mirror(front),"#cedae5")]+pockets+leaves,
        "flat-back":wings+[(back,"#cedae5")]+back_collar_pieces,
        "body":[(front,"#dbe6ee"),(move(back,310,0),"#c8dce3")],
        "sleeve":[(sleeve,"#d3e6df"),(move(rectangle(bands["cuff"]["cutMm"],bands["cuff"]["widthMm"]),-100,max(y for _,y in sleeve)+20),"#e5dfd3")],
        "details":[(collar,"#dfd9eb"),(move(mirror(collar),-12,0),"#dfd9eb")]+
                  [(move(shape,x*165-171,-105),"#dae4ed") for x,(shape,_) in enumerate(accessories)],
    }
    for name, items in table.items():
        image_for(items,directory/(name+".png"))
    icon=Image.new("RGB",(64,64),"#1b2944")
    pen=ImageDraw.Draw(icon)
    pen.line([(15,48),(15,29),(25,20),(39,20),(49,29),(49,48),(15,48)], fill="white", width=3)
    pen.line([(32,22),(32,48)],fill="#a4bbf1",width=3)
    icon.save(directory.parent/"favicon.png")
