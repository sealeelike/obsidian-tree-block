const {
  MarkdownPreviewRenderer, MarkdownRenderChild, Notice, Plugin, PluginSettingTab, Setting, setIcon, debounce,
  loadMathJax, renderMath, finishRenderMath
} = require("obsidian");

const DEFAULT_SETTINGS = {
  defaultExpanded: false,
  lineOverflow: "truncate",
  formatMarkdown: true,
  showGlobalButtons: true,
  showLevelButtons: false,
  showStepButtons: true,
  showExpandAll: true,
  showCollapseAll: true,
  showExpandLevel: true,
  showCollapseLevel: true,
  showStepPrev: true,
  showStepNext: true,
  languages: "dir"
};

const TOOL_GROUPS = [
  { key: "showGlobalButtons", name: "Global buttons", buttons: [
    { key: "showExpandAll", name: "Expand all", icon: "unfold-vertical" },
    { key: "showCollapseAll", name: "Collapse all", icon: "fold-vertical" }
  ] },
  { key: "showLevelButtons", name: "Level buttons", buttons: [
    { key: "showExpandLevel", name: "Expand one level", icon: "square-plus" },
    { key: "showCollapseLevel", name: "Collapse one level", icon: "square-minus" }
  ] },
  { key: "showStepButtons", name: "Step buttons", buttons: [
    { key: "showStepPrev", name: "Previous step", icon: "step-back" },
    { key: "showStepNext", name: "Next step", icon: "step-forward" }
  ] }
];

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

