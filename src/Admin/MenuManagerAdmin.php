<?php

declare(strict_types=1);

namespace DorsetDigital\MenuManager\Admin;

use DorsetDigital\MenuManager\Service\MenuStateService;
use DomainException;
use SilverStripe\Admin\LeftAndMain;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\Forms\FieldList;
use SilverStripe\Forms\Form;
use SilverStripe\Forms\FormAction;
use SilverStripe\Forms\HiddenField;
use SilverStripe\Forms\LiteralField;
use SilverStripe\Security\Permission;
use SilverStripe\View\Requirements;

/**
 * One CMS form owns the full unversioned menu set.
 *
 * This initial integration deliberately requires ADMIN until a fine-grained
 * menu-editor permission and associated tests are introduced.
 */
class MenuManagerAdmin extends LeftAndMain
{
    private static string $url_segment = 'menu-manager';
    private static string $menu_title = 'Menus';
    private static string $menu_icon_class = 'font-icon-menu';
    private static array $required_permission_codes = ['ADMIN'];

    public function getEditForm(int $id = null, FieldList $fields = null): Form
    {
        Requirements::css('dorsetdigital/silverstripe-menu-manager: client/dist/editor.css');
        Requirements::javascript('dorsetdigital/silverstripe-menu-manager: client/dist/editor.js');

        $state = Injector::inst()->get(MenuStateService::class)->snapshot();
        $fields = FieldList::create(
            HiddenField::create('MenuState', '', json_encode($state, JSON_THROW_ON_ERROR)),
            LiteralField::create('MenuManagerRoot', '<div class="dd-menu-manager" data-menu-manager>'
                . '<p>Loading the menu editor…</p></div>')
        );
        $actions = FieldList::create(
            FormAction::create('saveMenuState', 'Save all')->addExtraClass('btn-primary')
        );

        $form = Form::create($this, 'EditForm', $fields, $actions);
        $form->addExtraClass('CMS-edit-form');
        $form->setTemplate($this->getTemplatesWithSuffix('_EditForm'));
        return $form;
    }

    public function saveMenuState(array $data, Form $form)
    {
        if (!Permission::check('ADMIN')) {
            return $this->httpError(403, 'Permission denied');
        }

        try {
            $state = json_decode((string) ($data['MenuState'] ?? ''), true, 512, JSON_THROW_ON_ERROR);
            if (!is_array($state)) {
                throw new DomainException('Invalid menu data.');
            }
            Injector::inst()->get(MenuStateService::class)->save($state);
            $form->sessionMessage('Menus saved successfully.', 'good');
        } catch (\JsonException | DomainException $e) {
            $form->sessionMessage($e->getMessage(), 'bad');
        }

        return $this->redirectBack();
    }
}
