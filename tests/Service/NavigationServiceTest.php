<?php

declare(strict_types=1);

namespace DorsetDigital\MenuManager\Tests\Service;

use DorsetDigital\MenuManager\Model\Menu;
use DorsetDigital\MenuManager\Model\MenuItem;
use DorsetDigital\MenuManager\Service\NavigationService;
use SilverStripe\Dev\SapphireTest;

class NavigationServiceTest extends SapphireTest
{
    protected static $extra_dataobjects = [
        Menu::class,
        MenuItem::class,
    ];

    public function testMissingMenuReturnsEmptyCollection(): void
    {
        $service = new NavigationService();
        $this->assertCount(0, $service->getItems('missing'));
        $this->assertSame([], $service->toArray('missing'));
    }

    public function testNestedHeadingsAndExternalLinksAreOrdered(): void
    {
        $menu = Menu::create([
            'Title' => 'Footer',
            'MenuKey' => 'footer',
            'MaximumDepth' => 4,
            'Sort' => 1,
        ]);
        $menu->write();

        $heading = MenuItem::create([
            'MenuID' => $menu->ID,
            'LinkType' => 'heading',
            'Title' => 'Services',
            'Sort' => 1,
        ]);
        $heading->write();

        MenuItem::create([
            'MenuID' => $menu->ID,
            'ParentID' => $heading->ID,
            'LinkType' => 'url',
            'ExternalURL' => 'https://example.org/service',
            'Title' => 'Service A',
            'Sort' => 1,
        ])->write();

        MenuItem::create([
            'MenuID' => $menu->ID,
            'LinkType' => 'url',
            'ExternalURL' => 'https://example.org/contact',
            'Title' => 'Contact',
            'Sort' => 2,
        ])->write();

        $tree = (new NavigationService())->toArray('footer');
        $this->assertCount(2, $tree);
        $this->assertSame('Services', $tree[0]['title']);
        $this->assertTrue($tree[0]['isHeading']);
        $this->assertNull($tree[0]['link']);
        $this->assertSame('https://example.org/service', $tree[0]['children'][0]['link']);
        $this->assertSame('Contact', $tree[1]['title']);
    }
}
