const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// Exercise the installed code without loading Obsidian or changing the plugin export.
const main = fs.readFileSync(path.join(__dirname, "main.js"), "utf8");
const notices = [];
const math = {
  loads: 0, renders: [], finishes: 0, load: async () => {}
};
const load = new Function("require", "module",
  `${main}\nreturn { renderLabel, DEFAULT_SETTINGS, copyPath, parseTree, languagesFrom, renderBlock, stepTargets, blockKey, fenceMap, fenceOrdinals, TreeBlockPlugin: module.exports };`);
const { renderLabel, DEFAULT_SETTINGS, copyPath, parseTree, languagesFrom, renderBlock, stepTargets, blockKey, fenceMap, fenceOrdinals, TreeBlockPlugin } = load(() => ({
  debounce(callback, delay) {
    let timer;
    const debounced = () => {
      clearTimeout(timer);
      timer = setTimeout(callback, delay);
    };
    debounced.cancel = () => clearTimeout(timer);
    return debounced;
  },
  async loadMathJax() { math.loads++; await math.load(); },
  renderMath(expr, display) {
    math.renders.push({ expr, display });
    const node = container().ownerDocument.createElement("mjx-container");
    node.textContent = "SVG and extra assistive MathML text";
    return node;
  },
  async finishRenderMath() { math.finishes++; },
  setIcon(element, name) { element.dataset.icon = name; },
  Notice: class { constructor(message) { notices.push(message); } },
  Plugin: class {
    addChild(child) { return child; }
    registerMarkdownCodeBlockProcessor() {}
    addSettingTab(tab) { this.tab = tab; }
  },
  MarkdownRenderChild: class { register() {} },
  PluginSettingTab: class {
    constructor(app, plugin) {
      this.plugin = plugin;
      this.containerEl = {
        rows: [], groups: [],
        empty() { this.rows = []; this.groups = []; },
        createDiv({ cls }) {
          const group = { className: cls, rows: this.rows };
          this.groups.push(group);
          return group;
        }
      };
    }
  },
  Setting: class {
    constructor(container) {
      container.rows.push(this);
      this.container = container;
      const doc = { createElement: tag => new TestElement(doc, tag) };
      this.nameEl = doc.createElement("div");
      this.nameEl.className = "setting-item-name";
    }
    setName(name) { this.name = name; this.nameEl.textContent = name; return this; }
    setDesc(desc) { this.desc = desc; return this; }
    setHeading() { this.heading = true; return this; }
    setClass(name) { this.className = name; return this; }
    addDropdown() { return this; }
    addText() { return this; }
    addToggle(setup) {
      setup({ setValue: value => { this.value = value; return this; } });
      return this;
    }
    onChange(change) { this.change = change; }
  }
}), {});

test("copyPath uses the Clipboard API and reports unavailable or denied clipboard access", async () => {
  const copied = [];
  assert.equal(await copyPath({ defaultView: { navigator: {
    clipboard: { writeText: async text => copied.push(text) }
  } } }, "root/file"), true);
  assert.deepEqual(copied, ["root/file"]);
  const before = notices.length;
  for (const doc of [
    { defaultView: { navigator: {} } },
    { defaultView: null },
    { defaultView: { navigator: { clipboard: {
      writeText: async () => { throw new Error("Permission denied"); }
    } } } }
  ]) {
    assert.equal(await copyPath(doc, "root/file"), false);
  }
  assert.equal(notices.length - before, 3);
  assert.match(notices.at(-1), /Clipboard access is unavailable/);
});

test("fresh settings collapse and truncate; saved values and language fallback win", async () => {
  const plugin = new TreeBlockPlugin();
  plugin.loadData = async () => null;
  await plugin.onload();
  assert.equal(plugin.settings.defaultExpanded, false);
  assert.equal(plugin.settings.lineOverflow, "truncate");
  assert.deepEqual(languagesFrom(" ,  "), ["dir"]);

  const saved = new TreeBlockPlugin();
  saved.loadData = async () => ({ settings: { defaultExpanded: true, lineOverflow: "wrap" } });
  await saved.onload();
  assert.equal(saved.settings.defaultExpanded, true);
  assert.equal(saved.settings.lineOverflow, "wrap");
});

function node(name, ...children) {
  return { name, children };
}

function check(input, ...roots) {
  assert.deepEqual(parseTree(input), roots);
}

test("spaces, tabs, blank lines, CRLF, skipped depths and multiple roots", () => {
  check("project/\r\n  src\r\n\r\n\t\tmain.js\r\n\tdocs/  \r\nother\r\n     deep",
    node("project/", node("src", node("main.js")), node("docs/")), node("other", node("deep")));
  check("\n\t\n│   |\n|\n>\n> >\n");
});

test("bullets and tasks remove only the bullet, retaining checkbox state", () => {
  check("- plan\n  * [ ] write\n    + [x] outline\n  - [X] review\n+ publish",
    node("plan", node("[ ] write", node("[x] outline")), node("[X] review")), node("publish"));
});

test("ordered item labels remain literal at the top level and inside lists", () => {
  check("1. Fundamental [p2]\n   a. idea\n   b) example\n2) Next\n   - follow up\n3. End",
    node("1. Fundamental [p2]", node("a. idea"), node("b) example")),
    node("2) Next", node("follow up")), node("3. End"));
});

test("all six heading levels, closing hashes, skipped levels, body and section resets", () => {
  check("# One\nintro\n  detail\n## Two ##\n### Three\n#### Four\n##### Five\n###### Six\nbody\n## Again\n#### Jump\n# End",
    node("One", node("intro", node("detail")),
      node("Two", node("Three", node("Four", node("Five", node("Six", node("body")))))),
      node("Again", node("Jump"))), node("End"));
});

test("flush quotes are siblings of lists; deeper and indented quotes nest", () => {
  check("# Notes\n- item\n> Quote\n>> Detail\n>>>Deep\n> > More\n> Next\n- another\n  > child\n  >> sub\nplain",
    node("Notes", node("item"), node("Quote", node("Detail", node("Deep")), node("More")),
      node("Next"), node("another", node("child", node("sub"))), node("plain")));
});

test("quotes can contain headings, indented lists and tree output", () => {
  check("> # Quoted\n> - list\n>   - [x] done\n> repo\n> ├── src\n> │   └── main.js\n> └── docs/\n> ## End\noutside",
    node("Quoted", node("list", node("[x] done")), node("repo", node("src", node("main.js")), node("docs/")),
      node("End")), node("outside"));
});

