# Tree Block

Render indented text, Markdown outlines, and ASCII/Unicode trees in code blocks as collapsible directory trees.

## Screenshots

<!-- TODO: Add screenshots here -->

## Features

- Expand or collapse folders individually, all at once, or one level at a time.
- Remember folder states per block.
- Copy the displayed path of any entry.
- Choose wrapped or truncated labels and customize code block language names.
- Theme-aware styling for desktop and mobile.

## Usage

Use your configured language name after the opening fence (`dir` by default). Write one entry per line, click a folder to toggle it, or use **Copy path** on any row. Paths are derived from labels; they do not create or open vault files. Clipboard access must be available for copying.

View the tree in Reading view or Live Preview (move the cursor outside the code block). The examples below show supported input; put them inside a `dir` code block.

### Indentation and empty folders

```dir
project/
  src
    main.js
  drafts/
```

Indent a child with spaces or tabs (one tab counts as two spaces). Align siblings. Multiple roots are fine; blank lines are ignored. Any parent is a folder. A trailing `/` marks an empty folder even when it has no children.

### Markdown outlines

Use the following examples inside the fence. Labels are plain text, not rendered Markdown.

**Bullets** — `-`, `*` and `+` followed by whitespace are removed. Indentation sets the nesting.

```text
- Notes
  * Ideas
  + References
```

**Tasks** — checkbox state stays visible as text, not a clickable control.

```text
- Release
  - [x] Test
  * [ ] Publish
```

**Ordered lists** — keep the entire label, including numbers, letters and punctuation. Indent to nest; changing numbering alone doesn't change depth.

```text
1. Fundamental [p2]
   a. Definitions
2) Examples
```

**Headings** — use `#` through `######` followed by a space. At the same indentation, body lines and deeper headings belong to the current section until another heading of equal or higher rank.

```text
# Design
Overview
  Constraints
## API
Endpoints
```

**Blockquotes** — leading `>` markers add quote levels. Both `>>` and `> >` work. A quote aligned with a list item is its sibling; indent before the first `>` to put the quote inside that item.

```text
> Decision
>> Reason
>>> Evidence
> Alternative
```

### Pasted trees

Keep the guides and spacing. A plain line immediately above the branches becomes their root. Without that line, the first branches are separate roots. Guide-only lines and a trailing English `tree` directory/file count are ignored.

**Unicode** — use `├──`, `└──` and `│`.

```text
project
├── src
│   └── main.js
└── README.md
```

**ASCII** — use `|--`, `\--`, `+--`, `` `-- `` or `---` with `|` or spaces as guides.

```text
project
|-- src
|   \-- main.js
+-- docs/
--- README.md
```

### Mixing formats

A heading can contain text, lists, quotes or pasted trees. A branch can start flush with its parent or be indented beneath it. Keep sibling connectors aligned. Numbers, arrows and inline characters such as `|` and `>` remain part of the label.

```text
# Release
- Sources
  |-- app
  |   └── main.js
  \-- docs/
- [ ] Publish
  > Check links
## Notes
1. Design | API -> UI
```

## Settings

- **Default folder state:** **All collapsed** (default) or **All expanded**. A block's saved state takes precedence.
- **Long line overflow:** **Truncate (hide overflow)** (default) keeps each label on one line with an ellipsis. Hover to see the full label, or select **Wrap lines**. Changes apply immediately.
- **Show global buttons** and **Show level buttons:** both enabled by default. Show or hide the header controls for all folders or one level at a time.
- **Code block language names:** `dir` by default. Enter comma-separated names, for example `dir, tree, dirtree`. Use lowercase letters, digits, `_` or `-` in fences. An empty setting resets to `dir`.

## Installation

### Manual installation

1. Once a release is available, download `manifest.json`, `main.js`, and `styles.css` from the [Releases page](https://github.com/sealeelike/obsidian-tree-block/releases). Until then, use those three files from this repository.
2. Create a `tree-block` folder inside your vault's `.obsidian/plugins/` directory and place the three files there.
3. Reload Obsidian and enable **Tree Block** under **Settings → Community plugins**. Enable community plugins if needed.

### Community plugins (after approval)

Tree Block has not yet been submitted to the community plugin directory. Once approved, you will be able to search for **Tree Block** under **Settings → Community plugins → Browse**, install it, and enable it.

## License

[MIT](LICENSE) © 2026 Sea Lee.
