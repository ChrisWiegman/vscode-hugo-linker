import * as fs from "fs";
import * as os from "os";
import * as path from "path";

export interface Page {
	title: string;
	/** Root-relative URL, ready to use as a link target. */
	url: string;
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

const IGNORED = ["node_modules", "public", "resources", "themes", "hugo_stats.json"];

/** Whether a path at the root of the site, or in a folder there, holds no pages of its own but can change a lot. */
export function isIgnored(root: string, file: string): boolean {
	return IGNORED.includes(path.relative(root, file).split(path.sep)[0]);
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
				source: get("path") ?? "",
				date: publishDate && get("publishDate")?.slice(0, 10),
				scheduled: publishDate !== undefined && publishDate > now,
				isMain: get("kind") === "page" && ["", ...POST_SECTIONS].includes(get("section") ?? ""),
			},
		});
	}

	return pages.sort((a, b) => Number(b.page.isMain) - Number(a.page.isMain) || b.time - a.time).map(({ page }) => page);
}

/** Reads a single-line description from YAML or TOML frontmatter. */
export function readDescription(content: string): string | undefined {
	const frontmatter = /^(---|\+\+\+)\s*\r?\n([\s\S]*?)\r?\n\1/.exec(content)?.[2];
	const value = frontmatter && /^description[ \t]*[:=][ \t]*(.*)$/m.exec(frontmatter)?.[1].trim();

	if (!value || /^[|>]/.test(value)) return undefined;

	const quoted = /^(["'])(.*)\1$/.exec(value);

	if (!quoted) return value;

	const text = quoted[1] === "\"" ? quoted[2].replace(/\\(["\\])/g, "$1") : quoted[2].replaceAll("''", "'");

	return text || undefined;
}
