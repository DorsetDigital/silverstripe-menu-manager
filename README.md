# Silverstripe Menu Manager

A reusable, CMS 6-only hierarchical menu manager for Silverstripe.

> **Development status:** First working implementation is on the draft feature branch. It includes a CMS admin screen, shared form, menu models, a transactional save service and a template/PHP read API. **It has not yet been installed or tested in a real Silverstripe 6 project.** This is not a release or production-ready module.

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

## Local development install (feature branch only)

Add this repository as a VCS repository in the consuming project's `composer.json`, then install the branch:

```bash
composer config repositories.dd-menu-manager vcs https://github.com/DorsetDigital/silverstripe-menu-manager
composer require dorsetdigital/silverstripe-menu-manager:dev-feature/menu-editor-prototype
```

Run `dev/build?flush=1` and open `/admin/menu-manager` as an administrator.

The module intentionally does not enable a public HTTP navigation API. Projects should call `NavigationService` and serialise `toArray('footer')` from their own public API endpoint.

## Prototyping

See [the UI prototype](prototype/menu-editor.html) on the feature branch. Dragging reorders siblings only; use a contextual Move to… action for changing parents.

## Development work remaining

- **Run against an actual Silverstripe 6 CMS**; verify admin form renders, saves, and that CMS unsaved-change navigation warnings fire for the single hidden JSON field.
- Verify the new **CMS-backed searchable internal-page picker** against a real SiteTree; improve keyboard navigation and editor feedback, and consider native TreeDropdownField integration if warranted.
- Audit the server-side hierarchy validation, transaction semantics and optimistic-revision race behaviour.
- Use real SiteTree selectors, permission checks and CSRF protection.
- Test nested global template iteration, valid URL resolution, no unpublished page leaks, save conflict behaviour and missing-link handling.
- Test drag/reorder on touch devices; the current native HTML drag is an interim replacement for the SortableJS prototype, with menu actions as a fallback.
- Add and run the Silverstripe PHPUnit integration suite and JS interaction tests.
