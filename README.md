# Silverstripe Menu Manager

Reusable menu management for Silverstripe CMS 6.

## Status

Early design/prototype. No installable Silverstripe module has been released yet.

See [`prototype/menu-editor.html`](prototype/menu-editor.html) on the prototype branch for the first editor interaction experiment.

## Goals

- Multiple named menus, with unrestricted nesting in the data model and optional per-menu depth limits.
- Internal SiteTree links, external URLs and non-link headings.
- Simple, accessible tree management: drag-and-drop plus explicit move/indent/outdent controls.
- Collapsible branches, with all hierarchy edits saved as a single validated operation.
- Separate the menu editing interface, domain model and consuming frontend/API.
- Target Silverstripe 6 first; avoid binding rendering to any particular frontend framework.

## Design approach

Start with a standalone editor prototype, validate interaction and hierarchy edge cases, then build the Silverstripe models, admin endpoints, permissions and automated tests.
