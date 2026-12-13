from hashlib import sha256
from html import escape
from pathlib import Path
from shutil import copy2, copytree
from string import Template
from urllib.parse import quote
import json
import re

from .config import photo_path
from .illustrator import A0
from .mesh import perimeter


ROOT = Path(__file__).resolve().parents[1]
PLATES = [
    ("flat-front", "正面线稿"), ("flat-back", "背面线稿"), ("body", "衣身与门襟"),
    ("sleeve", "袖片与袖口"), ("details", "翻领、口袋与收口"),
]


def render(file, **values):
    return Template((ROOT / "templates" / file).read_text(encoding="utf-8")).substitute(values)


def module(path, name, data):
    export = "export default " if name is None else f"export const {name} = "
    path.write_text(export + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")


_MODULE_IMPORT = re.compile(
    r"""^(?P<prefix>[ \t]*(?:import\s+(?:[\w$*,\s]*(?:\{[^}]*\})?\s*\bfrom\s+)?|"""
    r"""export\s+(?:\{[^}]*\}|\*(?:\s+as\s+[\w$]+)?)\s+from\s+))"""
    r"""(?P<quote>['"])(?P<path>\.{1,2}/[\w./-]+\.js)(?P=quote)""",
    re.MULTILINE,
)
_MODULE_SCRIPT = re.compile(r'(<script type="module" src=")(\./[\w./-]+\.js)(")')


def write_site_index(out, html):
    paths = sorted([out/"page.js", out/"project.js", *(out/"fit").glob("*.js")])
    scripts = {path: path.read_bytes() for path in paths}
    fingerprint = sha256()
    for path, source in scripts.items():
        fingerprint.update(path.relative_to(out).as_posix().encode() + b"\0")
        fingerprint.update(sha256(source).digest())
    query = "?v=" + fingerprint.hexdigest()[:12]

    for path, source in scripts.items():
        updated = _MODULE_IMPORT.sub(
            r"\g<prefix>\g<quote>\g<path>" + query + r"\g<quote>", source.decode("utf-8"),
        ).encode("utf-8")
        if updated != source:
            path.write_bytes(updated)
    (out/"index.html").write_text(_MODULE_SCRIPT.sub(r"\1\2" + query + r"\3", html), encoding="utf-8")


def build_release(out, anchor_revision, settings, *, previous=()):
    fingerprint = json.dumps(settings, ensure_ascii=False, sort_keys=True)
    revision = sha256((anchor_revision + fingerprint).encode()).hexdigest()[:12]
    path = out/"fit"/"release.js"
    module(path, "releases", [{"id": revision, "label": settings["version"]}, *previous])
    with path.open("a", encoding="utf-8") as stream:
        stream.write("export const release = releases[0];\n")
    return revision


def artwork_files(names, *, text_assets=False):
    return [{"path": f"downloads/{name}{'.txt' if text_assets else ''}", "name": name} for name in names]


def illustrator_links(files):
    links = []
    for i, asset in enumerate(files, 1):
        label = "下载 Illustrator 纸样 (.ai)" if len(files) == 1 else f"下载 .ai · 第 {i} 张"
        path, name = quote(asset["path"]), escape(asset["name"], quote=True)
        links.append(f'<a class="action" href="{path}" download="{name}">{label} ↓</a>')
    return "".join(links)


def build_manifest(out, garment, revision, pattern_revision, reports, files):
    manifest = {
        "schemaVersion": 1,
        "garment": {key: garment[key] for key in ("id", "title", "size", "version")},
        "revision": revision,
        "patternRevision": pattern_revision,
        "unit": "mm",
        "web": "index.html",
        "artwork": {"format": "illustrator-eps", "scale": 1, "sheetMm": list(A0),
                    "files": files},
        "validation": {"path": "validation.json", "ok": reports["ok"], "seams": len(reports["seams"])},
    }
    (out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
    return manifest


def build_site(out, project, garment, pattern, mesh, report, files, *, text_assets=False):
    copytree(ROOT / "site", out, dirs_exist_ok=True)
    license_file = "LICENSE.txt" if text_assets else "LICENSE"
    copy2(ROOT / "LICENSE", out / license_file)
    module(out/"fit"/"pattern-data.js", None, mesh)
    project_data = {key: garment[key] for key in ("id", "feedbackTitle", "plaid", "mannequin", "material", "defaults")}
    presets = garment.get("mannequinPresets", [])
    settings = {key: garment[key] for key in ("id", "version", "plaid", "mannequin", "material", "defaults")}
    if presets:
        project_data["mannequinPresets"] = presets
        settings["mannequinPresets"] = presets
    module(out/"project.js", "project", project_data)
    revision = build_release(out, mesh["version"], settings)
    (out/"validation.json").write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")

    form = {}
    body = garment["mannequin"]
    for key, name in (("shoulderWidth", "shoulder"), ("chestSize", "chest"), ("waistSize", "waist"),
                      ("hipSize", "hip"), ("neckSize", "neck")):
        cm = body[key] / 10
        margins = {"neck": 3, "shoulder": 5}
        margin = margins.get(name, 7)
        form.update({f"{name}_value": f"{cm:g}", f"{name}_output": f"{cm:.1f}",
                     f"{name}_min": f"{max(5,cm-margin):g}", f"{name}_max": f"{cm+margin:g}"})
    for key, value in garment["defaults"].items():
        if key != "pose":
            form[key] = f"{value:g}"
    for key in ("thicknessMm", "stiffness"):
        form[key] = f"{garment['material'][key]:g}"
    current = garment["defaults"]["pose"]
    form.update(rest_selected=" selected" if current=="rest" else "", lift_selected=" selected" if current=="lift" else "")

    photos, controls = [], []
    for i, photo in enumerate(garment["photos"]):
        label, alt = (escape(photo[key], quote=True) for key in ("label", "alt"))
        if "generated" in photo:
            key = photo["generated"]
            preview = full = "generated/" + ("body" if key=="pieces" else key) + ".png"
        else:
            (out/"media").mkdir(exist_ok=True)
            def copy(key, suffix):
                source = photo_path(project, photo[key])
                name = f"media/photo-{i+1}-{suffix}{source.suffix.lower()}"
                copy2(source, out/name)
                return name
            full = copy("image", "full")
            preview = copy("preview", "preview") if "preview" in photo else full
        hidden = " hidden" if i else ""
        loading = 'loading="lazy"' if i else 'fetchpriority="high"'
        photos.append(f'<figure data-slide{hidden}><a href="{full}" data-image-preview="{alt}">'
                      f'<img src="{preview}" alt="{alt}" {loading}></a>'
                      f'<figcaption>{label}<a href="{full}" data-image-preview="{alt}">放大原图</a></figcaption></figure>')
        controls.append(f'<button type="button" data-slide-to="{i}" aria-pressed="{str(i==0).lower()}">{label}</button>')

    plates = []
    for key, label in PLATES:
        src = "generated/"+key+".png"
        plates.append(f'<figure class="plate"><a href="{src}" data-image-preview="{label}">'
                      f'<img src="{src}" alt="{label}" loading="lazy"></a><figcaption>{label}'
                      f'<a href="{src}" download>下载 ↓</a></figcaption></figure>')
    front = pattern["panels"]["front_left"]["edges"]
    dimensions = [
        ("衣身下摆净长", mesh["bands"]["hem"]["openingMm"]),
        ("前中门襟净长", perimeter(front["zip"]["points"])),
        ("肩缝长度", perimeter(front["shoulder"]["points"])),
        ("单侧袖口开口", mesh["bands"]["cuff"]["openingMm"])
    ]
    form_options = [f'<option value="reference">基准人台 · {body["height"]/10:g} cm</option>']
    for option in presets:
        label = f'{option["label"]} · {option["height"]/10:g} cm'
        form_options.append(f'<option value="{escape(option["id"], quote=True)}">{escape(label)}</option>')
    version = escape(garment["version"])
    write_site_index(out, render(
        "page.html", title=escape(garment["title"]), version=version,
        display_title="<wbr>".join(f"<span>{escape(part)}</span>" for part in garment.get("titleParts", [garment["title"]])),
        description=escape(garment["description"], quote=True),
        size=escape(garment["size"]),
        photos="\n".join(photos), photo_buttons="".join(controls),
        measurements="".join(f"<div><dt>{label}</dt><dd>{length/10:.1f} cm</dd></div>" for label,length in dimensions),
        workbench=render("workbench.html", fallback="generated/flat-front.png", version=version,
                         neck_help=escape(garment["neckHelp"]), body_height=f'{body["height"]/10:g}',
                         material_name=escape(garment["material"]["name"]),
                         mannequin_hidden="" if presets else " hidden",
                         mannequin_options="".join(form_options), **form),
        downloads=illustrator_links(files), license_file=license_file,
        plates="\n".join(plates), print_help=escape(garment["printHelp"]),
        sewing="".join(f"<li>{escape(item)}</li>" for item in garment["sewing"]),
        note_dialog=(ROOT/"templates"/"note-dialog.html").read_text(encoding="utf-8"),
    ))
    return build_manifest(out, garment, revision, mesh["version"], report, files)
