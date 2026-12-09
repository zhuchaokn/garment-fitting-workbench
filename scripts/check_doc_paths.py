#!/usr/bin/env python3
"""Verify local Markdown links and repository paths marked as inline code."""

import argparse
import os
import re
from pathlib import Path
from urllib.parse import unquote, urlsplit


LINK = re.compile(r"\]\(\s*(<[^>\n]+>|[^\s)]+)(?:\s+['\"][^\n]*?['\"])?\s*\)")
DEFINITION = re.compile(r"^ {0,3}\[[^\]]+\]:\s*(<[^>\n]+>|\S+)")
INLINE_CODE = re.compile(r"(?<!`)`([^`\s]+)`(?!`)")
FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})")
SKIP_DIRS = {".git", ".venv", "venv", "node_modules", "dist", "__pycache__"}


def document_references(contents, directories):
    fence = None
    for number, line in enumerate(contents.splitlines(), 1):
        delimiter = FENCE.match(line)
        if delimiter:
            token = delimiter[1]
            if fence is None:
                fence = token
            elif token.startswith(fence) and not line[delimiter.end():].strip():
                fence = None
            continue
        if fence is not None:
            continue
        for pattern in (LINK, DEFINITION):
            for match in pattern.finditer(line):
                yield number, match[1].strip("<>"), True
        prose = LINK.sub("", DEFINITION.sub("", line))
        for match in INLINE_CODE.finditer(prose):
            value = match[1]
            if value.startswith(("./", "../", "/")) or value.split("/", 1)[0] in directories:
                yield number, value, False


def invalid_path(root, base, value, is_link):
    parts = urlsplit(value)
    if parts.scheme or parts.netloc or not parts.path:
        return None
    path = Path(unquote(parts.path))
    if path.is_absolute() or "\\" in str(path) or (not is_link and ".." in path.parts):
        return "expected a relative project path"
    target = (base / path).resolve()
    if not target.is_relative_to(root):
        return "target is outside the repository"
    if not target.exists():
        return "target does not exist"
    return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", required=True, type=Path)
    root = parser.parse_args().root.resolve()
    if not root.is_dir():
        parser.error("--root must be an existing directory")

    directories = {path.name for path in root.iterdir() if path.is_dir()} - SKIP_DIRS
    documents = checked = errors = 0
    for directory, folders, names in os.walk(root):
        folders[:] = sorted(set(folders) - SKIP_DIRS)
        for name in sorted(names):
            doc = Path(directory) / name
            if doc.suffix not in {".md", ".mdx"}:
                continue
            documents += 1
            for line, value, is_link in document_references(doc.read_text(encoding="utf-8"), directories):
                checked += 1
                base = doc.parent if is_link else root
                reason = invalid_path(root, base, value, is_link)
                if reason:
                    errors += 1
                    print(f"{doc.relative_to(root)}:{line}: {reason}: {value}")
    print(f"Checked {checked} references in {documents} documents. Errors: {errors}.")
    return int(errors > 0)


if __name__ == "__main__":
    raise SystemExit(main())
