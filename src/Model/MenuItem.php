<?php

declare(strict_types=1);

namespace DorsetDigital\MenuManager\Model;

use SilverStripe\Core\Validation\ValidationResult;
use SilverStripe\LinkField\Models\Link;
use SilverStripe\ORM\DataObject;
use SilverStripe\Security\Permission;

class MenuItem extends DataObject
{
    private static string $table_name = 'DD_MenuManager_Item';

    private static array $db = [
        'Title' => 'Varchar(255)',
        'LinkType' => 'Enum("heading,link","link")',
        'Sort' => 'Int',
    ];

    private static array $has_one = [
        'Menu' => Menu::class,
        'Parent' => self::class,
        'LinkTarget' => Link::class,
    ];

    private static array $owns = ['LinkTarget'];

    private static array $cascade_deletes = ['LinkTarget'];

    private static array $has_many = [
        'Children' => self::class . '.Parent',
    ];

    private static string $default_sort = 'Sort ASC, ID ASC';

    public function canView($member = null): bool
    {
        return Permission::check('ADMIN', 'any', $member);
    }

    public function canEdit($member = null): bool
    {
        return Permission::check('ADMIN', 'any', $member);
    }

    public function canCreate($member = null, $context = []): bool
    {
        return Permission::check('ADMIN', 'any', $member);
    }

    public function canDelete($member = null): bool
    {
        return Permission::check('ADMIN', 'any', $member);
    }

    public function getNavigationTitle(): string
    {
        if (trim((string) $this->Title) !== '') {
            return (string) $this->Title;
        }

        return $this->LinkType === 'link' && $this->LinkTarget()->exists()
            ? (string) $this->LinkTarget()->getTitle()
            : '';
    }

    public function getLink(): ?string
    {
        if ($this->LinkType !== 'link' || !$this->LinkTarget()->exists()) {
            return null;
        }

        return $this->LinkTarget()->getURL() ?: null;
    }

    public function getIsHeading(): bool
    {
        return $this->LinkType === 'heading';
    }

    public function getTarget(): ?string
    {
        return $this->LinkType === 'link' && $this->LinkTarget()->exists()
            && $this->LinkTarget()->OpenInNew ? '_blank' : null;
    }

    public function validate(): ValidationResult
    {
        $result = parent::validate();
        if (!in_array($this->LinkType, ['heading', 'link'], true)) {
            $result->addError(_t('DDMenuManager.MODEL_INVALID_ITEM_TYPE', 'Invalid menu item type.'));
        }
        // An unlinked Link item may be saved first, providing the real owner ID
        // required by LinkField's modal. Navigation will omit it until configured.
        return $result;
    }
}
