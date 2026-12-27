"""Builders for the extraction tests: DOCX and hand-made PDFs."""

import base64
import io
import zlib

from docx import Document


def make_docx(text: str) -> bytes:
    doc = Document()
    for line in text.split("\n"):
        doc.add_paragraph(line)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


# --- PDF caps --------------------------------------------------------------
# Hand-built PDFs: what a bomb looks like is decided by the page tree and the
# streams, which no PDF library writes on request.


def ops(text: str, lines: int = 1) -> bytes:
    """Content-stream operators that draw ``text`` on ``lines`` lines."""
    body = b"\n".join(b"(" + text.encode() + b") '" for _ in range(lines))
    return b"BT /F1 9 Tf 20 780 Td 11 TL\n" + body + b"\nET"


def stream(data: bytes, filters: tuple[str, ...] = ("/FlateDecode",)) -> bytes:
    for name in reversed(filters):
        data = {
            "/FlateDecode": zlib.compress,
            "/ASCII85Decode": lambda d: base64.a85encode(d) + b"~>",
            "/ASCIIHexDecode": lambda d: d.hex().encode() + b">",
            "/RunLengthDecode": lambda d: d,  # never decoded: skipped first
        }[name](data)
    names = " ".join(filters).encode()
    head = b"<< /Length %d /Filter [%s] >>\nstream\n" % (len(data), names)
    return head + data + b"\nendstream"


def pdf(pages: list[bytes], *, repeat: int = 1, extra: list[bytes] = ()) -> bytes:
    """A PDF of one page per content stream in ``pages``, the whole list
    repeated ``repeat`` times with the streams shared. ``extra`` objects come
    after the pages' (a form a page draws as ``/Fm1``)."""
    first_extra = 4 + len(pages) + len(pages) * repeat
    kids, page_objs = [], []
    for r in range(repeat):
        for i in range(len(pages)):
            kids.append(b"%d 0 R" % (4 + len(pages) + r * len(pages) + i))
            xobj = b" /XObject << /Fm1 %d 0 R >>" % first_extra if extra else b""
            page_objs.append(
                b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
                b"/Resources << /Font << /F1 3 0 R >>%s >> /Contents %d 0 R >>"
                % (xobj, 4 + i)
            )
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [%s] /Count %d >>" % (b" ".join(kids), len(kids)),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        *pages,
        *page_objs,
        *extra,
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for n, body in enumerate(objs, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % n + body + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    out += b"".join(b"%010d 00000 n \n" % o for o in offsets)
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\n" % (len(objs) + 1)
    return bytes(out + b"startxref\n%d\n%%%%EOF\n" % xref)
