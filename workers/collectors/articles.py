"""Collect English articles with full text and publisher attribution."""

from datetime import datetime, timedelta, timezone
from html.parser import HTMLParser
from images import article_image
import argparse
from xml.etree import ElementTree
import json
import re
import sys
from urllib.parse import parse_qs, urlparse
from urllib.request import HTTPRedirectHandler, Request, build_opener


HOSTS = {"www.pib.gov.in", "pib.gov.in"}
GLOBAL_VOICES_HOSTS = {"globalvoices.org"}
GLOBAL_VOICES_LICENSE = "https://creativecommons.org/licenses/by/3.0/"
PIB_POLICY = "https://www.pib.gov.in/ContentPage.aspx?lang=1&menuid=630&reg=21"
TIMEZONE = timezone(timedelta(hours=5, minutes=30))
MAX_BYTES = 2 * 1024 * 1024
PIB_ISSUERS = {"Ministry of Environment, Forest and Climate Change", "Ministry of Education",
               "Ministry of Science & Technology", "Ministry of Electronics & IT"}


class PublisherRedirect(HTTPRedirectHandler):
    def __init__(self, hosts):
        self.hosts = hosts

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        url = urlparse(newurl)
        if url.scheme != "https" or url.hostname not in self.hosts or url.username or url.password:
            raise ValueError("Unexpected publisher redirect")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def publisher_page(url, hosts):
    request = Request(url, headers={"User-Agent": "Khabar/0.1 (licensed news reader)"})
    with build_opener(PublisherRedirect(hosts)).open(request, timeout=15) as response:
        body = response.read(MAX_BYTES + 1)
    if len(body) > MAX_BYTES:
        raise ValueError("Publisher page exceeds size limit")
    return body.decode("utf-8-sig")


class ReleaseFields(HTMLParser):
    names = {"hydpermid", "ltrTitlee", "ltrSubtitlee", "ltrDescriptionn"}

    def __init__(self):
        super().__init__()
        self.fields = {}

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        field = attrs.get("id")
        if tag == "input" and field in self.names:
            self.fields[field] = attrs.get("value") or ""


class ReleaseText(HTMLParser):
    blocks = {"p", "div", "li", "h1", "h2", "h3", "h4", "section"}
    third_party = {"blockquote", "iframe", "script", "embed", "object", "table"}

    def __init__(self):
        super().__init__()
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if tag in self.third_party:
            raise ValueError("Release contains embedded, quoted, or tabular material; review it before importing")
        if tag in self.blocks:
            self.parts.append("\n\n")
        elif tag == "br":
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in self.blocks:
            self.parts.append("\n\n")

    def handle_data(self, data):
        self.parts.append(re.sub(r"[ \t\r\n\u00a0]+", " ", data))

    def paragraphs(self):
        return [line.strip() for line in re.split(r"\n+", "".join(self.parts)) if line.strip()]


def paragraphs(fragment):
    reader = ReleaseText()
    reader.feed(fragment)
    reader.close()
    return reader.paragraphs()


class ReleaseListing(HTMLParser):
    def __init__(self):
        super().__init__()
        self.in_listing = False
        self.issuer = None
        self.collect_issuer = False
        self.releases = set()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "ul" and "num" in attrs.get("class", "").split():
            self.in_listing = True
        if not self.in_listing:
            return
        if tag == "h3":
            self.issuer = ""
            self.collect_issuer = True
        if tag == "a" and self.issuer in PIB_ISSUERS:
            link = urlparse(attrs.get("href", ""))
            ids = parse_qs(link.query).get("PRID", [])
            if (link.path == "/PressReleseDetailm.aspx" and len(ids) == 1
                    and re.fullmatch(r"[0-9]{5,10}", ids[0])):
                self.releases.add(ids[0])

    def handle_endtag(self, tag):
        if tag == "h3" and self.collect_issuer:
            self.collect_issuer = False
            self.issuer = " ".join(self.issuer.split())
        if tag == "ul":
            self.in_listing = False

    def handle_data(self, data):
        if self.collect_issuer:
            self.issuer += data


def latest_pib(limit):
    parser = ReleaseListing()
    url = "https://www.pib.gov.in/AllReleasem.aspx?lang=1&reg=3"
    parser.feed(publisher_page(url, HOSTS))
    parser.close()
    return sorted(parser.releases, key=int, reverse=True)[:limit]


def fetch_release(release_id):
    # Release IDs are chosen from first-party government announcements.
    url = (
        f"https://www.pib.gov.in/PressReleasePage.aspx"
        f"?PRID={release_id}&lang=1&reg=3"
    )
    html = publisher_page(url, HOSTS)
    parser = ReleaseFields()
    parser.feed(html)
    parser.close()
    if parser.fields.get("hydpermid") != release_id:
        raise ValueError("Page did not contain the requested PIB release")

    title = " ".join(paragraphs(parser.fields.get("ltrTitlee", "")))
    article = paragraphs(parser.fields.get("ltrDescriptionn", ""))
    subtitles = paragraphs(parser.fields.get("ltrSubtitlee", ""))
    date = re.search(r"(\d{1,2} [A-Z]{3} \d{4} \d{1,2}:\d{2}\s?[AP]M)\s+by PIB", html, re.I)
    if not title or not article or not date:
        raise ValueError("Release did not contain title, date, and full text")
    if re.search(r"[\u0900-\u097f]", title):
        raise ValueError("Release title does not match the requested language")
    date_text = re.sub(r"\s+([AP]M)$", r"\1", date[1], flags=re.I)
    published_at = datetime.strptime(date_text, "%d %b %Y %I:%M%p").replace(tzinfo=TIMEZONE)

    return {
        "url": url,
        "title": title,
        "publisher": "Press Information Bureau",
        "image": article_image(html, url),
        "topic": "Government releases",
        "language": "en",
        "publishedAt": published_at.isoformat(),
        "summary": article[0][:320],
        "textScope": "full",
        "attribution": "Press Information Bureau, Government of India",
        "licenseName": "PIB copyright policy",
        "licenseUrl": PIB_POLICY,
    }, "\n\n".join(subtitles + article)



