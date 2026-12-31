#!/usr/bin/env python3
"""Run scripts/build_html.py (a PlatformIO pre-script with no __main__).

Usage: run_build_html.py <repo-root>   (cwd must be the repo root, as
PlatformIO runs it)."""
import runpy
import sys

runpy.run_path(sys.argv[1] + "/scripts/build_html.py")
