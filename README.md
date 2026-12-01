# Silverstripe Menu Manager

A reusable, CMS 6-only hierarchical menu manager for Silverstripe.

> **Development status:** Pre-release. The module is undergoing integration testing against Silverstripe 6. The menu editor has been refactored to isolate its JavaScript controls from Silverstripe's React form widgets; do not treat it as production-ready until the DDEV smoke tests pass.

## Goals

- Multiple named menus with stable keys (`main`, `footer`, `legal`).
- Internal SiteTree links, external links and heading-only items.
- Hierarchical ordering with a configurable maximum depth.
- One editing form, one Save operation, immediate publication (no menu draft states).
- Consistent Silverstripe admin appearance, per-menu Modified indicators and a shared unsaved-changes warning.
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

The CMS shell, authentication, FormAction CSRF validation, DataObjects and transactional validation remain Silverstripe-owned. Only the menu editor's controls and its local working state are custom JavaScript; there is **no React dependency or frontend build step**.

- **Save all** submits `MenuState` and the CMS form's `SecurityID` to the existing protected `EditForm` action. The action responds with JSON and, on success, an authoritative snapshot containing real IDs and the current revision.
- Client-side **MODIFIED** badges are calculated against the last successfully saved snapshot. Errors and revision conflicts leave edits intact and visible.
- The editor refreshes Silverstripe's own dirty-form tracker after a successful save so CMS navigation warnings continue to work.
- The internal page picker browses `SiteTree` children or searches titles through the ADMIN-protected `searchPages` endpoint. It does not use or manipulate `TreeDropdownField` internals.
- Menus are unversioned and take effect on save; a static frontend must rebuild to receive changes.

## DDEV smoke test before releasing

1. Add a menu, leave the identifier blank and confirm a generated key. Navigate away without saving and confirm the CMS warns.
2. Add a heading, an external URL and an internal page link. Use the page picker to browse into a child and select it; confirm the chosen page appears in item details.
3. Save all. Verify the network request returns JSON with `ok: true` and a `state`, that MODIFIED disappears, and the CMS does not warn on leaving.
4. Reload the menu manager. Verify the menu and its children persist, page selections remain correct and their IDs are positive.
5. Edit and save again, including a sibling reorder and moving a subtree. Confirm the next page load retains the order.
6. Open another editor with the same menus, save in the first editor, then attempt to save from the stale editor. Confirm HTTP 409, a visible conflict message and that unsaved work stays visible.
7. Attempt to save a page link with no selection or an invalid URL. Confirm a validation message appears and no changes persist.

The PHP service tests verify canonical IDs, repeat saves, invalid page rejection and revision conflicts; the full CMS browser flow above still needs verification in a real app.

## Prototyping

See [the UI prototype](prototype/menu-editor.html) on the feature branch. Dragging reorders siblings only; use a contextual Move to… action for changing parents.

## Development work remaining

- **Run the DDEV browser smoke test above**, including POST/CSRF behaviour and dirty-state reset after a successful save.
- Verify the standalone hierarchical **internal-page picker** against a real SiteTree, including keyboard navigation, deep trees and search result limits.
- Audit the server-side hierarchy validation, transaction semantics and optimistic-revision race behaviour.
- Verify permissions and FormAction CSRF protection with an authenticated and unauthenticated integration test.
- Test nested global template iteration, valid URL resolution, no unpublished page leaks, save conflict behaviour and missing-link handling.
- Test drag/reorder on touch devices; the current native HTML drag is an interim replacement for the SortableJS prototype, with menu actions as a fallback.
- Add and run the Silverstripe PHPUnit integration suite and JS interaction tests.
