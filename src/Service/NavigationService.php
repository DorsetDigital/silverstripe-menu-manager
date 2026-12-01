<?php

declare(strict_types=1);

namespace DorsetDigital\MenuManager\Service;

use DorsetDigital\MenuManager\Model\Menu;
use DorsetDigital\MenuManager\Model\MenuItem;
use DorsetDigital\MenuManager\View\NavigationItem;
use SilverStripe\ORM\ArrayList;

/**
 * Public read API shared by SSViewer templates and headless consumers.
 * Menu records are deliberately unversioned; SiteTree page publication is respected.
 */
class NavigationService
{
    public function getItems(string $menuKey): ArrayList
    {
        $menu = Menu::get()->filter('MenuKey', $menuKey)->first();
        if (!$menu) {
            return ArrayList::create();
        }

        $items = MenuItem::get()->filter('MenuID', $menu->ID)->sort('Sort ASC, ID ASC');
        $byParent = [];
        foreach ($items as $item) {
            $byParent[(int) $item->ParentID][] = $item;
        }

        return $this->buildChildren($byParent, 0, [], 1, (int) $menu->MaximumDepth);
    }

    public function getMenu(string $menuKey): ArrayList
    {
        return $this->getItems($menuKey);
    }

    public function toArray(string $menuKey): array
    {
        $result = [];
        foreach ($this->getItems($menuKey) as $item) {
            $result[] = $item->toArray();
        }
        return $result;
    }

    private function buildChildren(array $byParent, int $parentId, array $visited, int $level, int $maxDepth): ArrayList
    {
        $result = ArrayList::create();
        if ($level > $maxDepth) {
            return $result;
        }

        foreach ($byParent[$parentId] ?? [] as $item) {
            if (isset($visited[$item->ID])) {
                continue;
            }
            $nextVisited = $visited;
            $nextVisited[$item->ID] = true;

            // A deleted/unpublished internal target must not generate a dead link.
            // Children of an unavailable link are deliberately omitted too.
            if ($item->LinkType === 'page' && !$item->Page()->exists()) {
                continue;
            }
            $children = $this->buildChildren($byParent, (int) $item->ID, $nextVisited, $level + 1, $maxDepth);
            $result->push(new NavigationItem(
                (int) $item->ID,
                $item->getNavigationTitle(),
                $item->getLink(),
                (bool) $item->getIsHeading(),
                (bool) $item->OpenInNew,
                $children,
            ));
        }
        return $result;
    }
}
