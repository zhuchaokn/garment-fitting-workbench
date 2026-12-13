from pathlib import Path
import json
import re

from .pattern import InputError, number, required


MATERIALS = {
    "soft-woven": {"thicknessMm": 1.2, "stiffness": 30, "warp": .83, "weft": .76, "bias": .62,
                   "bendMin": .14, "bendMax": .65, "clearanceMm": 1.3, "collarSupport": .58},
    "medium-woven": {"thicknessMm": 1.8, "stiffness": 62, "warp": .90, "weft": .86, "bias": .70,
                     "bendMin": .20, "bendMax": .76, "clearanceMm": 1.5, "collarSupport": .76},
    "structured-woven": {"thicknessMm": 2.5, "stiffness": 81, "warp": .94, "weft": .91, "bias": .78,
                         "bendMin": .33, "bendMax": .85, "clearanceMm": 1.8, "collarSupport": .88},
}
PLAID = {"style": "plaid", "width": 41, "height": 54, "firstX": 36.5, "firstY": 51,
         "baseColor": "#171927", "lineColor": "#3a415c", "warpGapMm": 4.4, "weftGapMm": 5.2,
         "warpWidthMm": 1.6, "weftWidthMm": 1.75}


def load_json(path):
    try:
        value = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise InputError(f"cannot read {path}: {exc}") from exc
    if not isinstance(value, dict):
        raise InputError(f"{path} must contain a JSON object")
    return value


def photo_path(project, value):
    if not isinstance(value, str):
        raise InputError("photo image and preview paths must be strings")
    relative = Path(value)
    path = (project / relative).resolve()
    extensions = {".png", ".jpg", ".jpeg", ".webp"}
    if relative.is_absolute() or not path.is_relative_to(project) or path.suffix.lower() not in extensions or not path.is_file():
        raise InputError(f"photo must be an existing local PNG, JPEG or WebP inside the project: {value}")
    return path


def validate_mannequin(man, where):
    for key in ("height", "shoulderWidth", "chestSize", "waistSize", "hipSize", "neckSize"):
        value = number(man.get(key), f"{where}.{key}")
        if not 50 < value < 2200:
            raise InputError(f"{where}.{key} must be a plausible measurement in mm")
    if man["shoulderWidth"] < man["neckSize"] / 2:
        raise InputError(f"{where} shoulder width is too narrow for the neck circumference")


