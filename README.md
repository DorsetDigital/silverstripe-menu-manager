# Silverstripe Menu Manager

A reusable, CMS 6-only hierarchical menu manager for Silverstripe.

> **Development status:** Pre-release. The module is undergoing integration testing against Silverstripe 6. The menu editor has been refactored to isolate its JavaScript controls from Silverstripe's React form widgets; do not treat it as production-ready until the DDEV smoke tests pass.

## Native LinkField integration prototype (development only)

This branch is an **isolated proof of integration**, not the completed replacement of
the existing menu editor. It adds `silverstripe/linkfield:^5` and a `LinkTarget` has-one
relation on `MenuItem`, but **deliberately retains** the current working
`/admin/menu-manager` editor while we verify LinkField's native record-backed
modal and save/publish behaviour. Existing development data does not need to be
migrated.

To try this branch in the DDEV project:

```bash
ddev composer require 'dorsetdigital/silverstripe-menu-manager:dev-fix/linktarget-prototype'
ddev sake dev/build flush=1
```

1. In **Menus**, create a menu and an item, and save it to give the item a real ID.
2. Open **Menu Link Prototype** (`/admin/menu-link-prototype`) in the CMS.
3. Open the saved menu item, find **Link target** and use its native LinkField
   modal to add an internal page link; try changing to an external URL or another
   supported LinkField type. The old **Link type** dropdown should not appear.
4. Save and reload the item. Confirm the LinkTarget relation is retained, and check whether
   it has a published version.
5. If you still see **Failed to load link(s)**, inspect the Network request to `/admin/linkfield/data` for the actual HTTP status and response. In particular the request must **not** contain `itemIDs[]=NaN`.
6. Verify the standard **Menus** screen still saves as before (this branch does not
   yet use the new Link relation in its JSON/editor/frontend APIs).

The decision gate is whether the genuine LinkField modal can work correctly for
a menu-owned record in our CMS. Only after that passes should we remove
`PageID`, `ExternalURL`, and `OpenInNew`, switch to two item types, and
wire `NavigationService` to the LinkTarget relation.

**Versioning:** LinkField's Link objects are versioned by default. The module
will not globally remove `Versioned` from `Link`, since other site features
may use it. Publication and atomicity with Save all need to be designed and
verified before this integration can replace the existing editor.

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
- The internal page picker is Silverstripe's native `TreeDropdownField` targeting `SiteTree`. It is rendered once in the CMS form and remains mounted as menu items change. The editor synchronises only the selected page ID with the JSON menu state; the field is excluded from independent change tracking.
- Menus are unversioned and take effect on save; a static frontend must rebuild to receive changes.

## DDEV smoke test before releasing

1. Add a menu, leave the identifier blank and confirm a generated key. Navigate away without saving and confirm the CMS warns.
2. Add a heading, an external URL and an internal page link. Confirm the **native Silverstripe page tree selector** appears in the right panel, search/browse for a page and select it. Switch to another menu item and back to confirm the selection remains.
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
- Verify the **native TreeDropdownField** is mounted and receives selection changes in the CMS, including keyboard navigation, searching and switching between menu items.
- Audit the server-side hierarchy validation, transaction semantics and optimistic-revision race behaviour.
- Verify permissions and FormAction CSRF protection with an authenticated and unauthenticated integration test.
- Test nested global template iteration, valid URL resolution, no unpublished page leaks, save conflict behaviour and missing-link handling.
- Test drag/reorder on touch devices; the current native HTML drag is an interim replacement for the SortableJS prototype, with menu actions as a fallback.
- Add and run the Silverstripe PHPUnit integration suite and JS interaction tests.
