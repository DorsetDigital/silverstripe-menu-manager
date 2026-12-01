# Silverstripe Menu Manager

A reusable, CMS 6-only hierarchical menu manager for Silverstripe.

> **Development status:** Pre-release. The module is undergoing integration testing against Silverstripe 6. The menu editor has been refactored to isolate its JavaScript controls from Silverstripe's React form widgets; do not treat it as production-ready until the DDEV smoke tests pass.

## Native LinkField editor

The menu editor at `/admin/menu-manager` provides **Header only** and **Link**
items. A Link uses Silverstripe's `silverstripe/linkfield` module; its
`LinkTarget` relation allows the site's installed link types (internal page,
external URL, email, file, phone, and optional custom types).

Menu items are persisted automatically as soon as they are added. A newly
created Link therefore gets a real owner ID and the native LinkField appears
without requiring a manual Save all. LinkField's modal writes its link record;
the editor publishes the owned link automatically via `$owns = ['LinkTarget']`
and `publishRecursive()`.

The menu hierarchy, labels, and ordering are saved automatically after a
short debounce. Requests are serialised, temporary IDs are mapped to persisted
IDs, and optimistic revision checks still prevent silent overwrite. LinkField
owns its relation ID; hierarchy writes never overwrite it from stale JSON.

No separate ModelAdmin prototype is installed, and there is no migration
from the old development-only page/URL menu item fields. Run a development
schema build after updating the module:

```bash
ddev composer update dorsetdigital/silverstripe-menu-manager
ddev sake dev/build flush=1
```

**Browser acceptance checks:**
1. Add a menu and a Link. Verify it saves automatically and LinkField appears without clicking Save all.
2. Add a header, edit its label, and confirm it persists after reload.
3. Add an internal page or external link in the native modal. Confirm published navigation updates without a separate save.
4. Rapidly add and reorder nested items; verify no duplicates, lost edits or broken selected item.
5. Delete a menu via its sidebar dot menu, confirm, and verify it disappears after reload.
6. Simulate a failed request and verify the visible error and Retry save control.

## Goals

- Multiple named menus with stable keys (`main`, `footer`, `legal`).
- Native LinkField destinations (pages, external URLs, files, email, telephone) and header-only items.
- Hierarchical ordering with a configurable maximum depth.
- Automatic persistence of hierarchy and links, with immediate publication (no menu draft states).
- Consistent Silverstripe admin appearance, unobtrusive saving status and explicit retry on failure.
- Frontend-independent PHP and SSViewer read APIs.

## Menu keys

Each menu has an editor-facing title and a unique, stable **menu key**. The key appears read-only at the top of the menu editor and is used by templates and other consumers. Keys begin with a lowercase letter and can contain lowercase letters, digits, hyphens and underscores. New menus suggest a key based on the title; editors can change it during creation. Renaming the menu title does not change its key.

## Intended template API

```ss
<% loop $Navigation('footer') %>
  <% if $Link %><a href="$Link">$Title</a><% else %><span>$Title</span><% end_if %>
  <% if $HasChildren %>
    <ul>
      <% loop $Children %><li>$Title</li><% end_loop %>
    </ul>
  <% end_if %>
<% end_loop %>
```

The global calls `NavigationGlobalProvider::navigation()`, which delegates to `NavigationService::getItems()`.

## PHP / headless API

```php
$service = SilverStripe\Core\Injector\Injector::inst()
    ->get(DorsetDigital\MenuManager\Service\NavigationService::class);

$items = $service->getItems('footer'); // ArrayList of viewable nodes
$tree = $service->toArray('footer');  // nested JSON-ready arrays for Astro
```

No module-owned public HTTP endpoint is created; projects can expose only the menus they need.

## Local development installation

The package is published on Packagist. During integration testing use the latest main branch:

```bash
ddev composer require dorsetdigital/silverstripe-menu-manager:dev-main
ddev sake dev/build flush=1
```

Open `/admin/menu-manager` as an administrator.

## Editor architecture

Silverstripe handles the CMS shell, authentication, security tokens,
DataObjects, transactional persistence and native LinkField. Only hierarchy
controls and the local editing state use custom JavaScript.

- New records are created by an immediate auto-save; their real IDs are returned
  and applied to the selection and hierarchy without clearing unsent edits.
- Subsequent changes auto-save after a brief debounce. The client serialises
  requests and a stale revision returns a conflict instead of overwriting
  someone else's edits.
- Save failures retain pending changes, show an error and provide a Retry save
  action. There is no Save all toolbar or MODIFIED badge.
- LinkField saves a link through its own modal; the menu editor separately
  publishes the owned LinkTarget. Menu items are unversioned and updates take
  effect without an explicit publication action.
- A static frontend must still rebuild to incorporate navigation changes.

## DDEV smoke test before releasing

Create a clean menu, add a Link and confirm it becomes editable as soon
as the item is persisted. Exercise internal and external LinkField types,
header labels, rapid item creation, nested moves, deletion and reloads.
Simulate a failed POST in browser DevTools to ensure the retry path works.
