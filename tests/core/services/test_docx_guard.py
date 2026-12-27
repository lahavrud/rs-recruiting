"""The DOCX structure guard: refuse before anything big is inflated."""

import io
import random
import string
import zipfile

import pytest

from rs_shared.core.services import docx_guard
from rs_shared.core.services.docx_guard import docx_problem
from tests.conftest import make_docx, make_docx_bomb


def _rezip(data: bytes, *, drop=(), add=None, compression=zipfile.ZIP_DEFLATED):
    """Copy a DOCX's members, dropping or adding some."""
    source = zipfile.ZipFile(io.BytesIO(data))
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", compression) as z:
        for info in source.infolist():
            if info.filename not in drop:
                z.writestr(info.filename, source.read(info.filename))
        for name, body in (add or {}).items():
            z.writestr(name, body)
    return out.getvalue()


def test_a_real_word_document_passes():
    assert docx_problem(make_docx()) is None


def test_a_zip_bomb_is_refused_by_its_ratio():
    bomb = make_docx_bomb()
    assert len(bomb) < 400 * 1024
    assert docx_problem(bomb) == "ratio"


def test_the_total_is_capped_even_at_a_low_ratio(monkeypatch):
    monkeypatch.setattr(docx_guard, "MAX_RATIO", 10**9)
    assert docx_problem(make_docx_bomb(24)) == "total_size"


def test_xml_is_capped_below_the_total():
    """XML is what costs memory once parsed (~20-24 MB RSS per MB): 6 MB of
    barely compressible XML is refused though the total is under 20 MB."""
    rnd = random.Random(0)
    words = "".join(rnd.choices(string.ascii_letters, k=6 * 1024 * 1024))
    data = _rezip(make_docx(), add={"word/footer9.xml": words})
    assert docx_problem(data) == "xml_size"


def _types(data: bytes, insert: str = "", *, prefix: bytes = b"") -> bytes:
    """``data`` with ``insert`` added to its ``[Content_Types].xml``."""
    types = zipfile.ZipFile(io.BytesIO(data)).read("[Content_Types].xml")
    types = prefix + types.replace(b"</Types>", insert.encode() + b"</Types>")
    data = _rezip(data, drop={"[Content_Types].xml"})
    return _rezip(data, add={"[Content_Types].xml": types})


_MAIN = (
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"
)


def _noise(mb: int) -> str:
    rnd = random.Random(mb)
    return "".join(rnd.choices(string.ascii_letters, k=mb * 1024 * 1024))


def test_a_main_part_under_another_name_counts_as_xml():
    """a00b018's bypass: python-docx follows the relationships and content
    types, not names, so an 18 MB main part as ``word/document.bin`` beside a
    decoy ``document.xml`` was parsed (516 MB RSS). Counted by type now."""
    data = _rezip(make_docx(), add={"word/document.bin": _noise(6)})
    data = _types(
        data, f'<Override PartName="/word/document.bin" ContentType="{_MAIN}"/>'
    )
    assert docx_problem(data) == "xml_size"


def test_an_xml_part_named_like_an_image_counts_as_xml():
    data = _rezip(make_docx(), add={"word/media/image1.png": _noise(6)})
    data = _types(
        data, f'<Override PartName="/word/media/image1.png" ContentType="{_MAIN}"/>'
    )
    assert docx_problem(data) == "xml_size"


def test_a_real_image_is_not_counted_as_xml():
    data = _types(
        _rezip(make_docx(), add={"word/media/photo.png": _noise(6)}),
        '<Default Extension="png" ContentType="image/png"/>',
    )
    assert docx_problem(data) is None


def test_a_part_with_no_content_type_counts_as_xml():
    data = _rezip(make_docx(), add={"word/blob.zzz": _noise(6)})
    assert docx_problem(data) == "xml_size"


def test_content_types_with_a_dtd_are_refused():
    """Entities are how a few KB of XML become gigabytes."""
    data = _types(make_docx(), prefix=b'<!DOCTYPE t [<!ENTITY a "aaaa">]>')
    assert docx_problem(data) == "content_types"


