<?php

declare(strict_types=1);

namespace DorsetDigital\MenuManager\Tests\Service;

use DomainException;
use DorsetDigital\MenuManager\Model\Menu;
use DorsetDigital\MenuManager\Model\MenuItem;
use DorsetDigital\MenuManager\Service\MenuStateService;
use SilverStripe\Dev\SapphireTest;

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
                    'type' => 'url',
                    'url' => 'https://example.org/privacy',
                    'pageId' => 0,
                    'openInNew' => false,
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
                'url' => '',
                'pageId' => 0,
                'openInNew' => false,
                'children' => [[
                    'id' => -3,
                    'title' => 'Team',
                    'type' => 'url',
                    'url' => 'https://example.org/team',
                    'pageId' => 0,
                    'openInNew' => true,
                    'children' => [],
                ]],
            ]],
        ];

        $service->save($initial);
        $persisted = $service->snapshot();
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

    public function testInvalidPageSelectionDoesNotPersist(): void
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
                    'title' => 'Missing page',
                    'type' => 'page',
                    'pageId' => 999999999,
                    'url' => '',
                    'openInNew' => false,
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

    public function testRejectsDuplicateItemsWithoutWriting(): void
    {
        $service = new MenuStateService();
        $original = $service->snapshot();
        $duplicate = [
            'id' => -5, 'title' => 'Duplicate', 'type' => 'heading',
            'url' => '', 'pageId' => 0, 'openInNew' => false, 'children' => [],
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