test("numbers, pipes, arrows and non-markers are preserved in labels", () => {
  const sentence = "Ubiquitous | (none) | The <system> shall <response>. ← [RE p33]";
  const title = "1. Fundamental [p2]";
  const lines = [sentence, "-> arrow", "=> arrow", "a > b | c 1. title", "| table | value |", "#tag", "####### text", "-flag", "C#"];
  check(lines.join("\n"), ...lines.map(name => node(name)));
  check(`# ${title}\n├── ${title}\n└── ${sentence}`, node(title, node(title), node(sentence)));
});

test("ASCII variants, guides, rootless trees, summary and ordinary names", () => {
  check("|-- a\n|\n|   +-- b\n|   \\-- c\n+-- d\n    --- e\n`-- f\n1 directory, 4 files",
    node("a", node("b"), node("c")), node("d", node("e")), node("f"));
  check("1 directory\n└── 2 directories\n    └── /\n2 directories, 1 file",
    node("1 directory", node("2 directories", node("/"))));
  check("├── first\n└── second", node("first"), node("second"));
  check("└── last\n# 2 directories\n- 1 directory", node("last"), node("2 directories", node("1 directory")));
});

test("headings, lists, ASCII, Unicode, indentation and different tree roots in one block", () => {
  check("# Project\n- sources\n  |-- app\n  |   └── main.js\n  \\-- lib/\n- notes\n  details\n## Releases\n1. Alpha\n+-- build\n    `-- index\n--- dist/\n2. Beta\n└── beta/\n# Next\n|-- one\n\\-- two",
    node("Project", node("sources", node("app", node("main.js")), node("lib/")), node("notes", node("details")),
      node("Releases", node("1. Alpha", node("build", node("index")), node("dist/")),
        node("2. Beta", node("beta/")))), node("Next", node("one"), node("two")));
  check("- root\n├── file\n└── empty/\n- next", node("root", node("file"), node("empty/")), node("next"));
});

test("SOE203-style plain root wraps exactly 136 descendants with original labels and guide depths", () => {
  const lines = ["SOE203", "│"];
  const expected = node("SOE203");
  for (let i = 1; i <= 8; i++) {
    const branch = node(`${i}. Fundamental [p${i + 1}]`);
    expected.children.push(branch);
    lines.push(`${i < 8 ? "├" : "└"}── ${branch.name}`);
    const guide = i < 8 ? "│   " : "    ";
    for (let j = 1; j <= 8; j++) {
      const leaf = node(`The <system> shall <response>. | ${i}.${j}`);
      const topic = node(`Topic ${j}`, leaf);
      branch.children.push(topic);
      lines.push(`${guide}${j < 8 ? "├" : "└"}── ${topic.name}`,
        `${guide}${j < 8 ? "│   " : "    "}└── ${leaf.name}`);
    }
  }
  check(lines.join("\n"), expected);
});

test("inline labels safely render basic and nested Markdown", () => {
  const cases = [
    ["**a**", "a", ["strong"]], ["__a__", "a", ["strong"]],
    ["*a*", "a", ["em"]], ["_a_", "a", ["em"]],
    ["***a***", "a", ["strong", "em"]], ["___a___", "a", ["strong", "em"]],
    ["`**literal**`", "**literal**", ["code"]],
    ["``code with ` backtick``", "code with ` backtick", ["code"]],
    ["~~a~~", "a", ["del"]], ["==a==", "a", ["mark"]],
    ["**bold and *italic* and `code`**", "bold and italic and code", ["strong", "em", "code"]],
    ["==**bold**==", "bold", ["mark", "strong"]],
    ["**bold *italic***", "bold italic", ["strong", "em"]],
    [String.raw`\*not italic\*`, "*not italic*", []],
    [String.raw`\_\`\~\=\\`, "_`~=\\", []],
    ["_italic_.", "italic.", ["em"]],
    ["**<img src=x onerror=alert(1)>**", "<img src=x onerror=alert(1)>", ["strong"]]
  ];
  function tags(el) {
    return el.children.flatMap(child => child.tagName === "#text" ? [] : [child.tagName, ...tags(child)]);
  }
  for (const [source, plain, expected] of cases) {
    const el = container();
    Object.defineProperty(el, "innerHTML", { set() { throw new Error("Unsafe HTML assignment"); } });
    renderLabel(el, source, true);
    assert.equal(el.textContent, plain, source);
    assert.deepEqual(tags(el), expected, source);
    renderLabel(el, source, false);
    assert.equal(el.textContent, source);
    assert.deepEqual(tags(el), []);
  }
  assert.doesNotMatch(main, /\.innerHTML\b|\bMarkdownRenderer\b/);
});

test("rich labels collect inline, display and nested math while preserving clean plain text", () => {
  const source = String.raw`**$x^2$** *$x$* and $$\sum_{i=1}^n i$$, $0$, \$x\$, ` + '`$x$`' + " and $5 - $10";
  const el = container();
  const jobs = [];
  const plain = renderLabel(el, source, true, jobs);
  assert.equal(plain, String.raw`$x^2$ $x$ and $$\sum_{i=1}^n i$$, $0$, $x$, $x$ and $5 - $10`);
  assert.equal(el.textContent, plain);
  assert.deepEqual(jobs.map(({ expr, display }) => ({ expr, display })), [
    { expr: "x^2", display: false }, { expr: "x", display: false },
    { expr: String.raw`\sum_{i=1}^n i`, display: true }, { expr: "0", display: false }
  ]);
  assert.deepEqual(jobs.map(({ span }) => span.dataset.mathDisplay), ["false", "false", "true", "false"]);
  assert.equal(el.querySelectorAll("code")[0].textContent, "$x$");
  for (const source of ["$ x$", "$x $", "$5 - $10", String.raw`\$x\$`, '`$x$`']) {
    const jobs = [];
    renderLabel(el, source, true, jobs);
    assert.equal(jobs.length, 0, source);
  }
});

test("MathJax hydrates detached labels without polluting tooltips or copied ancestor paths", async () => {
  math.loads = math.finishes = 0;
  math.renders = [];
  const el = container();
  const copied = [];
  el.ownerDocument.defaultView = { navigator: { clipboard: { writeText: async value => copied.push(value) } } };
  const apply = renderBlock("**$x^2$**\n  *$x$*\n    $$\\sum_{i=1}^n i$$", el, () => {});
  apply(DEFAULT_SETTINGS);
  for (let i = 0; i < 5; i++) await Promise.resolve();
  assert.equal(math.loads, 1);
  assert.equal(math.finishes, 1);
  assert.deepEqual(math.renders, [
    { expr: "x^2", display: false }, { expr: "x", display: false },
    { expr: String.raw`\sum_{i=1}^n i`, display: true }
  ]);
  const labels = el.querySelectorAll(".tb-name");
  assert.match(labels[0].textContent, /assistive/);
  assert.equal(labels[0].title, "$x^2$");
  el.querySelectorAll(".tb-copy")[1].fire("click");
  await Promise.resolve();
  assert.equal(copied.at(-1), "$x^2$/$x$");
  apply({ ...DEFAULT_SETTINGS, lineOverflow: "wrap" });
  apply(DEFAULT_SETTINGS);
  assert.equal(labels[0].title, "$x^2$");
  assert.equal(math.loads, 1, "overflow changes do not reload math");
});

