import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { affectsPages, filterText, findOrigin, findSiteRoot, hugoCommand, hugoEnv, isIgnored, linkTo, Page, parseCsv, parsePages, readDescription, toPages } from "../src/hugoSite";

const HEADER = "path,slug,title,date,expiryDate,publishDate,draft,permalink,kind,section";
const NONE = "0001-01-01T00:00:00Z";
const NOW = new Date("2026-06-01T00:00:00Z");

function row(title: string, options: { date?: string; expiry?: string; draft?: boolean; link?: string } = {}): string {
	const { date = NONE, expiry = NONE, draft = false, link = "https://example.com/a/" } = options;

	return `content/a.md,,${title},${date},${expiry},${date},${draft},${link},page,`;
}

describe("parseCsv", () => {
	it("reads quoted fields with commas, quotes and newlines", () => {
		assert.deepStrictEqual(parseCsv("a,\"b, c\",\"say \"\"hi\"\"\"\n\"x\ny\",,z\n"), [
			["a", "b, c", "say \"hi\""],
			["x\ny", "", "z"],
		]);
	});

	it("keeps an empty last field, with or without a final newline", () => {
		assert.deepStrictEqual(parseCsv("a,\nb,\n"), [["a", ""], ["b", ""]]);
		assert.deepStrictEqual(parseCsv("a,\r\nb,"), [["a", ""], ["b", ""]]);
	});
});

describe("parsePages", () => {
	const parse = (...rows: string[]) => parsePages([HEADER, ...rows, ""].join("\n"), NOW);

	it("uses the path of the permalink, including a base path", () => {
		assert.strictEqual(parse(row("A", { link: "https://example.com/blog/a/" }))[0].url, "/blog/a/");
	});

	it("accepts permalinks of sites with a relative baseURL", () => {
		assert.strictEqual(parse(row("A", { link: "/a/" }))[0].url, "/a/");
	});

	it("keeps the origin of a permalink, if it has one", () => {
		const origins = ["https://fr.example.com/a/", "//example.com/a/", "/a/", "http://localhost:1313/b/a/"].map((link) => parse(row("A", { link }))[0].origin);

		assert.deepStrictEqual(origins, ["https://fr.example.com", "//example.com", "", "http://localhost:1313"]);
	});

	it("encodes parentheses, which would end the link early", () => {
		assert.strictEqual(parse(row("A", { link: "https://example.com/a(b)/" }))[0].url, "/a%28b%29/");
	});

	it("leaves out drafts, expired pages and pages without a permalink", () => {
		const pages = parse(
			row("Draft", { draft: true }),
			row("Expired", { expiry: "2026-01-01T00:00:00Z" }),
			row("Unrendered", { link: "" }),
			row("Expires later", { expiry: "2027-01-01T00:00:00Z" }),
		);

		assert.deepStrictEqual(pages.map((page) => page.title), ["Expires later"]);
	});

	it("sorts newest first and marks scheduled pages", () => {
		const pages = parse(
			row("Undated"),
			row("Old", { date: "2020-01-01T08:00:00Z" }),
			row("Next", { date: "2026-07-01T08:00:00-05:00" }),
		);

		assert.deepStrictEqual(pages.map((page) => [page.title, page.date, page.scheduled]), [
			["Next", "2026-07-01", true],
			["Old", "2020-01-01", false],
			["Undated", undefined, false],
		]);
	});

	it("puts posts and pages before books and lists", () => {
		const pages = parse(
			row("Book", { date: "2026-05-01T00:00:00Z" }).replace(/$/, "books"),
			row("Posts", { date: "2026-05-02T00:00:00Z" }).replace(",page,", ",section,posts"),
			row("Post", { date: "2020-01-01T00:00:00Z" }).replace(/$/, "posts"),
			row("About"),
		);

		assert.deepStrictEqual(pages.map((page) => page.title), ["Post", "About", "Posts", "Book"]);
	});

	it("falls back to the URL when a page has no title", () => {
		assert.strictEqual(parse(row(""))[0].title, "/a/");
	});

	it("skips anything Hugo prints before the list", () => {
		assert.strictEqual(parsePages(`WARN something\n${HEADER}\n${row("A")}\n`, NOW).length, 1);
	});

	it("rejects other output", () => {
		assert.throws(() => parsePages("nope", NOW));
	});
});

