<?php

declare(strict_types=1);

namespace DorsetDigital\MenuManager\Service;

use DorsetDigital\MenuManager\Model\Menu;
use DorsetDigital\MenuManager\Model\MenuItem;
use DomainException;
use RuntimeException;
use SilverStripe\ORM\DB;

/**
 * Serialisation and transactional persistence of the complete menu editor state.
 *
 * Not Versioned: after a successful save, the hierarchy is authoritative.
 * Clients send an optimistic revision to avoid silently overwriting other editors.
 */
class MenuStateService
{
    public function snapshot(): array
    {
        $menus = [];
        $items = [];
        foreach (MenuItem::get()->sort('Sort ASC, ID ASC') as $item) {
            $items[(int) $item->MenuID][(int) $item->ParentID][] = [
                'id' => (int) $item->ID,
                'title' => (string) $item->Title,
                'type' => (string) $item->LinkType,
                'linkTargetId' => $item->LinkType === 'link' ? (int) $item->LinkTargetID : 0,
                'linkTitle' => $item->LinkType === 'link' && $item->LinkTarget()->exists()
                    ? (string) $item->LinkTarget()->getTitle()
                    : '',
                'children' => [],
            ];
        }

        foreach (Menu::get()->sort('Sort ASC, ID ASC') as $menu) {
            $seen = [];
            $menus[] = [
                'id' => (int) $menu->ID,
                'key' => (string) $menu->MenuKey,
                'title' => (string) $menu->Title,
                'maxDepth' => (int) $menu->MaximumDepth,
                'items' => $this->assemble($items[(int) $menu->ID] ?? [], 0, $seen),
            ];
        }

        return [
            'revision' => $this->revision($menus),
            'menus' => $menus,
        ];
    }

    private function assemble(array $byParent, int $parent, array &$seen): array
    {
        $output = [];
        foreach ($byParent[$parent] ?? [] as $row) {
            if (isset($seen[$row['id']])) {
                throw new RuntimeException(_t('DDMenuManager.CORRUPT_HIERARCHY', 'Corrupt menu hierarchy: repeated item or cycle'));
            }
            $seen[$row['id']] = true;
            $row['children'] = $this->assemble($byParent, $row['id'], $seen);
            $output[] = $row;
        }
        return $output;
    }

    private function revision(array $menus): string
    {
        // LinkField edits its owned records independently of the JSON hierarchy.
        // Do not treat its LinkTarget ID as a competing hierarchy revision:
        // changing the link should not block an unrelated menu save.
        $stripLinkIds = function (array $rows) use (&$stripLinkIds): array {
            foreach ($rows as &$row) {
                unset($row['linkTargetId'], $row['linkTitle']);
                $row['children'] = $stripLinkIds($row['children']);
            }
            return $rows;
        };
        foreach ($menus as &$menu) {
            $menu['items'] = $stripLinkIds($menu['items']);
        }
        unset($menu);
        return hash('sha256', json_encode($menus, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES));
    }

    /**
     * @throws DomainException on malformed or stale data.
     */
    public function save(array $payload): array
    {
        if (!isset($payload['menus'], $payload['revision']) || !is_array($payload['menus']) || !is_string($payload['revision'])) {
            throw new DomainException(_t('DDMenuManager.INVALID_SUBMISSION', 'Invalid menu submission.'));
        }

        $plans = $this->validatePayload($payload['menus']);
        $db = DB::get_conn();
        $db->transactionStart();
        try {
            if (!hash_equals($this->snapshot()['revision'], $payload['revision'])) {
                throw new DomainException(_t('DDMenuManager.CONFLICT', 'The menus have changed since you opened the editor. Reload before saving.'));
            }

            $oldMenuIds = [];
            foreach (Menu::get() as $menu) {
                $oldMenuIds[(int) $menu->ID] = $menu;
            }
            $oldItems = [];
            foreach (MenuItem::get() as $item) {
                $oldItems[(int) $item->ID] = $item;
            }

            $keptMenus = [];
            $keptItems = [];
            $idMap = [];
            foreach ($plans as $index => $plan) {
                $id = $plan['id'];
                $menu = $id > 0 ? ($oldMenuIds[$id] ?? null) : Menu::create();
                if (!$menu) {
                    throw new DomainException(_t('DDMenuManager.UNKNOWN_MENU', 'Unknown menu reference.'));
                }
                $menu->Title = $plan['title'];
                $menu->MenuKey = $plan['key'];
                $menu->MaximumDepth = $plan['maxDepth'];
                $menu->Sort = $index + 1;
                $menu->write();
                if ($id <= 0) {
                    $idMap[(string) $id] = (int) $menu->ID;
                }
                $keptMenus[(int) $menu->ID] = true;

                $this->writeItems($plan['items'], (int) $menu->ID, 0, $oldItems, $keptItems, $idMap);
            }

            // Remove stale items before menus. Deleting a menu cannot orphan its items.
            foreach ($oldItems as $id => $item) {
                if (!isset($keptItems[$id])) {
                    $item->delete();
                }
            }
            foreach ($oldMenuIds as $id => $menu) {
                if (!isset($keptMenus[$id])) {
                    $menu->delete();
                }
            }
            $db->transactionEnd();
            return $idMap;
        } catch (\Throwable $e) {
            $db->transactionRollback();
            throw $e;
        }
    }