test("non-math and disabled rich text never load MathJax", () => {
  const before = math.loads;
  renderBlock("**plain**\n  `$x$`\n  \\$x\\$\n  $5 - $10", container(), () => {})(DEFAULT_SETTINGS);
  const el = container();
  renderBlock("**$x$**", el, () => {})({ ...DEFAULT_SETTINGS, formatMarkdown: false });
  assert.equal(el.querySelectorAll(".tb-name")[0].textContent, "**$x$**");
  assert.equal(el.querySelectorAll(".tb-math").length, 0);
  assert.equal(math.loads, before);
});

test("disabling rich text cancels pending MathJax hydration, including an off/on race", async () => {
  const releases = [];
  math.load = () => new Promise(resolve => releases.push(resolve));
  math.renders = [];
  try {
    const el = container();
    const apply = renderBlock("$x$", el, () => {});
    apply(DEFAULT_SETTINGS);
    const stale = el.querySelectorAll(".tb-math")[0];
    apply({ ...DEFAULT_SETTINGS, formatMarkdown: false });
    releases[0]();
    for (let i = 0; i < 5; i++) await Promise.resolve();
    assert.equal(math.renders.length, 0);
    assert.equal(stale.textContent, "$x$");
    assert.equal(el.querySelectorAll(".tb-math").length, 0);
    apply(DEFAULT_SETTINGS);
    const second = el.querySelectorAll(".tb-math")[0];
    apply({ ...DEFAULT_SETTINGS, formatMarkdown: false });
    apply(DEFAULT_SETTINGS);
    releases[1]();
    for (let i = 0; i < 5; i++) await Promise.resolve();
    assert.equal(math.renders.length, 0);
    assert.equal(second.textContent, "$x$");
    releases[2]();
    for (let i = 0; i < 5; i++) await Promise.resolve();
    assert.deepEqual(math.renders, [{ expr: "x", display: false }]);
    assert.match(el.querySelectorAll(".tb-name")[0].textContent, /assistive/);
  } finally {
    math.load = async () => {};
  }
});

test("filenames, expressions, escapes and unmatched delimiters stay literal", () => {
  for (const source of ["my_file_name.py", "foo_bar_baz.ts", "test__case.js", "__init__.py", "__main__.py",
    "_private_.txt", "2 * 3 * 4", "*foo", "`bar", "** a**", "**a **", "~~ a~~", "==a =="]) {
    const el = container();
    renderLabel(el, source, true);
    assert.equal(el.textContent, source);
    assert.equal(el.children.every(child => child.tagName === "#text"), true, source);
  }
  const el = container();
  const adversarial = "**==~~*___".repeat(100) + "x";
  assert.doesNotThrow(() => renderLabel(el, adversarial, true));
});

test("live Markdown toggle updates labels, tooltips and copy paths without changing raw fold IDs", async () => {
  const plugin = new TreeBlockPlugin();
  plugin.loadData = async () => null;
  await plugin.onload();
  plugin.saveData = async () => {};
  const el = container();
  const copied = [];
  el.ownerDocument.defaultView = { navigator: { clipboard: { writeText: async value => copied.push(value) } } };
  plugin.process("**Parent**\n  **Child**\n    leaf", el, { sourcePath: "test.md", addChild() {} });
  const labels = el.querySelectorAll(".tb-name");
  const folders = el.querySelectorAll(".tb-folder");
  const copy = el.querySelectorAll(".tb-copy")[1];
  folders[0].fire("click");
  const saved = JSON.stringify(plugin.collapsed);
  assert.match(saved, /\*\*Child\*\*/);
  const state = folders.map(folder => folder.getAttribute("aria-expanded"));
  assert.equal(labels[1].title, "Child");
  copy.fire("click");
  await Promise.resolve();
  assert.equal(copied.at(-1), "Parent/Child");
  const originalNodes = [...labels[0].children];
  plugin.updateSettings({ showStepNext: false });
  assert.deepEqual(labels[0].children, originalNodes, "unrelated updates do not rebuild labels");
  assert.equal(plugin.tab.containerEl.rows.length, 0);
  plugin.tab.display();
  const toggle = plugin.tab.containerEl.rows.find(row => row.name === "Rich text");
  assert.equal(toggle.desc, "Render inline Markdown (bold, italic, code, strikethrough, highlight) and LaTeX math ($...$, $$...$$) in labels.");
  assert.equal(toggle.value, true);
  toggle.change(false);
  assert.equal(labels[1].title, "**Child**");
  assert.equal(labels[1].textContent, "**Child**");
  copy.fire("click");
  await Promise.resolve();
  assert.equal(copied.at(-1), "**Parent**/**Child**");
  plugin.updateSettings({ formatMarkdown: true, lineOverflow: "wrap" });
  assert.equal(labels[1].textContent, "Child");
  assert.equal(labels[1].attributes.title, undefined);
  plugin.updateSettings({ lineOverflow: "truncate" });
  assert.equal(labels[1].title, "Child");
  assert.equal(JSON.stringify(plugin.collapsed), saved);
  assert.deepEqual(folders.map(folder => folder.getAttribute("aria-expanded")), state);
  assert.deepEqual(el.querySelectorAll(".tb-name"), labels);
  await plugin.onunload();
});

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

test("debounced saves coalesce immediate state and serialize snapshots through unload flush", async () => {
  const plugin = new TreeBlockPlugin();
  plugin.loadData = async () => null;
  await plugin.onload();
  const writes = [];
  let release;
  plugin.saveData = data => {
    writes.push(data);
    return writes.length === 1 ? new Promise(resolve => { release = resolve; }) : Promise.resolve();
  };
  plugin.updateSettings({ showGlobalButtons: false });
  plugin.collapsed.key = ["first"];
  plugin.save();
  assert.equal(plugin.settings.showGlobalButtons, false);
  assert.equal(writes.length, 0);
  await wait(330);
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].collapsed.key, ["first"]);
  plugin.collapsed.key = [];
  plugin.save();
  const flushed = plugin.onunload();
  assert.equal(writes.length, 1, "unload must wait for the in-flight write");
  assert.deepEqual(writes[0].collapsed.key, ["first"], "snapshot must not mutate");
  release();
  await flushed;
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[1].collapsed.key, []);
  await wait(330);
  assert.equal(writes.length, 2, "unload cancels the pending timer");
});

