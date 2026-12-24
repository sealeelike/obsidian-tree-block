const {
  MarkdownPreviewRenderer, MarkdownRenderChild, Notice, Plugin, PluginSettingTab, Setting, setIcon, debounce
} = require("obsidian");

const DEFAULT_SETTINGS = {
  defaultExpanded: false,
  lineOverflow: "truncate",
  showGlobalButtons: true,
  showLevelButtons: true,
  languages: "dir"
};

function languagesFrom(value) {
  const names = value.split(",").map(name => name.trim().toLowerCase()).filter(Boolean);
  return names.length ? [...new Set(names)] : [DEFAULT_SETTINGS.languages];
}

function parseTreeLine(raw, afterConnector) {
  let text = raw.trimEnd();
  const columns = prefix => prefix.replace(/\t/g, "  ").length;
  // Keep indentation on each side of a quote separate: `  > x` and `>   x`
  // belong to different outlines. One space after each > is optional padding.
  const indents = [];
  let quote;
  while ((quote = text.match(/^([ \t]*)>[ \t]?/))) {
    indents.push(columns(quote[1]));
    text = text.slice(quote[0].length);
  }
  if (/^[\s│|]*$/.test(text)) return null;

  const connector = text.match(/^([ \t│|]*?)(?:[├└]─+|[|`+\\]--+|---+(?=\s))/);
  const prefix = connector ? connector[1] : text.match(/^[ \t]*/)[0];
  indents.push(columns(prefix));
  text = text.slice(connector ? connector[0].length : prefix.length).trimStart();
  if (!text) return null;
  if (afterConnector && !connector && /^\d+ director(?:y|ies)(?:, \d+ files?)?$/.test(text)) return null;

  // A connector already introduces a complete label. Elsewhere strip only
  // structural markers, keeping ordered titles and task states in the name.
  const heading = !connector && text.match(/^(#{1,6})\s+(.+)$/);
  let name = text;
  if (heading) name = heading[2].replace(/\s+#+$/, "");
  else if (!connector) name = text.replace(/^[-*+]\s+/, "");
  return { name, indents, heading: heading ? heading[1].length : 0, connector: !!connector };
}

function isParentLine(parent, line) {
  const a = parent.indents, b = line.indents;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return a[i] < b[i];
  }
  if (a.length !== b.length) {
    // A flush blockquote starts a new block, but another > inside a quote
    // deepens it. Indenting before the first > can nest it under any entry.
    return a.length < b.length && (a.length > 1 || !!parent.heading);
  }
  // At equal margins, headings own their body and deeper headings. A pasted
  // tree can start flush with its root anywhere, not just on the second line.
  if (parent.heading) return !line.heading || parent.heading < line.heading;
  return !parent.connector && line.connector;
}

function parseTree(source) {
  const roots = [];
  const stack = [];
  let afterConnector = false;
  for (const raw of source.split(/\r?\n/)) {
    const line = parseTreeLine(raw, afterConnector);
    if (!line) continue;
    afterConnector = line.connector;

    while (stack.length && !isParentLine(stack[stack.length - 1], line)) stack.pop();
    const siblings = stack.length ? stack[stack.length - 1].children : roots;
    const children = [];
    siblings.push({ name: line.name, children });
    stack.push({ ...line, children });
  }
  return roots;
}

function append(parent, tag, className, text) {
  const element = parent.ownerDocument.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  parent.appendChild(element);
  return element;
}

function icon(parent, className, name) {
  const span = append(parent, "span", className);
  span.setAttribute("aria-hidden", "true");
  if (name) setIcon(span, name);
  return span;
}

function button(parent, className, onClick, actions) {
  const control = append(parent, "button", className);
  control.type = "button";
  actions.set(control, onClick);
  return control;
}

async function copyPath(doc, path) {
  try {
    await doc.defaultView.navigator.clipboard.writeText(path);
    return true;
  } catch {
    new Notice("Tree Block: could not copy path. Clipboard access is unavailable.");
    return false;
  }
}

function addCopyButton(row, path, actions) {
  let reset;
  const copy = button(row, "tb-copy", async () => {
    const ok = await copyPath(row.ownerDocument, path);
    clearTimeout(reset);
    setIcon(symbol, ok ? "check" : "x");
    copy.title = ok ? "Copied" : "Copy failed";
    copy.dataset.result = ok ? "success" : "error";
    reset = setTimeout(() => {
      setIcon(symbol, "copy");
      copy.title = "Copy path";
      delete copy.dataset.result;
    }, 1200);
  }, actions);
  copy.title = "Copy path";
  copy.setAttribute("aria-label", "Copy path");
  const symbol = icon(copy, "tb-symbol", "copy");
  append(copy, "span", "tb-copy-label", "Copy path");
}

function setExpanded(folder, expanded) {
  const state = String(expanded);
  if (folder.toggle.getAttribute("aria-expanded") === state) return;
  folder.group.hidden = !expanded;
  folder.toggle.setAttribute("aria-expanded", state);
  setIcon(folder.symbol, expanded ? "folder-open" : "folder-closed");
}

function levelTargets(folders, expand) {
  let depth = expand ? Infinity : -1;
  const candidates = [];
  // Folders are stored parent-first. Snapshot visibility before opening or
  // closing anything so one click cannot cascade into newly exposed levels.
  for (const folder of folders) {
    const parent = folder.parent;
    folder.visible = !parent || (parent.visible && !parent.group.hidden);
    if (!folder.visible || folder.group.hidden !== expand) continue;
    candidates.push(folder);
    depth = expand ? Math.min(depth, folder.depth) : Math.max(depth, folder.depth);
  }
  return candidates.filter(folder => folder.depth === depth);
}

// Keep only the latest source revision of at most 32 notes.
const fenceOrdinals = new Map();

function fenceMap(sourcePath, text) {
  const cached = fenceOrdinals.get(sourcePath);
  if (cached?.text === text) return cached.ordinals;
  const counts = new Map();
  const ordinals = new Map();
  text.split("\n").forEach((line, index) => {
    const language = line.match(/^\s*(?:>\s*)*(?:`{3,}|~{3,})\s*(\S+)/)?.[1].toLowerCase();
    if (!language) return;
    const scope = ["tree", "dir", "dirtree"].includes(language) ? "block" : `block:${language}`;
    const ordinal = (counts.get(scope) || 0) + 1;
    counts.set(scope, ordinal);
    ordinals.set(index, [scope, ordinal]);
  });
  fenceOrdinals.delete(sourcePath);
  fenceOrdinals.set(sourcePath, { text, ordinals });
  if (fenceOrdinals.size > 32) fenceOrdinals.delete(fenceOrdinals.keys().next().value);
  return ordinals;
}

