# Hugo Linker

A VS Code extension that finds the right internal link while you write. Start a link in a Hugo markdown file, type part of a page's title and pick it from the list. No opening the site to copy a URL.

This is an independent project. It isn't affiliated with or endorsed by the [Hugo](https://gohugo.io) project.

## Usage

1. Open your Hugo site folder in VS Code and trust it.
2. In a markdown file, type `[link text](`. Your pages are listed, **posts and pages first**, then the rest of your site, each newest first.
3. Type any part of a title or URL, such as `dev toolbox` or `/2021/09`. Accents are optional, so `cafe` finds "Café".
4. Press Enter to insert the page's permalink:

```markdown
[link text](/2021/09/my-development-toolbox-2021/)
```

Each suggestion shows the page's date and URL, along with its `description` if it has one. To change an existing link, put the cursor right after the `(` and press Ctrl+Space. The page you pick replaces the old URL and keeps the link's title. An old target that is a single plain word, such as `old-post`, is kept, so delete it first.

Links leave out your domain, unless your languages have domains of their own and the page is on another one.

## Requirements

- **VS Code 1.150** or newer.
- **[Hugo](https://gohugo.io)**, installed locally. The extension runs `hugo list all`, so every link follows your site's own permalink, slug and `baseURL` rules.
- **A Hugo configuration file** (`hugo` or `config`, as `.toml`, `.yaml`, `.yml` or `.json`) at the root of the site or under `config/_default/`. The site can be a subfolder of your workspace.
- **A trusted workspace**, because the extension runs a command in your site folder.

## What is listed

- **Listed:** every published page, plus pages scheduled for a future date. Scheduled pages are marked, as links to them won't work until they're published.
- **Not listed:** drafts, expired pages, pages Hugo doesn't render and the page you're editing.
- **Listed only with an `_index.md`:** sections, tags and categories, as `hugo list all` skips those without one.
- **No suggestions** appear in images, code, external URLs, relative links (`../`) or anchors (`#`).

With [Kana CMS](https://github.com/ChrisWiegman/vscode-kana-cms) installed, the pages come from its list, so Hugo doesn't run twice.

The list updates when files in your site change. If Hugo fails, such as when frontmatter is half written, the last working list is used.

VS Code can add its own suggestions of files and folders to the list. To see only your pages, turn off `markdown.suggest.paths.enabled` in its settings.

## Configuration

| Setting | Default | Description |
|---|---|---|
| `hugoLinker.hugoPath` | `hugo` | Path to the Hugo executable. Change it when Hugo isn't on your `PATH`. It can start with `~/`. This is a user setting and can't be set per workspace. |

If no pages show up, check the **Hugo Linker** output channel.

## License

MIT
