#!/usr/bin/env python3
"""Reads the CAD line work of Measurement_Map.pdf (Coverage@CS-KAU, Auxiliary_files.zip) and prints it as JSON: layer name -> segments in page points, y down.

The PDF was plotted from AutoCAD and kept its layers. Usage: python3 extract.py Measurement_Map.pdf > plan.json   (needs: pip install pdfplumber)
"""
import json
import sys

import pdfplumber
from pdfminer.converter import PDFLayoutAnalyzer
from pdfminer.pdfinterp import PDFPageInterpreter, PDFResourceManager
from pdfminer.pdftypes import resolve1
from pdfminer.utils import apply_matrix_pt

KEEP = ("A-27B", "A-27C", "A-43CB----N", "A-42D--B")  # walls and windows; see LAYERS in build.mjs


def main(path):
    with pdfplumber.open(path) as pdf:
        page = pdf.pages[0]
        props = resolve1(resolve1(page.page_obj.resources)["Properties"])
        names = {key: resolve1(ref)["Name"].decode() for key, ref in props.items()}
        layers = {}

        class Reader(PDFLayoutAnalyzer):
            tags = []

            def begin_tag(self, tag, props=None):
                self.tags.append(names.get(getattr(props, "name", None)))

            def end_tag(self):
                if self.tags:
                    self.tags.pop()

            def paint_path(self, gstate, stroke, fill, evenodd, path):
                layer = self.tags[-1] if self.tags else None
                if not layer or not layer.startswith(KEEP):
                    return
                start = at = None
                for op in path:
                    if op[0] == "h":
                        to = start
                    else:  # a curve is kept as its chord
                        x, y = apply_matrix_pt(self.ctm, op[-1] if isinstance(op[-1], tuple) else op[-2:])
                        to = (round(x, 2), round(float(page.height) - y, 2))
                    if op[0] == "m":
                        start = to
                    elif at and at != to:
                        layers.setdefault(layer, []).append([*at, *to])
                    at = to

        resources = PDFResourceManager()
        PDFPageInterpreter(resources, Reader(resources)).process_page(page.page_obj)
    json.dump(layers, sys.stdout)


main(sys.argv[1])