function blockKey(ctx, el, source) {
  const section = ctx.getSectionInfo?.(el);
  if (Number.isInteger(section?.lineStart) && section.lineStart >= 0) {
    // A block ordinal survives edits to the note above the tree. Some
    // renderers provide only the current section, not the full note.
    // Preserve the original namespace and fallback for section-only renderers.
    const ordinal = typeof section.text === "string"
      ? fenceMap(ctx.sourcePath, section.text).get(section.lineStart) : null;
    if (ordinal) return JSON.stringify([ctx.sourcePath, ...ordinal]);
    return JSON.stringify([ctx.sourcePath, "line", section.lineStart]);
  }
  // Embeds can lack section information. Avoid saving the full source.
  let hash = 0;
  for (const char of source.trim().replace(/\s+/g, " ")) {
    hash = (Math.imul(hash, 31) + char.codePointAt(0)) | 0;
  }
  return JSON.stringify([ctx.sourcePath, "source", hash]);
}

function renderBlock(source, el, saveCollapsed) {
  el.replaceChildren();
  const root = append(el, "div", "tb-root");
  const actions = new WeakMap();
  // Three listeners per block, including Live Preview cursor suppression.
  for (const type of ["pointerdown", "mousedown", "click"]) {
    root.addEventListener(type, event => {
      const control = event.target.closest?.("button");
      if (!control || !actions.has(control)) return;
      event.stopPropagation();
      if (type === "mousedown") event.preventDefault();
      if (type === "click" && !control.disabled) actions.get(control)();
    });
  }
  const header = append(root, "div", "tb-header");
  append(header, "span", "tb-title", "Directory tree");
  const tools = append(header, "div", "tb-tools");
  const globalTools = append(tools, "div", "tb-tool-group");
  const levelTools = append(tools, "div", "tb-tool-group tb-level-tools");
  const body = append(root, "div", "tb-body");
  const folders = [];

  function changed() {
    updateTools();
    saveCollapsed(folders.filter(f => f.group.hidden).map(f => f.id));
  }

  function tool(title, symbol, expand, singleLevel) {
    const control = button(singleLevel ? levelTools : globalTools, "tb-tool", () => {
      const targets = singleLevel ? levelTargets(folders, expand) : folders;
      for (const folder of targets) setExpanded(folder, expand);
      changed();
    }, actions);
    control.title = title;
    control.setAttribute("aria-label", title);
    icon(control, "tb-symbol", symbol);
    return control;
  }

  const expandAll = tool("Expand all", "unfold-vertical", true, false);
  const collapseAll = tool("Collapse all", "fold-vertical", false, false);
  const expandNext = tool("Expand next level", "square-plus", true, true);
  const collapseOne = tool("Collapse one level", "square-minus", false, true);

  function updateTools() {
    expandAll.disabled = expandNext.disabled = !folders.some(f => f.group.hidden);
    collapseAll.disabled = !folders.some(f => !f.group.hidden);
    collapseOne.disabled = !folders.some(f => !f.parent && !f.group.hidden);
  }

  function renderNodes(nodes, list, parent, prefix) {
    list.setAttribute("role", "list");
    const occurrences = new Map();
    let total = 0;
    for (const node of nodes) {
      const branch = node.children.length > 0;
      const directory = branch || node.name.endsWith("/");
      const name = node.name.replace(/\/+$/, "") || "/";
      const path = prefix + name;
      const item = append(list, "div", "tb-item");
      item.setAttribute("role", "listitem");
      const row = append(item, "div", "tb-row");
      let folder;
      const entry = branch ? button(row, "tb-entry tb-folder", () => {
        setExpanded(folder, folder.group.hidden);
        changed();
      }, actions) : append(row, "div", "tb-entry");
      icon(entry, "tb-chevron", branch ? "chevron-right" : null);
      const symbol = icon(entry, directory ? "tb-directory" : "tb-file",
        branch ? null : directory ? "folder-closed" : "file");
      append(entry, "span", "tb-name", name);
      addCopyButton(row, path, actions);
      total++;

      if (branch) {
        const group = append(item, "div", "tb-children");
        // Name-based paths survive unrelated insertions and distinguish
        // repeated sibling names without treating slashes as separators.
        const occurrence = occurrences.get(name) || 0;
        occurrences.set(name, occurrence + 1);
        const id = (parent?.id || "") + JSON.stringify([name, occurrence]);
        folder = { id, parent, depth: parent ? parent.depth + 1 : 0, toggle: entry, group, symbol };
        folders.push(folder);
        const count = renderNodes(node.children, group, folder, path === "/" ? path : path + "/");
        append(entry, "span", "tb-badge", `${count} ${count === 1 ? "item" : "items"}`);
        total += count;
      }
    }
    return total;
  }

  const nodes = parseTree(source);
  if (nodes.length) renderNodes(nodes, body, null, "");
  else append(body, "div", "tb-empty", "Empty tree");
  return (settings, saved) => {
    const truncate = settings.lineOverflow === "truncate";
    if (root.classList.contains("tb-overflow-truncate") !== truncate) {
      root.classList.toggle("tb-overflow-truncate", truncate);
      for (const label of root.querySelectorAll(".tb-name")) {
        if (truncate) label.title = label.textContent;
        else label.removeAttribute("title");
      }
    }
    globalTools.hidden = !settings.showGlobalButtons;
    levelTools.hidden = !settings.showLevelButtons;
    tools.hidden = !settings.showGlobalButtons && !settings.showLevelButtons;
    const collapsed = Array.isArray(saved) ? new Set(saved) : null;
    for (const folder of folders) {
      setExpanded(folder, collapsed ? !collapsed.has(folder.id) : settings.defaultExpanded);
    }
    updateTools();
  };
}

