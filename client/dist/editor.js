(() => {
  'use strict';

  const initialised = new WeakSet();
  const deepCopy = value => JSON.parse(JSON.stringify(value));
  const escapeHTML = value => String(value).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  function init(root) {
    if (initialised.has(root)) return;
    const form = root.closest('form');
    const field = form?.querySelector('[name="MenuState"]');
    if (!form || !field) return;

    let original;
    try { original = JSON.parse(field.value); } catch { root.textContent = 'Could not load menu data.'; return; }
    if (!original || !Array.isArray(original.menus)) return;
    initialised.add(root);

    let working = deepCopy(original);
    let activeKey = working.menus[0]?.key || null;
    let selectedId = null;
    let movingId = null;
    let nextTemporaryId = -1;
    const collapsed = new Set();

    const saveButton = form.querySelector('[name="action_saveMenuState"]');
    const nativeFieldHost = form.querySelector('[data-mm-item-fields-holder]');
    const fieldNames = {
      title: 'MenuItemTitle',
      type: 'MenuItemLinkType',
      pageId: 'MenuItemPageID',
      url: 'MenuItemExternalURL',
      newTab: 'MenuItemOpenInNew'
    };
    // TreeDropdownField is hydrated by Silverstripe into a React widget. Its
    // original hidden input is replaced during hydration, so identify the
    // persistent widget root instead of caching the input element.
    const treePicker = form.querySelector('.TreeDropdownField');
    const controls = Object.fromEntries(Object.entries(fieldNames).map(([key, name]) =>
      [key, key === 'pageId' ? treePicker : key === 'newTab'
        ? form.querySelector('input[type="checkbox"][name="' + name + '"]')
        : form.querySelector('[name="' + name + '"]')]));
    const fieldHolders = Object.fromEntries(Object.entries(controls).map(([key, input]) =>
      [key, input?.closest('.field') || input?.closest('.form-group') || input?.parentElement || null]));
    function getTreeValue() {
      if (!treePicker || !window.jQuery) return 0;
      const widget = window.jQuery(treePicker).entwine('ss');
      return Number(widget.getValue()) || 0;
    }
    function setTreeValue(id) {
      if (!treePicker || !window.jQuery) return;
      const widget = window.jQuery(treePicker).entwine('ss');
      const nextId = Number(id) || 0;
      if (getTreeValue() === nextId) return;
      widget.setValue(nextId || '');
      widget.refresh();
    }
    // Only MenuState is authoritative for CMS change tracking. These reusable
    // native fields display the selected item and must not independently dirty
    // the CMS form merely when switching selection.
    for (const holder of Object.values(fieldHolders)) {
      holder?.querySelectorAll('input, select, textarea').forEach(input =>
        input.classList.add('no-change-track'));
    }
    // React can replace the tree's input after initialisation. Prevent those
    // transient controls from making the shared form appear permanently dirty.
    if (treePicker && window.jQuery) {
      // Silverstripe emits jQuery's synthetic change from the React widget.
      // Delegate from the stable root, not a transient inner input.
      window.jQuery(treePicker).on('change.ddMenuManager', 'input', event => {
        event.stopPropagation();
        readControlChange('pageId');
      });
    }
    let syncingControls = false;
    function setControls(item) {
      syncingControls = true;
      if (controls.title) controls.title.value = item.title || '';
      if (controls.type) controls.type.value = item.type || 'heading';
      if (controls.url) controls.url.value = item.url || '';
      if (controls.newTab) controls.newTab.checked = !!item.openInNew;
      setTreeValue(item.pageId);
      syncingControls = false;
    }
    function readControlChange(key) {
      if (syncingControls) return;
      const item = findItem(selectedId)?.item;
      if (!item) return;
      if (key === 'title') item.title = controls.title.value;
      if (key === 'type') {
        item.type = controls.type.value;
        item.pageId = 0;
        item.pageTitle = '';
        item.url = '';
      }
      if (key === 'pageId') {
        item.pageId = getTreeValue();
        item.pageTitle = '';
      }
      if (key === 'url') item.url = controls.url.value;
      if (key === 'newTab') item.openInNew = controls.newTab.checked;
      markChanged();
    }
    for (const [key, input] of Object.entries(controls)) {
      if (!input || key === 'pageId') continue;
      // The tree component dispatches change from its dynamically rendered
      // inner input, which bubbles through this stable outer element.
      input.addEventListener('change', () => readControlChange(key));
    }
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const currentMenu = () => working.menus.find(m => m.key === activeKey);
    const originalMenu = key => original.menus.find(m => m.key === key);
    const modified = menu => !same(menu, originalMenu(menu.key));
    const dirty = () => !same(working.menus, original.menus);
    const status = message => {
      const el = root.querySelector('[data-mm-status]');
      if (el) el.textContent = message;
    };
    function synchronize() {
      field.value = JSON.stringify(working);
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
      if (saveButton) saveButton.disabled = !dirty();
    }
    function eachItem(items, callback, level = 1, parent = null) {
      for (const item of items) {
        callback(item, level, parent);
        eachItem(item.children, callback, level + 1, item);
      }
    }
    function findItem(id, items = currentMenu()?.items || [], parent = null, level = 1) {
      for (let i = 0; i < items.length; i++) {
        if (items[i].id === id) return { item: items[i], siblings: items, index: i, parent, level };
        const nested = findItem(id, items[i].children, items[i], level + 1);
        if (nested) return nested;
      }
      return null;
    }
    function branchDepth(item) {
      return 1 + Math.max(0, ...item.children.map(branchDepth));
    }
    function descendants(item) {
      const result = new Set([item.id]);
      eachItem(item.children, child => result.add(child.id));
      return result;
    }
    function button(label, action, disabled = false) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-outline-secondary dd-mm-button';
      b.textContent = label;
      b.disabled = disabled;
      b.addEventListener('click', action);
      return b;
    }
    function markChanged() { synchronize(); render(); }
    function moveSibling(id, offset) {
      const found = findItem(id);
      if (!found) return;
      const next = found.index + offset;
      if (next < 0 || next >= found.siblings.length) return;
      [found.siblings[found.index], found.siblings[next]] = [found.siblings[next], found.siblings[found.index]];
      markChanged();
    }
    function removeItem(id) {
      const found = findItem(id);
      if (!found || !confirm('Delete "' + found.item.title + '" and its children?')) return;
      found.siblings.splice(found.index, 1);
      selectedId = null;
      markChanged();
    }
    function openMove(id) {
      const menu = currentMenu(), found = findItem(id);
      if (!found) return;
      movingId = id;
      const excluded = descendants(found.item);
      const dialog = root.querySelector('[data-mm-dialog]');
      const picker = dialog.querySelector('select');
      picker.replaceChildren();
      picker.add(new Option('Top level', 'root'));
      eachItem(menu.items, (item, depth) => {
        if (!excluded.has(item.id) && depth + branchDepth(found.item) <= menu.maxDepth) {
          picker.add(new Option('  '.repeat(depth) + item.title, String(item.id)));
        }
      });
      picker.value = found.parent ? String(found.parent.id) : 'root';
      dialog.querySelector('[data-mm-move-description]').textContent =
        'Move "' + found.item.title + '" and its children under:';
      dialog.showModal();
    }
    function commitMove() {
      const dialog = root.querySelector('[data-mm-dialog]');
      const target = dialog.querySelector('select').value;
      const found = findItem(movingId);
      if (!found) return dialog.close();
      const parent = target === 'root' ? null : findItem(Number(target));
      if (target !== 'root' && !parent) return;
      const destination = parent ? parent.item.children : currentMenu().items;
      if (destination === found.siblings) return dialog.close();
      if (parent && (descendants(found.item).has(parent.item.id) ||
        parent.level + branchDepth(found.item) > currentMenu().maxDepth)) return;
      found.siblings.splice(found.index, 1);
      destination.push(found.item);
      dialog.close();
      markChanged();
    }
    function newItem() {
      return { id: nextTemporaryId--, title: 'New link', type: 'heading',
        pageId: 0, url: '', openInNew: false, children: [] };
    }
    function renderTree(items, parentId, depth) {
      const ul = document.createElement('ul');
      ul.className = parentId === null ? 'dd-mm-root' : 'dd-mm-branch';
      ul.dataset.parent = parentId === null ? 'root' : String(parentId);
      items.forEach((item, index) => {
        const li = document.createElement('li');
        li.className = 'dd-mm-node';
        li.dataset.id = String(item.id);
        const row = document.createElement('div');
        row.className = 'dd-mm-row';
        row.setAttribute('aria-selected', String(selectedId === item.id));

        const drag = document.createElement('span');
        drag.className = 'dd-mm-drag';
        drag.textContent = '⠿';
        drag.title = 'Drag to reorder within this level';
        drag.draggable = true;
        drag.addEventListener('dragstart', event => {
          event.stopPropagation();
          event.dataTransfer.setData('text/plain', JSON.stringify({
            id: item.id, parent: parentId === null ? 'root' : parentId
          }));
          event.dataTransfer.effectAllowed = 'move';
        });
        row.append(drag);

        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'dd-mm-toggle';
        toggle.disabled = !item.children.length;
        toggle.textContent = item.children.length ? (collapsed.has(item.id) ? '▸' : '▾') : '';
        toggle.setAttribute('aria-label', 'Toggle children of ' + item.title);
        toggle.setAttribute('aria-expanded', String(!collapsed.has(item.id)));
        toggle.addEventListener('click', () => {
          if (collapsed.has(item.id)) collapsed.delete(item.id);
          else collapsed.add(item.id);
          render();
        });
        row.append(toggle);

        const label = document.createElement('button');
        label.type = 'button';
        label.className = 'dd-mm-row-label';
        label.innerHTML = escapeHTML(item.title || 'Untitled') + '<small>' +
          escapeHTML(item.type === 'heading' ? 'Heading only' :
            item.type === 'page' ? 'Page ID: ' + item.pageId : item.url) + '</small>';
        label.addEventListener('click', () => { selectedId = item.id; render(); });
        row.append(label);

        const actions = document.createElement('details');
        actions.className = 'dd-mm-actions';
        const summary = document.createElement('summary');
        summary.textContent = '⋯';
        summary.setAttribute('aria-label', 'Actions for ' + item.title);
        actions.append(summary);
        const list = document.createElement('div');
        list.className = 'dd-mm-action-list';
        const action = (text, handler, disabled = false) => {
          const b = document.createElement('button');
          b.type = 'button'; b.textContent = text; b.disabled = disabled;
          b.addEventListener('click', handler); list.append(b);
        };
        action('Move up', () => moveSibling(item.id, -1), index === 0);
        action('Move down', () => moveSibling(item.id, 1), index === items.length - 1);
        action('Move to…', () => openMove(item.id));
        action('Delete…', () => removeItem(item.id));
        actions.append(list); row.append(actions);
        li.append(row);

        // Reordering uses matching parent IDs and never changes the hierarchy.
        row.addEventListener('dragover', event => {
          if (!event.dataTransfer.types.includes('text/plain')) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
        });
        row.addEventListener('drop', event => {
          event.preventDefault(); event.stopPropagation();
          let source;
          try { source = JSON.parse(event.dataTransfer.getData('text/plain')); } catch { return; }
          const thisParent = parentId === null ? 'root' : parentId;
          if (source.parent !== thisParent || source.id === item.id) return;
          const origin = items.findIndex(x => x.id === source.id);
          const destination = items.findIndex(x => x.id === item.id);
          if (origin < 0 || destination < 0) return;
          const [moving] = items.splice(origin, 1);
          items.splice(destination, 0, moving);
          markChanged();
        });
        if (item.children.length && !collapsed.has(item.id)) {
          li.append(renderTree(item.children, item.id, depth + 1));
        }
        ul.append(li);
      });
      return ul;
    }
    function itemEditor(container) {
      const found = findItem(selectedId);
      if (!found) {
        const p = document.createElement('p');
        p.textContent = 'Select an item to edit its label and destination.';
        container.append(p);
        return;
      }
      const item = found.item;
      const section = document.createElement('section');
      section.className = 'dd-mm-item-editor';
      const title = document.createElement('h3');
      title.textContent = 'Edit menu item';
      section.append(title);
      setControls(item);
      for (const name of ['title', 'type',
          ...(item.type === 'page' ? ['pageId'] : []),
          ...(item.type === 'url' ? ['url'] : []),
          ...(item.type !== 'heading' ? ['newTab'] : [])]) {
        const holder = fieldHolders[name];
        if (holder) {
          holder.hidden = false;
          section.append(holder);
        }
      }
      container.append(section);
    }
    function menuKeyFromTitle(title) {
      return title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    }
    function openCreateMenuDialog() {
      const dialog = root.querySelector('[data-mm-create-dialog]');
      if (!dialog) return;
      const name = dialog.querySelector('[data-mm-new-menu-name]');
      const key = dialog.querySelector('[data-mm-new-menu-key]');
      const error = dialog.querySelector('[data-mm-create-error]');
      name.value = '';
      key.value = '';
      error.textContent = '';
      key.removeAttribute('aria-invalid');
      name.removeAttribute('aria-invalid');
      dialog.showModal();
      name.focus();
    }
    function buildCreateMenuDialog() {
      const dialog = document.createElement('dialog');
      dialog.className = 'dd-mm-dialog dd-mm-create-dialog';
      dialog.dataset.mmCreateDialog = '';
      dialog.setAttribute('aria-labelledby', 'dd-mm-create-title');

      const heading = document.createElement('h3');
      heading.id = 'dd-mm-create-title';
      heading.textContent = 'Create menu';

      const nameLabel = document.createElement('label');
      nameLabel.htmlFor = 'dd-mm-new-menu-name';
      nameLabel.textContent = 'Menu name';
      const name = document.createElement('input');
      name.id = 'dd-mm-new-menu-name';
      name.dataset.mmNewMenuName = '';
      name.type = 'text';
      name.maxLength = 255;
      // Do not set native "required" here: this dialog lives inside the CMS
      // save form and a closed dialog's input is not focusable for validation.
      // The Create menu handler validates the name inline.
      name.autocomplete = 'off';

      const keyLabel = document.createElement('label');
      keyLabel.htmlFor = 'dd-mm-new-menu-key';
      keyLabel.textContent = 'Identifier (optional)';
      const key = document.createElement('input');
      key.id = 'dd-mm-new-menu-key';
      key.dataset.mmNewMenuKey = '';
      key.type = 'text';
      key.maxLength = 100;
      key.autocomplete = 'off';
      key.setAttribute('aria-describedby', 'dd-mm-new-menu-key-help');

      const help = document.createElement('p');
      help.id = 'dd-mm-new-menu-key-help';
      help.className = 'dd-mm-help';
      help.textContent = 'Leave blank to generate from the menu name. Lowercase letters, numbers, hyphens and underscores only. Cannot be changed later.';

      const error = document.createElement('p');
      error.dataset.mmCreateError = '';
      error.className = 'dd-mm-field-error';
      error.setAttribute('role', 'alert');

      const actions = document.createElement('div');
      actions.className = 'dd-mm-dialog-actions';
      const cancel = button('Cancel', () => dialog.close());
      const create = button('Create menu', () => {
        const title = name.value.trim();
        const identifier = key.value.trim() || menuKeyFromTitle(title);
        name.removeAttribute('aria-invalid');
        key.removeAttribute('aria-invalid');
        error.textContent = '';
        if (!title) {
          error.textContent = 'Enter a menu name.';
          name.setAttribute('aria-invalid', 'true');
          name.focus();
          return;
        }
        if (title.length > 255) {
          error.textContent = 'Menu name must be 255 characters or fewer.';
          name.setAttribute('aria-invalid', 'true');
          name.focus();
          return;
        }
        if (!/^[a-z][a-z0-9_-]{0,99}$/.test(identifier)) {
          error.textContent = 'Identifier must start with a lowercase letter and contain only lowercase letters, numbers, hyphens or underscores (maximum 100 characters).';
          key.setAttribute('aria-invalid', 'true');
          key.focus();
          return;
        }
        if (working.menus.some(menu => menu.key === identifier)) {
          error.textContent = 'This menu identifier is already in use.';
          key.setAttribute('aria-invalid', 'true');
          key.focus();
          return;
        }
        working.menus.push({ id: nextTemporaryId--, key: identifier, title, maxDepth: 4, items: [] });
        activeKey = identifier;
        selectedId = null;
        collapsed.clear();
        dialog.close();
        markChanged();
      });
      create.classList.add('dd-mm-button-primary');
      actions.append(cancel, create);
      dialog.append(heading, nameLabel, name, keyLabel, key, help, error, actions);
      dialog.addEventListener('keydown', event => {
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
          event.preventDefault();
          create.click();
        }
      });
      return dialog;
    }
    function render() {
      const menu = currentMenu();
      // Retain Silverstripe's mounted TreeDropdown and native action across rerenders.
      if (nativeFieldHost) {
        for (const holder of Object.values(fieldHolders)) {
          if (holder && holder.parentElement !== nativeFieldHost) nativeFieldHost.append(holder);
        }
        nativeFieldHost.hidden = true;
      }
      if (saveButton && root.contains(saveButton)) saveButton.remove();
      root.replaceChildren();
      const layout = document.createElement('div'); layout.className = 'dd-mm-layout';
      const sidebar = document.createElement('aside'); sidebar.className = 'dd-mm-sidebar';
      const sh = document.createElement('h3'); sh.textContent = 'Menus'; sidebar.append(sh);
      for (const entry of working.menus) {
        const tab = document.createElement('button'); tab.type = 'button';
        tab.className = 'dd-mm-tab'; tab.setAttribute('aria-current', String(activeKey === entry.key));
        tab.textContent = entry.title;
        if (modified(entry)) {
          const badge = document.createElement('span');
          badge.className = 'badge status-modified dd-mm-modified'; badge.textContent = 'Modified'; tab.append(badge);
        }
        tab.addEventListener('click', () => { activeKey = entry.key; selectedId = null; collapsed.clear(); render(); });
        sidebar.append(tab);
      }
      sidebar.append(button('+ Add menu', () => openCreateMenuDialog()));
      // One Save action for the entire collection; use the original Silverstripe
      // FormAction so the CMS still owns submission, validation and CSRF.
      if (saveButton) {
        saveButton.classList.add('dd-mm-save');
        sidebar.append(saveButton);
      }
      const status = document.createElement('p');
      status.className = 'dd-mm-status'; status.dataset.mmStatus = '';
      status.setAttribute('role', 'status');
      status.textContent = dirty() ? 'Unsaved changes' : 'All changes saved';
      sidebar.append(status);

      const content = document.createElement('section'); content.className = 'dd-mm-content';
      if (menu) {
        const header = document.createElement('h3'); header.textContent = menu.title;
        if (modified(menu)) {
          const mod = document.createElement('span'); mod.className = 'badge status-modified dd-mm-modified';
          mod.textContent = 'Modified'; header.append(' ', mod);
        }
        content.append(header);
        const keyInfo = document.createElement('p');
        keyInfo.className = 'dd-mm-key';
        const keyLabel = document.createElement('span');
        keyLabel.textContent = 'Menu key: ';
        const keyValue = document.createElement('code');
        keyValue.textContent = menu.key;
        keyInfo.append(keyLabel, keyValue);
        content.append(keyInfo);
        const tools = document.createElement('div'); tools.className = 'dd-mm-toolbox';
        tools.append(button('+ Add link', () => {
          const item = newItem(); menu.items.push(item); selectedId = item.id; markChanged();
        }));
        tools.append(button('+ Add child', () => {
          const found = findItem(selectedId);
          if (!found) return;
          if (found.level >= menu.maxDepth) return alert('Maximum depth reached.');
          const item = newItem(); found.item.children.push(item);
          collapsed.delete(found.item.id); selectedId = item.id; markChanged();
        }, selectedId === null));
        tools.append(button('Delete menu…', () => {
          if (!confirm('Delete "' + menu.title + '" and all its items?')) return;
          working.menus.splice(working.menus.indexOf(menu), 1);
          activeKey = working.menus[0]?.key || null; selectedId = null; markChanged();
        }));
        const editorLayout = document.createElement('div');
        editorLayout.className = 'dd-mm-workspace';
        const treeArea = document.createElement('div');
        treeArea.className = 'dd-mm-tree-panel';
        treeArea.append(tools, renderTree(menu.items, null, 1));
        const details = document.createElement('div');
        details.className = 'dd-mm-details-panel';
        itemEditor(details);
        editorLayout.append(treeArea, details);
        content.append(editorLayout);
      } else {
        content.textContent = 'Create a menu to begin.';
      }
      layout.append(sidebar, content);
      root.append(layout);

      const dialog = document.createElement('dialog'); dialog.className = 'dd-mm-dialog';
      dialog.dataset.mmDialog = '';
      const heading = document.createElement('h3'); heading.textContent = 'Move item';
      const description = document.createElement('p'); description.dataset.mmMoveDescription = '';
      const picker = document.createElement('select'); picker.setAttribute('aria-label', 'New parent');
      const actions = document.createElement('div'); actions.className = 'dd-mm-dialog-actions';
      actions.append(button('Cancel', () => dialog.close()), button('Move item', commitMove));
      dialog.append(heading, description, picker, actions); root.append(dialog);
      root.append(buildCreateMenuDialog());
      if (saveButton) saveButton.disabled = !dirty();
    }

    render();
    synchronize();
  }

  function scan() {
    document.querySelectorAll('[data-menu-manager]').forEach(init);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan);
  else scan();

  // Silverstripe replaces CMS form fragments via AJAX. Reinitialise only new roots.
  new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true });
})();
