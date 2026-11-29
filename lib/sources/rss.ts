// Parseur RSS/Atom minimal (sans dépendance), suffisant pour les flux d'actualité.
export interface FeedItem { title: string; link: string; date: string; description: string; source?: string }

const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");

export const stripHtml = (s: string) => decode(decode(s)).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

function tag(block: string, name: string) {
  const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"));
  return m ? m[1] : "";
}

export function parseFeed(xml: string): FeedItem[] {
  const items = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  return items.map((b) => {
    const atomLink = b.match(/<link[^>]*href="([^"]+)"/i)?.[1];
    const rawDate = tag(b, "pubDate") || tag(b, "published") || tag(b, "updated") || tag(b, "dc:date");
    const d = new Date(decode(rawDate).trim());
    return {
      title: stripHtml(tag(b, "title")),
      link: decode(tag(b, "link")).trim() || atomLink || "",
      date: isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString(),
      description: stripHtml(tag(b, "description") || tag(b, "content:encoded") || tag(b, "summary") || tag(b, "content")),
      source: stripHtml(tag(b, "source")) || undefined,
    };
  });
}
