import copy
from pathlib import Path
from tempfile import TemporaryDirectory
import json
from shutil import copytree
from subprocess import run
import sys
import unittest
from unittest.mock import patch

from PIL import Image

from workbench.config import load_config
from workbench.mesh import compile_pattern
from workbench.offline import inspect_pose_quality
from workbench.pattern import InputError, validate
from workbench.printouts import generate_ai, rectangle
from workbench.site import write_site_index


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
    def test_numbered_artwork_for_multiple_sheets(self):
        pieces = [(name, rectangle(720, 555), False) for name in ("Front", "Back")]
        with TemporaryDirectory() as temp, patch("workbench.printouts.print_pieces", return_value=pieces):
            files = generate_ai(Path(temp), "coat.ai", {"seamAllowanceMm": 8}, {})
            self.assertEqual(files, ["coat-01.ai", "coat-02.ai"])
            self.assertIn("(Front) Tx", (Path(temp)/files[0]).read_text())
            self.assertIn("(Back) Tx", (Path(temp)/files[1]).read_text())

    def test_version_bump_changes_fit_revision_without_changing_pattern(self):
        with TemporaryDirectory() as temporary:
            project = Path(temporary)/"project"
            output = Path(temporary)/"output"
            copytree(EXAMPLE, project)
            config = project/"garment.json"
            garment = json.loads(config.read_text())
            command = [sys.executable, "-m", "workbench", "build", str(project), "--out", str(output), "--json"]

            def build_version(version):
                config.write_text(json.dumps({**garment, "version": version}))
                result = run(command, cwd=ROOT, capture_output=True, text=True, check=True)
                manifest = json.loads(result.stdout)
                self.assertEqual(manifest["garment"]["version"], version)
                source = (output/"fit"/"release.js").read_text()
                self.assertIn(f'"id":"{manifest["revision"]}","label":"{version}"', source)
                self.assertTrue((output/"fit"/"note-store.js").is_file())
                self.assertRegex((output/"index.html").read_text(), r'\./fit/viewer\.js\?v=[a-f0-9]{12}"')
                return manifest

            v2, v3 = build_version("V2"), build_version("V3")
            self.assertEqual(v2["patternRevision"], v3["patternRevision"])
            self.assertNotEqual(v2["revision"], v3["revision"])

    def test_mannequin_presets_require_unique_ids_and_complete_measurements(self):
        with TemporaryDirectory() as temporary:
            project = Path(temporary)/"project"
            copytree(EXAMPLE, project)
            path = project/"garment.json"
            config = json.loads(path.read_text())
            presets = config["mannequinPresets"]
            presets[0]["id"] = "reference"
            path.write_text(json.dumps(config))
            with self.assertRaisesRegex(InputError, "unique lowercase slug"):
                load_config(project)
            presets[0]["id"] = "wide"
            del presets[0]["height"]
            path.write_text(json.dumps(config))
            with self.assertRaisesRegex(InputError, r"mannequinPresets\[0\]\.height"):
                load_config(project)
            del config["mannequinPresets"]
            path.write_text(json.dumps(config))
            self.assertEqual(load_config(project)["mannequinPresets"], [])

    def test_offline_review_rejects_broken_sleeve_before_it_can_be_displayed(self):
        measurements = [{"id":"1:sleeve", "offline":{"maxPenetrationMm":25.78,"penetrationRate":.0368}}]
        with self.assertRaisesRegex(InputError, "1:sleeve penetrates"):
            inspect_pose_quality(measurements, "reference", "rest")
        measurements[0]["offline"] = {"maxPenetrationMm":2.8,"penetrationRate":.001}
        self.assertEqual(inspect_pose_quality(measurements, "reference", "rest")["status"], "passed")

    def test_barn_jacket_builds_from_dimensions_and_prepares_hosted_assets(self):
        with TemporaryDirectory() as temporary:
            project = Path(temporary)/"project"
            output = Path(temporary)/"site"
            copytree(ROOT/"examples"/"barn-jacket", project)
            config = project/"inputs"/"style.json"
            style = json.loads(config.read_text())
            command = [sys.executable, "-m", "workbench", "barn-jacket", str(project),
                       "--out", str(output), "--text-assets", "--json"]
            original = run(command, cwd=ROOT, capture_output=True, text=True, check=True)
            first = json.loads(original.stdout)
            original_pattern = json.loads((output/"pattern.json").read_text())
            (Path(temporary)/"package.json").write_text('{"type":"module"}\n')
            support = run(["node", "tests/barn-support.mjs", str(output)],
                          cwd=ROOT, capture_output=True, text=True)
            self.assertEqual(support.returncode, 0, support.stderr)
            inspect = [sys.executable, "-m", "workbench", "inspect-fit", str(output),
                       "--form", "reference"]
            shoulder = run(inspect + ["--pose", "lift", "--region", "shoulder"],
                           cwd=ROOT, capture_output=True, text=True)
            self.assertEqual(shoulder.returncode, 0, shoulder.stderr or shoulder.stdout)
            clear = json.loads(shoulder.stdout)
            self.assertTrue(clear["ok"])
            self.assertTrue(clear["runs"][0]["regions"])
            self.assertEqual({row["region"] for row in clear["runs"][0]["regions"]}, {"shoulder"})
            rest = run(inspect + ["--pose", "rest", "--region", "lower-bodice"],
                       cwd=ROOT, capture_output=True, text=True)
            self.assertEqual(rest.returncode, 1, rest.stderr or rest.stdout)
            flagged = json.loads(rest.stdout)
            self.assertFalse(flagged["ok"])
            self.assertEqual(flagged["patternRevision"], first["patternRevision"])
            worst = max(flagged["runs"][0]["regions"], key=lambda row: row["maxPenetrationMm"])
            self.assertGreater(worst["maxPenetrationMm"], 5)
            self.assertGreater(worst["penetratingSamples"], 0)
            self.assertEqual(len(worst["worst"]["paperMm"]), 2)
            style.update(chestMm=736, bodyLengthMm=420, sleeveLengthMm=350, backCollarDepthMm=36,
                         shoulderSpanMm=265, shoulderDropMm=30, sleeveCapHeightMm=71)
            config.write_text(json.dumps(style))
            updated = run(command, cwd=ROOT, capture_output=True, text=True, check=True)
            manifest = json.loads(updated.stdout)
            self.assertNotEqual(first["patternRevision"], manifest["patternRevision"])
            self.assertEqual(manifest["validation"]["seams"], 18)
            artwork, = manifest["artwork"]["files"]
            self.assertTrue((output/artwork["path"]).is_file())
            self.assertTrue(artwork["path"].endswith(".ai.txt"))
            self.assertTrue(artwork["name"].endswith(".ai"))
            self.assertTrue((output/"LICENSE.txt").is_file())
            self.assertIn("73.6 cm", (output/"index.html").read_text())
            data = json.loads((output/"pattern.json").read_text())
            front_edges = data["panels"]["front_l"]["edges"]
            self.assertEqual(front_edges["shoulder"]["points"], [[57, 0], [132.5, 30]])
            self.assertEqual(front_edges["arm"]["points"][0], [132.5, 30])
            self.assertEqual(front_edges["neck"], original_pattern["panels"]["front_l"]["edges"]["neck"])
            self.assertEqual(data["panels"]["front_l"]["edges"]["hem"]["points"][0], [187,420])
            sleeve_edges = data["panels"]["sleeve_l"]["edges"]
            self.assertEqual(sleeve_edges["cap_front"]["points"][0][1], 71)
            self.assertEqual(sleeve_edges["cap_back"]["points"][-1][1], 71)
            self.assertEqual(sleeve_edges["cuff"]["points"][0][1], 350)
            self.assertTrue((output/"fit"/"offline-input.js").is_file())
            html = (output/"index.html").read_text()
            key = html.split('./fit/viewer.js?v=', 1)[1].split('"', 1)[0]
            self.assertIn(f'./page.js?v={key}"', html)
            self.assertIn(f'./fit/assembly.js?v={key}"', html)
            for script, dependency in (
                ("offline-input.js", "./shell-drape.js"),
                ("shell-drape.js", "./mannequin.js"),
                ("mannequin.js", "./body-form.js"),
                ("body-form.js", "../project.js"),
            ):
                self.assertIn(f"'{dependency}?v={key}'", (output/"fit"/script).read_text())

    def test_module_urls_change_when_only_a_dependency_changes(self):
        with TemporaryDirectory() as temporary:
            output = Path(temporary)
            (output/"fit").mkdir()
            html = '<script type="module" src="./page.js"></script>'

            def build(value):
                (output/"page.js").write_text('import {\n  data\n} from "./fit/data.js";\n')
                (output/"fit"/"data.js").write_text(f"export const data = {value};\n")
                (output/"project.js").write_text("export const project = {};\n")
                write_site_index(output, html)
                return (output/"index.html").read_text(), (output/"page.js").read_text()

            first = build(1)
            self.assertEqual(build(1), first)
            updated_html, updated_script = build(2)
            self.assertNotEqual(updated_html, first[0])
            key = updated_html.split("?v=", 1)[1].split('"', 1)[0]
            self.assertIn(f'"./fit/data.js?v={key}"', updated_script)

    def test_rebuild_with_user_photo_and_config(self):
        with TemporaryDirectory() as temp:
            project, output = Path(temp)/"inputs", Path(temp)/"site"
            copytree(EXAMPLE, project)
            body = json.loads((project/"garment.json").read_text())
            body.update(title="配置测试", titleParts=["配置测试"], pdfName="旧版 100.pdf")
            body.pop("aiName", None)
            body["mannequin"]["height"] = 1050
            body["material"] = {"preset":"soft-woven"}
            body["defaults"]["pose"] = "rest"
            body["plaid"]["style"] = "solid"
            Image.new("RGB", (24, 24), "#405987").save(project/"photo.png")
            body["photos"] = [{"image": "photo.png", "label": "测试原图", "alt": "测试"}]
            (project/"garment.json").write_text(json.dumps(body))
            command = [sys.executable, "-m", "workbench", "build", str(project), "--out", str(output), "--json"]
            first = run(command, cwd=ROOT, capture_output=True, text=True)
            self.assertEqual(first.returncode, 0, first.stderr)
            html = (output/"index.html").read_text()
            self.assertIn("105 cm", html)
            self.assertIn('<option value="full-98">宽胸肩（演示） · 98 cm</option>', html)
            self.assertIn('"mannequinPresets":', (output/"project.js").read_text())
            self.assertIn('value="rest" selected', html)
            self.assertIn("配置测试", html)
            self.assertIn('href="https://github.com/zhuchaokn/garment-fitting-workbench"', html)
            self.assertIn('href="./LICENSE" download', html)
            self.assertIn('href="https://lightpage.hqdx.store/"', html)
            self.assertEqual((output / "LICENSE").read_bytes(), (ROOT / "LICENSE").read_bytes())
            self.assertTrue((output/"media"/"photo-1-full.png").is_file())
            self.assertIn('"stiffness":30', (output/"project.js").read_text())
            self.assertTrue(json.loads((output/"validation.json").read_text())["ok"])
            result = json.loads(first.stdout)
            self.assertTrue(result["ok"])
            manifest = json.loads((output/result["manifest"]).read_text())
            self.assertEqual(manifest["web"], "index.html")
            self.assertEqual(manifest["artwork"]["sheetMm"], [1189, 841])
            self.assertEqual(manifest["artwork"]["scale"], 1)
            self.assertEqual(manifest["validation"]["seams"], 14)
            asset, = manifest["artwork"]["files"]
            self.assertEqual(asset, {"name": "旧版 100.ai", "path": "downloads/旧版 100.ai"})
            artwork = (output/asset["path"]).read_bytes()
            self.assertIn('href="downloads/%E6%97%A7%E7%89%88%20100.ai" download="旧版 100.ai"', html)
            self.assertNotIn("pdf-data", html)
            self.assertTrue(artwork.startswith(b"%!PS-Adobe-3.0 EPSF-3.0"))
            self.assertIn(b"%%HiResBoundingBox: 0 0 3370.39370 2383.93701", artwork)
            for layer in (b"Cut", b"Stitch", b"Marks", b"Labels"):
                self.assertIn(b"(" + layer + b") Ln", artwork)
            # The marks layer begins with the unscaled 50 mm square.
            start = artwork.index(b"(Marks) Ln")
            marks = [line for line in artwork[start:].splitlines() if line.endswith((b" m", b" L"))][:4]
            points = [tuple(map(float, line.split()[:2])) for line in marks]
            mm_per_pt = 25.4 / 72
            self.assertAlmostEqual((points[1][0]-points[0][0])*mm_per_pt, 50, places=4)
            self.assertAlmostEqual((points[1][1]-points[2][1])*mm_per_pt, 50, places=4)

            portable = run(command + ["--text-assets"], cwd=ROOT, capture_output=True, text=True)
            self.assertEqual(portable.returncode, 0, portable.stderr)
            portable_asset, = json.loads(portable.stdout)["artwork"]["files"]
            self.assertEqual(portable_asset["name"], asset["name"])
            self.assertEqual(portable_asset["path"], asset["path"] + ".txt")
            self.assertEqual((output/portable_asset["path"]).read_bytes(), artwork)
            self.assertTrue((output/"LICENSE.txt").is_file())
            self.assertFalse((output/asset["path"]).exists())
            self.assertIn('.ai.txt" download="旧版 100.ai"', (output/"index.html").read_text())

            self.assertEqual(run(command, cwd=ROOT, capture_output=True).returncode, 0)
            self.assertEqual((output/"index.html").read_text(), html)
            pattern = json.loads((project/"pattern.json").read_text())
            pattern["seams"][0]["b"][0]["reverse"] = True
            (project/"pattern.json").write_text(json.dumps(pattern))
            failed = run(command, cwd=ROOT, capture_output=True, text=True)
            self.assertNotEqual(failed.returncode, 0)
            self.assertFalse(json.loads(failed.stdout)["ok"])
            self.assertIn("notch order mismatch", failed.stdout)
            self.assertEqual((output/"index.html").read_text(), html)


if __name__ == "__main__":
    unittest.main()
