"""Import missing team PNGs from saved Liquipedia pages."""
import argparse
from pathlib import Path

from files import APP
from parsers.assets import import_logos


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pages", nargs="*", type=Path, help="saved HTML files (default: tools/tournaments)")
    args = parser.parse_args()
    pages = args.pages or sorted((APP / "tools" / "tournaments").glob("*.html"))
    if not pages:
        parser.error("Save a self-contained .html file in tools/tournaments or pass its path.")
    added, total = import_logos(pages)
    print(f"{added} added, {total} logos available.")


if __name__ == "__main__":
    main()
