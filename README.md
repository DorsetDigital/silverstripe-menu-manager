# Silverstripe Menu Manager

A reusable, CMS 6-only hierarchical menu manager for Silverstripe.

> **Development status:** PHP data model and navigation read API are now scaffolded. The visual editor in `prototype/menu-editor.html` is still a standalone proof-of-concept; CMS wiring, write validation and automated tests are **not yet complete**. Do not install on a production site.

## Goals

- Multiple named menus with stable keys (`main`, `footer`, `legal`).
- Internal SiteTree links, external links and heading-only items.
- Hierarchical ordering with a configurable maximum depth.
- One editing form, one Save operation, immediate publication (no menu draft states).
- Consistent Silverstripe admin appearance, per-menu Modified indicators and a shared unsaved-changes warning.
- Frontend-independent PHP and SSViewer read APIs.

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

## Prototyping

See [the UI prototype](prototype/menu-editor.html) on the feature branch. Dragging reorders siblings only; use a contextual Move to… action for changing parents.

## Development work remaining

- Integrate the editor into a Silverstripe 6 `LeftAndMain` form and verify native dirty-state detection.
- Implement server-side hierarchy validator and atomic persistence with optimistic concurrency.
- Use real SiteTree selectors, permission checks and CSRF protection.
- Test nested global template iteration, valid URL resolution, no unpublished page leaks, save conflict behaviour and missing-link handling.
- Bundle client JavaScript locally and run full Silverstripe test suite.
