"""Build a self-contained static preview from the size-100 barn jacket draft."""
from hashlib import sha256
from html import escape
import json
from math import floor, isfinite
import re
from pathlib import Path
from shutil import copy2
from string import Template

from PIL import Image, ImageDraw, ImageOps
from shapely import constrained_delaunay_triangles
from shapely.affinity import translate
from shapely.geometry import LineString, Point, Polygon, box

from .draft import make_draft
from ..config import load_json, validate_mannequin
from ..site import artwork_files, build_manifest, build_release, illustrator_links, module

ROOT = Path(__file__).resolve().parent
WORKBENCH = ROOT.parents[1]
def piece_labels(draft):
    return [
        ("前片", "绗棉 · 左右各 1"), ("后片", "绗棉 · 后中对折 1"),
        ("袖片", "绗棉 · 左右各 1"), ("立领外片", "浅棕绗棉 · 后中对折 1"),
        ("立领内片", "咖色平纹布及薄机织衬 · 各对折 1"), ("门襟贴边", "咖色无绗线里料 · 左右各 1"),
        ("贴袋", "绗棉 · 2 片"), ("袋盖", "面布、薄底布各 2"),
        ("袖口包边", "194 × 42 mm · 2 条"), ("下摆包边", f"{draft.hem_len} × 42 mm · 1 条"),
        ("对襟包边", f"{draft.front_binding_len} × 24 mm · 2 条"),
        ("袋盖上口包边", f"{draft.flap_binding_length} × 24 mm · 2 条"),
    ]


def publish_image(source, size, name):
    with Image.open(source) as original:
        photo = ImageOps.exif_transpose(original).convert("RGB")
        photo.thumbnail(size)
        photo.save(name, quality=89, method=6)


def dense_mesh(polygon, spacing=9):
    left, top, right, bottom = polygon.bounds
    tris = []
    for y in range(floor(top), int(bottom)+1, spacing):
        for x in range(floor(left), int(right)+1, spacing):
            cell = polygon.intersection(box(x, y, x+spacing, y+spacing))
            if cell.area < .00001:
                continue
            for triangle in constrained_delaunay_triangles(cell).geoms:
                tris.extend(round(value, 4) for point in list(triangle.exterior.coords)[:3] for value in point)
    return tris


def mesh_rail(points, triangles):
    """Return the sampled panel mesh vertices on a cut or sewn edge."""
    rail = LineString(points)
    rail_length = rail.length
    samples = []
    coordinates = set(zip(triangles[::2], triangles[1::2]))
    for x, y in coordinates:
        point = Point(x, y)
        if rail.distance(point) < .00009:
            fraction = rail.project(point)/rail_length
            samples.append((fraction, x, y))
    samples.sort()
    if not samples or samples[0][0] > .000002 or samples[-1][0] < .999998:
        raise ValueError(f"Mesh rail is missing a sewn endpoint: {points[0]} to {points[-1]}")
    samples[0] = (0, *samples[0][1:])
    samples[-1] = (1, *samples[-1][1:])
    return samples


def shell_seams(triangles,draft):
    def rail(refs):
        ref, = refs
        panel, edge = ref["panel"], ref["edge"]
        points = draft.pattern["panels"][panel]["edges"][edge]["points"]
        if ref.get("reverse"):
            points = points[::-1]
        if panel == "back":
            side = 1 if edge.endswith("_l") else -1
            points = [(abs(x),y) for x,y in points]
            role = panel
        else:
            role, hand = panel.rsplit("_", 1)
            side = 1 if hand == "l" else -1
        return [f"{side}:{role}", mesh_rail(points, triangles[role])]

    seams = [[rail(seam["a"]), rail(seam["b"])] for seam in draft.pattern["seams"]
             if all(not ref["panel"].startswith("collar_") for ref in seam["a"]+seam["b"])]
    fold = mesh_rail(draft.back_half["fold"], triangles["back"])
    seams.append([["-1:back",fold],["1:back",fold]])
    return seams