describe("readDescription", () => {
	it("reads YAML and TOML descriptions", () => {
		assert.strictEqual(readDescription("---\ntitle: A\ndescription: Plain text\n---\n"), "Plain text");
		assert.strictEqual(readDescription("---\r\ndescription: \"Say \\\"hi\\\"\"\r\n---\r\n"), "Say \"hi\"");
		assert.strictEqual(readDescription("---\ndescription: 'It''s'\n---\n"), "It's");
		assert.strictEqual(readDescription("+++\ndescription = \"TOML\"\n+++\n"), "TOML");
	});

	it("returns undefined when there is none to show", () => {
		for (const content of [
			"",
			"description: in the body",
			"---\ntitle: A\n---\ndescription: in the body\n---\n",
			"---\ndescription: \"\"\n---\n",
			"---\ndescription:\ntags: a\n---\n",
			"---\n---\ndescription: in the body\n---\n",
		]) {
			assert.strictEqual(readDescription(content), undefined, content);
		}
	});

	it("reads every way to write one in YAML", () => {
		for (const [yaml, expected] of [
			["description: >-\n  One\n  two\n\n  Three # four\ntags: a", "One two\nThree # four"],
			["description: > # note\n    One\n    two", "One two"],
			["description: |\n  One\n    two\n\n  three\n", "One\n  two\n\nthree"],
			["description: |-\n\n  One", "One"],
			["description: \"One\n  two\\\n  three\n\n  four\" # note", "One twothree\nfour"],
			["description: 'It''s\n  # two'", "It's # two"],
			["description: One\n  two # note\ntags: a", "One two"],
			["description: C# and a#b # note", "C# and a#b"],
			["description: \"Say # \\\"hi\\\"\"# no", undefined],
			["description: \"Say # \\\"hi\\\"\" # note", "Say # \"hi\""],
			["description: \"Caf\\u00e9 \\U0001F600 \\uD83D\\uDE00 \\x41\\tb \\\\n\"", "Café 😀 😀 A\tb \\n"],
			["\"description\": a", "a"],
			["'description' : a", "a"],
			["Description: a", "a"],
			["description: 2024", "2024"],
			["description: -5 degrees", "-5 degrees"],
			["description: null", undefined],
			["description: ~", undefined],
			["description: # note", undefined],
			["description: 'open", undefined],
			["description: [a, b]", undefined],
			["description:\n  en: a", undefined],
			["description:\n  - a", undefined],
			["description:\n- a", undefined],
			["description: *a", undefined],
			["params:\n  description: a", undefined],
			["description_long: a", undefined],
		]) {
			assert.strictEqual(readDescription(`---\n${yaml}\n---\nBody\n`), expected, yaml);
		}
	});

	it("reads every way to write one in TOML", () => {
		for (const [toml, expected] of [
			["  description = 'a\\b' # note", "a\\b"],
			["\"description\" = \"Caf\\u00e9 # 1\"", "Café # 1"],
			["description = \"\"\"\nOne \\\n  two\nsay \"hi\"\"\"\"", "One two\nsay \"hi\""],
			["description = '''\nOne\n\\two'''", "One\n\\two"],
			["tags = [\n  \"]\",\n  [\"a\"],\n]\ndescription = \"a\"", "a"],
			["summary = \"\"\"\n[a]\ndescription = \"no\"\n\"\"\"\ndescription = \"a\"", "a"],
			["[cover]\ndescription = \"no\"", undefined],
			["[[images]]\ndescription = \"no\"", undefined],
			["description = \"open", undefined],
			["description = 2024", undefined],
			["description.en = \"a\"", undefined],
			["# description = \"a\"", undefined],
		]) {
			assert.strictEqual(readDescription(`+++\n${toml}\n+++\nBody\n`), expected, toml);
		}
	});

	it("reads JSON frontmatter and skips a byte order mark", () => {
		assert.strictEqual(readDescription("{\n\"a\": {\"description\": \"no }\"},\n\"description\": \"Caf\\u00e9\"\n}\n\nBody {}\n"), "Café");
		assert.strictEqual(readDescription("{\"description\": 1}"), undefined);
		assert.strictEqual(readDescription("{{< note >}}"), undefined);
		assert.strictEqual(readDescription("\uFEFF---\ndescription: a\n---\n"), "a");
	});
});

describe("findSiteRoot", () => {
	let dir: string;

	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), "hugo-linker-"));
	});

	afterEach(() => {
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it("finds the closest config, including one in config/_default", () => {
		const site = path.join(dir, "site");

		fs.mkdirSync(path.join(site, "config", "_default"), { recursive: true });
		fs.writeFileSync(path.join(dir, "hugo.toml"), "");
		fs.writeFileSync(path.join(site, "config", "_default", "hugo.yaml"), "");

		assert.strictEqual(findSiteRoot(path.join(site, "content", "a.md"), dir), site);
		assert.strictEqual(findSiteRoot(path.join(dir, "content", "a.md"), dir), dir);
	});

	it("does not take a file next to a post for a config", () => {
		const post = path.join(dir, "content", "posts", "a");

		fs.mkdirSync(post, { recursive: true });
		fs.writeFileSync(path.join(post, "config.json"), "");

		assert.strictEqual(findSiteRoot(path.join(post, "index.md"), dir), post);

		fs.writeFileSync(path.join(dir, "config.toml"), "");

		assert.strictEqual(findSiteRoot(path.join(post, "index.md"), dir), dir);

		fs.mkdirSync(path.join(dir, "exampleSite"));
		fs.writeFileSync(path.join(dir, "exampleSite", "config.toml"), "");

		assert.strictEqual(findSiteRoot(path.join(dir, "exampleSite", "content", "a.md"), dir), path.join(dir, "exampleSite"));
	});

	it("does not look above the workspace folder", () => {
		fs.writeFileSync(path.join(dir, "hugo.toml"), "");

		assert.strictEqual(findSiteRoot(path.join(dir, "docs", "a.md"), path.join(dir, "docs")), undefined);
	});
});