class TreeBlockSettingTab extends PluginSettingTab {
  display() {
    const { containerEl, plugin } = this;
    containerEl.empty();
    new Setting(containerEl)
      .setName("Default folder state")
      .setDesc("Applies only to trees without a saved folder state.")
      .addDropdown(dropdown => dropdown
        .addOption("expanded", "All expanded")
        .addOption("collapsed", "All collapsed")
        .setValue(plugin.settings.defaultExpanded ? "expanded" : "collapsed")
        .onChange(value => plugin.updateSettings({ defaultExpanded: value === "expanded" })));
    new Setting(containerEl)
      .setName("Long line overflow")
      .setDesc("Choose how to display labels that are wider than the available space.")
      .addDropdown(dropdown => dropdown
        .addOption("wrap", "Wrap lines")
        .addOption("truncate", "Truncate (hide overflow)")
        .setValue(plugin.settings.lineOverflow)
        .onChange(lineOverflow => plugin.updateSettings({ lineOverflow })));
    new Setting(containerEl)
      .setName("Show global buttons")
      .setDesc("Show Expand all and Collapse all in the header.")
      .addToggle(toggle => toggle.setValue(plugin.settings.showGlobalButtons)
        .onChange(value => plugin.updateSettings({ showGlobalButtons: value })));
    new Setting(containerEl)
      .setName("Show level buttons")
      .setDesc("Show Expand next level and Collapse one level in the header.")
      .addToggle(toggle => toggle.setValue(plugin.settings.showLevelButtons)
        .onChange(value => plugin.updateSettings({ showLevelButtons: value })));
    new Setting(containerEl)
      .setName("Code block language names")
      .setDesc("Enter comma-separated names to use after the opening ``` to render a tree.")
      .addText(text => {
        text.setPlaceholder("dir").setValue(plugin.settings.languages);
        // Avoid temporarily registering partial names as the user types.
        text.inputEl.addEventListener("change", () => {
          const names = languagesFrom(text.getValue());
          plugin.setLanguages(names);
          text.setValue(plugin.settings.languages);
          plugin.save();
        });
      });
  }
}

