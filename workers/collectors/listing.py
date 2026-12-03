"""Discover links on configured publisher indexes and public YouTube channel feeds."""
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from http.client import HTTPException
from pathlib import Path
from urllib.parse import urljoin, urlparse, quote
from urllib.request import build_opener, HTTPRedirectHandler, Request
from xml.etree import ElementTree
from images import article_image, element_image


def read(url, hosts):
    class SamePublisher(HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            dest = urlparse(urljoin(req.full_url, newurl))
            if dest.scheme != "https" or dest.hostname not in hosts or dest.username is not None or dest.port not in (None, 443):
                raise ValueError("Publisher redirected outside configured hosts")
            return super().redirect_request(req, fp, code, msg, headers, newurl)
    request = Request(url, headers={"User-Agent": "Khabar/1.0 (news link discovery)"})
    with build_opener(SamePublisher()).open(request, timeout=15) as res:
        data = res.read(4000001)
        if len(data) > 4000000:
            raise ValueError("Publisher index exceeds size limit")
        return data.decode(res.headers.get_content_charset() or "utf-8", errors="replace")


class Links(HTMLParser):
    def __init__(self, base):
        super().__init__()
        self.base = base
        self.rows = []
        self.url = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "a":
            self.url = attrs.get("href")
            self.label = attrs.get("aria-label") or attrs.get("title")
            self.parts = []
            self.image = None
        elif tag == "img" and self.url:
            src = element_image(attrs, self.base)
            if src:
                self.image = (src, attrs.get("alt") or "")

    def handle_data(self, data):
        if self.url:
            self.parts.append(data)

    def handle_endtag(self, tag):
        if tag == "a" and self.url:
            title = " ".join((self.label or " ".join(self.parts)).split())
            self.rows.append((self.url, title or (self.image[1] if self.image else ""), self.image))
            self.url = None


class PageLanguage(HTMLParser):
    def __init__(self):
        super().__init__()
        self.language = None

    def handle_starttag(self, tag, attrs):
        if tag == "html":
            self.language = (dict(attrs).get("lang") or "").strip().lower()


def listing(name):
    sources = json.loads((Path(__file__).resolve().parents[1] / "publishers.json").read_text(encoding="utf-8"))
    site = next(s for s in sources if s["publisher"] == name)
    host = urlparse(site["url"]).hostname.removeprefix("www.")
    hosts = {host, "www." + host}
    if host == "nseindia.com":
        hosts.add("nsearchives.nseindia.com")
    links = Links(site["url"])
    links.feed(read(site["url"], hosts))
    found = {}
    for href, title, image in links.rows:
        url = urljoin(site["url"], href).split("#")[0]
        parts = urlparse(url)
        if (parts.scheme == "https" and parts.hostname in hosts and not parts.username
                and re.search(site["pattern"], parts.path, re.I) and len(title) >= 12):
            item = found.setdefault(url, dict(url=url, title=title[:400], publisher=name, format=site["format"]))
            if image:
                item["image"] = {"url": image[0], "alt": image[1], "sourceUrl": site["url"]}
    if not found:
        raise ValueError("Index has no matching story links; last imported records retained")
    return enrich(list(found.values())[:25], hosts)


def enrich(items, hosts, report=False):
    def visit(item):
        try:
            parts = urlparse(item["url"])
            if (parts.scheme != "https" or parts.hostname not in hosts or parts.username is not None
                    or parts.port not in (None, 443) or parts.path.lower().endswith(".pdf")):
                if report:
                    item["mediaStatus"] = "skipped"
                return item
            html = read(item["url"], hosts)
            if not report:
                page = PageLanguage()
                page.feed(html)
                if page.language:
                    item["language"] = page.language
            photo = article_image(html, item["url"])
            if photo:
                item["image"] = photo
        except (OSError, ValueError, RuntimeError, HTTPException):
            if report:
                item["mediaStatus"] = "unavailable"
        return item
    with ThreadPoolExecutor(max_workers=4) as pool:
        return list(pool.map(visit, items))


def youtube(handle):
    hosts = {"www.youtube.com", "youtube.com"}
    known = {"VivekOnPoint": "UC5buGv8CYdkZVzghV7nkQXg", "amitkilhor": "UChcM0RXtNMxGQG8LeKr1_Xg"}
    channel = known.get(handle)
    if not channel:
        page = read("https://www.youtube.com/@" + quote(handle, safe=""), hosts)
        match = re.search(r'<meta[^>]*itemprop="channelId"[^>]*content="(UC[\w-]{22})"', page)
        if not match:
            match = re.search(r'"externalId"\s*:\s*"(UC[\w-]{22})"', page)
        if not match:
            raise ValueError("Could not resolve YouTube handle; configure YOUTUBE_API_KEY")
        channel = match.group(1)
    data = read("https://www.youtube.com/feeds/videos.xml?channel_id=" + channel, hosts)
    if re.search(r"<!\s*(DOCTYPE|ENTITY)\b", data, re.I):
        raise ValueError("Unexpected feed declaration")
    atom = "{http://www.w3.org/2005/Atom}"
    items = []
    for entry in ElementTree.fromstring(data).findall(atom+"entry"):
        video = entry.findtext("{http://www.youtube.com/xml/schemas/2015}videoId", "")
        if re.fullmatch(r"[\w-]{11}", video):
            thumb = entry.find(".//{http://search.yahoo.com/mrss/}thumbnail")
            items.append(dict(url="https://www.youtube.com/watch?v="+video, kind="youtube",
                              image={"url": thumb.get("url")} if thumb is not None else None,
                              title=entry.findtext(atom+"title"), publisher=entry.findtext(atom+"author/"+atom+"name") or handle,
                              publishedAt=entry.findtext(atom+"published"), format="watch"))
    return items


if __name__ == "__main__":
    try:
        if sys.argv[1] == "media":
            sites = json.loads((Path(__file__).resolve().parents[1]/"publishers.json").read_text(encoding="utf-8"))
            hosts = {"globalvoices.org","pib.gov.in","www.pib.gov.in","learningcorner.epaper.thehindu.com"}
            for site in sites:
                host = urlparse(site["url"]).hostname.removeprefix("www.")
                hosts.update({host, "www."+host})
            print(json.dumps(enrich(json.load(sys.stdin),hosts,report=True)))
        else:
            print(json.dumps(youtube(sys.argv[2]) if sys.argv[1] == "youtube" else listing(sys.argv[2])))
    except Exception as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)

