import { defineControlUiPlugin } from "openclaw/plugin-sdk/control-ui";
import { expand, parseRules, saveShortcut } from "./shortcuts.mjs";
import "./control-ui.css";

const key = "signal-max.shortcuts.v1";
function read(host) {
  const store = host.recoveryStorage;
  if (!store) throw Error("Account-bound shortcut storage is unavailable in this browser session.");
  store.assertCurrent();
  return {store, rules: parseRules(store.getItem(key))};
}

export default defineControlUiPlugin({
  id: "signal-max",
  activate(host) {
    host.ui.registerAction({
      id: "preview", label: "Preview Signal Max", placement: "composer",
      resolve: ({draft}) => ({disabled: !draft?.trim().startsWith("!")}),
      async run({composer, signal}) {
        if (!composer || signal.aborted) return;
        try {
          if (composer.hasAttachments) throw Error("Apply the shortcut before adding attachments.");
          const {rules} = read(host);
          const text = expand(rules, composer.draft);
          if (!text) throw Error("Unknown shortcut. Open the Signal Max panel to manage shortcuts.");
          await composer.propose(text, {title: "Signal Max draft"});
        } catch (error) {
          if (!signal.aborted) host.ui.showToast({message: String(error.message ?? error), severity: "error", placement: "action"});
        }
      },
    });
    host.ui.registerPanel({
      id: "signal-max", label: "Signal Max",
      mount(container, context) {
        const root = document.createElement("section");
        root.className = "signal-max-panel";
        const h = document.createElement("h2"); h.textContent = "Signal Max shortcuts";
        const hint = document.createElement("p");
        hint.textContent = "Type !name plus text, then choose Preview Signal Max. {{input}} inserts the text after the trigger.";
        const list = document.createElement("select"); list.setAttribute("aria-label", "Saved shortcut");
        const name = document.createElement("input"); name.setAttribute("aria-label", "Shortcut name"); name.placeholder = "Shortcut name"; name.maxLength = 32;
        const template = document.createElement("textarea"); template.setAttribute("aria-label", "Prompt template"); template.placeholder = "Prompt template"; template.maxLength = 4000;
        const status = document.createElement("p"); status.setAttribute("role", "status");
        const save = document.createElement("button"); save.type = "button"; save.textContent = "Save shortcut";
        const remove = document.createElement("button"); remove.type = "button"; remove.textContent = "Remove selected shortcut";
        function refresh(selected = "") {
          const {rules} = read(context.host);
          list.replaceChildren(new Option("New shortcut", ""), ...Object.keys(rules).sort().map(n => new Option("!" + n, n)));
          list.value = selected;
          remove.disabled = !list.value;
        }
        function perform(fn) {
          if (context.signal.aborted) return;
          try {fn();} catch(error) {status.textContent = String(error.message ?? error);}
        }
        list.onchange = () => perform(() => {
          name.value = list.value;
          template.value = read(context.host).rules[list.value] ?? "";
          remove.disabled = !list.value;
        });
        save.onclick = () => perform(() => {
          const {store, rules} = read(context.host);
          const next = saveShortcut(rules, name.value, template.value);
          store.setItem(key, JSON.stringify(next));
          refresh(name.value.trim().toLowerCase());
          status.textContent = "Shortcut saved in this browser tab.";
        });
        remove.onclick = () => perform(() => {
          if (!list.value) return;
          const {store, rules} = read(context.host);
          delete rules[list.value];
          store.setItem(key, JSON.stringify(rules));
          refresh(); name.value = ""; template.value = "";
          status.textContent = "Shortcut removed.";
        });
        root.append(h, hint, list, name, template, save, remove, status);
        container.append(root);
        remove.disabled = true;
        perform(() => refresh());
        return {dispose: () => root.remove()};
      },
    });
  },
});
