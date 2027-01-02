import * as fs from "fs";
import * as os from "os";
import * as path from "path";

export interface Page {
	title: string;
	/** Root-relative URL, ready to use as a link target. */
	url: string;
	/** Start of the permalink, such as https://example.com. Empty with a relative baseURL, undefined when unknown. */
	origin?: string;
	/** Path of the source file, relative to the site root. */
	source: string;
	/** Publish date as YYYY-MM-DD, or undefined when the page has none. */
	date?: string;
	/** True when the page will only be published at a later date. */
	scheduled: boolean;
	/** Whether it's a post or a page of its own, rather than something like a book. */
	isMain: boolean;
}

/** A page as Kana CMS shares it, newest first. */
export interface IndexedPage {
	title: string;
	url: string;
	source: string;
	date?: string;
	status: string;
	isMain: boolean;
}

/** Leaves out drafts and expired pages, as links to them would be broken. */
export function toPages(shared: readonly IndexedPage[]): Page[] {
	return shared
		.filter((page) => page.status === "published" || page.status === "scheduled")
		.map(({ title, url, source, date, status, isMain }) => ({ title, url: url.replaceAll("(", "%28").replaceAll(")", "%29"), source, date, scheduled: status === "scheduled", isMain }))
		.sort((a, b) => Number(b.isMain) - Number(a.isMain));
}

/** What Hugo's themes usually call their posts. */
const POST_SECTIONS = ["posts", "post", "blog", "articles"];

const CONFIG_NAMES = ["hugo", "config"].flatMap((name) => ["toml", "yaml", "yml", "json"].map((ext) => `${name}.${ext}`));

/** Finds the closest folder holding a Hugo config, going up from the file but never above the limit. */
export function findSiteRoot(file: string, limit: string): string | undefined {
	let dir = path.dirname(file);
	let fallback: string | undefined;

	while (!path.relative(limit, dir).startsWith("..") && !path.isAbsolute(path.relative(limit, dir))) {
		const has = (name: string): boolean => fs.existsSync(path.join(dir, name));
		const isSite = CONFIG_NAMES.some((name) => has(path.join("config", "_default", name)) || (name.startsWith("hugo.") && has(name)));

		// Files next to a post can be named config.json too, so there a site further up wins
		if (isSite || (CONFIG_NAMES.some(has) && !path.relative(limit, dir).split(path.sep).includes("content"))) return dir;

		if (CONFIG_NAMES.some(has)) fallback ??= dir;

		const parent = path.dirname(dir);

		if (parent === dir) break;

		dir = parent;
	}

	return fallback;
}

/** Turns the hugoPath setting into a command that can be run. */
export function hugoCommand(setting: string | undefined): string {
	return setting?.trim().replace(/^~(?=[\\/])/, () => os.homedir()) || "hugo";
}

/**
 * Sites can keep tools that Hugo needs, such as Dart Sass, in their own node_modules. Build stats are off, as listing the pages
 * would empty the site's hugo_stats.json.
 */
export function hugoEnv(root: string): NodeJS.ProcessEnv {
	const key = Object.keys(process.env).find((name) => name.toUpperCase() === "PATH") ?? "PATH";

	return {
		...process.env,
		[key]: `${path.join(root, "node_modules", ".bin")}${path.delimiter}${process.env[key] ?? ""}`,
		HUGO_BUILD_BUILDSTATS_ENABLE: "false",
	};
}

const IGNORED = ["node_modules", "public", "resources", "themes", ".git", ".hugo_build.lock", "hugo_stats.json"];

/** Whether a path at the root of the site, or in a folder there, holds no pages of its own but can change a lot. */
export function isIgnored(root: string, file: string): boolean {
	return IGNORED.includes(path.relative(root, file).split(path.sep)[0]);
}

/** Whether editing a file can change the list of pages. */
export function affectsPages(file: string): boolean {
	return /\.(?:md|markdown|html|adoc|org|rst|toml|ya?ml|json|gotmpl)$/i.test(file);
}

export function parseCsv(text: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];

	// Each match is one field, quoted or bare, along with the delimiter that ends it
	for (const match of text.matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/g)) {
		if (match[0] === "" && row.length === 0) break;

		row.push(match[1] === undefined ? match[2] : match[1].replaceAll("\"\"", "\""));

		if (match[3] !== ",") {
			rows.push(row);
			row = [];
		}
	}

	return rows;
}

