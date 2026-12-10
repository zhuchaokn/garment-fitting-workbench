"""Write editable classic Illustrator vector sheets using AI5 EPS operators."""

from math import ceil, cos, isfinite, pi, sin
from pathlib import Path


POINTS_PER_MM = 72 / 25.4
A0 = (1189, 841)
LAYERS = {
    "Cut": (.8, .04, ()),
    "Stitch": (.55, .20, (4, 2)),
    "Marks": (.6, .35, ()),
    "Labels": (.6, .04, ()),
}

# The same operators are interpreted as editable paths and text by classic AI
# importers. These definitions also make the document runnable PostScript.
PROLOG = """%%BeginProlog
/GarmentWorkbench 40 dict def
GarmentWorkbench begin
/m {moveto} bind def
/L {lineto} bind def
/S {stroke} bind def
/s {closepath stroke} bind def
/G {setgray} bind def
/g {setgray} bind def
/w {setlinewidth} bind def
/d {setdash} bind def
/j {setlinejoin} bind def
/Lb {10 {pop} repeat} bind def
/Ln {pop} bind def
/LB {} bind def
/To {pop gsave} bind def
/Tp {pop 6 array astore concat 0 0 moveto} bind def
/Tf {exch pop /Helvetica findfont exch scalefont setfont} bind def
/Tx {show} bind def
/TO {grestore} bind def
%%EndProlog
"""


def number(value):
    if not isfinite(value):
        raise ValueError("Illustrator coordinates must be finite")
    return f"{value:.5f}"


def ps_string(value):
    text = value.encode("ascii", errors="replace").decode("ascii")
    return "(" + text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)").replace("\n", "\\n").replace("\r", "\\r") + ")"


class IllustratorSheet:
    """An A0 sheet in millimetres with the origin at its upper-left corner."""

    def __init__(self):
        self.layers = {layer: [] for layer in LAYERS}

    def position(self, point):
        x, y = point
        return f"{number(x*POINTS_PER_MM)} {number((A0[1]-y)*POINTS_PER_MM)}"

    def path(self, layer, points, *, closed=False):
        points = list(points)
        if closed and points and points[-1] == points[0]:
            points.pop()
        if len(points) < 2:
            raise ValueError("Illustrator path needs two distinct points")
        commands = self.layers[layer]
        commands.append(f"{self.position(points[0])} m")
        commands.extend(f"{self.position(point)} L" for point in points[1:])
        commands.append("s" if closed else "S")

    def circle(self, layer, x, y, radius):
        points = [(x+radius*cos(i*pi/12), y+radius*sin(i*pi/12)) for i in range(24)]
        self.path(layer, points, closed=True)

    def label(self, text, x, y, size=10):
        self.layers["Labels"].extend(("0 To", f"1 0 0 1 {self.position((x,y))} 0 Tp",
                                      f"/_Helvetica {number(size)} Tf", f"{ps_string(text)} Tx", "TO"))

    def write(self, path):
        width, height = (value*POINTS_PER_MM for value in A0)
        with Path(path).open("w", encoding="ascii", newline="\n") as output:
            output.write(
                "%!PS-Adobe-3.0 EPSF-3.0\n"
                "%%Creator: Garment Fitting Workbench (Adobe Illustrator AI5 compatible)\n"
                "%%Title: Garment Fitting Workbench A0 pattern\n"
                f"%%BoundingBox: 0 0 {ceil(width)} {ceil(height)}\n"
                f"%%HiResBoundingBox: 0 0 {number(width)} {number(height)}\n"
                "%%DocumentNeededResources: font Helvetica\n"
                "%%LanguageLevel: 2\n"
                "%%Pages: 1\n"
                "%%AI5_FileFormat 3.0\n"
                "%%EndComments\n"
            )
            output.write(PROLOG)
            output.write("%%BeginSetup\n%%EndSetup\n")
            for name, (width_pt, gray, dash) in LAYERS.items():
                commands = self.layers[name]
                if not commands:
                    continue
                output.write(
                    "%AI5_BeginLayer\n"
                    "1 1 1 1 0 0 0 64 64 64 Lb\n"
                    f"{ps_string(name)} Ln\n"
                    f"{gray} G\n{gray} g\n{width_pt} w\n1 j\n"
                    f"[{' '.join(map(str, dash))}] 0 d\n"
                )
                output.write("\n".join(commands))
                output.write("\nLB\n%AI5_EndLayer--\n")
            output.write("showpage\n%%Trailer\nend\n%%EOF\n")