describe("hugoEnv", () => {
	it("finds the tools of the site first", () => {
		const env = hugoEnv("/site");
		const value = env[Object.keys(env).find((name) => name.toUpperCase() === "PATH")!]!;

		assert.strictEqual(value.split(path.delimiter)[0], path.join("/site", "node_modules", ".bin"));
	});

	it("keeps Hugo from emptying hugo_stats.json", () => {
		assert.strictEqual(hugoEnv("/site").HUGO_BUILD_BUILDSTATS_ENABLE, "false");
	});
});

describe("hugoCommand", () => {
	it("trims the setting and expands the home folder", () => {
		assert.strictEqual(hugoCommand(" ~/bin/hugo "), `${os.homedir()}/bin/hugo`);
		assert.strictEqual(hugoCommand("/a/~/hugo"), "/a/~/hugo");
		assert.strictEqual(hugoCommand("  "), "hugo");
		assert.strictEqual(hugoCommand(undefined), "hugo");
	});
});

describe("isIgnored", () => {
	it("leaves out what Hugo and npm write, but not pages with such a name", () => {
		assert.ok(isIgnored("/site", path.join("/site", "public", "index.html")));
		assert.ok(isIgnored("/site", path.join("/site", "node_modules", "a", "README.md")));
		assert.ok(isIgnored("/site", path.join("/site", ".git", "index")));
		assert.ok(isIgnored("/site", path.join("/site", ".hugo_build.lock")));
		assert.ok(isIgnored("/site", path.join("/site", "hugo_stats.json")));
		assert.ok(!isIgnored("/site", path.join("/site", "content", "public", "a.md")));
		assert.ok(!isIgnored("/site", path.join("/site", "hugo.toml")));
	});
});

describe("affectsPages", () => {
	it("knows the files that Hugo reads pages and settings from", () => {
		for (const file of ["a.md", "A.MD", "hugo.yml", "_content.gotmpl"]) assert.ok(affectsPages(file), file);

		for (const file of ["a.jpg", "list.csv", "posts"]) assert.ok(!affectsPages(file), file);
	});
});

const page = (source: string, origin?: string, title = "A"): Page => ({ title, url: "/a/", source, origin, scheduled: false, isMain: true });

describe("findOrigin and linkTo", () => {
	const [en, fr] = ["https://example.com", "https://example.fr"];

	it("uses the origin of the page being edited, or of those around it", () => {
		const folders = [page("content/en/a.md", en), page("content/en/posts/b.md", en), page("content/fr/posts/a.md", fr)];
		const names = [page("content/posts/a.md", en), page("content/posts/b.md", en), page("content/a.fr.md", fr)];

		assert.strictEqual(findOrigin(folders, "content/fr/posts/a.md"), fr);
		assert.strictEqual(findOrigin(folders, "content/fr/posts/draft.md"), fr);
		assert.strictEqual(findOrigin(folders, "content\\fr\\draft.md"), fr);
		assert.strictEqual(findOrigin(folders, "content/draft.md"), en);
		assert.strictEqual(findOrigin(names, "content/posts/draft.fr.md"), fr);
		assert.strictEqual(findOrigin(names, "content/draft.md"), en);
		assert.strictEqual(findOrigin([page("content/a.md")], "content/a.md"), undefined);
	});

	it("only adds the origin of another domain", () => {
		assert.strictEqual(linkTo(page("a.md", fr), en), "https://example.fr/a/");
		assert.strictEqual(linkTo(page("a.md", en), en), "/a/");
		assert.strictEqual(linkTo(page("a.md", ""), en), "/a/");
		assert.strictEqual(linkTo(page("a.md"), undefined), "/a/");
	});
});

describe("filterText", () => {
	it("puts what is being typed first", () => {
		assert.strictEqual(filterText(page("a.md"), ""), "A /a/");
		assert.strictEqual(filterText(page("a.md"), "/20"), "/a/ A");
	});

	it("matches accented titles with and without accents", () => {
		const cafe = page("a.md", undefined, "Café");

		assert.strictEqual(filterText(cafe, ""), "Café Cafe /a/");
		assert.strictEqual(filterText(cafe, "caf"), "Cafe Café /a/");
		assert.strictEqual(filterText(cafe, "café "), "Café Cafe /a/");
		assert.strictEqual(filterText(page("a.md", undefined, "한국어 が"), ""), "한국어 が /a/");
	});
});

describe("toPages", () => {
	it("uses the list of Kana CMS in the same order as its own", () => {
		const page = { title: "A", url: "/a(b)/", source: "content/a.md", date: "2026-01-01", status: "published", isMain: true };
		const pages = toPages([{ ...page, title: "Book", isMain: false }, { ...page, title: "Draft", status: "draft" }, { ...page, title: "Next", status: "scheduled" }, page, { ...page, status: "expired" }]);

		assert.deepStrictEqual(pages.map(({ title, scheduled }) => [title, scheduled]), [["Next", true], ["A", false], ["Book", false]]);
		assert.strictEqual(pages[1].url, "/a%28b%29/");
	});
});
