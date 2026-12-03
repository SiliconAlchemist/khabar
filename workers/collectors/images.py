"""Choose the article's own preview image from publisher HTML."""
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit
import json
import re


def image_url(value, base):
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        url = urljoin(base, value.strip())
        parts = urlsplit(url)
    except ValueError:
        return None
    if parts.scheme != 'https' or not parts.hostname or parts.username or parts.password:
        return None
    if re.search(r'(?:favicon|tracking[-_]?pixel|spacer\.gif|(?:^|/)(?:site[-_])?logo[._-])', parts.path, re.I):
        return None
    return url


def element_image(attrs, base):
    for key in ('data-src', 'data-lazy-src', 'data-original'):
        candidate = image_url(attrs.get(key), base)
        if candidate:
            return candidate
    for key in ('data-srcset', 'srcset'):
        for entry in reversed((attrs.get(key) or '').split(',')):
            fields = entry.split()
            if fields and (candidate := image_url(fields[0], base)):
                return candidate
    return image_url(attrs.get('src'), base)


class ArticleImage(HTMLParser):
    def __init__(self, base):
        super().__init__()
        self.base = base
        self.meta = {}
        self.figure = 0
        self.article = 0
        self.inline = None
        self.body_image = None
        self.structured = None
        self.json_parts = None
        self.release_body = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'input' and a.get('id') == 'ltrDescriptionn' and urlsplit(self.base).hostname in ('www.pib.gov.in','pib.gov.in'):
            self.release_body = a.get('value')
        elif tag == 'meta':
            name = (a.get('property') or a.get('name') or '').lower()
            if a.get('content'):
                self.meta.setdefault(name, a['content'])
        elif tag == 'script' and (a.get('type') or '').lower().split(';')[0].strip() == 'application/ld+json':
            self.json_parts = []
        elif tag == 'figure':
            self.figure += 1
        elif tag == 'article':
            self.article += 1
        elif tag == 'img' and (self.figure or self.article):
            photo = self.photo(element_image(a, self.base), a.get('alt'))
            if self.figure and not self.inline:
                self.inline = photo
            if self.article and not self.body_image:
                self.body_image = photo

    def handle_data(self, data):
        if self.json_parts is not None:
            self.json_parts.append(data)

    def handle_endtag(self, tag):
        if tag == 'figure':
            self.figure = max(0, self.figure - 1)
        if tag == 'article':
            self.article = max(0, self.article - 1)
        if tag == 'script' and self.json_parts is not None:
            try:
                self.read_graph(json.loads(''.join(self.json_parts)))
            except (ValueError, RecursionError):
                pass
            self.json_parts = None

    def photo(self, url, alt=None, credit=None):
        url = image_url(url, self.base)
        if url:
            return {'url': url, 'alt': alt or '', 'credit': credit or '', 'sourceUrl': self.base}

    def read_graph(self, value):
        if isinstance(value, list):
            for row in value:
                self.read_graph(row)
        if not isinstance(value, dict) or self.structured:
            return
        if '@graph' in value:
            self.read_graph(value['@graph'])
        types = value.get('@type', [])
        if isinstance(types, str):
            types = [types]
        if not isinstance(types, list) or not any(t in ['NewsArticle', 'Article', 'BlogPosting', 'ReportageNewsArticle', 'VideoObject'] for t in types):
            return
        images = value.get('image') or value.get('thumbnailUrl') or []
        for entry in images if isinstance(images, list) else [images]:
            if isinstance(entry, str):
                photo = self.photo(entry)
            elif isinstance(entry, dict):
                photo = self.photo(entry.get('url') or entry.get('contentUrl'), entry.get('caption'), entry.get('creditText'))
                license_url = image_url(entry.get('license'), self.base)
                if photo and license_url:
                    photo['licenseUrl'] = license_url
            else:
                continue
            if photo:
                self.structured = photo
                break


def article_image(html, url):
    parser = ArticleImage(url)
    parser.feed(html)
    if parser.release_body:
        body = ArticleImage(url)
        body.feed('<figure>' + parser.release_body + '</figure>')
        if body.inline:
            return body.inline
    meta = parser.meta
    for prefix, key in [('og:image', 'og:image:secure_url'), ('og:image', 'og:image'), ('twitter:image', 'twitter:image'), ('twitter:image', 'twitter:image:src')]:
        result = parser.photo(meta.get(key), meta.get(prefix + ':alt'))
        if result:
            for other in [parser.structured, parser.inline]:
                if other and other['url'] == result['url']:
                    result['alt'] = result['alt'] or other['alt']
                    result['credit'] = result['credit'] or other['credit']
                    if other.get('licenseUrl'):
                        result['licenseUrl'] = other['licenseUrl']
            return result
    return parser.structured or parser.inline or parser.body_image