def load_config(project):
    data = load_json(project / "garment.json")
    for key in ("id", "title", "size", "description", "printHelp", "neckHelp"):
        if not required(data, key, str, "garment").strip():
            raise InputError(f"garment.{key} cannot be empty")
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,63}", data["id"]):
        raise InputError("garment.id must be a lowercase slug")
    data.setdefault("feedbackTitle", data["title"] + " · " + data["size"])
    data.setdefault("version", "V1")
    if "aiName" not in data:
        legacy = data.get("pdfName")
        if isinstance(legacy, str) and legacy.lower().endswith(".pdf"):
            data["aiName"] = legacy[:-4] + ".ai"
        else:
            data["aiName"] = data["id"] + "-a0.ai"
    for key in ("feedbackTitle", "version", "aiName"):
        required(data, key, str, "garment")
    name = data["aiName"]
    if not re.fullmatch(r"[^/\\:\x00-\x1f]+\.ai", name, re.IGNORECASE) or len(name.encode("utf-8")) > 180:
        raise InputError("aiName must be a local .ai filename")
    if not all(isinstance(item, str) for item in required(data, "sewing", list, "garment")):
        raise InputError("garment.sewing must contain strings")
    if "titleParts" in data and not all(isinstance(part, str) for part in required(data, "titleParts", list, "garment")):
        raise InputError("titleParts must contain strings")
    man = required(data, "mannequin", dict, "garment")
    validate_mannequin(man, "mannequin")
    data.setdefault("mannequinPresets", [])
    ids = {"reference"}
    for i, preset in enumerate(required(data, "mannequinPresets", list, "garment")):
        where = f"mannequinPresets[{i}]"
        if not isinstance(preset, dict):
            raise InputError(f"{where} must be an object")
        preset_id = required(preset, "id", str, where)
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,63}", preset_id) or preset_id in ids:
            raise InputError(f"{where}.id must be a unique lowercase slug")
        ids.add(preset_id)
        if not required(preset, "label", str, where).strip():
            raise InputError(f"{where}.label cannot be empty")
        validate_mannequin(preset, where)

    custom = required(data, "material", dict, "garment")
    preset = custom.get("preset", "medium-woven")
    if preset not in MATERIALS:
        raise InputError(f"unknown material preset: {preset}")
    unknown = set(custom) - set(MATERIALS[preset]) - {"preset", "name"}
    if unknown:
        raise InputError("unknown material fields: " + ", ".join(sorted(unknown)))
    material = {**MATERIALS[preset], **custom}
    material.setdefault("name", preset)
    required(material, "name", str, "material")
    for key, lo, hi in (
        ("thicknessMm", .5, 8), ("stiffness", 0, 100), ("warp", .05, 1), ("weft", .05, 1),
        ("bias", .05, 1), ("bendMin", 0, 1), ("bendMax", 0, 1),
        ("clearanceMm", 0, 20), ("collarSupport", 0, 1)
    ):
        if not lo <= number(material.get(key), "material." + key) <= hi:
            raise InputError(f"material.{key} must be between {lo} and {hi}")
    if material["bendMax"] < material["bendMin"]:
        raise InputError("material.bendMax must be at least bendMin")
    data["material"] = material

    data["plaid"] = plaid = {**PLAID, **required(data, "plaid", dict, "garment")}
    if plaid["style"] not in ("plaid", "solid"):
        raise InputError("plaid.style must be plaid or solid")
    for key in ("baseColor", "lineColor"):
        if not isinstance(plaid[key], str) or not re.fullmatch(r"#[\da-fA-F]{6}", plaid[key]):
            raise InputError(f"plaid.{key} must be a six-digit hex color")
    for key in ("width", "height", "warpGapMm", "weftGapMm", "warpWidthMm", "weftWidthMm"):
        if number(plaid[key], "plaid." + key) <= 0:
            raise InputError(f"plaid.{key} must be positive")
    for key in ("firstX", "firstY"):
        number(plaid[key], "plaid." + key)
    if plaid["warpGapMm"]+plaid["warpWidthMm"] >= plaid["width"] or plaid["weftGapMm"]+plaid["weftWidthMm"] >= plaid["height"]:
        raise InputError("a plaid stripe pair must fit inside its repeat")

    defaults = {"pose": "lift", "hemElastic": 83, "cuffElastic": 79}
    if "defaults" in data:
        custom_defaults=required(data, "defaults", dict, "garment")
        if unknown := set(custom_defaults) - set(defaults):
            raise InputError("unknown defaults: " + ", ".join(sorted(unknown)))
        defaults.update(custom_defaults)
    data["defaults"] = defaults
    if defaults["pose"] not in ("rest", "lift"):
        raise InputError("defaults.pose must be rest or lift")
    for key, minimum in (("hemElastic", 68), ("cuffElastic", 64)):
        if not minimum <= number(defaults[key], "defaults." + key) <= 100:
            raise InputError(f"defaults.{key} must be {minimum} to 100 percent")
    images = required(data, "photos", list, "garment")
    if not images:
        raise InputError("garment.photos needs at least one reference image")
    for photo in images:
        for key in ("label", "alt"):
            required(photo, key, str, "photo")
        if "generated" in photo:
            if photo["generated"] not in ("flat-front", "flat-back", "body", "sleeve", "details", "pieces"):
                raise InputError("unknown generated image name")
        else:
            photo_path(project, photo.get("image"))
            if "preview" in photo:
                photo_path(project, photo["preview"])
    return data
