<?php

declare(strict_types=1);

namespace DorsetDigital\MenuManager\Tests\Service;

use DomainException;
use DorsetDigital\MenuManager\Model\Menu;
use DorsetDigital\MenuManager\Model\MenuItem;
use DorsetDigital\MenuManager\Service\MenuStateService;
use SilverStripe\Dev\SapphireTest;
use SilverStripe\LinkField\Models\ExternalLink;
use SilverStripe\Versioned\Versioned;

class MenuStateServiceTest extends SapphireTest
{
    protected static $extra_dataobjects = [
        Menu::class,
        MenuItem::class,
    ];

    public function testSaveAllAndRejectStaleRevision(): void
    {
        $service = new MenuStateService();
        $before = $service->snapshot();

        $edited = $before;
        $edited['menus'][] = [
            'id' => -1,
            'key' => 'legal',
            'title' => 'Legal links',
            'maxDepth' => 3,
            'items' => [
                [
                    'id' => -2,
                    'title' => 'Privacy',
                    'type' => 'link',
                    'linkTargetId' => 0,
                    'children' => [],
                ],
            ],
        ];

        $service->save($edited);
        $after = $service->snapshot();
        $this->assertNotSame($before['revision'], $after['revision']);
        $this->assertSame('legal', $after['menus'][0]['key']);
        $this->assertSame('Privacy', $after['menus'][0]['items'][0]['title']);

        $this->expectException(DomainException::class);
        $service->save($edited);
    }

    /**
     * The asynchronous editor must replace temporary IDs and its old revision
     * with the canonical server snapshot after a successful save.
     */
    public function testSavedSnapshotHasRealIdsAndCanBeEditedAgain(): void
    {
        $service = new MenuStateService();
        $initial = $service->snapshot();
        $initial['menus'][] = [
            'id' => -1,
            'key' => 'main',
            'title' => 'Main navigation',
            'maxDepth' => 4,
            'items' => [[
                'id' => -2,
                'title' => 'About',
                'type' => 'heading',
                'linkTargetId' => 0,
                'children' => [[
                    'id' => -3,
                    'title' => 'Team',
                    'type' => 'link',
                    'linkTargetId' => 0,
                    'children' => [],
                ]],
            ]],
        ];

        $idMap = $service->save($initial);
        $persisted = $service->snapshot();
        $this->assertSame($persisted['menus'][0]['id'], $idMap['-1']);
        $this->assertSame($persisted['menus'][0]['items'][0]['id'], $idMap['-2']);
        $this->assertSame($persisted['menus'][0]['items'][0]['children'][0]['id'], $idMap['-3']);
        $this->assertGreaterThan(0, $persisted['menus'][0]['id']);
        $this->assertGreaterThan(0, $persisted['menus'][0]['items'][0]['id']);
        $this->assertGreaterThan(0, $persisted['menus'][0]['items'][0]['children'][0]['id']);
        $this->assertNotSame($initial['revision'], $persisted['revision']);

        $edited = $persisted;
        $edited['menus'][0]['items'][0]['title'] = 'About us';
        $service->save($edited);

        $reloaded = $service->snapshot();
        $this->assertSame('About us', $reloaded['menus'][0]['items'][0]['title']);
        $this->assertSame($persisted['menus'][0]['id'], $reloaded['menus'][0]['id']);
        $this->assertNotSame($persisted['revision'], $reloaded['revision']);
    }

    public function testInvalidItemTypeDoesNotPersist(): void
    {
        $service = new MenuStateService();
        $before = $service->snapshot();
        $payload = [
            'revision' => $before['revision'],
            'menus' => [[
                'id' => -1,
                'key' => 'main',
                'title' => 'Main',
                'maxDepth' => 4,
                'items' => [[
                    'id' => -2,
                    'title' => 'Invalid item',
                    'type' => 'obsolete-page',
                    'linkTargetId' => 0,
                    'children' => [],
                ]],
            ]],
        ];

        $this->expectException(DomainException::class);
        try {
            $service->save($payload);
        } finally {
            $this->assertSame($before['revision'], $service->snapshot()['revision']);
        }
    }

    public function testLinkFieldRelationSurvivesStaleJsonAndPublishesOnSaveAll(): void
    {
        $menu = Menu::create([
            'Title' => 'Main navigation',
            'MenuKey' => 'main',
            'MaximumDepth' => 4,
            'Sort' => 1,
        ]);
        $menu->write();
        $item = MenuItem::create([
            'MenuID' => $menu->ID,
            'Title' => 'External',
            'LinkType' => 'link',
            'Sort' => 1,
        ]);
        $item->write();
        $service = new MenuStateService();
        $beforeLinkFieldEdit = $service->snapshot();

        // LinkField's modal writes the Link and updates its owner independently
        // of the hierarchy editor. The next Save all must not undo its work.
        $link = ExternalLink::create([
            'ExternalUrl' => 'https://example.org/',
            'LinkText' => 'Example',
            'OwnerID' => $item->ID,
            'OwnerClass' => MenuItem::class,
            'OwnerRelation' => 'LinkTarget',
        ]);
        $link->write();
        $item->LinkTargetID = $link->ID;
        $item->write();

        $this->assertSame($beforeLinkFieldEdit['revision'], $service->snapshot()['revision']);
        $service->save($beforeLinkFieldEdit);

        $this->assertSame((int) $link->ID, (int) MenuItem::get()->byID($item->ID)->LinkTargetID);
        $this->assertTrue((bool) Versioned::get_by_stage(
            ExternalLink::class, Versioned::LIVE
        )->byID($link->ID));
    }

    public function testRejectsDuplicateItemsWithoutWriting(): void
    {
        $service = new MenuStateService();
        $original = $service->snapshot();
        $duplicate = [
            'id' => -5, 'title' => 'Duplicate', 'type' => 'heading',
            'linkTargetId' => 0, 'children' => [],
        ];
        $payload = [
            'revision' => $original['revision'],
            'menus' => [[
                'id' => -1, 'key' => 'main', 'title' => 'Main',
                'maxDepth' => 4, 'items' => [$duplicate, $duplicate],
            ]],
        ];

        $this->expectException(DomainException::class);
        try {
            $service->save($payload);
        } finally {
            $this->assertSame($original['revision'], $service->snapshot()['revision']);
        }
    }
}
