#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
python3 scripts/check_doc_paths.py --root .
python3 -m unittest discover -s tests -v
python3 -m workbench build examples/child-jacket --out dist
npm test