module.exports = class TreeBlockPlugin extends Plugin {
  async onload() {
    const data = await this.loadData();
    const { showToolbar, ...settings } = data?.settings || {};
    if (typeof showToolbar === "boolean") {
      settings.showGlobalButtons ??= showToolbar;
      settings.showLevelButtons ??= showToolbar;
    }
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
    this.collapsed = data?.collapsed || {};
    this.pending = Promise.resolve();
    this.dirty = false;
    this.saveDebounced = debounce(() => this.flushSave(), 275, true);
    this.blocks = new Set();
    this.processors = new Map();
    this.setLanguages(languagesFrom(this.settings.languages));
    this.addSettingTab(new TreeBlockSettingTab(this.app, this));
  }

  setLanguages(names) {
    this.settings.languages = names.join(", ");
    for (const [name, owner] of this.processors) {
      if (names.includes(name)) continue;
      this.removeChild(owner);
      this.processors.delete(name);
    }
    for (const name of names) {
      if (this.processors.has(name)) continue;
      // Obsidian builds a CSS selector from the language, and registering a
      // duplicate can install a Reading view handler before Live Preview fails.
      if (!/^[\w-]+$/.test(name) || ["mermaid", "query"].includes(name) ||
          Object.prototype.hasOwnProperty.call(MarkdownPreviewRenderer?.codeBlockPostProcessors || {}, name)) {
        new Notice(`Tree Block: invalid or already registered language “${name}”.`);
        continue;
      }
      // A child owns Obsidian's cleanup for both views. Removing it unregisters
      // only this language; unloading Tree Block also unloads every child.
      const owner = this.addChild(new Plugin(this.app, this.manifest));
      owner.registerMarkdownCodeBlockProcessor(name, (source, el, ctx) => this.process(source, el, ctx));
      this.processors.set(name, owner);
    }
  }

  process(source, el, ctx) {
    const key = blockKey(ctx, el, source);
    const apply = renderBlock(source, el, ids => {
      // An empty list explicitly means all expanded, even if the default changes.
      this.collapsed[key] = ids;
      this.save();
    });
    const refresh = () => apply(this.settings, this.collapsed[key]);
    refresh();
    this.blocks.add(refresh);
    const child = new MarkdownRenderChild(el);
    child.register(() => this.blocks.delete(refresh));
    ctx.addChild(child);
  }

  updateSettings(change) {
    Object.assign(this.settings, change);
    for (const refresh of this.blocks) refresh();
    return this.save();
  }

  save() {
    this.dirty = true;
    this.saveDebounced();
    return this.pending;
  }

  onunload() {
    this.saveDebounced.cancel();
    return this.flushSave();
  }

  flushSave() {
    if (!this.dirty) return this.pending;
    this.dirty = false;
    // Snapshot each flush so later edits cannot mutate an in-flight write.
    const data = JSON.parse(JSON.stringify({ settings: this.settings, collapsed: this.collapsed }));
    this.pending = this.pending.then(() => this.saveData(data))
      .catch(error => {
        console.error("Tree Block: could not save data", error);
        new Notice("Tree Block: could not save settings and folder states.");
      });
    return this.pending;
  }
};