class GlobalVoicesFields(ReleaseText):
    def __init__(self):
        super().__init__()
        self.meta = {}
        self.body = 0
        self.footer = 0
        self.skip_tag = ""
        self.skip_depth = 0
        self.licenses = set()
        self.byline = []
        self.credit = None

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        classes = attributes.get("class", "").split()
        if tag == "meta":
            key = attributes.get("property") or attributes.get("name")
            self.meta[key] = attributes.get("content") or ""
        if tag == "div":
            if self.footer:
                self.footer += 1
            elif "postfooter-credits" in classes:
                self.footer = 1
            if self.body:
                self.body += 1
            elif "entry" in classes:
                self.body = 1
                return
        if tag == "a" and self.footer:
            if attributes.get("rel") == "license":
                self.licenses.add(attributes.get("href"))
            if "user-link" in classes and attributes.get("aria-hidden") != "true":
                self.credit = []
        if not self.body:
            return
        if self.skip_depth:
            if tag == self.skip_tag:
                self.skip_depth += 1
            return
        if "wp-caption" in classes or tag == "figure":
            self.skip_tag = tag
            self.skip_depth = 1
            return
        super().handle_starttag(tag, attrs)

    def handle_endtag(self, tag):
        if tag == "a" and self.credit is not None:
            credit = " ".join("".join(self.credit).split())
            if credit and credit not in self.byline:
                self.byline.append(credit)
            self.credit = None
        if tag == "div" and self.footer:
            self.footer -= 1
        if tag == "div" and self.body:
            self.body -= 1
        if self.skip_depth:
            if tag == self.skip_tag:
                self.skip_depth -= 1
            return
        if self.body:
            super().handle_endtag(tag)

    def handle_data(self, data):
        if self.credit is not None:
            self.credit.append(data)
        if self.body and not self.skip_depth:
            super().handle_data(data)


def fetch_global_voices(url):
    parser = GlobalVoicesFields()
    html = publisher_page(url, GLOBAL_VOICES_HOSTS)
    parser.feed(html)
    parser.close()
    title, source_url, article_date = (parser.meta.get(key) for key in (
        "og:title", "og:url", "article:published_time"
    ))
    content = parser.paragraphs()
    if parser.licenses != {GLOBAL_VOICES_LICENSE}:
        raise ValueError("Missing or different article-level Creative Commons license")
    if not title or source_url != url or not content or not parser.byline or not article_date:
        raise ValueError("Could not verify the article and its credits")
    author = ", ".join(parser.byline)
    return {
        "url": url,
        "title": title,
        "publisher": "Global Voices",
        "image": article_image(html, url),
        "author": author,
        "language": "en",
        "publishedAt": datetime.fromisoformat(article_date).isoformat(),
        "summary": parser.meta.get("og:description", "")[:320],
        "textScope": "full",
        "attribution": f"{author} · Global Voices · Text-only edition",
        "licenseName": "CC BY 3.0",
        "licenseUrl": GLOBAL_VOICES_LICENSE,
    }, "\n\n".join(content)


def latest_global_voices(limit):
    host = "globalvoices.org"
    feed = publisher_page(f"https://{host}/feed/", {host})
    if re.search(r"<!\s*(DOCTYPE|ENTITY)\b", feed, re.I):
        raise ValueError("Unexpected declaration in publisher feed")
    urls = []
    for item in ElementTree.fromstring(feed).findall("./channel/item"):
        link = (item.findtext("link") or "").strip()
        parsed = urlparse(link)
        if parsed.scheme == "https" and parsed.netloc == host and link not in urls:
            urls.append(link)
        if len(urls) == limit:
            break
    return urls


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", choices=("pib", "global-voices"))
    parser.add_argument("limit", type=int, choices=range(1, 11))
    args = parser.parse_args()
    discover, fetch = (latest_pib, fetch_release) if args.source == "pib" else (latest_global_voices, fetch_global_voices)
    entries = []
    failures = 0
    try:
        releases = discover(args.limit)
    except (OSError, ValueError, ElementTree.ParseError) as error:
        print(f"{args.source} listing: {error}", file=sys.stderr)
        releases = []
        failures += 1
    for spec in releases:
        try:
            item, text = fetch(spec)
            entries.append({**item, "kind": "article", "text": text})
        except (OSError, ValueError, ElementTree.ParseError) as error:
            print(f"{args.source} entry {spec}: {error}", file=sys.stderr)
            failures += 1
    print(json.dumps(entries))
    sys.exit(1 if failures else 0)