test("cached fence ordinals preserve alias/custom namespaces, revisions and fallbacks", () => {
  const text = "```dir\na\n```\n> ~~~tree\nb\n~~~\n```custom\nc\n```\n```dirtree\nd\n```\n```custom";
  const key = (lineStart, fullText = text) => JSON.parse(blockKey({
    sourcePath: "note.md", getSectionInfo: () => ({ lineStart, text: fullText })
  }, {}, "a"));
  assert.deepEqual(key(0), ["note.md", "block", 1]);
  const cached = fenceMap("note.md", text);
  assert.deepEqual(key(3), ["note.md", "block", 2]);
  assert.deepEqual(key(9), ["note.md", "block", 3]);
  assert.deepEqual(key(12), ["note.md", "block:custom", 2]);
  assert.equal(fenceMap("note.md", text), cached);
  assert.deepEqual(key(10, "prefix\n" + text), ["note.md", "block", 3]);
  assert.notEqual(fenceMap("note.md", "prefix\n" + text), cached);
  assert.deepEqual(key(3, "```dir\nsection only"), ["note.md", "line", 3]);
  for (let i = 0; i < 40; i++) fenceMap(`note${i}`, text);
  assert.equal(fenceOrdinals.size, 32);
});

// Minimal bubbling DOM fixture: no external dependencies or Obsidian runtime.
class TestElement {
  constructor(doc, tag) {
    this.ownerDocument = doc;
    this.tagName = tag;
    this.children = [];
    this.dataset = {};
    this.attributes = {};
    this.listeners = {};
    this.className = "";
    this.hidden = false;
    this.classList = {
      contains: name => this.className.split(" ").includes(name),
      toggle: (name, on) => {
        const names = new Set(this.className.split(" ").filter(Boolean));
        if (on) names.add(name); else names.delete(name);
        this.className = [...names].join(" ");
      }
    };
  }
  get title() { return this.getAttribute("title") ?? ""; }
  set title(value) { this.setAttribute("title", value); }
  get textContent() { return (this._text || "") + this.children.map(child => child.textContent).join(""); }
  set textContent(value) { this.replaceChildren(); this._text = value; }
  appendChild(child) { child.parentElement = this; this.children.push(child); return child; }
  prepend(child) {
    this.children = this.children.filter(item => item !== child);
    child.parentElement = this;
    this.children.unshift(child);
  }
  replaceChildren(...children) {
    this._text = "";
    for (const child of this.children) child.parentElement = null;
    this.children = [];
    for (const child of children) this.appendChild(child);
  }
  setAttribute(name, value) { this.attributes[name] = value; }
  getAttribute(name) { return this.attributes[name] ?? null; }
  removeAttribute(name) { delete this.attributes[name]; }
  addEventListener(type, handler) { (this.listeners[type] ??= []).push(handler); }
  closest(selector) {
    if (selector === this.tagName || (selector[0] === "." && this.classList.contains(selector.slice(1)))) return this;
    return this.parentElement?.closest(selector);
  }
  querySelectorAll(selector) {
    return this.children.flatMap(child => [
      ...(child.closest(selector) === child ? [child] : []), ...child.querySelectorAll(selector)
    ]);
  }
  fire(type, properties = {}) {
    const event = { target: this, stopped: false, prevented: false, ...properties,
      stopPropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; } };
    for (let el = this; el && !event.stopped; el = el.parentElement) {
      for (const handler of el.listeners[type] || []) handler(event);
    }
    return event;
  }
}

test("block delegation preserves nested clicks, copy, all level actions, saved state and mounted tools", async () => {
  const copied = [];
  const doc = { createElement: tag => new TestElement(doc, tag),
    createTextNode: text => Object.assign(new TestElement(doc, "#text"), { textContent: text }),
    defaultView: { navigator: { clipboard: { writeText: async path => copied.push(path) } } } };
  const el = doc.createElement("div");
  const saves = [];
  const apply = renderBlock("root\n  branch\n    file\nother\n  leaf", el, ids => saves.push(ids));
  const settings = { ...DEFAULT_SETTINGS, showLevelButtons: true };
  apply(settings);
  const root = el.children[0];
  const folders = root.querySelectorAll(".tb-folder");
  const tools = root.querySelectorAll(".tb-tool");
  const groups = root.querySelectorAll(".tb-tool-group");
  const state = () => folders.map(folder => folder.getAttribute("aria-expanded"));
  assert.deepEqual(state(), ["false", "false", "false"]);
  assert.equal(Object.values(root.listeners).flat().length, 4);
  for (const control of [...folders, ...tools, ...root.querySelectorAll(".tb-copy")]) {
    assert.equal(Object.values(control.listeners).flat().length, 0);
  }
  tools[2].children[0].fire("click");
  assert.deepEqual(state(), ["true", "false", "true"]);
  tools[2].fire("click");
  assert.deepEqual(state(), ["true", "true", "true"]);
  tools[3].fire("click");
  assert.deepEqual(state(), ["true", "false", "true"]);
  tools[3].fire("click");
  assert.deepEqual(state(), ["false", "false", "false"]);
  tools[0].fire("click");
  assert.deepEqual(state(), ["true", "true", "true"]);
  tools[1].fire("click");
  assert.deepEqual(state(), ["false", "false", "false"]);
  const saved = saves.at(-1);
  folders[0].children[0].fire("click");
  assert.equal(state()[0], "true");
  apply(settings, saved);
  assert.deepEqual(state(), ["false", "false", "false"]);
  apply(settings, []);
  assert.deepEqual(state(), ["true", "true", "true"]);
  const copy = root.querySelectorAll(".tb-copy")[2];
  assert.equal(copy.children[0].fire("mousedown").prevented, true);
  assert.equal(copy.children[0].fire("pointerdown").stopped, true);
  copy.children[0].fire("click");
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(copied, ["root/branch/file"]);
  assert.equal(copy.dataset.result, "success");
  apply({ ...settings, showGlobalButtons: false }, []);
  assert.equal(groups[0].hidden, true);
  assert.equal(groups[1].hidden, false);
  apply({ ...settings, showGlobalButtons: false, showLevelButtons: false, showStepButtons: false }, []);
  assert.equal(root.querySelectorAll(".tb-tools")[0].hidden, true);
  apply(settings, []);
  assert.deepEqual(root.querySelectorAll(".tb-tool"), tools);
  assert.deepEqual(root.querySelectorAll(".tb-tool-group"), groups);
  assert.equal(groups[0].hidden, false);
  assert.equal(groups[1].hidden, false);
});

