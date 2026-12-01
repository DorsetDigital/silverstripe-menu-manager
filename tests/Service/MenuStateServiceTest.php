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