def test_utf16_content_types_with_a_dtd_are_refused():
    """expat honours the BOM, so the raw-bytes DTD check alone is blind to it."""
    types = zipfile.ZipFile(io.BytesIO(make_docx())).read("[Content_Types].xml")
    text = '<!DOCTYPE t [<!ENTITY a "aaaa">]>' + types.decode()
    wide = text.encode("utf-16")
    assert wide.startswith((b"\xff\xfe", b"\xfe\xff"))
    data = _rezip(make_docx(), drop={"[Content_Types].xml"})
    data = _rezip(data, add={"[Content_Types].xml": wide})
    assert docx_problem(data) == "content_types"


def _big_rels() -> str:
    """6 MB of external hyperlink relationships for the main part."""
    rel = (
        '<Relationship Id="r%d" Type="http://schemas.openxmlformats.org/'
        'officeDocument/2006/relationships/hyperlink" Target="http://e.x/%d" '
        'TargetMode="External"/>'
    )
    parts, n, i = [], 0, 0
    while n < 6 * 1024 * 1024:
        parts.append(rel % (i, i * 7919))
        n += len(parts[-1])
        i += 1
    return "".join(parts)


def _with_big_rels(insert: str) -> bytes:
    """A document whose main rels file is oversized, typed by ``insert``."""
    path = "word/_rels/document.xml.rels"
    rels = zipfile.ZipFile(io.BytesIO(make_docx())).read(path).decode()
    rels = rels.replace("</Relationships>", _big_rels() + "</Relationships>")
    data = _rezip(make_docx(), drop={path}, add={path: rels})
    return _types(data, insert)


def test_rels_typed_non_xml_by_an_override_count_as_xml():
    """python-docx reads ``*.rels`` by name, never by content type: 18 MB of
    relationships typed image/png was parsed (+206 MB RSS) and skipped."""
    data = _with_big_rels(
        '<Override PartName="/word/_rels/document.xml.rels" ContentType="image/png"/>'
    )
    assert docx_problem(data) == "xml_size"


def test_rels_typed_non_xml_by_a_default_count_as_xml():
    data = _with_big_rels(
        '<Default Extension="rels" ContentType="application/octet-stream"/>'
    )
    assert docx_problem(data) == "xml_size"


def test_oversized_content_types_are_refused():
    filler = "<!-- " + "x" * 70_000 + " -->"
    assert docx_problem(_types(make_docx(), filler)) == "content_types"


def test_too_many_entries():
    extra = {f"word/media/x{i}.xml": "<a/>" for i in range(docx_guard.MAX_ENTRIES)}
    assert docx_problem(_rezip(make_docx(), add=extra)) == "entries"


def test_a_zip_that_is_not_a_word_document():
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        z.writestr("index.html", "<script>alert(1)</script>")
    assert docx_problem(out.getvalue()) == "not_a_docx"


def test_the_main_document_part_is_required():
    data = _rezip(make_docx(), drop={"word/document.xml"})
    assert docx_problem(data) == "not_a_docx"


def test_a_macro_enabled_document_is_refused():
    data = _rezip(make_docx(), add={"word/vbaProject.bin": b"\x00" * 64})
    assert docx_problem(data) == "macros"


def test_a_docm_content_type_is_refused():
    source = zipfile.ZipFile(io.BytesIO(make_docx()))
    types = source.read("[Content_Types].xml").replace(
        b"wordprocessingml.document.main+xml",
        b"ms-word.document.macroEnabled.main+xml",
    )
    data = _rezip(make_docx(), drop={"[Content_Types].xml"})
    data = _rezip(data, add={"[Content_Types].xml": types})
    assert docx_problem(data) == "macros"


def test_only_stored_and_deflated_members():
    """bzip2 and lzma inflate a whole read chunk at once, past any cap."""
    data = _rezip(make_docx(), compression=zipfile.ZIP_BZIP2)
    assert docx_problem(data) == "compression"


@pytest.mark.parametrize("data", [b"", b"PK\x03\x04" + b"\x00" * 50, b"%PDF-1.4"])
def test_not_a_zip(data):
    assert docx_problem(data) == "not_a_zip"