function container() {
  const doc = { createElement: tag => new TestElement(doc, tag),
    createTextNode: text => Object.assign(new TestElement(doc, "#text"), { textContent: text }) };
  return doc.createElement("div");
}

test("tooltips use aria-label for icon controls and title only for truncated names", async t => {
  const resets = [];
  t.mock.method(global, "setTimeout", callback => { resets.push(callback); return resets.length; });
  t.mock.method(global, "clearTimeout", () => {});
  const el = container();
  let denied = false;
  el.ownerDocument.defaultView = { navigator: { clipboard: { writeText: async () => {
    if (denied) throw new Error("Permission denied");
  } } } };
  const apply = renderBlock("**root**\n  file", el);
  apply(DEFAULT_SETTINGS);
  const controls = el.querySelectorAll(".tb-tool");
  assert.deepEqual(controls.map(control => control.getAttribute("aria-label")), [
    "Expand all", "Collapse all", "Expand one level", "Collapse one level", "Previous step", "Next step"
  ]);
  const copies = el.querySelectorAll(".tb-copy");
  const labels = el.querySelectorAll(".tb-name");
  const checkAttributes = () => {
    for (const control of [...controls, ...copies]) assert.equal(control.getAttribute("title"), null);
    for (const label of labels) assert.equal(label.getAttribute("aria-label"), null);
    const walk = element => {
      assert.ok(!(element.getAttribute("title") !== null && element.getAttribute("aria-label") !== null));
      for (const child of element.children) walk(child);
    };
    walk(el);
  };
  for (const copy of copies) assert.equal(copy.getAttribute("aria-label"), "Copy path");
  assert.deepEqual(labels.map(label => label.getAttribute("title")), ["root", "file"]);
  checkAttributes();
  for (const [failure, feedback, result] of [[false, "Copied", "success"], [true, "Copy failed", "error"]]) {
    denied = failure;
    copies[0].fire("click");
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(copies[0].getAttribute("aria-label"), feedback);
    assert.equal(copies[0].dataset.result, result);
    checkAttributes();
    resets.at(-1)();
    assert.equal(copies[0].getAttribute("aria-label"), "Copy path");
    assert.equal(copies[0].dataset.result, undefined);
    checkAttributes();
  }
  apply({ ...DEFAULT_SETTINGS, lineOverflow: "wrap" });
  for (const label of labels) assert.equal(label.getAttribute("title"), null);
  checkAttributes();
  apply({ ...DEFAULT_SETTINGS, formatMarkdown: false });
  assert.deepEqual(labels.map(label => label.getAttribute("title")), ["**root**", "file"]);
  checkAttributes();
});

function tree(source, settings = DEFAULT_SETTINGS) {
  const el = container();
  const saves = [];
  const apply = renderBlock(source, el, ids => saves.push(ids));
  apply(settings);
  const folders = el.querySelectorAll(".tb-folder");
  const tools = Object.fromEntries(el.querySelectorAll(".tb-tool").map(button => [button.getAttribute("aria-label"), button]));
  const click = name => tools[name].fire("click");
  const open = () => folders.flatMap((folder, i) => folder.getAttribute("aria-expanded") === "true" ? [i] : []);
  return { el, folders, tools, click, open, saves, apply };
}

test("saved open and closed folders preserve untouched folders while added and renamed folders use the default", () => {
  const original = tree("kept\n  leaf\nrenamed\n  leaf\nclosed\n  leaf");
  original.folders[0].fire("click");
  original.folders[1].fire("click");
  const saved = original.saves.at(-1);
  assert.equal(saved.open.length, 2);
  assert.equal(saved.closed.length, 1);
  const edited = tree("added\n  leaf\nkept\n  leaf\nnew name\n  leaf\nclosed\n  leaf");
  edited.apply(DEFAULT_SETTINGS, saved);
  assert.deepEqual(edited.open(), [1]);
  const reloaded = tree("kept\n  leaf\nrenamed\n  leaf\nclosed\n  leaf");
  reloaded.apply(DEFAULT_SETTINGS, saved);
  assert.deepEqual(reloaded.open(), [0, 1]);
});

test("new blocks at a stale block key use defaultExpanded for new and legacy saved states", async () => {
  const ctx = { sourcePath: "note.md", getSectionInfo: () => ({ lineStart: 0, text: "```dir\nnew\n  leaf\n```" }), addChild() {} };
  const source = "new\n  leaf\nother\n  leaf";
  const key = blockKey(ctx, container(), source);
  for (const saved of [{ open: ["old"], closed: [] }, ["old"]]) {
    const plugin = new TreeBlockPlugin();
    plugin.loadData = async () => ({ settings: { defaultExpanded: false }, collapsed: { [key]: saved } });
    await plugin.onload();
    const el = container();
    plugin.process(source, el, ctx);
    assert.deepEqual(el.querySelectorAll(".tb-folder").map(folder => folder.getAttribute("aria-expanded")), ["false", "false"]);
    await plugin.onunload();
  }
});

test("Expand all and Collapse all persist every folder against the opposite default", () => {
  for (const defaultExpanded of [false, true]) {
    const settings = { ...DEFAULT_SETTINGS, defaultExpanded };
    const current = tree(design, settings);
    current.click(defaultExpanded ? "Collapse all" : "Expand all");
    const saved = current.saves.at(-1);
    assert.equal(saved.open.length, defaultExpanded ? 0 : current.folders.length);
    assert.equal(saved.closed.length, defaultExpanded ? current.folders.length : 0);
    const reloaded = tree(design, settings);
    reloaded.apply(settings, saved);
    assert.deepEqual(reloaded.open(), defaultExpanded ? [] : current.folders.map((_, i) => i));
  }
});

test("legacy matching collapsed arrays restore closed and implicitly open folders", () => {
  const original = tree(design, { ...DEFAULT_SETTINGS, defaultExpanded: true });
  original.folders[1].fire("click");
  const legacy = original.saves.at(-1).closed;
  assert.equal(legacy.length, 1);
  const reloaded = tree(design);
  reloaded.apply(DEFAULT_SETTINGS, legacy);
  assert.deepEqual(reloaded.open(), [0, 2, 3, 4, 5]);
  reloaded.apply(DEFAULT_SETTINGS, []);
  assert.deepEqual(reloaded.open(), [0, 1, 2, 3, 4, 5]);
});

