<?php

declare(strict_types=1);

namespace DorsetDigital\MenuManager\Admin;

use DorsetDigital\MenuManager\Model\MenuItem;
use SilverStripe\Admin\ModelAdmin;

/**
 * Temporary native LinkField integration screen, deliberately separate from
 * the working JSON menu editor. Remove this once link editing is integrated.
 */
class MenuLinkPrototypeAdmin extends ModelAdmin
{
    private static string $url_segment = 'menu-link-prototype';
    private static string $menu_title = 'Menu Link Prototype';
    private static string $menu_icon_class = 'font-icon-link';
    private static array $managed_models = [MenuItem::class];
    private static array $required_permission_codes = ['ADMIN'];
}