    private function writeItems(array $items, int $menuId, int $parentId, array $oldItems, array &$kept, array &$idMap): void
    {
        foreach ($items as $position => $row) {
            $id = $row['id'];
            $item = $id > 0 ? ($oldItems[$id] ?? null) : MenuItem::create();
            if (!$item || ($id > 0 && isset($kept[$id]))) {
                throw new DomainException(_t('DDMenuManager.UNKNOWN_ITEM', 'Unknown or duplicated menu item.'));
            }
            $item->MenuID = $menuId;
            $item->ParentID = $parentId;
            $item->Title = $row['title'];
            $item->LinkType = $row['type'];
            // LinkField itself owns LinkTargetID and updates the real MenuItem
            // when its modal saves. Never overwrite that ID with stale JSON.
            if ($row['type'] === 'heading') {
                $item->LinkTargetID = 0;
            }
            $item->Sort = $position + 1;
            $item->write();
            if ($id <= 0) {
                $idMap[(string) $id] = (int) $item->ID;
            }
            // Menu items are unversioned; this explicitly publishes the owned,
            // versioned LinkTarget through Silverstripe's RecursivePublishable API.
            $item->publishRecursive();
            $kept[(int) $item->ID] = true;
            $this->writeItems($row['children'], $menuId, (int) $item->ID, $oldItems, $kept, $idMap);
        }
    }

    private function validatePayload(array $menus): array
    {
        if (count($menus) > 100) {
            throw new DomainException(_t('DDMenuManager.TOO_MANY_MENUS', 'Too many menus.'));
        }
        $keys = [];
        $ids = [];
        $itemIds = [];
        $count = 0;
        foreach ($menus as &$menu) {
            if (!is_array($menu)) {
                throw new DomainException(_t('DDMenuManager.INVALID_MENU', 'Invalid menu.'));
            }
            $menu['id'] = $this->integer($menu['id'] ?? null);
            $key = $menu['key'] ?? null;
            $title = $menu['title'] ?? null;
            if (!is_string($key) || !preg_match('/^[a-z][a-z0-9_-]{0,99}$/', $key) || isset($keys[$key])) {
                throw new DomainException(_t('DDMenuManager.INVALID_MENU_KEY', 'Menu keys must be unique, lowercase identifiers.'));
            }
            if (!is_string($title) || trim($title) === '' || mb_strlen($title) > 255) {
                throw new DomainException(_t('DDMenuManager.INVALID_MENU_NAME', 'Menu names are required (maximum 255 characters).'));
            }
            $menu['maxDepth'] = $this->integer($menu['maxDepth'] ?? null);
            if ($menu['maxDepth'] < 1 || $menu['maxDepth'] > 12) {
                throw new DomainException(_t('DDMenuManager.INVALID_DEPTH', 'Maximum menu depth must be between 1 and 12.'));
            }
            if (!is_array($menu['items'] ?? null) || isset($ids[$menu['id']])) {
                throw new DomainException(_t('DDMenuManager.REPEATED_MENU', 'Invalid or repeated menu.'));
            }
            $ids[$menu['id']] = $keys[$key] = true;
            $this->validateItems($menu['items'], 1, $menu['maxDepth'], $itemIds, $count);
        }
        unset($menu);
        return $menus;
    }

    private function validateItems(array &$items, int $level, int $limit, array &$ids, int &$count): void
    {
        if ($level > $limit || $count + count($items) > 2000) {
            throw new DomainException(_t('DDMenuManager.TOO_MANY_ITEMS', 'Menu hierarchy exceeds the configured limits.'));
        }
        foreach ($items as &$row) {
            if (!is_array($row)) {
                throw new DomainException(_t('DDMenuManager.INVALID_ITEM', 'Invalid menu item.'));
            }
            $row['id'] = $this->integer($row['id'] ?? null);
            if (isset($ids[$row['id']])) {
                throw new DomainException(_t('DDMenuManager.REPEATED_ITEM', 'Menu item appears more than once.'));
            }
            $ids[$row['id']] = true;
            $count++;
            $row['title'] = $row['title'] ?? '';
            $row['type'] = $row['type'] ?? null;
            $row['linkTargetId'] = $this->integer($row['linkTargetId'] ?? 0);
            if (!is_string($row['title']) || mb_strlen($row['title']) > 255
                || !in_array($row['type'], ['link', 'heading'], true) || $row['linkTargetId'] < 0) {
                throw new DomainException(_t('DDMenuManager.INVALID_ITEM_FIELDS', 'Invalid menu item fields.'));
            }
            if ($row['type'] === 'heading') {
                $row['linkTargetId'] = 0;
            }
            if ($row['id'] <= 0 && $row['linkTargetId'] !== 0) {
                throw new DomainException(_t('DDMenuManager.SAVE_ITEM_FIRST', 'Save this menu item before selecting a link target.'));
            }
            if (!is_array($row['children'] ?? null)) {
                throw new DomainException(_t('DDMenuManager.INVALID_CHILDREN', 'Invalid child items.'));
            }
            if ($row['children']) {
                $this->validateItems($row['children'], $level + 1, $limit, $ids, $count);
            }
        }
        unset($row);
    }

    private function integer(mixed $value): int
    {
        if (!is_int($value)) {
            throw new DomainException(_t('DDMenuManager.INVALID_ID', 'Invalid numeric identifier.'));
        }
        return $value;
    }
}
