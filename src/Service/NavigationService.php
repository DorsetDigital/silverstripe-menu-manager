<?php

declare(strict_types=1);

namespace DorsetDigital\MenuManager\Service;

use DorsetDigital\MenuManager\Model\Menu;
use DorsetDigital\MenuManager\Model\MenuItem;
use DorsetDigital\MenuManager\View\NavigationItem;
use SilverStripe\LinkField\Models\Link;
use SilverStripe\LinkField\Models\SiteTreeLink;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Model\List\ArrayList;
use SilverStripe\Versioned\Versioned;

/**
 * Public read API shared by templates and headless consumers.
 * Menu items are immediately active; link destinations are read from Live.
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
        $linkIds = [];
        foreach ($items as $item) {
            $byParent[(int) $item->ParentID][] = $item;
            if ($item->LinkType === 'link' && $item->LinkTargetID) {
                $linkIds[] = (int) $item->LinkTargetID;
            }
        }

        $links = [];
        if ($linkIds) {
            foreach (Versioned::get_by_stage(Link::class, Versioned::LIVE)
                ->filter('ID', array_unique($linkIds)) as $link) {
                $links[(int) $link->ID] = $link;
            }
        }

        $pages = [];
        $pageIds = [];
        foreach ($links as $link) {
            if ($link instanceof SiteTreeLink && $link->PageID) {
                $pageIds[] = (int) $link->PageID;
            }
        }
        if ($pageIds) {
            foreach (Versioned::get_by_stage(SiteTree::class, Versioned::LIVE)
                ->filter('ID', array_unique($pageIds)) as $page) {
                $pages[(int) $page->ID] = $page;
            }
        }

        return $this->buildChildren($byParent, $links, $pages, 0, [], 1, (int) $menu->MaximumDepth);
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

    private function buildChildren(
        array $byParent,
        array $links,
        array $pages,
        int $parentId,
        array $visited,
        int $level,
        int $maxDepth
    ): ArrayList {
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

            $link = $item->LinkType === 'link' ? ($links[(int) $item->LinkTargetID] ?? null) : null;
            // A missing/unpublished link cannot appear in public navigation.
            if ($item->LinkType === 'link' && !$link) {
                continue;
            }

            $url = null;
            if ($link instanceof SiteTreeLink) {
                // Resolve against Live pages, even during a CMS Draft request.
                $page = $pages[(int) $link->PageID] ?? null;
                if (!$page) {
                    continue;
                }
                $url = $page->Link();
                if ($link->QueryString) {
                    $url .= '?' . ltrim((string) $link->QueryString, '?');
                }
                if ($link->Anchor) {
                    $url .= '#' . ltrim((string) $link->Anchor, '#');
                }
            } elseif ($link) {
                $url = $link->getURL();
            }
            if ($link && !$url) {
                continue;
            }

            $children = $this->buildChildren(
                $byParent, $links, $pages, (int) $item->ID, $nextVisited, $level + 1, $maxDepth
            );
            $result->push(new NavigationItem(
                (int) $item->ID,
                (string) ($item->Title ?: ($link ? $link->getTitle() : '')),
                $url,
                $item->LinkType === 'heading',
                (bool) ($link && $link->OpenInNew),
                $children,
            ));
        }

        return $result;
    }
}
