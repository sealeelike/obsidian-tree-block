# Tree Block

Render indented text, Markdown outlines, and pasted `tree` output as collapsible directory trees inside Obsidian code blocks.

## Screenshots

<!-- TODO: Add screenshots here -->

## Features

- Toggle folders individually, all at once, or one level at a time
- Remember folder states per block
- Copy the displayed path of any row
- Switch between single-line truncation and line wrapping
- Configure which code block language names invoke the renderer
- Works on desktop and mobile using native Obsidian theme variables

## Usage

Wrap any supported input in a `dir` code block (or any language name configured in settings). Labels are rendered as plain text; paths copied with **Copy path** come from those labels and do not touch vault files.

### Mixing formats

You can mix [indentation](#indentation), [Markdown outlines](#markdown-outlines), and [pasted trees](#pasted-trees) in the same block. Branches can sit flush under a parent or be indented beneath it, and inline characters like `|` and `>` stay intact.

```dir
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

### Indentation

Indent children with spaces or tabs (1 tab = 2 spaces). End a leaf with `/` to mark an empty folder.

```text
project/
  src
    main.js
  drafts/
```

### Markdown outlines

#### Bullets

Leading `-`, `*`, and `+` markers are stripped; indentation sets nesting.

```text
- Notes
  * Ideas
  + References
```

#### Tasks

Checkboxes stay visible as text.

```text
- Release
  - [x] Test
  * [ ] Publish
```

#### Ordered lists

Numbering stays part of the label; indent to nest.

```text
1. Fundamental [p2]
   a. Definitions
2) Examples
```

#### Headings

`#` through `######` set section hierarchy. Lines at the same margin stay under the current heading until the next heading of equal or higher rank.

```text
# Design
Overview
  Constraints
## API
Endpoints
```

#### Blockquotes

Each leading `>` adds a level (`>>` and `> >` both work). Quotes at the same margin as a list item are siblings; indent before `>` to nest inside the item.

```text
> Decision
>> Reason
>>> Evidence
> Alternative
```

### Pasted trees

Paste output from `tree` directly. A plain line above the first branch becomes the root; guide-only lines and trailing summary counts are ignored.

#### Unicode

```text
project
├── src
│   └── main.js
└── README.md
```

#### ASCII

```text
project
|-- src
|   \-- main.js
+-- docs/
--- README.md
```

## Settings

- **Default folder state:** `All collapsed` (default) or `All expanded`. Saved per-block state takes precedence.
- **Long line overflow:** `Truncate (hide overflow)` (default, full text on hover) or `Wrap lines`.
- **Show global buttons / Show level buttons:** Both enabled by default; toggle the header controls independently.
- **Code block language names:** Comma-separated fence names, `dir` by default (e.g. `dir, tree, dirtree`).

## Installation

1. Search **Tree Block** in **Settings → Community plugins → Browse**, install and enable.
2. Or manually copy `manifest.json`, `main.js`, and `styles.css` from [Releases](https://github.com/sealeelike/obsidian-tree-block/releases) into `<vault>/.obsidian/plugins/tree-block/`, then enable it in **Settings → Community plugins**.

## License

[MIT](LICENSE) © 2026 Sea Lee.
