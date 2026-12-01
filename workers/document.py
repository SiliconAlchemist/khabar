"""Extract text and stable locators from an editor-cleared original."""
import csv
from html.parser import HTMLParser
import io
import json
import sys


class Paragraphs(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ignore = 0
        self.text = []
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "nav", "header", "footer"):
            self.ignore += 1
        if tag in ("p", "h1", "h2", "li", "br"):
            self.flush()

    def handle_endtag(self, tag):
        if tag in ("script", "style", "nav", "header", "footer"):
            self.ignore = max(0, self.ignore - 1)
        if tag in ("p", "h1", "h2", "li", "div"):
            self.flush()

    def handle_data(self, data):
        if not self.ignore:
            self.text.append(data)

    def flush(self):
        text = " ".join(" ".join(self.text).split())
        if text:
            self.parts.append(text)
        self.text.clear()


def parse(data, mime):
    if mime == "application/pdf":
        import fitz
        with fitz.open(stream=data, filetype="pdf") as doc:
            if len(doc) > 250:
                raise ValueError("Document exceeds 250 pages")
            rows = []
            for index, page in enumerate(doc):
                text = page.get_text().strip()
                if not text:
                    ocr = page.get_textpage_ocr(language="eng", dpi=150)
                    text = page.get_text(textpage=ocr).strip()
                if text:
                    rows.append({"locator": {"page": index + 1}, "text": text})
            return rows
    if mime.startswith("image/"):
        from PIL import Image
        import pytesseract
        with Image.open(io.BytesIO(data)) as image:
            if image.width * image.height > 20000000:
                raise ValueError("Image too large")
            text = pytesseract.image_to_string(image, lang="eng", timeout=45)
            return [{"locator": {"page": 1}, "text": text.strip()}]
    text = data.decode("utf-8-sig")
    if mime == "text/html":
        parser = Paragraphs()
        parser.feed(text)
        parser.flush()
        entries = parser.parts
        key = "paragraph"
    elif mime == "text/csv":
        entries = [" | ".join(row) for row in csv.reader(io.StringIO(text))]
        key = "row"
    else:
        entries = text.splitlines()
        key = "line"
    return [{"locator": {key: i}, "text": value} for i, value in enumerate(entries, 1) if value.strip()]


if __name__ == "__main__":
    print(json.dumps(parse(sys.stdin.buffer.read(), sys.argv[1])))