test("styles use MathJax class selectors and no custom-element type selectors", () => {
  const css = fs.readFileSync(path.join(__dirname, "styles.css"), "utf8");
  assert.ok(css.includes('.tb-root .tb-name .tb-math .MathJax {'));
  assert.ok(css.includes('.tb-root .tb-name .tb-math[data-math-display="true"] .MathJax {'));
  const selectors = css.replace(/\/\*[\s\S]*?\*\//g, "").match(/[^{}]+(?=\{)/g);
  for (const selector of selectors.filter(selector => !selector.trimStart().startsWith("@"))) {
    assert.doesNotMatch(selector, /(?:^|[\s>+~,(])[a-z][a-z0-9]*-[a-z0-9-]+/i);
  }
});

const design = `Design Concepts
  Design in the SE context
    Software design basics
      Abstraction
      Empty folder/
    Design process
      Requirements
    Design principles
      Modularity
  Quality control
    Reviews`;

test("ArrowRight and ArrowLeft match step buttons, including collapse-all at -1", () => {
  const keyboard = tree(design), buttons = tree(design);
  const root = keyboard.el.children[0];
  for (const [key, action] of [["ArrowRight", "Next step"], ["ArrowLeft", "Previous step"]]) {
    for (let i = 0; i < keyboard.folders.length; i++) {
      const event = root.fire("keydown", { key });
      buttons.click(action);
      assert.equal(event.prevented, true);
      assert.equal(event.stopped, true);
      assert.deepEqual(keyboard.open(), buttons.open());
      assert.deepEqual(keyboard.saves, buttons.saves);
    }
  }
  assert.deepEqual(keyboard.open(), []);
});

test("boundary arrows are consumed without changing folds or saving", () => {
  for (const source of [design, "", "file"]) {
    for (const key of ["ArrowLeft", "ArrowRight"]) {
      const current = tree(source);
      if (key === "ArrowRight" && current.folders.length) current.click("Expand all");
      const before = current.open(), saves = current.saves.length;
      const event = current.el.children[0].fire("keydown", { key });
      assert.equal(event.prevented, true);
      assert.equal(event.stopped, true);
      assert.deepEqual(current.open(), before);
      assert.equal(current.saves.length, saves);
    }
  }
});

test("modified arrows and unrelated keys are ignored", () => {
  const current = tree(design);
  current.click("Next step");
  const before = current.open(), saves = current.saves.length;
  for (const key of ["ArrowLeft", "ArrowRight"]) {
    for (const modifier of ["ctrlKey", "metaKey", "altKey", "shiftKey"]) {
      const event = current.el.children[0].fire("keydown", { key, [modifier]: true });
      assert.equal(event.prevented, false);
      assert.equal(event.stopped, false);
    }
  }
  const event = current.el.children[0].fire("keydown", { key: "ArrowDown" });
  assert.equal(event.prevented, false);
  assert.equal(event.stopped, false);
  assert.deepEqual(current.open(), before);
  assert.equal(current.saves.length, saves);
});

test("button and row clicks focus root without scrolling while preserving text selection", () => {
  const { el, folders, tools } = tree(design);
  const root = el.children[0], focused = [];
  root.focus = options => focused.push(options);
  assert.equal(root.tabIndex, -1);
  const button = folders[0].children[0];
  const row = root.querySelectorAll(".tb-entry").find(entry => entry.tagName !== "button");
  for (const target of [button, row, tools["Previous step"]]) {
    for (const type of ["pointerdown", "mousedown", "click"]) {
      const before = focused.length;
      const event = target.fire(type);
      assert.equal(event.stopped, true);
      assert.equal(event.prevented, type === "mousedown" && target !== row);
      assert.equal(focused.length - before, type === "click" || (type === "mousedown" && target !== row) ? 1 : 0);
    }
  }
  assert.ok(focused.every(options => options.preventScroll === true && Object.keys(options).length === 1));
  root.ownerDocument.getSelection = () => ({ toString: () => "selected text" });
  const before = focused.length;
  const event = row.fire("click");
  assert.equal(event.stopped, true);
  assert.equal(event.prevented, false);
  assert.equal(focused.length, before);
});

test("Next step and Previous step follow Design Concepts depth-first, saving and scrolling only to active rows", () => {
  const { folders, tools, click, open, saves, apply } = tree(design);
  const previous = tools["Previous step"], next = tools["Next step"];
  assert.equal(previous.children[0].dataset.icon, "step-back");
  assert.equal(next.children[0].dataset.icon, "step-forward");
  assert.deepEqual(folders.map(f => f.querySelectorAll(".tb-name")[0].textContent), [
    "Design Concepts", "Design in the SE context", "Software design basics", "Design process",
    "Design principles", "Quality control"
  ]);
  const scrolled = [];
  folders.forEach((folder, i) => {
    folder.parentElement.scrollIntoView = options => scrolled.push([i, options]);
  });
  const states = [[], [0], [0, 1], [0, 1, 2], [0, 1, 3], [0, 1, 4], [0, 5]];
  function check(index) {
    assert.deepEqual(open(), states[index]);
    assert.equal(previous.disabled, index === 0);
    assert.equal(next.disabled, index === states.length - 1);
    if (index) assert.deepEqual(scrolled.shift(), [index - 1, { block: "nearest" }]);
    assert.deepEqual(scrolled, []);
  }
  check(0);
  click("Previous step");
  assert.equal(saves.length, 0);
  for (let i = 1; i < states.length; i++) {
    click("Next step");
    check(i);
    assert.equal(saves.at(-1).closed.length, folders.length - states[i].length);
    assert.equal(saves.at(-1).open.length, states[i].length);
  }
  click("Next step");
  assert.equal(saves.length, 6);
  for (let i = states.length - 2; i >= 0; i--) {
    click("Previous step");
    check(i);
  }
  assert.equal(saves.length, 12);
  apply(DEFAULT_SETTINGS, saves[4]);
  assert.deepEqual(open(), [0, 1, 4]);
  click("Next step");
  check(6);
});

test("step focus follows Next/Previous step and clears at all-collapsed without being saved", () => {
  const { el, folders, click, saves } = tree(design);
  const groups = el.querySelectorAll(".tb-children");
  assert.equal(groups.length, folders.length);
  const focused = () => groups.flatMap((group, i) => group.classList.contains("tb-step-focus") ? [i] : []);
  assert.deepEqual(focused(), []);
  for (let i = 0; i < groups.length; i++) {
    click("Next step");
    assert.deepEqual(focused(), [i]);
    assert.equal(groups[i].hidden, false);
  }
  for (let i = groups.length - 2; i >= 0; i--) {
    click("Previous step");
    assert.deepEqual(focused(), [i]);
  }
  click("Previous step");
  assert.deepEqual(focused(), []);
  assert.ok(groups.every(group => group.hidden));
  assert.ok(saves.every(state => Object.keys(state).sort().join() === "closed,open" &&
    [...state.open, ...state.closed].every(id => typeof id === "string" && !id.includes("tb-step-focus"))));
});

test("all non-step fold actions clear step focus, including manual nested-icon toggles", () => {
  for (const action of ["Expand all", "Collapse all", "Expand one level", "Collapse one level", "manual"]) {
    const { el, folders, tools, click } = tree(design, { ...DEFAULT_SETTINGS, showLevelButtons: true });
    click("Next step");
    click("Next step");
    assert.equal(el.querySelectorAll(".tb-step-focus").length, 1, action);
    if (action === "manual") folders[1].children[0].fire("click");
    else {
      assert.equal(tools[action].disabled, false, action);
      click(action);
    }
    assert.equal(el.querySelectorAll(".tb-step-focus").length, 0, action);
    click(tools["Next step"].disabled ? "Previous step" : "Next step");
    assert.equal(el.querySelectorAll(".tb-step-focus").length, 1, `${action}: stepping resumes`);
  }
});

test("manual sibling opens anchor both step directions after the most recently opened folder", () => {
  for (const direction of ["Next step", "Previous step"]) {
    const { folders, click, open } = tree(design);
    folders[0].fire("click");
    folders[1].fire("click");
    folders[3].fire("click");
    folders[4].fire("click");
    assert.deepEqual(open(), [0, 1, 3, 4]);
    click(direction);
    assert.deepEqual(open(), direction === "Next step" ? [0, 5] : [0, 1, 3]);
  }
});

test("opening an upper sibling after a lower sibling continues from the upper anchor", () => {
  const { folders, click, open } = tree(design);
  folders[0].fire("click");
  folders[5].fire("click");
  folders[1].fire("click");
  assert.deepEqual(open(), [0, 1, 5]);
  click("Next step");
  assert.deepEqual(open(), [0, 1, 2]);
});

test("collapsing the anchor or its ancestor falls back to its open parent", () => {
  for (const collapsed of [1, 3]) {
    const { folders, click, open } = tree(design);
    folders[0].fire("click");
    folders[5].fire("click");
    folders[1].fire("click");
    folders[3].fire("click");
    folders[collapsed].fire("click");
    click("Next step");
    assert.deepEqual(open(), collapsed === 1 ? [0, 1] : [0, 1, 2]);
  }
});

test("collapsing an anchored root falls back to the last visible open folder", () => {
  const { folders, click, open } = tree(design + "\nOther\n  File");
  folders[0].fire("click");
  folders[1].fire("click");
  folders[6].fire("click");
  folders[6].fire("click");
  click("Next step");
  assert.deepEqual(open(), [0, 1, 2]);
});

test("fresh non-canonical saved folds and default expansion fall back to the last visible open folder", () => {
  const saved = tree(design);
  saved.folders[0].fire("click");
  saved.folders[1].fire("click");
  saved.folders[5].fire("click");
  saved.folders[3].fire("click");
  const fresh = tree(design);
  fresh.apply(DEFAULT_SETTINGS, saved.saves.at(-1));
  assert.deepEqual(fresh.open(), [0, 1, 3, 5]);
  assert.equal(fresh.tools["Next step"].disabled, true);
  fresh.click("Previous step");
  assert.deepEqual(fresh.open(), [0, 1, 4]);

  const expanded = tree(design, { ...DEFAULT_SETTINGS, defaultExpanded: true });
  assert.equal(expanded.tools["Next step"].disabled, true);
  expanded.click("Previous step");
  assert.deepEqual(expanded.open(), [0, 1, 4]);
});

test("global and level folds clear the anchor and resume from the last visible open folder", () => {
  const { folders, tools, click, open } = tree(design + "\nOther\n  File", {
    ...DEFAULT_SETTINGS, showLevelButtons: true
  });
  folders[0].fire("click");
  folders[1].fire("click");
  click("Expand all");
  assert.equal(tools["Next step"].disabled, true);
  click("Previous step");
  assert.deepEqual(open(), [0, 5]);
  click("Collapse all");
  assert.deepEqual(open(), []);
  assert.equal(tools["Previous step"].disabled, true);
  assert.equal(tools["Next step"].disabled, false);
  click("Next step");
  assert.deepEqual(open(), [0]);
  click("Expand one level");
  assert.deepEqual(open(), [0, 6]);
  assert.equal(tools["Next step"].disabled, true);
  folders[1].fire("click");
  click("Expand one level");
  assert.deepEqual(open(), [0, 1, 5, 6]);
  assert.equal(tools["Next step"].disabled, true);
  folders[1].fire("click");
  folders[1].fire("click");
  click("Collapse one level");
  assert.deepEqual(open(), [0, 6]);
  click("Previous step");
  assert.deepEqual(open(), [0, 5]);
});

test("stepTargets uses valid anchors, falls back for closed or hidden anchors, and handles empty trees", () => {
  const root = { parent: null, group: { hidden: false } };
  const a = { parent: root, group: { hidden: false } };
  const child = { parent: a, group: { hidden: true } };
  const b = { parent: root, group: { hidden: false } };
  const folders = [root, a, child, b];
  assert.deepEqual(stepTargets(folders, b), { previous: 2, next: null });
  assert.deepEqual(stepTargets(folders, a), { previous: 0, next: 2 });
  assert.deepEqual(stepTargets(folders, child), { previous: 2, next: null });
  assert.deepEqual(stepTargets(folders, null), { previous: 2, next: null });
  a.group.hidden = true;
  child.group.hidden = false;
  assert.deepEqual(stepTargets(folders, child), { previous: 2, next: null });
  folders.forEach(folder => { folder.group.hidden = false; });
  assert.deepEqual(stepTargets(folders, null), { previous: folders.length - 2, next: null });
  folders.forEach(folder => { folder.group.hidden = true; });
  assert.deepEqual(stepTargets(folders, null), { previous: null, next: 0 });
  assert.deepEqual(stepTargets([], null), { previous: null, next: null });
});

test("stepTargets ignores open descendants beneath collapsed ancestors", () => {
  const { folders, tools, click, open } = tree(design);
  click("Expand all");
  folders[0].fire("click");
  assert.deepEqual(open(), [1, 2, 3, 4, 5]);
  assert.equal(tools["Previous step"].disabled, true);
  assert.equal(tools["Next step"].disabled, false);
  click("Previous step");
  assert.deepEqual(open(), [1, 2, 3, 4, 5]);
  click("Next step");
  assert.deepEqual(open(), [0]);
});

test("step controls are disabled without branches, including empty directories", () => {
  for (const source of ["", "empty/\nfile"]) {
    const { tools } = tree(source);
    assert.equal(tools["Previous step"].disabled, true);
    assert.equal(tools["Next step"].disabled, true);
  }
});

const groupKeys = ["showGlobalButtons", "showLevelButtons", "showStepButtons"];
const buttonKeys = ["showExpandAll", "showCollapseAll", "showExpandLevel", "showCollapseLevel", "showStepPrev", "showStepNext"];
const titles = ["Expand all", "Collapse all", "Expand one level", "Collapse one level", "Previous step", "Next step"];

test("toolbar hides empty groups and shows dividers only between visible groups for all 512 settings combinations", () => {
  const { el, apply } = tree(design);
  const toolbar = el.querySelectorAll(".tb-tools")[0];
  const groups = el.querySelectorAll(".tb-tool-group");
  const controls = el.querySelectorAll(".tb-tool");
  const dividers = el.querySelectorAll(".tb-divider");
  assert.deepEqual(controls.map(c => c.getAttribute("aria-label")), titles);
  const keys = [...groupKeys, ...buttonKeys];
  assert.deepEqual(groupKeys.map(key => DEFAULT_SETTINGS[key]), [true, false, true]);
  for (const key of buttonKeys) assert.equal(DEFAULT_SETTINGS[key], true);
  for (let mask = 0; mask < 2 ** keys.length; mask++) {
    const settings = Object.fromEntries(keys.map((key, i) => [key, !!(mask & (1 << i))]));
    apply({ ...DEFAULT_SETTINGS, ...settings });
    const visible = buttonKeys.map((key, i) => settings[key] && settings[groupKeys[Math.floor(i / 2)]]);
    const nonempty = groupKeys.map((_, i) => visible[2 * i] || visible[2 * i + 1]);
    assert.deepEqual(controls.map(c => !c.hidden), visible);
    assert.deepEqual(groups.map(g => !g.hidden), nonempty);
    assert.equal(toolbar.hidden, !visible.some(Boolean));
    assert.deepEqual(dividers.map(d => !d.hidden), [nonempty[0] && nonempty[1], nonempty[2] && (nonempty[0] || nonempty[1])]);
  }
});

test("legacy toolbar settings migrate without overriding explicit group choices or saved folds", async () => {
  const collapsed = { note: ["root"] };
  for (const [settings, expected] of [
    [{ showToolbar: false }, [false, false, false]],
    [{ showToolbar: false, showGlobalButtons: true, showStepButtons: true }, [true, false, true]],
    [{ showToolbar: true, showLevelButtons: false }, [true, false, true]],
    [{ showGlobalButtons: false, showLevelButtons: true }, [false, true, true]]
  ]) {
    const plugin = new TreeBlockPlugin();
    plugin.loadData = async () => ({ settings, collapsed });
    await plugin.onload();
    assert.equal("showToolbar" in plugin.settings, false);
    assert.deepEqual(groupKeys.map(key => plugin.settings[key]), expected);
    for (const key of buttonKeys) assert.equal(plugin.settings[key], true);
    assert.deepEqual(plugin.collapsed, collapsed);
  }
});

test("settings tab toggles refresh every mounted toolbar, retain button choices and persist step state together", async () => {
  const plugin = new TreeBlockPlugin();
  plugin.loadData = async () => null;
  const writes = [];
  plugin.saveData = async data => writes.push(data);
  await plugin.onload();
  const blocks = [container(), container()];
  blocks.forEach((el, i) => plugin.process(design, el, { sourcePath: `${i}.md`, addChild() {} }));
  const tab = plugin.tab;
  tab.display();
  const row = name => tab.containerEl.rows.find(item => item.name === name);
  assert.ok(row("Toolbar buttons").heading);
  assert.equal(row("Level buttons").value, false);
  assert.equal(row("Expand one level"), undefined);
  assert.equal(row("Collapse one level"), undefined);
  const checkVisible = expected => {
    for (const el of blocks) {
      assert.deepEqual(el.querySelectorAll(".tb-tool").filter(button => !button.hidden).map(button => button.getAttribute("aria-label")), expected);
    }
  };
  checkVisible(["Expand all", "Collapse all", "Previous step", "Next step"]);
  row("Level buttons").change(true);
  checkVisible(titles);
  assert.deepEqual(tab.containerEl.rows.filter(item => item.change).map(item => item.name), [
    "Rich text", "Global buttons", ...titles.slice(0, 2), "Level buttons", ...titles.slice(2, 4), "Step buttons", ...titles.slice(4)
  ]);
  assert.equal(tab.containerEl.groups.length, 3);
  const icons = ["unfold-vertical", "fold-vertical", "square-plus", "square-minus", "step-back", "step-forward"];
  titles.forEach((name, i) => {
    const setting = row(name);
    assert.equal(setting.container, tab.containerEl.groups[Math.floor(i / 2)]);
    assert.equal(setting.container.className, "tb-setting-group");
    assert.equal(setting.nameEl.textContent, name);
    assert.equal(setting.nameEl.children[0].className, "tb-setting-icon");
    assert.equal(setting.nameEl.children[0].dataset.icon, icons[i]);
  });
  blocks[0].querySelectorAll(".tb-tool")[5].fire("click");
  row("Next step").change(false);
  checkVisible(titles.slice(0, 5));
  row("Step buttons").change(false);
  assert.equal(row("Previous step"), undefined);
  assert.equal(row("Next step"), undefined);
  checkVisible(titles.slice(0, 4));
  row("Step buttons").change(true);
  assert.equal(row("Next step").value, false);
  checkVisible(titles.slice(0, 5));
  assert.deepEqual(blocks.map(el => el.querySelectorAll(".tb-folder")[0].getAttribute("aria-expanded")), ["true", "false"]);
  assert.equal(writes.length, 0);
  await plugin.onunload();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].settings.showStepNext, false);
  assert.equal(Object.values(writes[0].collapsed)[0].closed.length, 5);
  assert.equal(Object.values(writes[0].collapsed)[0].open.length, 1);
});