function renderLabel(el, text, formatted, mathJobs = [], depth = 0) {
  if (!formatted || depth >= 6) { el.textContent = text; return text; }
  const doc = el.ownerDocument;
  el.replaceChildren();
  const pattern = /\\([\\*_`~=$])|(`+)(.*?)\2(?!`)|\$\$((?:\\.|[^\\])*?)\$\$|(?<!\$)\$(?![\s$])((?:\\.|[^$\\])*?)(?<!\s)\$(?!\$)|(?<![*_])(\*{1,3}(?!\*)|_{1,3}(?!_)|~~|==)(?=\S)(.*?\S)\6(?![*_])/g;
  let cursor = 0, plain = "";
  for (const match of text.matchAll(pattern)) {
    const [raw, escaped, ticks, code, blockMath, inlineMath, marker, content] = match;
    const start = match.index, end = start + raw.length;
    if (marker?.[0] === "_" &&
        (/[A-Za-z0-9_.]/.test(text[start - 1] || "") || /[A-Za-z0-9_]|^\.[A-Za-z0-9_]/.test(text.slice(end, end + 2)))) continue;
    const before = text.slice(cursor, start);
    el.appendChild(doc.createTextNode(before));
    plain += before;
    if (escaped !== undefined) {
      el.appendChild(doc.createTextNode(escaped));
      plain += escaped;
    } else if (blockMath !== undefined || inlineMath !== undefined) {
      const display = blockMath !== undefined;
      const span = append(el, "span", "tb-math", raw);
      span.dataset.mathDisplay = String(display);
      mathJobs.push({ span, expr: display ? blockMath : inlineMath, display });
      plain += raw;
    } else {
      const tag = ticks ? "code" : marker[0] === "~" ? "del" : marker[0] === "=" ? "mark" : marker.length === 1 ? "em" : "strong";
      const element = doc.createElement(tag);
      el.appendChild(element);
      const inner = !ticks && marker.length === 3 ? element.appendChild(doc.createElement("em")) : element;
      if (ticks) { inner.appendChild(doc.createTextNode(code)); plain += code; }
      else plain += renderLabel(inner, content, true, mathJobs, depth + 1);
    }
    cursor = end;
  }
  el.appendChild(doc.createTextNode(text.slice(cursor)));
  return plain + text.slice(cursor);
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

function addCopyButton(row, getPath, actions) {
  let reset;
  const copy = button(row, "tb-copy", async () => {
    const ok = await copyPath(row.ownerDocument, getPath());
    clearTimeout(reset);
    setIcon(symbol, ok ? "check" : "x");
    copy.setAttribute("aria-label", ok ? "Copied" : "Copy failed");
    copy.dataset.result = ok ? "success" : "error";
    reset = setTimeout(() => {
      setIcon(symbol, "copy");
      copy.setAttribute("aria-label", "Copy path");
      delete copy.dataset.result;
    }, 1200);
  }, actions);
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

function stepTargets(folders, anchor) {
  let last = -1;
  let anchorIndex = -1;
  for (let i = 0; i < folders.length; i++) {
    const folder = folders[i];
    folder.visible = !folder.parent || (folder.parent.visible && !folder.parent.group.hidden);
    if (!folder.visible || folder.group.hidden) continue;
    last = i;
    if (folder === anchor) anchorIndex = i;
  }
  const current = anchorIndex >= 0 ? anchorIndex : last;
  return {
    previous: current < 0 ? null : current - 1,
    next: current + 1 < folders.length ? current + 1 : null
  };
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
  root.tabIndex = -1;
  const actions = new WeakMap();
  for (const type of ["pointerdown", "mousedown", "click"]) {
    root.addEventListener(type, event => {
      event.stopPropagation();
      const control = event.target.closest?.("button");
      if (actions.has(control)) {
        if (type === "mousedown") event.preventDefault();
        if (type === "mousedown" || type === "click") root.focus?.({ preventScroll: true });
        if (type === "click" && !control.disabled) actions.get(control)();
      } else if (type === "click" && !root.ownerDocument.getSelection?.()?.toString()) {
        root.focus?.({ preventScroll: true });
      }
    });
  }
  root.addEventListener("keydown", event => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    event.stopPropagation();
    const target = event.key === "ArrowRight" ? steps.next : steps.previous;
    if (target !== null) step(target);
  });
  const header = append(root, "div", "tb-header");
  append(header, "span", "tb-title", "Directory tree");
  const tools = append(header, "div", "tb-tools");
  const body = append(root, "div", "tb-body");
  const folders = [];
  const labels = [];
  let lastFormatted;
  let mathGen = 0;
  let steps;
  let stepFocus = null;
  let stepAnchor = null;

  function setStepFocus(folder) {
    stepFocus?.group.classList.toggle("tb-step-focus", false);
    stepFocus = folder;
    stepFocus?.group.classList.toggle("tb-step-focus", true);
  }

  function changed() {
    updateTools();
    saveCollapsed({
      open: folders.filter(f => !f.group.hidden).map(f => f.id),
      closed: folders.filter(f => f.group.hidden).map(f => f.id)
    });
  }

  function fold(targets, expand) {
    stepAnchor = null;
    setStepFocus(null);
    for (const folder of targets) setExpanded(folder, expand);
    changed();
  }

  function step(index) {
    const target = folders[index];
    const path = new Set();
    for (let folder = target; folder; folder = folder.parent) path.add(folder);
    for (const folder of folders) setExpanded(folder, path.has(folder));
    stepAnchor = target ?? null;
    setStepFocus(target ?? null);
    changed();
    target?.row.scrollIntoView?.({ block: "nearest" });
  }

  const commands = {
    showExpandAll: () => fold(folders, true),
    showCollapseAll: () => fold(folders, false),
    showExpandLevel: () => fold(levelTargets(folders, true), true),
    showCollapseLevel: () => fold(levelTargets(folders, false), false),
    showStepPrev: () => step(steps.previous),
    showStepNext: () => step(steps.next)
  };
  const controls = {};
  const groups = TOOL_GROUPS.map(({ key, buttons }, index) => {
    const group = append(tools, "div", "tb-tool-group");
    const divider = index ? append(group, "span", "tb-divider") : null;
    for (const item of buttons) {
      const control = button(group, "tb-tool", commands[item.key], actions);
      control.setAttribute("aria-label", item.name);
      icon(control, "tb-symbol", item.icon);
      controls[item.key] = control;
    }
    return { key, buttons, group, divider };
  });

  function updateTools() {
    steps = stepTargets(folders, stepAnchor);
    controls.showExpandAll.disabled = controls.showExpandLevel.disabled = !folders.some(f => f.group.hidden);
    controls.showCollapseAll.disabled = controls.showStepPrev.disabled = steps.previous === null;
    controls.showCollapseLevel.disabled = !folders.some(f => !f.parent && !f.group.hidden);
    controls.showStepNext.disabled = steps.next === null;
  }

  function renderNodes(nodes, list, parent) {
    list.setAttribute("role", "list");
    const occurrences = new Map();
    let total = 0;
    for (const node of nodes) {
      const branch = node.children.length > 0;
      const directory = branch || node.name.endsWith("/");
      const name = node.name.replace(/\/+$/, "") || "/";
      const item = append(list, "div", "tb-item");
      item.setAttribute("role", "listitem");
      const row = append(item, "div", "tb-row");
      let folder;
      const entry = branch ? button(row, "tb-entry tb-folder", () => {
        setStepFocus(null);
        const expand = folder.group.hidden;
        if (expand) stepAnchor = folder;
        else {
          for (let ancestor = stepAnchor; ancestor; ancestor = ancestor.parent) {
            if (ancestor !== folder) continue;
            stepAnchor = folder.parent && !folder.parent.group.hidden ? folder.parent : null;
            break;
          }
        }
        setExpanded(folder, expand);
        changed();
      }, actions) : append(row, "div", "tb-entry");
      icon(entry, "tb-chevron", branch ? "chevron-right" : null);
      const symbol = icon(entry, directory ? "tb-directory" : "tb-file",
        branch ? null : directory ? "folder-closed" : "file");
      const label = append(entry, "span", "tb-name");
      const rendered = { label, name, parent };
      labels.push(rendered);
      addCopyButton(row, () => {
        const parts = [];
        for (let current = rendered; current; current = current.parent) parts.push(current.plain);
        return parts.reverse().reduce((path, part) => path ? path + (path === "/" ? "" : "/") + part : part, "");
      }, actions);
      total++;

      if (branch) {
        const group = append(item, "div", "tb-children");
        // Name-based paths survive unrelated insertions and distinguish
        // repeated sibling names without treating slashes as separators.
        const occurrence = occurrences.get(name) || 0;
        occurrences.set(name, occurrence + 1);
        const id = (parent?.id || "") + JSON.stringify([name, occurrence]);
        folder = Object.assign(rendered, { id, depth: parent ? parent.depth + 1 : 0, row, toggle: entry, group, symbol });
        folders.push(folder);
        const count = renderNodes(node.children, group, folder);
        append(entry, "span", "tb-badge", `${count} ${count === 1 ? "item" : "items"}`);
        total += count;
      }
    }
    return total;
  }

  const nodes = parseTree(source);
  if (nodes.length) renderNodes(nodes, body, null);
  else append(body, "div", "tb-empty", "Empty tree");
  return (settings, saved) => {
    const truncate = settings.lineOverflow === "truncate";
    const formatted = settings.formatMarkdown !== false;
    const formattingChanged = lastFormatted !== formatted;
    const overflowChanged = root.classList.contains("tb-overflow-truncate") !== truncate;
    if (formattingChanged || overflowChanged) {
      root.classList.toggle("tb-overflow-truncate", truncate);
      const mathJobs = [];
      for (const entry of labels) {
        const { label, name } = entry;
        if (formattingChanged) entry.plain = renderLabel(label, name, formatted, mathJobs);
        if (truncate) label.title = entry.plain;
        else label.removeAttribute("title");
      }
      lastFormatted = formatted;
      if (formattingChanged) {
        const gen = ++mathGen;
        if (mathJobs.length && typeof loadMathJax === "function" && typeof renderMath === "function") {
          (async () => {
            await loadMathJax();
            if (gen !== mathGen) return;
            for (const job of mathJobs) {
              try {
                const node = renderMath(job.expr.trim(), job.display);
                if (node) job.span.replaceChildren(node);
              } catch {}
            }
            if (typeof finishRenderMath === "function") await finishRenderMath();
          })().catch(() => {}); // Keep raw labels if MathJax cannot load.
        }
      }
    }
    let hasTools = false;
    for (const { key, buttons, group, divider } of groups) {
      for (const item of buttons) controls[item.key].hidden = !settings[key] || !settings[item.key];
      group.hidden = buttons.every(item => controls[item.key].hidden);
      if (divider) divider.hidden = group.hidden || !hasTools;
      if (!group.hidden) hasTools = true;
    }
    tools.hidden = !hasTools;
    stepAnchor = null;
    if (saved && !Array.isArray(saved)) {
      const open = new Set(saved.open || []);
      const closed = new Set(saved.closed || []);
      for (const folder of folders) {
        setExpanded(folder, open.has(folder.id) ? true : closed.has(folder.id) ? false : settings.defaultExpanded);
      }
    } else if (Array.isArray(saved)) {
      const collapsed = new Set(saved);
      const matches = collapsed.size === 0 || folders.some(folder => collapsed.has(folder.id));
      for (const folder of folders) {
        setExpanded(folder, matches ? !collapsed.has(folder.id) : settings.defaultExpanded);
      }
    } else {
      for (const folder of folders) setExpanded(folder, settings.defaultExpanded);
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
      .setName("Rich text")
      .setDesc("Render inline Markdown (bold, italic, code, strikethrough, highlight) and LaTeX math ($...$, $$...$$) in labels.")
      .addToggle(toggle => toggle.setValue(plugin.settings.formatMarkdown)
        .onChange(value => plugin.updateSettings({ formatMarkdown: value })));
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
    new Setting(containerEl).setName("Toolbar buttons").setHeading();
    for (const { key, name, buttons } of TOOL_GROUPS) {
      new Setting(containerEl).setName(name)
        .addToggle(toggle => toggle.setValue(plugin.settings[key]).onChange(value => {
          plugin.updateSettings({ [key]: value });
          this.display();
        }));
      if (!plugin.settings[key]) continue;
      const sub = containerEl.createDiv({ cls: "tb-setting-group" });
      for (const item of buttons) {
        const setting = new Setting(sub).setName(item.name)
          .addToggle(toggle => toggle.setValue(plugin.settings[item.key])
            .onChange(value => plugin.updateSettings({ [item.key]: value })));
        const iconEl = icon(setting.nameEl, "tb-setting-icon", item.icon);
        setting.nameEl.prepend(iconEl);
      }
    }
  }
}

module.exports = class TreeBlockPlugin extends Plugin {
  async onload() {
    const data = await this.loadData();
    const { showToolbar, ...settings } = data?.settings || {};
    if (typeof showToolbar === "boolean") {
      settings.showGlobalButtons ??= showToolbar;
      settings.showLevelButtons ??= showToolbar;
      settings.showStepButtons ??= showToolbar;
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
    const apply = renderBlock(source, el, state => {
      this.collapsed[key] = state;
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

/* nosourcemap */