/** Hugo writes unset dates as year 1. */
function parseDate(value: string | undefined): Date | undefined {
	if (!value || value.startsWith("0001-")) return undefined;

	const date = new Date(value);

	return Number.isNaN(date.getTime()) ? undefined : date;
}

function urlFromPermalink(permalink: string): string {
	return new URL(permalink, "http://localhost").pathname
		.replaceAll("(", "%28")
		.replaceAll(")", "%29");
}

/**
 * Turns the output of `hugo list all` into linkable pages, posts and pages first and then newest first. Drafts, expired pages and
 * pages Hugo does not render are left out, as links to them would be broken.
 */
export function parsePages(csv: string, now = new Date()): Page[] {
	const start = csv.search(/^path,/m);

	if (start === -1) throw new Error("Unexpected output from hugo list all.");

	const [header, ...rows] = parseCsv(csv.slice(start));
	const pages: { page: Page; time: number }[] = [];

	for (const row of rows) {
		const get = (name: string): string | undefined => row[header.indexOf(name)];
		const permalink = get("permalink");
		const expires = parseDate(get("expiryDate"));

		if (!permalink || get("draft") === "true" || (expires && expires <= now)) continue;

		const publishDate = parseDate(get("publishDate"));
		const url = urlFromPermalink(permalink);

		pages.push({
			time: publishDate?.getTime() ?? 0,
			page: {
				title: get("title") || url,
				url,
				origin: /^(?:[a-z][a-z0-9+.-]*:)?\/\/[^/]*/i.exec(permalink)?.[0] ?? "",
				source: get("path") ?? "",
				date: publishDate && get("publishDate")?.slice(0, 10),
				scheduled: publishDate !== undefined && publishDate > now,
				isMain: get("kind") === "page" && ["", ...POST_SECTIONS].includes(get("section") ?? ""),
			},
		});
	}

	return pages.sort((a, b) => Number(b.page.isMain) - Number(a.page.isMain) || b.time - a.time).map(({ page }) => page);
}

/**
 * Finds the origin of the page being edited. Hugo may not list it yet, so it is the most common one among the pages closest to it:
 * those with the same language in their filename, and then those sharing the most folders.
 */
export function findOrigin(pages: readonly Page[], source: string): string | undefined {
	const language = (file: string): string | undefined => /\.([\w-]+)\.\w+$/.exec(file)?.[1];
	const parts = source.split(/[\\/]/);
	let closest = -1;
	let counts = new Map<string, number>();

	for (const page of pages) {
		if (page.origin === undefined) continue;

		const others = page.source.split(/[\\/]/);
		const shared = parts.findIndex((part, i) => part !== others[i]);
		const closeness = (shared === -1 ? parts.length : shared) + (language(page.source) === language(source) ? 1000 : 0);

		if (closeness < closest) continue;

		if (closeness > closest) counts = new Map();

		closest = closeness;
		counts.set(page.origin, (counts.get(page.origin) ?? 0) + 1);
	}

	return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** What to link to: a root-relative URL, unless the page is on another domain than the one being edited. */
export function linkTo(page: Page, origin: string | undefined): string {
	return page.origin && page.origin !== origin ? page.origin + page.url : page.url;
}

/** What typed text is matched against. VS Code only reads the first 128 characters, so the likeliest match goes first. */
export function filterText({ title, url }: Page, typed: string): string {
	const plain = title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC");
	const titles = plain === title ? [title] : [title, plain];

	if (/^[ -~]+$/.test(typed)) titles.reverse();

	return (typed.includes("/") ? [url, ...titles] : [...titles, url]).join(" ");
}

const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "", b: "", f: "", e: "", 0: "", N: "\n", _: "\u00a0" };

