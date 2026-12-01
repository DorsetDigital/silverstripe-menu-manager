<?php

declare(strict_types=1);

namespace DorsetDigital\MenuManager\View;

use DorsetDigital\MenuManager\Service\NavigationService;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\Model\List\ArrayList;
use SilverStripe\View\TemplateGlobalProvider;

/**
 * <% loop $Navigation('footer') %> ... <% end_loop %>
 */
class NavigationGlobalProvider implements TemplateGlobalProvider
{
    public static function get_template_global_variables(): array
    {
        return [
            'Navigation' => 'navigation',
        ];
    }

    public static function navigation(string $key = ''): ArrayList
    {
        return Injector::inst()->get(NavigationService::class)->getItems($key);
    }
}
