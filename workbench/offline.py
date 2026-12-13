from hashlib import sha256
import json
from pathlib import Path
import re
from shutil import copy2, copytree
from subprocess import run, TimeoutExpired
from tempfile import TemporaryDirectory

from .config import load_json
from .pattern import InputError, number


TOOLS = Path(__file__).resolve().parent / "blender"
MATERIAL_RANGES = {
    "arealDensityGsm": (30, 2000), "tension": (0, 1000), "compression": (0, 1000),
    "shear": (0, 1000), "bending": (0, 1000), "bodyFriction": (0, 80),
    "clearanceMm": (1, 20), "selfClearanceMm": (1, 20),
    "quality": (1, 20),
}


def material_settings(path):
    material = load_json(path)
    if not isinstance(material.get("label"), str) or not material["label"].strip():
        raise InputError("offline material needs a label")
    for field, (low, high) in MATERIAL_RANGES.items():
        value = number(material.get(field), f"offline material.{field}")
        if not low <= value <= high:
            raise InputError(f"offline material.{field} must be from {low:g} to {high:g}")
    if type(material["quality"]) is not int or type(material.get("selfCollision")) is not bool:
        raise InputError("offline material needs integer quality and boolean selfCollision")
    return material


def execute(args):
    try:
        result = run(args, capture_output=True, text=True, timeout=480, check=False)
    except TimeoutExpired as error:
        raise InputError(f"{Path(args[0]).name} did not finish the bake within 8 minutes") from error
    if result.returncode:
        message = (result.stderr.strip() or result.stdout.strip()).splitlines()
        raise InputError(f"{Path(args[0]).name} failed: " + "\n".join(message[-12:]))


def inspect_pose_quality(rows, form, pose):
    if not rows:
        raise InputError(f"{form}/{pose}: no cloth surfaces to review")
    worst = max(rows, key=lambda row: row["offline"]["maxPenetrationMm"])
    depth = worst["offline"]["maxPenetrationMm"]
    rate = max(row["offline"]["penetrationRate"] for row in rows)
    if depth > 8 or rate > .01:
        raise InputError(
            f"{form}/{pose}: Blender result rejected, {worst['id']} penetrates the fitting form "
            f"by up to {depth:.1f} mm and the worst panel has {rate:.1%} penetrating samples. "
            "Use the browser preview until the offline simulation is corrected."
        )
    return {"status":"passed", "maxPenetrationMm":round(depth,3), "maxPenetrationRate":round(rate,5)}


def bake_site(site, blender, material_path, forms, poses, frames):
    """Bake supported poses off the browser path and publish data-only assets to the build."""
    site = Path(site)
    manifest = load_json(site / "manifest.json")
    if not (site / "fit" / "offline-input.js").is_file():
        raise InputError("This style does not supply a Blender scene adapter")
    material = material_settings(material_path)
    if not 12 <= frames <= 240:
        raise InputError("frames must be from 12 to 240")
    if not forms or any(not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,63}", form) for form in forms):
        raise InputError("invalid mannequin id")
    if not poses or any(pose not in ("rest", "lift") for pose in poses):
        raise InputError("invalid pose")
    index = {
        "schemaVersion": 1, "revision": manifest["revision"], "material": material["label"],
        "snapshots": {},
    }
    with TemporaryDirectory(prefix=".bake-", dir=site.parent) as work:
        work = Path(work)
        copytree(site / "fit", work / "fit")
        copy2(site / "project.js", work / "project.js")
        (work / "package.json").write_text('{"type":"module"}\n')
        config = work / "material.json"
        config.write_text(json.dumps(material, ensure_ascii=False))
        assets = work / "assets"
        assets.mkdir()
        for form in dict.fromkeys(forms):
            for pose in dict.fromkeys(poses):
                scene = work / "scene.json"
                output = work / "result.json"
                output.unlink(missing_ok=True)
                execute(["node", str(TOOLS / "prepare.mjs"), str(work), form, pose, str(scene)])
                execute([str(blender), "--factory-startup", "-b", "-t", "4", "--python-exit-code", "1",
                         "--python", str(TOOLS / "settle.py"), "--",
                         str(scene), str(config), str(frames), str(output)])
                result = load_json(output)
                metrics = result["metrics"]
                if metrics["maxTravelMm"] > 300:
                    raise InputError(f"{form}/{pose}: offline solve did not settle to a usable shape ({metrics})")
                review = work / "review.json"
                execute(["node", str(TOOLS / "review.mjs"), str(work), form, pose,
                         str(scene), str(output), str(review)])
                rows = json.loads(review.read_text(encoding="utf-8"))
                quality = inspect_pose_quality(rows, form, pose)
                digest = sha256(output.read_bytes()).hexdigest()[:12]
                name = f"{form}-{pose}-{digest}.json"
                index["snapshots"][f"{form}/{pose}"] = {
                    "path": f"offline/{name}", "metrics": metrics, "quality": quality,
                    "frames": result["frames"], "blender": result["blender"],
                }
                output.rename(assets / name)
        destination = site / "fit" / "offline"
        destination.mkdir(exist_ok=True)
        for asset in assets.iterdir():
            asset.replace(destination / asset.name)
        index_path = work / "offline-index.json"
        index_path.write_text(json.dumps(index,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
        index_path.replace(site / "fit" / "offline-index.json")
    return index
