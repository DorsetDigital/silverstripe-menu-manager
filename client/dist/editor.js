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

    let saving = false;
    let nextPageRequest = 0;
    const pageTrail = [];
    let pageTarget = null;

    async function saveAll() {
      if (saving || !dirty()) return;
      saving = true;
      clearError();
      root.inert = true;
      render();
      status('Saving…');
      try {
        synchronize();
        const body = new FormData(form);
        body.set('MenuState', field.value);
        body.set('action_saveMenuState', '1');
        const response = await fetch(form.action, {
          method: 'POST',
          body,
          credentials: 'same-origin',
          headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' }
        });
        const type = response.headers.get('Content-Type') || '';
        if (!type.includes('application/json')) {
          throw Error('The CMS returned an unexpected response (HTTP ' + response.status + '). Your edits have not been cleared.');
        }
        const result = await response.json();
        if (!response.ok || !result.ok || !result.state || !Array.isArray(result.state.menus)) {
          throw Error(result.error || 'Save failed (HTTP ' + response.status + ').');
        }
        original = deepCopy(result.state);
        working = deepCopy(result.state);
        selectedId = null;
        collapsed.clear();
        if (!working.menus.some(menu => menu.key === activeKey)) {
          activeKey = working.menus[0]?.key || null;
        }
        nextTemporaryId = -1;
        clearError();
        // Keep Silverstripe's own navigation guard in sync with the authoritative
        // snapshot. Form inputs are now identical to their saved values.
        if (window.jQuery && window.jQuery.fn.changetracker) {
          // reset() only clears classes; it does NOT replace the initial
          // serialized form state inside changetracker's closure. Recreate the
          // tracker to establish the new saved JSON as the clean baseline.
          window.jQuery(form).changetracker('destroy');
          window.jQuery(form).changetracker();
        }
        form.classList.remove('changed');
        field.classList.remove('changed');
        status('Menus saved successfully.');
      } catch (error) {
        // Do not replace working/original state on error.
        showError(error.message || 'Unable to save menus.');
      } finally {
        saving = false;
        root.inert = false;
        synchronize();
        render();
      }
    }

    function showError(message) {
      const banner = root.querySelector('[data-mm-error]');
      if (banner) {
        banner.textContent = message;
        banner.hidden = false;
      }
      status('Save failed — changes not saved');
    }

    function clearError() {
      const banner = root.querySelector('[data-mm-error]');
      if (banner) {
        banner.textContent = '';
        banner.hidden = true;
      }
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
      // Save button is rendered in the sidebar from the working state.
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
      container.replaceChildren();
      const found = findItem(selectedId);
      if (!found) {
        const p = document.createElement('p');
        p.textContent = 'Select an item to edit its label and destination.';
        container.append(p);
        return;
      }
      const item = found.item;
      const title = document.createElement('h3');
      title.textContent = 'Edit menu item';
      container.append(title);

      function addField(caption, type, value, onChange, options = []) {
        const wrap = document.createElement('div');
        wrap.className = 'dd-mm-field';
        const label = document.createElement('label');
        label.textContent = caption;
        const input = document.createElement(type === 'select' ? 'select' : 'input');
        input.id = 'dd-mm-item-' + caption.toLowerCase().replace(/\\W+/g, '-');
        label.htmlFor = input.id;
        input.className = 'form-control';
        if (type === 'select') {
          for (const [key, text] of options) input.add(new Option(text, key));
        } else {
          input.type = type;
        }
        input.value = value;
        // These controls do not represent individual CMS FormFields and are
        // never submitted; the hidden MenuState is the source of truth.
        input.classList.add('no-change-track');
        input.removeAttribute('name');
        input.addEventListener('change', () => {
          onChange(input.value);
          markChanged();
        });
        wrap.append(label, input);
        container.append(wrap);
        return input;
      }
      addField('Label', 'text', item.title, value => item.title = value);
      addField('Link type', 'select', item.type, value => {
        item.type = value;
        item.pageId = 0;
        item.pageTitle = '';
        item.url = '';
      }, [['heading','Heading only'],['page','Internal page'],['url','External URL']]);

      if (item.type === 'page') {
        const wrap = document.createElement('div');
        wrap.className = 'dd-mm-field';
        const label = document.createElement('label');
        label.textContent = 'Internal page';
        const value = document.createElement('p');
        value.className = 'dd-mm-page-current';
        value.textContent = item.pageId ? (item.pageTitle || 'Page #' + item.pageId) : 'No page selected';
        const choose = button(item.pageId ? 'Change page…' : 'Choose page…', () => openPagePicker(item.id));
        wrap.append(label, value, choose);
        container.append(wrap);
      }
      if (item.type === 'url') {
        addField('External URL', 'url', item.url, value => item.url = value);
      }
      if (item.type !== 'heading') {
        const line = document.createElement('label');
        line.className = 'dd-mm-checkbox';
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.className = 'no-change-track';
        check.checked = !!item.openInNew;
        check.addEventListener('change', () => {
          item.openInNew = check.checked;
          markChanged();
        });
        const caption = document.createElement('span');
        caption.textContent = 'Open in new tab';
        line.append(check, caption);
        container.append(line);
      }
    }

    function buildPagePicker() {
      const dialog = document.createElement('dialog');
      dialog.className = 'dd-mm-dialog dd-mm-page-dialog';
      dialog.dataset.mmPageDialog = '';
      const heading = document.createElement('h3');
      heading.textContent = 'Select internal page';
      const search = document.createElement('input');
      search.type = 'search';
      search.className = 'form-control';
      search.placeholder = 'Search pages…';
      search.setAttribute('aria-label', 'Search pages');
      const navigation = document.createElement('div');
      navigation.className = 'dd-mm-page-navigation';
      const back = button('← Back', () => {
        if (pageTrail.length) {
          pageTrail.pop();
          refreshPages();
        }
      });
      navigation.append(back);
      const list = document.createElement('div');
      list.className = 'dd-mm-page-results';
      list.setAttribute('aria-live', 'polite');
      let timer;
      search.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => refreshPages(), 200);
      });
      const actions = document.createElement('div');
      actions.className = 'dd-mm-dialog-actions';
      actions.append(button('Cancel', () => dialog.close()));
      dialog.append(heading, search, navigation, list, actions);
      return dialog;
    }

    function openPagePicker(id) {
      pageTarget = id;
      pageTrail.length = 0;
      const dialog = root.querySelector('[data-mm-page-dialog]');
      const search = dialog.querySelector('input[type="search"]');
      search.value = '';
      dialog.showModal();
      refreshPages();
      search.focus();
    }

    async function refreshPages() {
      const dialog = root.querySelector('[data-mm-page-dialog]');
      if (!dialog?.open) return;
      const search = dialog.querySelector('input[type="search"]');
      const query = search.value.trim();
      const list = dialog.querySelector('.dd-mm-page-results');
      const back = dialog.querySelector('.dd-mm-page-navigation button');
      back.hidden = !!query || !pageTrail.length;
      const requestId = ++nextPageRequest;
      list.textContent = query && query.length < 2 ? 'Enter at least two characters.' : 'Loading pages…';
      if (query && query.length < 2) return;
      try {
        const endpoint = root.dataset.pageSearchUrl;
        const url = endpoint + (endpoint.includes('?') ? '&' : '?') +
          (query ? 'q=' + encodeURIComponent(query) : 'parent=' + (pageTrail.at(-1)?.id || 0));
        const response = await fetch(url, { credentials: 'same-origin' });
        if (!response.ok) throw Error('Could not load pages (' + response.status + ').');
        const pages = await response.json();
        if (requestId !== nextPageRequest || !dialog.open) return;
        if (!Array.isArray(pages)) throw Error('Unexpected page search response.');
        list.replaceChildren();
        if (!pages.length) list.textContent = 'No pages found.';
        for (const page of pages) {
          const line = document.createElement('div');
          line.className = 'dd-mm-page-row';
          const select = button(page.title, () => {
            const item = findItem(pageTarget)?.item;
            if (!item || item.type !== 'page') return;
            item.pageId = Number(page.id);
            item.pageTitle = page.title;
            dialog.close();
            markChanged();
          });
          select.className = 'dd-mm-page-select';
          select.title = page.path || page.title;
          line.append(select);
          if (!query && page.hasChildren) {
            const children = button('Children ›', () => {
              pageTrail.push({ id: page.id, title: page.title });
              refreshPages();
            });
            children.setAttribute('aria-label', 'Browse children of ' + page.title);
            line.append(children);
          }
          list.append(line);
        }
      } catch (error) {
        if (requestId === nextPageRequest) list.textContent = error.message;
      }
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
      const sidebar = root.querySelector('.dd-mm-sidebar');
      const header = root.querySelector('[data-mm-menu-header]');
      const workspace = root.querySelector('.dd-mm-workspace');
      const treeArea = root.querySelector('.dd-mm-tree-panel');
      const details = root.querySelector('.dd-mm-details-panel');
      if (!sidebar || !header || !workspace || !treeArea || !details) return;

      // Only replace the sidebar and menu-tree content, not the CMS FormFields.
      sidebar.replaceChildren();
      const sh = document.createElement('h3'); sh.textContent = 'Menus'; sidebar.append(sh);
      for (const entry of working.menus) {
        const tab = document.createElement('button'); tab.type = 'button';
        tab.className = 'dd-mm-tab'; tab.setAttribute('aria-current', String(activeKey === entry.key));
        tab.textContent = entry.title;
        if (modified(entry)) {
          const badge = document.createElement('span');
          badge.className = 'badge status-modified dd-mm-modified';
          badge.textContent = 'Modified'; tab.append(badge);
        }
        tab.addEventListener('click', () => { activeKey = entry.key; selectedId = null; collapsed.clear(); render(); });
        sidebar.append(tab);
      }
      sidebar.append(button('+ Add menu', () => openCreateMenuDialog()));

      const saveControl = button(saving ? 'Saving…' : 'Save all', saveAll, saving || !dirty());
      saveControl.className = 'btn btn-primary dd-mm-save';
      sidebar.append(saveControl);
      const status = document.createElement('p');
      status.className = 'dd-mm-status'; status.dataset.mmStatus = '';
      status.setAttribute('role', 'status');
      status.textContent = dirty() ? 'Unsaved changes' : 'All changes saved';
      sidebar.append(status);

      header.replaceChildren();
      treeArea.replaceChildren();
      // Persist error feedback across normal editor rerenders.
      if (!root.querySelector('[data-mm-error]')) {
        const error = document.createElement('p');
        error.className = 'alert alert-danger dd-mm-error';
        error.dataset.mmError = '';
        error.setAttribute('role', 'alert');
        error.hidden = true;
        header.before(error);
      }
      workspace.hidden = !menu;
      if (menu) {
        const heading = document.createElement('h3');
        heading.textContent = menu.title;
        if (modified(menu)) {
          const badge = document.createElement('span');
          badge.className = 'badge status-modified dd-mm-modified';
          badge.textContent = 'Modified'; heading.append(' ', badge);
        }
        const keyInfo = document.createElement('p');
        keyInfo.className = 'dd-mm-key';
        const keyLabel = document.createElement('span'); keyLabel.textContent = 'Menu key: ';
        const keyValue = document.createElement('code'); keyValue.textContent = menu.key;
        keyInfo.append(keyLabel, keyValue);
        header.append(heading, keyInfo);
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
        treeArea.append(tools, renderTree(menu.items, null, 1));
        itemEditor(details);
      } else {
        const message = document.createElement('p');
        message.textContent = 'Create a menu to begin.';
        header.append(message);
      }
      if (!root.querySelector('[data-mm-dialog]')) {
        const dialog = document.createElement('dialog'); dialog.className = 'dd-mm-dialog';
        dialog.dataset.mmDialog = '';
        const heading = document.createElement('h3'); heading.textContent = 'Move item';
        const description = document.createElement('p'); description.dataset.mmMoveDescription = '';
        const picker = document.createElement('select'); picker.setAttribute('aria-label', 'New parent');
        const actions = document.createElement('div'); actions.className = 'dd-mm-dialog-actions';
        actions.append(button('Cancel', () => dialog.close()), button('Move item', commitMove));
        dialog.append(heading, description, picker, actions); root.append(dialog);
        root.append(buildCreateMenuDialog());
        root.append(buildPagePicker());
      }
      // The original action remains in the form for server-side routing.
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