const TOML_STRING = /"""(?:[^\\]|\\[^])*?"""(?!")|'''[^]*?'''(?!')|"(?:[^"\\\n]|\\.)*"|'[^'\n]*'/.source;
const TOML_TOKEN = new RegExp(
	`^[ \\t]*(?:description|"description"|'description')[ \\t]*=[ \\t]*(?:(?<value>${TOML_STRING})[ \\t]*(?:#.*)?$)?|^[ \\t]*(?<table>\\[)|${TOML_STRING}|#.*|[[\\]{}]`,
	"gim",
);

/** Decodes the escapes of a double-quoted string, including a line break that is escaped to leave it out. */
function unescape(text: string): string {
	return text.replace(
		/\\(?:x([\da-fA-F]{2})|u([\da-fA-F]{4})|U((?:0010|000[\da-fA-F])[\da-fA-F]{4})|[ \t]*\n\s*|([^]))/g,
		(_, x?: string, u?: string, long?: string, char = "") => {
			const code = x ?? u ?? long;

			return code ? String.fromCodePoint(parseInt(code, 16)) : ESCAPES[char] ?? char;
		},
	);
}

/** Joins lines as YAML does: a line break becomes a space, and an empty line becomes a line break. */
function fold(text: string): string {
	return text.replace(/[ \t]*\n\s*/g, (match) => "\n".repeat(match.split("\n").length - 2) || " ");
}

function readYaml(frontmatter: string): string | undefined {
	// The value goes on for as long as its lines are indented or empty
	const value = /^(?:description|"description"|'description')[ \t]*:(?=\s)[ \t]*(.*(?:\n(?:[ \t].*)?(?=\n))*)/im.exec(frontmatter)?.[1].trimEnd() ?? "";
	const [, style, block] = /^([|>])[-+\d]*(?:[ \t]+#.*)?\n([^]*)$/.exec(value) ?? [];

	if (style === ">") return fold(block.trim());

	if (style) return block.replace(new RegExp(`^[ \\t]{0,${/^(?:[ \t]*\n)*([ \t]*)/.exec(block)![1].length}}`, "gm"), "");

	const [, double, single] = /^(?:"((?:[^"\\]|\\[^])*)"|'((?:[^']|'')*)')(?:\s+#.*)?$/.exec(value) ?? [];

	if (double !== undefined) return unescape(double.replace(/\\[^]|[ \t]*\n\s*/g, (match) => match.startsWith("\\") ? match : fold(match)));

	if (single !== undefined) return fold(single).replaceAll("''", "'");

	const plain = value.replace(/(^|\s)#.*/gm, "$1").trim();

	// Lists, maps, anchors and the like, or a quote that doesn't end
	if (/^(?:[[\]{}&*!|>%@`"',]|[-?:](?:\s|$)|(?:~|null)$)|:(?:\s|$)/i.test(plain)) return undefined;

	return fold(plain);
}

function readToml(frontmatter: string): string | undefined {
	let depth = 0;

	for (const { 0: token, groups } of frontmatter.matchAll(TOML_TOKEN)) {
		if (depth === 0 && groups?.table) return undefined;

		if (depth === 0 && groups?.value) {
			const quote = /^(?:"""|'''|["'])/.exec(groups.value)![0];
			const text = groups.value.slice(quote.length, -quote.length);

			return quote.startsWith("\"") ? unescape(text) : text;
		}

		if (/^\s*[[{]$/.test(token)) depth++;
		else if (/^[\]}]$/.test(token)) depth--;
	}

	return undefined;
}

function readJson(content: string): string | undefined {
	let depth = 0;

	for (const { 0: token, index } of content.matchAll(/"(?:[^"\\]|\\.)*"|[{}]/g)) {
		if (token === "{") depth++;

		if (token !== "}" || --depth > 0) continue;

		try {
			const { description } = JSON.parse(content.slice(0, index + 1)) as { description?: unknown };

			return typeof description === "string" ? description : undefined;
		} catch {
			return undefined;
		}
	}

	return undefined;
}

/** Reads the description from YAML, TOML or JSON frontmatter, or nothing when it isn't clear what it says. */
export function readDescription(content: string): string | undefined {
	const text = content.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");

	if (text.startsWith("{")) return readJson(text)?.trim() || undefined;

	const [, fence, frontmatter] = /^(---|\+\+\+)[ \t]*\n((?:.*\n)*?)\1[ \t]*(?:\n|$)/.exec(text) ?? [];

	if (!fence) return undefined;

	return (fence === "---" ? readYaml(frontmatter) : readToml(frontmatter))?.trim() || undefined;
}
