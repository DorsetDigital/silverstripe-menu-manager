<?php

declare(strict_types=1);

namespace DorsetDigital\MenuManager\Service;

use DorsetDigital\MenuManager\Model\Menu;
use DorsetDigital\MenuManager\Model\MenuItem;
use DorsetDigital\MenuManager\View\NavigationItem;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Model\List\ArrayList;
use SilverStripe\Versioned\Versioned;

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

        // Always resolve internal links against published pages, even when called
        // from a CMS controller or a headless build running in Draft stage.
        $pageIds = [];
        foreach ($items as $item) {
            if ($item->LinkType === 'page' && $item->PageID) {
                $pageIds[] = (int) $item->PageID;
            }
        }
        $pages = [];
        if ($pageIds) {
            foreach (Versioned::get_by_stage(SiteTree::class, Versioned::LIVE)->filter('ID', array_unique($pageIds)) as $page) {
                $pages[(int) $page->ID] = $page;
            }
        }

        return $this->buildChildren($byParent, $pages, 0, [], 1, (int) $menu->MaximumDepth);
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

    private function buildChildren(array $byParent, array $pages, int $parentId, array $visited, int $level, int $maxDepth): ArrayList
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
            if ($item->LinkType === 'page' && !isset($pages[(int) $item->PageID])) {
                continue;
            }
            $children = $this->buildChildren($byParent, $pages, (int) $item->ID, $nextVisited, $level + 1, $maxDepth);
            $result->push(new NavigationItem(
                (int) $item->ID,
                $item->Title ?: ($item->LinkType === 'page' ? (string) ($pages[(int) $item->PageID]->MenuTitle ?: $pages[(int) $item->PageID]->Title) : ''),
                $item->LinkType === 'page' ? $pages[(int) $item->PageID]->Link() : $item->getLink(),
                (bool) $item->getIsHeading(),
                (bool) $item->OpenInNew,
                $children,
            ));
        }
        return $result;
    }
}
