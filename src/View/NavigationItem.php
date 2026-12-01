<?php

declare(strict_types=1);

namespace DorsetDigital\MenuManager\View;

use SilverStripe\Model\List\ArrayList;
use SilverStripe\Model\ModelData;

/**
 * An immutable, SSViewer-compatible menu tree node.
 */
class NavigationItem extends ModelData
{
    public function __construct(
        private readonly int $id,
        private readonly string $title,
        private readonly ?string $link,
        private readonly bool $heading,
        private readonly bool $openInNew,
        private readonly ArrayList $children,
    ) {
        parent::__construct();
    }

    public function getID(): int { return $this->id; }
    public function getTitle(): string { return $this->title; }
    public function getLink(): ?string { return $this->link; }
    public function getIsHeading(): bool { return $this->heading; }
    public function getOpenInNew(): bool { return $this->openInNew; }
    public function getTarget(): ?string { return $this->openInNew ? '_blank' : null; }
    public function getChildren(): ArrayList { return $this->children; }
    public function getHasChildren(): bool { return $this->children->count() > 0; }

    public function toArray(): array
    {
        $children = [];
        foreach ($this->children as $child) {
            $children[] = $child->toArray();
        }
        return [
            'id' => $this->id,
            'title' => $this->title,
            'link' => $this->link,
            'isHeading' => $this->heading,
            'openInNew' => $this->openInNew,
            'children' => $children,
        ];
    }
}
