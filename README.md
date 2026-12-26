# Tree Block

Render indented text, Markdown outlines, and pasted `tree` output as collapsible directory trees inside Obsidian code blocks.

| Source | Rendered |
| --- | --- |
| ![Source code block](assets/source.png) | ![Rendered directory tree](assets/rendered.png) |

## Author's Use Case

I sometimes ask AI to generate an overview of a topic or document.

- As the chat keeps going, that overview gets pushed far up and becomes hard to look back at, so I want a permanent spot in my notes for quick reference.
- Content copied in from outside should stay visually separated from my own writing, boxed inside a block rather than blending into my note.

## Features

- Toggle folders individually, all at once, or one level at a time
- Read one branch at a time with **Previous step** and **Next step**, highlighting the current branch's children
- Click a tree block to focus it, then use ← / → to step back and forward without scrolling back to the toolbar
- Optional rich text rendering for inline Markdown (bold, italic, inline code, strikethrough, highlight) and LaTeX math (`$...$`, `$$...$$`) in tree labels
- Copy the displayed path of any row
- Switch between single-line truncation and line wrapping
- Configure which code block language names invoke the renderer
- Works on desktop and mobile using native Obsidian theme variables

## Usage

Put any supported input inside a `dir` code block (customizable in settings).

### Reading step by step

Start with **Collapse all**, then use **Next step** to visit folders with children in depth-first order, skipping empty folders. Each step keeps only the current folder and its ancestors open. **Previous step** retraces the order back to all collapsed. Tree Block remembers the fold state of each block.

If you open another folder manually, stepping continues from the most recently opened folder (or the last open folder on reload).

### Flexible syntax

Works with [indentation](#indentation), [Markdown outlines](#markdown-outlines), and [pasted trees](#pasted-trees), on their own or combined in one block.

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
- **Rich text:** On by default; renders inline Markdown (`**bold**`, `*italic*`, `` `code` ``, `~~strike~~`, `==highlight==`) and LaTeX math (`$...$`, `$$...$$`) in labels.
- **Code block language names:** Comma-separated fence names, `dir` by default (e.g. `dir, tree, dirtree`).
- **Toolbar buttons:** Show or hide whole groups or individual buttons. All six individual switches start on. Hiding a group preserves its button choices. Changes apply immediately.
  - **Global buttons** (on by default): Expand all, Collapse all
  - **Level buttons** (off by default): Expand one level, Collapse one level
  - **Step buttons** (on by default): Previous step, Next step

## Installation

1. Search **Tree Block** in **Settings → Community plugins → Browse**, install and enable.
2. Or manually copy `manifest.json`, `main.js`, and `styles.css` from [Releases](https://github.com/sealeelike/obsidian-tree-block/releases) into `<vault>/.obsidian/plugins/tree-block/`, then enable it in **Settings → Community plugins**.

## License

[MIT](LICENSE) © 2026 Sea Lee.
