<?php

declare(strict_types=1);

namespace DorsetDigital\MenuManager\Model;

use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\ORM\DataObject;
use SilverStripe\Core\Validation\ValidationResult;

class MenuItem extends DataObject
{
    private static string $table_name = 'DD_MenuManager_Item';

    private static array $db = [
        'Title' => 'Varchar(255)',
        'LinkType' => 'Enum("page,url,heading","page")',
        'ExternalURL' => 'Text',
        'OpenInNew' => 'Boolean',
        'Sort' => 'Int',
    ];

    private static array $has_one = [
        'Menu' => Menu::class,
        'Parent' => self::class,
        'Page' => SiteTree::class,
    ];

    private static array $has_many = [
        'Children' => self::class . '.Parent',
    ];

    private static string $default_sort = 'Sort ASC, ID ASC';

    public function getNavigationTitle(): string
    {
        if (trim((string) $this->Title) !== '') {
            return (string) $this->Title;
        }

        if ($this->LinkType === 'page' && $this->Page()->exists()) {
            return (string) ($this->Page()->MenuTitle ?: $this->Page()->Title);
        }

        return '';
    }

    public function getLink(): ?string
    {
        if ($this->LinkType === 'heading') {
            return null;
        }

        if ($this->LinkType === 'url') {
            return trim((string) $this->ExternalURL) ?: null;
        }

        return $this->Page()->exists() ? $this->Page()->Link() : null;
    }

    public function getIsHeading(): bool
    {
        return $this->LinkType === 'heading';
    }

    public function getTarget(): ?string
    {
        return $this->OpenInNew ? '_blank' : null;
    }

    public function validate(): ValidationResult
    {
        $result = parent::validate();
        if ($this->LinkType === 'url') {
            $url = trim((string) $this->ExternalURL);
            if ($url === '' || !preg_match('#^https?://#i', $url) || !filter_var($url, FILTER_VALIDATE_URL)) {
                $result->addError('External links must be valid http:// or https:// URLs.');
            }
        }
        if ($this->LinkType === 'page' && !$this->PageID) {
            $result->addError('Internal links must reference a page.');
        }
        return $result;
    }
}
