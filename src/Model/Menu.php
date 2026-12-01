<?php

declare(strict_types=1);

namespace DorsetDigital\MenuManager\Model;

use SilverStripe\ORM\DataObject;
use SilverStripe\Core\Validation\ValidationResult;

class Menu extends DataObject
{
    private static string $table_name = 'DD_MenuManager_Menu';

    private static array $db = [
        'Title' => 'Varchar(255)',
        'MenuKey' => 'Varchar(100)',
        'MaximumDepth' => 'Int',
        'Sort' => 'Int',
    ];

    private static array $has_many = [
        'Items' => MenuItem::class,
    ];

    private static array $indexes = [
        'MenuKey' => [
            'type' => 'unique',
            'columns' => ['MenuKey'],
        ],
    ];

    private static array $defaults = [
        'MaximumDepth' => 4,
    ];

    private static string $default_sort = 'Sort ASC, ID ASC';

    private static array $summary_fields = [
        'Title' => 'Title',
        'MenuKey' => 'Key',
    ];

    public function validate(): ValidationResult
    {
        $result = parent::validate();
        if (!preg_match('/^[a-z][a-z0-9_-]*$/', (string) $this->MenuKey)) {
            $result->addError(_t('DDMenuManager.MODEL_INVALID_KEY', 'Menu key must begin with a lowercase letter and contain only lowercase letters, numbers, hyphens or underscores.'));
        }
        if ((int) $this->MaximumDepth < 1) {
            $result->addError(_t('DDMenuManager.MODEL_MIN_DEPTH', 'Maximum menu depth must be at least one.'));
        }
        return $result;
    }
}
