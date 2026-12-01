<?php

declare(strict_types=1);

namespace DorsetDigital\MenuManager\Tests\Model;

use DorsetDigital\MenuManager\Model\MenuItem;
use SilverStripe\Dev\SapphireTest;
use SilverStripe\LinkField\Form\LinkField;
use SilverStripe\LinkField\Models\Link;

class MenuItemLinkFieldTest extends SapphireTest
{
    protected static $extra_dataobjects = [
        MenuItem::class,
    ];

    public function testNativeLinkFieldUsesMenuItemRelation(): void
    {
        $item = MenuItem::create(['Title' => 'Test menu link']);
        $item->write();

        $this->assertSame(Link::class, $item->hasOne()['Link']);

        $fields = $item->getCMSFields();
        $field = $fields->dataFieldByName('Link');
        $this->assertInstanceOf(LinkField::class, $field);
    }
}
