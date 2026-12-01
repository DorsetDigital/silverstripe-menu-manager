(() => {
  'use strict';

  // Use Silverstripe's CMS translation dictionaries; always retain English fallbacks.
  const t = (key, fallback, values = {}) => {
    const translated = window.ss?.i18n?._t('DDMenuManager.' + key, fallback) || fallback;
    return Object.entries(values).reduce((text, [name, value]) =>
      text.replaceAll('{' + name + '}', String(value)), translated);
  };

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
    try { original = JSON.parse(field.value); } catch { root.textContent = t('COULD_NOT_LOAD_DATA', 'Could not load menu data.'); return; }
    if (!original || !Array.isArray(original.menus)) return;
    initialised.add(root);

    let working = deepCopy(original);
    let activeKey = null;
    let selectedId = null;
    let movingId = null;
    let nextTemporaryId = -1;
    const collapsed = new Set();
    let draggedItem = null;

    function collapseMenu(menu) {
      collapsed.clear();
      if (menu) eachItem(menu.items, item => {
        if (item.children.length) collapsed.add(item.id);
      });
    }

    function clearDragFeedback() {
      root.querySelectorAll('.dd-mm-drop-before, .dd-mm-drop-after, .dd-mm-dragging')
        .forEach(element => element.classList.remove(
          'dd-mm-drop-before', 'dd-mm-drop-after', 'dd-mm-dragging'
        ));
      draggedItem = null;
    }
    // Dropping outside the list or pressing Escape clears visual state.
    root.addEventListener('dragend', clearDragFeedback);
    root.addEventListener('drop', event => {
      if (!event.target.closest('.dd-mm-row')) clearDragFeedback();
    });


    let saving = false;
    let changeVersion = 0;
    let savedVersion = 0;
    let saveTimer = null;
    let saveError = '';
    const publishTimers = new Map();
    const publishing = new Set();
    const republish = new Set();
    const failedPublish = new Set();
    // A single native LinkField is mounted for the selected persisted owner.
    const linkHost = root.querySelector('[data-mm-link-target]');
    let loadedLinkItem = null;
    let linkRequest = 0;
    let linkObserver = null;

    function clearLinkField() {
      ++linkRequest;
      loadedLinkItem = null;
      linkObserver?.disconnect();
      linkObserver = null;
      // Publishing is independent of the selected field. Switching items
      // must not cancel the publication of a link just saved in its modal.
      linkHost?.replaceChildren();
    }

    function queueLinkPublish(itemId) {
      if (!itemId || itemId < 1) return;
      clearTimeout(publishTimers.get(itemId));
      publishTimers.set(itemId, setTimeout(() => {
        publishTimers.delete(itemId);
        publishLink(itemId);
      }, 400));
      renderStatus();
    }

    async function publishLink(itemId) {
      if (publishing.has(itemId)) {
        republish.add(itemId);
        return;
      }
      publishing.add(itemId);
      renderStatus();
      try {
        const body = new FormData(form);
        body.set('id', String(itemId));
        const response = await fetch(root.dataset.publishLinkUrl, {
          method: 'POST', body, credentials: 'same-origin',
          headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' }
        });
        const result = await response.json();
        if (!response.ok || !result.ok) throw Error(result.error || t('PUBLISH_LINK_FAILED', 'Could not publish link target.'));
        failedPublish.delete(itemId);
        const item = findItem(itemId)?.item;
        if (item) {
          item.linkTargetId = Number(result.linkTargetId || 0);
          item.linkTitle = result.linkTitle || '';
        }
        // Publishing changes the version state on the server, but the mounted
        // LinkField still displays the data it fetched while the link was Draft.
        // Refresh only after publish succeeds, and only for the same selected
        // owner. The existing load path builds a new field with fresh Live state.
        if (selectedId === itemId && loadedLinkItem === itemId) {
          clearLinkField();
        }
        render();
      } catch (error) {
        saveError = error.message || t('PUBLISH_LINK_FAILED', 'Could not publish link target.');
        showError(saveError);
        // Retried by the visible retry action, not a silent retry loop.
        failedPublish.add(itemId);
      } finally {
        publishing.delete(itemId);
        if (republish.delete(itemId)) queueLinkPublish(itemId);
        renderStatus();
        clearNativeDirtyState();
      }
    }

    async function loadLinkField() {
      if (!linkHost) return;
      const item = findItem(selectedId)?.item;
      if (!item || item.type !== 'link') {
        if (loadedLinkItem !== null || linkHost.childNodes.length) clearLinkField();
        return;
      }
      if (item.id <= 0) {
        if (loadedLinkItem !== item.id) {
          clearLinkField();
          loadedLinkItem = item.id;
          linkHost.textContent = t('CREATING_LINK', 'Creating link item…');
        }
        return;
      }
      if (loadedLinkItem === item.id) return;
      clearLinkField();
      loadedLinkItem = item.id;
      linkHost.textContent = t('LOADING_LINK', 'Loading link editor…');
      const request = ++linkRequest;
      try {
        const endpoint = root.dataset.linkTargetUrl;
        const response = await fetch(endpoint + (endpoint.includes('?') ? '&' : '?') +
          'id=' + encodeURIComponent(item.id), { credentials: 'same-origin' });
        if (!response.ok) throw Error(t('LOAD_LINK_HTTP', 'Could not load link editor (HTTP {status}).', { status: response.status }));
        const html = await response.text();
        if (request !== linkRequest) return;
        linkHost.innerHTML = html;
        const input = linkHost.querySelector('input[name="LinkTarget"]');
        if (!input || !linkHost.querySelector('.entwine-linkfield')) {
          throw Error(t('NO_NATIVE_LINKFIELD', 'The CMS did not return a native LinkField.'));
        }
        // LinkField persists its own owner relation and is published separately.
        // It must not mark our auto-saving parent CMS form as unsaved.
        input.classList.add('no-change-track');

        // Native LinkField invokes onChange after a successful modal save,
        // including when editing an existing link without changing its ID.
        // Its entwine refresh redraws React content, which we observe without
        // replacing the React-owned nodes.
        let userOpenedField = false;
        let lastValue = Number(input.value || 0);
        let modalWasOpen = false;
        linkHost.addEventListener('click', () => { userOpenedField = true; });
        const inspect = () => {
          if (request !== linkRequest || !userOpenedField) return;
          const value = Number(input.value || 0);
          if (!Number.isSafeInteger(value) || value < 0) return;

          // Opening the link-type picker or editing modal also redraws React.
          // These are NOT saves. Wait until the new LinkField relation has an
          // actual ID, or an existing edit modal has closed.
          const modalOpen = !!linkHost.querySelector('[role="dialog"], .modal.show, .modal.in');
          if (modalOpen) {
            modalWasOpen = true;
            return;
          }
          const relationChanged = value !== lastValue;
          const editCompleted = modalWasOpen && value > 0;
          modalWasOpen = false;
          if (!relationChanged && !editCompleted) return;
          lastValue = value;

          const current = findItem(item.id)?.item;
          if (current) current.linkTargetId = value;
          queueLinkPublish(item.id);
        };
        linkObserver = new MutationObserver(inspect);
        linkObserver.observe(linkHost, { childList: true, subtree: true });
        input.addEventListener('change', inspect);
      } catch (error) {
        if (request === linkRequest) linkHost.textContent = error.message;
      }
    }

    function remapIds(map) {
      if (!map) return;
      const get = id => Object.prototype.hasOwnProperty.call(map, String(id)) ?
        Number(map[String(id)]) : id;
      for (const menu of working.menus) {
        menu.id = get(menu.id);
        const visit = rows => rows.forEach(row => {
          row.id = get(row.id);
          visit(row.children);
        });
        visit(menu.items);
      }
      selectedId = selectedId === null ? null : get(selectedId);
      movingId = movingId === null ? null : get(movingId);
      const previous = [...collapsed];
      collapsed.clear();
      previous.forEach(id => collapsed.add(get(id)));
    }

    function scheduleSave(immediate = false) {
      clearTimeout(saveTimer);
      if (saving) return;
      saveTimer = setTimeout(flushSave, immediate ? 0 : 400);
    }

    async function flushSave() {
      clearTimeout(saveTimer);
      if (saving || changeVersion === savedVersion) return;
      saving = true;
      saveError = '';
      clearError();
      renderStatus();
      const version = changeVersion;
      // Keep the authoritative hierarchy revision from the last save while
      // sending a snapshot of the editor state at this exact point.
      const payload = deepCopy(working);
      const body = new FormData(form);
      body.set('MenuState', JSON.stringify(payload));
      try {
        const response = await fetch(root.dataset.menuSaveUrl, {
          method: 'POST', body, credentials: 'same-origin',
          headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' }
        });
        if (!(response.headers.get('Content-Type') || '').includes('application/json')) {
          throw Error(t('UNEXPECTED_HTTP', 'The CMS returned an unexpected response (HTTP {status}).', { status: response.status }));
        }
        const result = await response.json();
        if (!response.ok || !result.ok || !result.state) {
          throw Error(result.error || t('SAVE_HTTP', 'Automatic save failed (HTTP {status}).', { status: response.status }));
        }

        // Changes may have happened while this request was in flight. Never
        // replace unsent edits; remap only the newly persisted IDs.
        remapIds(result.idMap);
        savedVersion = version;
        original = deepCopy(result.state);
        if (changeVersion === version) {
          working = deepCopy(result.state);
        } else {
          working.revision = result.state.revision;
        }
        saveError = '';
        clearError();
        synchronize();
      } catch (error) {
        // Preserve the unsaved editor state and offer a visible manual retry.
        saveError = error.message || t('SAVE_FAILED', 'Automatic save failed.');
        showError(saveError);
      } finally {
        saving = false;
        render();
        if (!saveError && changeVersion !== savedVersion) scheduleSave(true);
        clearNativeDirtyState();
      }
    }

    function showError(message) {
      const banner = root.querySelector('[data-mm-error]');
      if (banner) {
        banner.textContent = message;
        banner.hidden = false;
      }
      status(t('SAVE_NOT_SAVED', 'Save failed — changes not saved'));
    }

    function clearError() {
      const banner = root.querySelector('[data-mm-error]');
      if (banner) {
        banner.textContent = '';
        banner.hidden = true;
      }
    }

    const currentMenu = () => working.menus.find(m => m.key === activeKey);
    const dirty = () => changeVersion !== savedVersion;
    function clearNativeDirtyState() {
      if (dirty() || saving || saveError || publishing.size || publishTimers.size || failedPublish.size) {
        return;
      }
      // CMS navigation uses Silverstripe's changetracker; auto-managed fields
      // are excluded, but reset any 'dirty' signal raised by native LinkField.
      const $form = window.jQuery && window.jQuery(form);
      if ($form?.data('changetracker')) {
        $form.changetracker('reset');
      }
      form.classList.remove('changed');
    }
    function renderStatus() {
      const el = root.querySelector('[data-mm-status]');
      if (el) el.textContent = saveError ? t('SAVE_FAILED_STATUS', 'Save failed') :
        saving || publishing.size || publishTimers.size ? t('SAVING', 'Saving…') :
        dirty() ? t('SAVING_SOON', 'Saving shortly…') : t('ALL_SAVED', 'All changes saved');
    }
    function status(message) {
      const el = root.querySelector('[data-mm-status]');
      if (el) el.textContent = message;
    }
    function synchronize() {
      // The hidden state exists solely to initialise this editor; no CMS
      // change-tracker events are sent because saves happen automatically.
      field.value = JSON.stringify(working);
    }
    function markChanged(immediate = false) {
      ++changeVersion;
      synchronize();
      scheduleSave(immediate);
      render();
    }
    window.addEventListener('beforeunload', event => {
      if (dirty() || saving || saveError || publishing.size || publishTimers.size || failedPublish.size) {
        event.preventDefault();
        event.returnValue = '';
      }
    });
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
    function itemDisplayTitle(item) {
      return item.title || item.linkTitle || (item.type === 'link' ? t('NEW_LINK', 'New link') : t('UNTITLED', 'Untitled'));
    }
    function branchDepth(item) {
      return 1 + Math.max(0, ...item.children.map(branchDepth));
    }
    function descendants(item) {
      const result = new Set([item.id]);
      eachItem(item.children, child => result.add(child.id));
      return result;
    }
    function button(label, action, disabled = false, variant = 'outline-secondary') {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-' + variant + ' dd-mm-button';
      b.textContent = label;
      b.disabled = disabled;
      b.addEventListener('click', action);
      return b;
    }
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
      if (!found || !confirm(t('CONFIRM_DELETE_ITEM', 'Delete "{title}" and its children?', { title: itemDisplayTitle(found.item) }))) return;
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
      picker.add(new Option(t('TOP_LEVEL', 'Top level'), 'root'));
      eachItem(menu.items, (item, depth) => {
        if (!excluded.has(item.id) && depth + branchDepth(found.item) <= menu.maxDepth) {
          picker.add(new Option('\u00a0\u00a0\u00a0\u00a0'.repeat(depth) + (depth ? '↳ ' : '') + itemDisplayTitle(item), String(item.id)));
        }
      });
      picker.value = found.parent ? String(found.parent.id) : 'root';
      dialog.querySelector('[data-mm-move-description]').textContent =
        t('MOVE_DESCRIPTION', 'Move "{title}" and its children under:', { title: itemDisplayTitle(found.item) });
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
      return { id: nextTemporaryId--, title: '', type: 'link',
        linkTargetId: 0, linkTitle: '', children: [] };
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
        drag.title = t('DRAG_HINT', 'Drag to reorder within this level; use Move to… to change parent');
        drag.setAttribute('aria-label', t('DRAG_LABEL', 'Drag {title} to reorder', { title: itemDisplayTitle(item) }));
        drag.draggable = true;
        drag.addEventListener('dragstart', event => {
          event.stopPropagation();
          clearDragFeedback();
          draggedItem = { id: item.id, parent: parentId === null ? 'root' : parentId };
          event.dataTransfer.setData('text/plain', JSON.stringify(draggedItem));
          event.dataTransfer.effectAllowed = 'move';
          // Dragging the handle normally previews only the tiny glyph. Use
          // the whole visible row as the browser's native drag ghost instead.
          event.dataTransfer.setDragImage(row, 24, row.offsetHeight / 2);
          row.classList.add('dd-mm-dragging');
        });
        row.append(drag);

        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'dd-mm-toggle';
        toggle.disabled = !item.children.length;
        toggle.textContent = item.children.length ? (collapsed.has(item.id) ? '▸' : '▾') : '';
        toggle.setAttribute('aria-label', t('TOGGLE_CHILDREN', 'Toggle children of {title}', { title: itemDisplayTitle(item) }));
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
        label.textContent = item.title || item.linkTitle || (item.type === 'link' ? t('NEW_LINK', 'New link') : t('UNTITLED', 'Untitled'));
        label.addEventListener('click', () => { selectedId = item.id; render(); });
        row.append(label);

        const actions = document.createElement('details');
        actions.className = 'dd-mm-actions';
        const summary = document.createElement('summary');
        summary.textContent = '⋯';
        summary.setAttribute('aria-label', t('ITEM_ACTIONS', 'Actions for {title}', { title: itemDisplayTitle(item) }));
        actions.append(summary);
        const list = document.createElement('div');
        list.className = 'dd-mm-action-list';
        const action = (text, handler, disabled = false) => {
          const b = document.createElement('button');
          b.type = 'button'; b.textContent = text; b.disabled = disabled;
          b.addEventListener('click', handler); list.append(b);
        };
        action(t('MOVE_UP', 'Move up'), () => moveSibling(item.id, -1), index === 0);
        action(t('MOVE_DOWN', 'Move down'), () => moveSibling(item.id, 1), index === items.length - 1);
        action(t('MOVE_TO', 'Move to…'), () => openMove(item.id));
        action(t('DELETE', 'Delete…'), () => removeItem(item.id));
        actions.append(list); row.append(actions);
        li.append(row);

        // Reorder only siblings. Show a precise insertion line (above/below)
        // and never suggest a valid drop for a different parent or itself.
        const sameParent = () => draggedItem &&
          draggedItem.parent === (parentId === null ? 'root' : parentId) &&
          draggedItem.id !== item.id;
        const dropAfter = event => {
          const bounds = row.getBoundingClientRect();
          return event.clientY > bounds.top + bounds.height / 2;
        };
        row.addEventListener('dragover', event => {
          if (!draggedItem) return;
          event.preventDefault();
          const valid = sameParent();
          event.dataTransfer.dropEffect = valid ? 'move' : 'none';
          root.querySelectorAll('.dd-mm-drop-before, .dd-mm-drop-after').forEach(node =>
            node.classList.remove('dd-mm-drop-before', 'dd-mm-drop-after'));
          if (valid) row.classList.add(dropAfter(event) ? 'dd-mm-drop-after' : 'dd-mm-drop-before');
        });
        row.addEventListener('dragleave', event => {
          if (!row.contains(event.relatedTarget)) {
            row.classList.remove('dd-mm-drop-before', 'dd-mm-drop-after');
          }
        });
        row.addEventListener('drop', event => {
          if (!draggedItem) return;
          event.preventDefault();
          event.stopPropagation();
          const source = draggedItem;
          const valid = sameParent();
          const after = dropAfter(event);
          clearDragFeedback();
          if (!valid) return;
          const origin = items.findIndex(x => x.id === source.id);
          const destination = items.findIndex(x => x.id === item.id);
          if (origin < 0 || destination < 0) return;
          const insertion = destination + (after ? 1 : 0) - (origin < destination + (after ? 1 : 0) ? 1 : 0);
          if (insertion === origin) return;
          const [moving] = items.splice(origin, 1);
          items.splice(insertion, 0, moving);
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
        p.textContent = t('SELECT_ITEM', 'Select an item to edit its label and destination.');
        container.append(p);
        return;
      }
      const item = found.item;
      const title = document.createElement('h3');
      title.textContent = t('EDIT_ITEM', 'Edit menu item');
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
      if (item.type === 'heading') {
        addField(t('LABEL', 'Label'), 'text', item.title, value => item.title = value);
      }
      addField(t('ITEM_TYPE', 'Item type'), 'select', item.type, value => {
        item.type = value;
        if (value === 'heading') {
          item.linkTargetId = 0;
          item.linkTitle = '';
        } else {
          item.title = '';
        }
      }, [['heading', t('HEADER_ONLY', 'Header only')], ['link', t('LINK', 'Link')]]);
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
      heading.textContent = t('CREATE_MENU', 'Create menu');

      const nameLabel = document.createElement('label');
      nameLabel.htmlFor = 'dd-mm-new-menu-name';
      nameLabel.textContent = t('MENU_NAME', 'Menu name');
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
      keyLabel.textContent = t('IDENTIFIER_OPTIONAL', 'Identifier (optional)');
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
      help.textContent = t('IDENTIFIER_HELP', 'Leave blank to generate from the menu name. Lowercase letters, numbers, hyphens and underscores only. Cannot be changed later.');

      const error = document.createElement('p');
      error.dataset.mmCreateError = '';
      error.className = 'dd-mm-field-error';
      error.setAttribute('role', 'alert');

      const actions = document.createElement('div');
      actions.className = 'dd-mm-dialog-actions';
      const cancel = button(t('CANCEL', 'Cancel'), () => dialog.close());
      const create = button(t('CREATE_MENU', 'Create menu'), () => {
        const title = name.value.trim();
        const identifier = key.value.trim() || menuKeyFromTitle(title);
        name.removeAttribute('aria-invalid');
        key.removeAttribute('aria-invalid');
        error.textContent = '';
        if (!title) {
          error.textContent = t('ENTER_MENU_NAME', 'Enter a menu name.');
          name.setAttribute('aria-invalid', 'true');
          name.focus();
          return;
        }
        if (title.length > 255) {
          error.textContent = t('MENU_NAME_TOO_LONG', 'Menu name must be 255 characters or fewer.');
          name.setAttribute('aria-invalid', 'true');
          name.focus();
          return;
        }
        if (!/^[a-z][a-z0-9_-]{0,99}$/.test(identifier)) {
          error.textContent = t('IDENTIFIER_INVALID', 'Identifier must start with a lowercase letter and contain only lowercase letters, numbers, hyphens or underscores (maximum 100 characters).');
          key.setAttribute('aria-invalid', 'true');
          key.focus();
          return;
        }
        if (working.menus.some(menu => menu.key === identifier)) {
          error.textContent = t('IDENTIFIER_EXISTS', 'This menu identifier is already in use.');
          key.setAttribute('aria-invalid', 'true');
          key.focus();
          return;
        }
        working.menus.push({ id: nextTemporaryId--, key: identifier, title, maxDepth: 4, items: [] });
        activeKey = identifier;
        selectedId = null;
        collapsed.clear();
        dialog.close();
        markChanged(true);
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
      const details = root.querySelector('[data-mm-item-controls]');
      if (!sidebar || !header || !workspace || !treeArea || !details) return;

      // Only replace the sidebar and menu-tree content, not the CMS FormFields.
      sidebar.replaceChildren();
      const sh = document.createElement('h3'); sh.textContent = t('MENUS', 'Menus'); sidebar.append(sh);
      for (const entry of working.menus) {
        const tab = document.createElement('button'); tab.type = 'button';
        tab.className = 'dd-mm-tab'; tab.setAttribute('aria-current', String(activeKey === entry.key));
        tab.textContent = entry.title;
        tab.addEventListener('click', () => { activeKey = entry.key; selectedId = null; collapseMenu(entry); render(); });
        const menuRow = document.createElement('div');
        menuRow.className = 'dd-mm-menu-row';
        menuRow.append(tab);
        const menuActions = document.createElement('details');
        menuActions.className = 'dd-mm-actions dd-mm-menu-actions';
        const menuSummary = document.createElement('summary');
        menuSummary.textContent = '⋯';
        menuSummary.setAttribute('aria-label', t('MENU_ACTIONS', 'Actions for menu {title}', { title: entry.title }));
        menuActions.append(menuSummary);
        const menuList = document.createElement('div');
        menuList.className = 'dd-mm-action-list';
        const deleteMenu = document.createElement('button');
        deleteMenu.type = 'button';
        deleteMenu.textContent = t('DELETE_MENU', 'Delete menu…');
        deleteMenu.addEventListener('click', () => {
          menuActions.open = false;
          if (!confirm(t('CONFIRM_DELETE_MENU', 'Delete menu "{title}" and all its items? This cannot be undone.', { title: entry.title }))) return;
          working.menus.splice(working.menus.indexOf(entry), 1);
          if (activeKey === entry.key) {
            activeKey = null;
            selectedId = null;
            collapsed.clear();
          }
          markChanged();
        });
        menuList.append(deleteMenu);
        menuActions.append(menuList);
        menuRow.append(menuActions);
        sidebar.append(menuRow);
      }
      const addMenu = button(t('ADD_MENU', '+ Add menu'), () => openCreateMenuDialog(), false, 'success');
      addMenu.classList.add('dd-mm-add-menu');
      sidebar.append(addMenu);

      const status = document.createElement('p');
      status.className = 'dd-mm-status'; status.dataset.mmStatus = '';
      status.setAttribute('role', 'status');
      status.textContent = saveError ? t('SAVE_FAILED_STATUS', 'Save failed') :
        saving || publishing.size || publishTimers.size ? t('SAVING', 'Saving…') :
        dirty() ? t('SAVING_SOON', 'Saving shortly…') : t('ALL_SAVED', 'All changes saved');
      sidebar.append(status);
      if (saveError) {
        sidebar.append(button(t('RETRY_SAVE', 'Retry save'), () => {
          saveError = '';
          for (const itemId of failedPublish) queueLinkPublish(itemId);
          if (dirty()) scheduleSave(true);
          clearError();
          render();
        }));
      }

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
        const keyInfo = document.createElement('p');
        keyInfo.className = 'dd-mm-key';
        const keyLabel = document.createElement('span'); keyLabel.textContent = t('MENU_KEY', 'Menu key: ');
        const keyValue = document.createElement('code'); keyValue.textContent = menu.key;
        keyInfo.append(keyLabel, keyValue);
        header.append(heading, keyInfo);
        const tools = document.createElement('div'); tools.className = 'dd-mm-toolbox';
        tools.append(button(t('ADD_LINK', '+ Add link'), () => {
          const item = newItem(); menu.items.push(item); selectedId = item.id; markChanged(true);
        }, false, 'outline-success'));
        tools.append(button(t('ADD_CHILD', '+ Add child'), () => {
          const found = findItem(selectedId);
          if (!found) return;
          if (found.level >= menu.maxDepth) return alert(t('MAX_DEPTH', 'Maximum depth reached.'));
          const item = newItem(); found.item.children.push(item);
          collapsed.delete(found.item.id); selectedId = item.id; markChanged(true);
        }, selectedId === null, 'outline-success'));
        treeArea.append(tools, renderTree(menu.items, null, 1));
        itemEditor(details);
      } else {
        const message = document.createElement('p');
        message.textContent = working.menus.length
          ? t('SELECT_MENU', 'Select a menu from the left to view its items.')
          : t('CREATE_MENU_TO_BEGIN', 'Create a menu to begin.');
        header.append(message);
      }
      if (!root.querySelector('[data-mm-dialog]')) {
        const dialog = document.createElement('dialog'); dialog.className = 'dd-mm-dialog';
        dialog.dataset.mmDialog = '';
        const heading = document.createElement('h3'); heading.textContent = t('MOVE_ITEM', 'Move item');
        const description = document.createElement('p'); description.dataset.mmMoveDescription = '';
        const picker = document.createElement('select'); picker.setAttribute('aria-label', t('NEW_PARENT', 'New parent'));
        const actions = document.createElement('div'); actions.className = 'dd-mm-dialog-actions';
        actions.append(button(t('CANCEL', 'Cancel'), () => dialog.close()), button(t('MOVE_ITEM', 'Move item'), commitMove));
        dialog.append(heading, description, picker, actions); root.append(dialog);
        root.append(buildCreateMenuDialog());
      }
      // Load the native field only after the surrounding controls are settled.
      // loadLinkField is idempotent across redraws of the tree and toolbar.
      loadLinkField();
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
