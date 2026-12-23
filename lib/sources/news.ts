import { cached, fetchText } from "../http";
import { parseFeed } from "./rss";

// Titres économiques en français (Google News, sans clé), classés par devise ou marché concerné.
export interface NewsItem { id: string; title: string; source: string; link: string; date: string; tags: string[]; weight: number }

const feed = (q: string) => `https://news.google.com/rss/search?hl=fr&gl=FR&ceid=FR:fr&q=${encodeURIComponent(q)}`;
const FEEDS = [
  feed('(Fed OR BCE OR "Banque d\'Angleterre" OR "Banque du Japon") (taux OR inflation OR réunion) when:4d'),
  feed("(inflation OR emploi OR PIB OR PMI) (marchés OR dollar OR euro) when:4d"),
  feed('("cours de l\'or" OR pétrole OR Nasdaq OR "Wall Street" OR bitcoin) when:3d'),
];

/** Marchés touchés par un titre. « ALL » : assez général pour tous les actifs. */
const TAGS: { tag: string; re: RegExp; w: number }[] = [
  { tag: "USD", w: 3, re: /\bfed\b|réserve fédérale|powell|warsh|états-unis|américain|\bdollar\b|\bcpi\b|\bpce\b|\bnfp\b|treasur/i },
  { tag: "EUR", w: 3, re: /\bbce\b|lagarde|zone euro|\beuro\b|allemagne|eurozone/i },
  { tag: "GBP", w: 2, re: /banque d.angleterre|royaume-uni|britannique|livre sterling/i },
  { tag: "JPY", w: 2, re: /banque du japon|\bboj\b|japon|\byen\b/i },
  { tag: "CNY", w: 1, re: /chine|chinois|pékin/i },
  { tag: "CAD", w: 1, re: /banque du canada|dollar canadien/i },
  { tag: "CHF", w: 1, re: /\bbns\b|franc suisse/i },
  { tag: "GOLD", w: 2, re: /cours de l.or|prix de l.or|\bl.or\b|once d.or|métaux précieux/i },
  { tag: "OIL", w: 2, re: /pétrole|\bopep|\bbrent\b|\bwti\b|baril/i },
  { tag: "STOCKS", w: 2, re: /wall street|nasdaq|s&p ?500|dow jones|\bcac\b|\bdax\b|\bbourses?\b/i },
  { tag: "CRYPTO", w: 2, re: /bitcoin|crypto|ethereum/i },
];
const STRONG = /relève|abaisse|baisse (de|ses) taux|hausse (de|ses) taux|maintient|surprise|décision|record|chute|plonge|bondit|s.envole|récession|supérieur|inférieur|inattendu/i;

export async function getNews(): Promise<{ items: NewsItem[]; errors: string[] }> {
  return cached("news:eco", 240, async () => {
    const errors: string[] = [];
    const lists = await Promise.all(FEEDS.map((u) => fetchText(u, 300).then(parseFeed).catch((e: Error) => { errors.push(e.message); return []; })));
    const seen = new Set<string>();
    const items: NewsItem[] = [];
    for (const it of lists.flat()) {
      const m = it.title.match(/^(.*) - ([^-]+)$/); // Google News place le média à la fin du titre
      const title = (m ? m[1] : it.title).trim();
      const key = title.toLowerCase().replace(/[^a-zà-ÿ0-9]+/g, " ").slice(0, 60);
      const tags = TAGS.filter((t) => t.re.test(title));
      if (seen.has(key) || !tags.length || !it.link) continue;
      seen.add(key);
      items.push({
        id: `n:${key}`, title, source: it.source || m?.[2].trim() || "Google News", link: it.link, date: it.date,
        tags: tags.map((t) => t.tag), weight: Math.max(...tags.map((t) => t.w)) + (STRONG.test(title) ? 2 : 0),
      });
    }
    if (!items.length && errors.length) throw new Error(errors[0]);
    return { items: items.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 120), errors };
  });
}
