"""Split Nebula Sans into a small first file and a second file per style.

Run from the repository root, only when the split or the source fonts change:

    uv run --no-project --with fonttools==4.69.1 --with brotli==1.2.1 python scripts/build-fonts.py

It reads the untouched originals in public/fonts/nebula-sans and writes
public/fonts/ai-news-sans and src/styles/fonts.css.

Browsers keep font files for a year, so each file name carries a fingerprint of the content.
After a change, copy the new names into the preload lines of src/layouts/Layout.astro.
The license reserves the name "Nebula" for the original files, so the split files carry another name.
"""

from hashlib import sha256
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

FAMILY = "AI News Sans"
# The second files have a family of their own. As extra files of the first family they made Safari
# pick the system font for Japanese and Chinese by the Arial fallback, 2% too small.
MORE_FAMILY = "AI News Sans More"
SOURCE = Path("public/fonts/nebula-sans")
OUTPUT = Path("public/fonts/ai-news-sans")
STYLESHEET = Path("src/styles/fonts.css")

STYLES = [
    ("Book", 400, "normal"),
    ("BookItalic", 400, "italic"),
    ("Medium", 500, "normal"),
    ("Semibold", 600, "normal"),
    ("Bold", 700, "normal"),
    ("BoldItalic", 700, "italic"),
]

# English and Western European text, its punctuation, and the signs our pages use.
# Combining accents must stay out: with them Chromium builds letters such as "d with caron" from
# parts, with the accent in the wrong place, and never uses the right letter in the second file.
FIRST = {
    *range(0x0000, 0x0100), 0x0131, 0x0152, 0x0153, *range(0x2000, 0x2070),
    0x20AC, 0x2122, *range(0x2190, 0x2194), 0x2212,
}

COPYRIGHT = (
    "Copyright (c) 2024, Nebula Entertainment & Broadcasting LLC (https://nebula.tv), with Reserved Font Name 'Nebula'. "
    "Based on Source Sans, copyright 2010-2024 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'."
)
DESCRIPTION = (
    "A changed version of Nebula Sans 1.010, which is based on Source Sans by Paul D. Hunt for Adobe. "
    "Changed for AI News Hub: split into two files by character, unused features removed, and renamed."
)


def ranges(codepoints):
    """Write code points as a CSS unicode-range."""
    parts, start, previous = [], None, None
    for code in [*sorted(codepoints), None]:
        if start is not None and code != previous + 1:
            parts.append(f"U+{start:X}" if start == previous else f"U+{start:X}-{previous:X}")
            start = None
        if start is None:
            start = code
        previous = code
    return ", ".join(parts)


def rename(font, family, style):
    names = font["name"]
    full, postscript = f"{family} {style}", f"{family.replace(' ', '')}-{style}"
    replacements = {
        0: COPYRIGHT, 1: full, 3: f"1.010;{postscript}", 4: full, 6: postscript, 10: DESCRIPTION, 16: family,
    }
    for record in list(names.names):
        if record.nameID in replacements:
            record.string = replacements[record.nameID]


def write(source, codepoints, family, style):
    """Write one split file and return its name."""
    options = subset.Options()
    options.flavor = "woff2"
    options.layout_features = [*options.layout_features, "tnum"]
    options.name_IDs = ["*"]
    options.name_languages = ["*"]
    options.notdef_outline = True
    options.recommended_glyphs = True
    options.glyph_names = True
    options.recalc_timestamp = False
    font = subset.load_font(str(source), options)
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=codepoints)
    subsetter.subset(font)
    rename(font, family, style)
    draft = OUTPUT / "draft.woff2"
    subset.save_font(font, str(draft), options)
    name = f"{family.replace(' ', '')}-{style}.{sha256(draft.read_bytes()).hexdigest()[:8]}.woff2"
    draft.rename(OUTPUT / name)
    return name


def face(family, name, weight, slant, codepoints=None):
    limit = f" unicode-range: {ranges(codepoints)};" if codepoints else ""
    return (
        f'@font-face {{ font-family: "{family}"; src: url("/{OUTPUT.relative_to("public")}/{name}") format("woff2"); '
        f"font-weight: {weight}; font-style: {slant}; font-display: swap;{limit} }}"
    )


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for old in OUTPUT.glob("*.woff2"):
        old.unlink()
    faces = []
    for family, first in ((FAMILY, True), (MORE_FAMILY, False)):
        for style, weight, slant in STYLES:
            source = SOURCE / f"NebulaSans-{style}.woff2"
            available = set(TTFont(source).getBestCmap())
            codepoints = available & FIRST if first else available - FIRST
            name = write(source, codepoints, family, style)
            faces.append(face(family, name, weight, slant, None if first else codepoints))
            print(f"{name}: {(OUTPUT / name).stat().st_size} bytes, {len(codepoints)} characters")
    STYLESHEET.write_text(TEMPLATE.replace("FACES", "\n".join(faces)))


TEMPLATE = """/*
  Type for this site: AI News Sans (text) and JetBrains Mono (measurements), both self-hosted.
  Written by scripts/build-fonts.py. Change that file, not this one.

  AI News Sans is Nebula Sans in two files per style. The first holds what nearly every page needs.
  The browser loads the second ("More") only when a page shows one of its characters.
*/
FACES
@font-face { font-family: "AI News Sans Fallback"; src: local("Arial"); size-adjust: 98%; ascent-override: 92%; descent-override: 22%; }
@font-face { font-family: "JetBrains Mono"; src: url("/fonts/jetbrains-mono/JetBrainsMono-Variable.woff2") format("woff2"); font-weight: 100 800; font-style: normal; font-display: swap; }
@font-face { font-family: "JetBrains Mono"; src: url("/fonts/jetbrains-mono/JetBrainsMono-Variable-Italic.woff2") format("woff2"); font-weight: 100 800; font-style: italic; font-display: swap; }

/* Replaces the shared --font-sans from ecosystem.css, which has to stay the same on every site. */
:root {
  --font-sans: "AI News Sans", "AI News Sans More", "AI News Sans Fallback", "Helvetica Neue", Arial, sans-serif;
}
"""

if __name__ == "__main__":
    main()