def build(project, out, work, *, text_assets=False):
    draft = make_draft(project, work/"draft")
    reference = project/"inputs"/"reference.jpg"
    (out / "fit").mkdir(parents=True, exist_ok=True)
    for name in ("page.css", "page.js", "fit/fit.css", "fit/three.module.js",
                 "fit/three-license.txt", "fit/body-form.js", "fit/mannequin.js", "fit/form-surface.js", "fit/note-store.js",
                 "fit/cloth-solver.js", "fit/body-collision.js", "fit/shell-drape.js"):
        copy2(WORKBENCH / "site" / name, out / name)
    icon = Image.new("RGBA", (64,64))
    pen = ImageDraw.Draw(icon)
    pen.rounded_rectangle((1,1,62,62), radius=13, fill="#72492c")
    pen.polygon([(15,43),(24,21),(32,17),(40,21),(49,43),(42,46),(40,36),
                 (40,51),(24,51),(24,36),(22,46)], fill="#f7efe4")
    pen.line((32,24,32,50), fill="#72492c", width=2)
    icon.save(out / "favicon.png")
    license_name = "LICENSE.txt" if text_assets else "LICENSE"
    copy2(WORKBENCH / "LICENSE", out / license_name)
    for name in ("barn.css", "viewer.js", "assembly.js", "notes.js", "shell-seed.js", "offline-input.js"):
        dest = out / "fit" / name if name.endswith(".js") else out / name
        copy2(ROOT / "web" / name, dest)
    (out / "downloads").mkdir(exist_ok=True)
    files = artwork_files([draft.file.name], text_assets=text_assets)
    copy2(draft.file, out / files[0]["path"])
    copy2(work/"draft"/"pattern.json", out / "pattern.json")
    copy2(work/"draft"/"seam-report.json", out / "validation.json")
    if reference.is_file():
        publish_image(reference, (1250, 1800), out/"reference.webp")
        with Image.open(reference) as source:
            original = ImageOps.exif_transpose(source).convert("RGB")
            w, h = original.size
            cover = original.crop((round(.042*w), round(.197*h), round(.965*w), round(.865*h)))
            cover.thumbnail((780, 780))
            cover.save(out / "reference-preview.webp", quality=90, method=6)
    forms = load_json(project/"inputs"/"mannequins.json")
    validate_mannequin(forms["reference"], "mannequin")
    for preset in forms["presets"]:
        validate_mannequin(preset, f"mannequinPresets.{preset['id']}")
    module(out/"project.js", "project", {
        "mannequin": forms["reference"], "mannequinPresets": forms["presets"],
        "id":draft.style["id"],"feedbackTitle":draft.style["title"]+" · "+draft.style["size"],
    })
    quilting = load_json(project/"inputs"/"quilting.json")
    if quilting["style"] != "cross-diagonal":
        raise ValueError("quilting.style must be cross-diagonal")
    for field, lower, upper in (("diamondWidthMm", 10, 300), ("angleDeg", 15, 75)):
        value = quilting[field]
        if type(value) not in (int, float) or not isfinite(value) or not lower <= value <= upper:
            raise ValueError(f"quilting.{field} must be between {lower} and {upper}")
    for field in ("fabricColor", "threadColor"):
        if not re.fullmatch(r"#[0-9a-fA-F]{6}", quilting[field]):
            raise ValueError(f"quilting.{field} must be a six-digit hex color")
    data = {"pieces":draft.web_pieces, "quilting":quilting, "edges":{
        "front":draft.front, "back":draft.back_half, "sleeve":draft.sleeve, "collar":draft.collar_half,
        "facing":draft.facing},
        "collarFrontLeadMm":draft.front_lead, "mesh":{}}
    front = Polygon(draft.web_pieces["01"]["net"])
    facing = Polygon(draft.web_pieces["06"]["net"])
    facing_triangles = dense_mesh(facing, 8)
    # Use the same triangles under the facing so separate approximations cannot cross.
    data["mesh"]["facing"] = facing_triangles
    data["mesh"]["front"] = dense_mesh(front.difference(facing), 8) + facing_triangles
    for node, key in (("back","02"), ("sleeve","03")):
        data["mesh"][node] = dense_mesh(Polygon(draft.web_pieces[key]["net"]), 8)
    data["necklineMesh"] = {
        "front": mesh_rail(draft.neck_f, data["mesh"]["front"]),
        "back": mesh_rail(draft.neck_b, data["mesh"]["back"]),
    }
    data["shellSeams"] = shell_seams(data["mesh"],draft)
    data["mesh"]["pocket"] = dense_mesh(translate(Polygon(draft.pocket),*draft.pocket_origin), 8)
    flap = Polygon(draft.flap)
    flap_binding = flap.intersection(box(0,0,draft.flap_top[-1][0],draft.flap_binding_width))
    data["mesh"]["flapBinding"] = dense_mesh(translate(flap_binding,*draft.flap_origin), 8)
    data["mesh"]["flap"] = dense_mesh(translate(flap.difference(flap_binding),*draft.flap_origin), 8)
    data["flapOrigin"] = draft.flap_origin
    data["pocketOrigin"] = draft.pocket_origin
    data["snaps"] = draft.snaps
    data["style"] = draft.style
    (out / "fit/barn-data.js").write_text("export default " + json.dumps(data,separators=(",",":")) + ";\n")
    options = [f'<option value="reference">基准人台 · {forms["reference"]["height"]/10:g} cm</option>']
    options.extend(f'<option value="{escape(form["id"], quote=True)}">{escape(form["label"])} · {form["height"]/10:g} cm</option>'
                   for form in forms["presets"])
    body = (ROOT / "web/workbench.html").read_text().replace("__FORM_OPTIONS__", "".join(options))
    figure = """<figure data-slide><a href="reference.webp" data-image-preview="叠穿参考图，浅棕色为本款外套">
<img src="reference-preview.webp" alt="浅棕绗棉外套的搭配参考图" fetchpriority="high"></a>
<figcaption>外层绗棉夹克<a href="reference.webp" data-image-preview="叠穿参考图，浅棕色为本款外套">放大原图</a></figcaption></figure>"""
    if not reference.is_file():
        figure = ""
    measurements = [
        ("成衣胸围", f'{draft.style["chestMm"]/10:g} cm'),
        ("衣长", f'{draft.style["bodyLengthMm"]/10:g} cm'),
        ("袖长", f'{draft.style["sleeveLengthMm"]/10:g} cm'),
        ("颈围基准", f'{forms["reference"]["neckSize"]/10:g} cm'),
    ]
    plates = "<div class='piece-grid'>" + "".join(
        f'<button type="button" class="piece-card" data-piece="{i:02}" aria-label="放大{title}纸样">'
        f'<canvas width="300" height="230" aria-hidden="true"></canvas><strong>{title}</strong><span>{kind}</span></button>'
        for i,(title,kind) in enumerate(piece_labels(draft),1)) + "</div>"
    plates += """<dialog id="piece-preview"><div><h3></h3><button type="button" aria-label="关闭裁片预览">×</button></div>
<canvas width="660" height="600" aria-label="裁片净缝与裁边"></canvas><p>实线为裁边 · 虚线为净缝线</p></dialog>"""
    content = Template((WORKBENCH / "templates/page.html").read_text()).substitute(
        description="浅棕斜向菱格绗棉、浅棕绗棉立领、咖色内领和门襟贴边、按扣门襟和双袋盖贴袋。",
        title=escape(draft.style["title"]),display_title="<span>"+escape(draft.style["title"])+"</span>",
        size=escape(draft.style["size"]),version=escape(draft.version)+" 试样",photos=figure,photo_buttons="",
        measurements="".join(f"<div><dt>{label}</dt><dd>{value}</dd></div>" for label,value in measurements),
        workbench=body,downloads=illustrator_links(files),plates=plates,
        note_dialog=(WORKBENCH / "templates/note-dialog.html").read_text(),license_file=license_name,
        print_help="Illustrator 分层纸样为横向 A0。打印选 100% 实际大小，先量右下角 50 mm 校准框。实线是裁边，虚线是净缝线。",
        sewing="""<li>贴袋安装后，把袋盖的侧边和下缘合缝翻出。用咖色斜条包袋盖上口，正面净露约 4 mm，再沿定位线压缝安装。</li>
<li>立领外片用浅棕绗棉，内片用咖色平纹里料。给内片加薄机织衬，合领顶和前领角，再对齐后中、肩点、前后领口中点和对襟净边上领。整烫时让上缘向外张。</li>
<li>对襟各包一条咖色窄边，正面净露约 3 mm。袖口和下摆包边后装四组门襟按扣。</li>""",
    )
    content = content.replace("</head>", '<link rel="stylesheet" href="./barn.css">\n</head>')
    pattern_revision = sha256((out / "pattern.json").read_bytes() +
                              json.dumps(draft.web_pieces, sort_keys=True).encode()).hexdigest()[:12]
    garment = {**draft.style, "version":draft.version}
    fit_sources = [ROOT/"web"/name for name in ("viewer.js", "shell-seed.js", "offline-input.js")]
    fit_sources.extend(WORKBENCH/"site"/"fit"/name for name in ("cloth-solver.js","body-collision.js","body-form.js","mannequin.js","shell-drape.js"))
    viewer_hash = sha256(b"".join(path.read_bytes() for path in fit_sources)).hexdigest()
    revision = build_release(out, pattern_revision, {
        "id": garment["id"], "version": draft.version, "quilting": quilting, "viewer": viewer_hash, "mannequin": forms,
    }, previous=draft.release_config.get("previous", ()))
    manifest = build_manifest(out, garment, revision, pattern_revision, draft.report, files)
    manifest["quilting"] = quilting
    (out/"fit"/"offline-index.json").write_text(json.dumps({
        "schemaVersion":1, "revision":revision, "snapshots":{},
    })+"\n")
    (out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2)+"\n")
    content = content.replace('./fit/viewer.js"', f'./fit/viewer.js?v={revision}"')
    content = (content.replace("__VERSION__", escape(draft.version))
               .replace("__PATTERN_REVISION__", pattern_revision))
    (out / "index.html").write_text(content)
    return manifest
