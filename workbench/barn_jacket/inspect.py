import json
import math
from pathlib import Path
from shutil import copy2
from subprocess import run, TimeoutExpired
from tempfile import TemporaryDirectory

from ..config import load_json
from ..pattern import InputError


REGIONS = ("shoulder", "upper-bodice", "lower-bodice", "sleeve-cap", "sleeve-tube")


def inspect_site(site, forms, poses, regions, tolerance):
    if not math.isfinite(tolerance) or tolerance < 0:
        raise InputError("penetration tolerance must be a finite, nonnegative number")
    manifest = load_json(site/"manifest.json")
    if not (site/"fit"/"barn-data.js").is_file():
        raise InputError("fit inspection requires a built barn-jacket site")
    options = {
        "forms": list(dict.fromkeys(forms)) if forms else None,
        "poses": list(dict.fromkeys(poses or ("rest", "lift"))),
        "regions": list(dict.fromkeys(regions or REGIONS)),
        "toleranceMm": tolerance,
    }
    script = Path(__file__).with_suffix(".mjs")
    try:
        with TemporaryDirectory(prefix="workbench-inspect-") as directory:
            modules = Path(directory)
            (modules/"package.json").write_text('{"type":"module"}\n', encoding="utf-8")
            (modules/"fit").mkdir()
            copy2(site/"project.js", modules/"project.js")
            for path in (site/"fit").glob("*.js"):
                copy2(path, modules/"fit"/path.name)
            result = run(["node", str(script), str(modules), json.dumps(options)],
                         capture_output=True, text=True, timeout=120)
    except TimeoutExpired as error:
        raise InputError("fit inspection timed out") from error
    if result.returncode:
        raise InputError("fit inspection failed: " + (result.stderr.strip() or result.stdout.strip()))
    return {
        "schemaVersion": 1, "source": "geometric-preview", "garment": manifest["garment"],
        "patternRevision": manifest["patternRevision"], "revision": manifest["revision"],
        **json.loads(result.stdout),
    }
