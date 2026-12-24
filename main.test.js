const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// Exercise the installed code without loading Obsidian or changing the plugin export.
const main = fs.readFileSync(path.join(__dirname, "main.js"), "utf8");
const notices = [];
const load = new Function("require", "module",
  `${main}\nreturn { copyPath, parseTree, languagesFrom, renderBlock, blockKey, fenceMap, fenceOrdinals, TreeBlockPlugin: module.exports };`);
const { copyPath, parseTree, languagesFrom, renderBlock, blockKey, fenceMap, fenceOrdinals, TreeBlockPlugin } = load(() => ({
  debounce(callback, delay) {
    let timer;
    const debounced = () => {
      clearTimeout(timer);
      timer = setTimeout(callback, delay);
    };
    debounced.cancel = () => clearTimeout(timer);
    return debounced;
  },
  setIcon(element, name) { element.dataset.icon = name; },
  Notice: class { constructor(message) { notices.push(message); } },
  Plugin: class {
    addChild(child) { return child; }
    registerMarkdownCodeBlockProcessor() {}
    addSettingTab() {}
  },
  PluginSettingTab: class {}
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
  appendChild(child) { child.parentElement = this; this.children.push(child); }
  replaceChildren(...children) {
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
  fire(type) {
    const event = { target: this, stopped: false, prevented: false,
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
    defaultView: { navigator: { clipboard: { writeText: async path => copied.push(path) } } } };
  const el = doc.createElement("div");
  const saves = [];
  const apply = renderBlock("root\n  branch\n    file\nother\n  leaf", el, ids => saves.push(ids));
  const settings = { defaultExpanded: false, lineOverflow: "truncate", showGlobalButtons: true, showLevelButtons: true };
  apply(settings);
  const root = el.children[0];
  const folders = root.querySelectorAll(".tb-folder");
  const tools = root.querySelectorAll(".tb-tool");
  const groups = root.querySelectorAll(".tb-tool-group");
  const state = () => folders.map(folder => folder.getAttribute("aria-expanded"));
  assert.deepEqual(state(), ["false", "false", "false"]);
  assert.equal(Object.values(root.listeners).flat().length, 3);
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
  apply({ ...settings, showGlobalButtons: false, showLevelButtons: false }, []);
  assert.equal(root.querySelectorAll(".tb-tools")[0].hidden, true);
  apply(settings, []);
  assert.deepEqual(root.querySelectorAll(".tb-tool"), tools);
  assert.deepEqual(root.querySelectorAll(".tb-tool-group"), groups);
  assert.equal(groups[0].hidden, false);
  assert.equal(groups[1].hidden, false);
});
