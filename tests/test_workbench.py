import copy
from pathlib import Path
from tempfile import TemporaryDirectory
import json
from shutil import copytree
from subprocess import run
import sys
import unittest

from PIL import Image

from workbench.mesh import compile_pattern
from workbench.pattern import InputError, validate


ROOT = Path(__file__).resolve().parents[1]
EXAMPLE = ROOT / "examples" / "child-jacket"


class PatternTest(unittest.TestCase):
    def setUp(self):
        self.pattern = json.loads((EXAMPLE/"pattern.json").read_text())

    def messages(self):
        report = validate(self.pattern)
        self.assertFalse(report["ok"])
        return "\n".join(issue["message"] for issue in report["issues"])

    def test_example(self):
        report = validate(self.pattern)
        self.assertTrue(report["ok"], report["issues"])
        self.assertEqual(len(report["seams"]), 14)
        mesh = compile_pattern(self.pattern)
        self.assertTrue(mesh["seams"])
        self.assertEqual(len(mesh["panels"]), 7)

    def test_mismatched_lengths(self):
        for point in self.pattern["panels"]["sleeve_left"]["edges"]["frontCap"]["points"][1:-1]:
            point[1] += 22
        self.assertIn("seam length mismatch", self.messages())

    def test_reversed_direction(self):
        self.pattern["seams"][0]["b"][0]["reverse"] = True
        self.assertIn("notch order mismatch", self.messages())

    def test_notch_shift(self):
        self.pattern["panels"]["sleeve_left"]["edges"]["frontCap"]["notches"][1]["index"] = 7
        message = self.messages()
        self.assertIn("different stitch sample", message)
        self.assertIn("notch interval", message)

    def test_no_gap_in_outline(self):
        self.pattern["panels"]["front_left"]["edges"]["shoulder"]["points"][0][0] += 10
        self.assertIn("outline has a gap", self.messages())

    def test_no_duplicate_or_unassigned_boundary(self):
        self.pattern["openEdges"].append(copy.deepcopy(self.pattern["openEdges"][0]))
        self.pattern["openEdges"].pop(2)
        message = self.messages()
        self.assertIn("assigned more than once", message)
        self.assertIn("unassigned", message)

    def test_intended_ease_is_checked(self):
        edge = "frontCap"
        for point in self.pattern["panels"]["sleeve_left"]["edges"][edge]["points"]:
            point[0] *= 1.08
            point[1] *= 1.08
        seam = self.pattern["seams"][0]
        seam["toleranceMm"] = 10
        report = validate(self.pattern)
        self.assertFalse(report["ok"])  # Changing an endpoint opens the next edge.

        # Validate signed ease on two closed rectangular pieces with parallel seam lines.
        panels = {}
        for name, width in (("a", 100), ("b", 106)):
            panels[name] = {"edges": {
                "top": {"points": [[0, 0], [width, 0]], "notches": [{"id": "start", "index": 0}, {"id": "end", "index": 1}]},
                "right": {"points": [[width, 0], [width, 30]], "notches": []},
                "bottom": {"points": [[width, 30], [0, 30]], "notches": []},
                "left": {"points": [[0, 30], [0, 0]], "notches": []}
            }}
        self.pattern = {"units": "mm", "seamAllowanceMm": 10, "panels": panels,
                        "seams": [{"id":"ease", "a":[{"panel":"a","edge":"top"}],
                                   "b":[{"panel":"b","edge":"top"}], "easeMm":6, "toleranceMm":1}],
                        "openEdges": [{"panel": key, "edge": edge, "purpose":"hem"}
                                      for key in panels for edge in ("right", "bottom", "left")]}
        self.assertTrue(validate(self.pattern)["ok"])
        self.pattern["seams"][0]["easeMm"] = -6
        self.assertIn("seam length mismatch", self.messages())

    def test_disconnected_cut_piece(self):
        spare=copy.deepcopy(self.pattern["panels"]["front_left"])
        self.pattern["panels"]["spare"]=spare
        self.pattern["openEdges"].extend(
            {"panel":"spare","edge":name,"purpose":"unconfirmed"} for name in spare["edges"]
        )
        self.assertIn("disconnected pieces: spare", self.messages())

    def test_crossing_boundary(self):
        self.pattern["panels"]["front_left"]["edges"]["side"]["points"][4][0] = -40
        self.assertIn("outline self-intersects", self.messages())

    def test_bands_fit_openings(self):
        self.pattern["bands"]["cuff"]["cutMm"] = 300
        with self.assertRaisesRegex(InputError, "casing cut"):
            compile_pattern(self.pattern)


class BuildTest(unittest.TestCase):
    def test_rebuild_with_user_photo_and_config(self):
        with TemporaryDirectory() as temp:
            project, output = Path(temp)/"inputs", Path(temp)/"site"
            copytree(EXAMPLE, project)
            body = json.loads((project/"garment.json").read_text())
            body.update(title="配置测试", titleParts=["配置测试"])
            body["mannequin"]["height"] = 1050
            body["material"] = {"preset":"soft-woven"}
            body["defaults"]["pose"] = "rest"
            body["plaid"]["style"] = "solid"
            Image.new("RGB", (24, 24), "#405987").save(project/"photo.png")
            body["photos"] = [{"image": "photo.png", "label": "测试原图", "alt": "测试"}]
            (project/"garment.json").write_text(json.dumps(body))
            command = [sys.executable, "-m", "workbench", "build", str(project), "--out", str(output)]
            first = run(command, cwd=ROOT, capture_output=True, text=True)
            self.assertEqual(first.returncode, 0, first.stderr)
            html = (output/"index.html").read_text()
            self.assertIn("105 cm", html)
            self.assertIn('value="rest" selected', html)
            self.assertIn("配置测试", html)
            self.assertIn('href="https://github.com/zhuchaokn/garment-fitting-workbench"', html)
            self.assertIn('href="./LICENSE" download', html)
            self.assertIn('href="https://lightpage.hqdx.store/"', html)
            self.assertEqual((output / "LICENSE").read_bytes(), (ROOT / "LICENSE").read_bytes())
            self.assertTrue((output/"media"/"photo-1-full.png").is_file())
            self.assertIn('"stiffness":30', (output/"project.js").read_text())
            self.assertTrue(json.loads((output/"validation.json").read_text())["ok"])
            self.assertEqual(run(command, cwd=ROOT, capture_output=True).returncode, 0)
            self.assertEqual((output/"index.html").read_text(), html)
            pattern = json.loads((project/"pattern.json").read_text())
            pattern["seams"][0]["b"][0]["reverse"] = True
            (project/"pattern.json").write_text(json.dumps(pattern))
            failed = run(command, cwd=ROOT, capture_output=True, text=True)
            self.assertNotEqual(failed.returncode, 0)
            self.assertIn("notch order mismatch", failed.stdout)
            self.assertEqual((output/"index.html").read_text(), html)


if __name__ == "__main__":
    unittest.main()
