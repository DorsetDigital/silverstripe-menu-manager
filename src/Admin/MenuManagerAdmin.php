<?php

declare(strict_types=1);

namespace DorsetDigital\MenuManager\Admin;

use DorsetDigital\MenuManager\Service\MenuStateService;
use DomainException;
use SilverStripe\Admin\LeftAndMain;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Control\HTTPRequest;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\Forms\FieldList;
use SilverStripe\Forms\Form;
use SilverStripe\Forms\FormAction;
use SilverStripe\Forms\TextField;
use SilverStripe\Forms\DropdownField;
use SilverStripe\Forms\CheckboxField;
use SilverStripe\Forms\HiddenField;
use SilverStripe\Forms\LiteralField;
use SilverStripe\Forms\TreeDropdownField;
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
    private static array $allowed_actions = ['searchPages'];

    public function getEditForm($id = null, $fields = null)
    {
        Requirements::css('dorsetdigital/silverstripe-menu-manager: client/dist/editor.css');
        Requirements::javascript('dorsetdigital/silverstripe-menu-manager: client/dist/editor.js');

        $state = Injector::inst()->get(MenuStateService::class)->snapshot();
        $fields = FieldList::create(
            HiddenField::create('MenuState', '', json_encode($state, JSON_THROW_ON_ERROR)),
            // Keep the native fields inside a stable DOM subtree. Silverstripe's
            // TreeDropdownField is React-backed and must not be detached/recreated
            // when switching menu items or editing the menu tree.
            LiteralField::create('MenuManagerStart', '<div class="dd-menu-manager" data-menu-manager>'
                . '<div class="dd-mm-layout">'
                . '<aside class="dd-mm-sidebar"></aside>'
                . '<section class="dd-mm-content">'
                . '<div data-mm-menu-header></div>'
                . '<div class="dd-mm-workspace">'
                . '<div class="dd-mm-tree-panel"></div>'
                . '<div class="dd-mm-details-panel">'
                . '<div data-mm-item-editor-intro></div>'
                . '<div data-mm-item-fields-holder hidden>'),
            TextField::create('MenuItemTitle', 'Label')->addExtraClass('no-change-track'),
            DropdownField::create('MenuItemLinkType', 'Link type', [
                'heading' => 'Heading only',
                'page' => 'Internal page',
                'url' => 'External URL',
            ])->addExtraClass('no-change-track'),
            TreeDropdownField::create('MenuItemPageID', 'Internal page', SiteTree::class)
                ->setHasEmptyDefault(true)->addExtraClass('no-change-track'),
            TextField::create('MenuItemExternalURL', 'External URL')->addExtraClass('no-change-track'),
            CheckboxField::create('MenuItemOpenInNew', 'Open in new tab')->addExtraClass('no-change-track'),
            LiteralField::create('MenuManagerEnd', '</div></div></div></section></div></div>')
        );
        $actions = FieldList::create(
            FormAction::create('saveMenuState', 'Save all')->addExtraClass('btn btn-primary')
        );

        $form = Form::create($this, 'EditForm', $fields, $actions);
        $form->addExtraClass('cms-edit-form dd-mm-form');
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
    /**
     * Small permission-protected search endpoint for the internal page picker.
     * The editor never needs to download the whole SiteTree.
     */
    public function searchPages(HTTPRequest $request): HTTPResponse
    {
        if (!Permission::check('ADMIN')) {
            return HTTPResponse::create('Forbidden', 403);
        }

        $query = trim((string) $request->getVar('q'));
        if (mb_strlen($query) < 2 || mb_strlen($query) > 100) {
            return HTTPResponse::create('[]')->addHeader('Content-Type', 'application/json');
        }

        $results = [];
        foreach (SiteTree::get()->filter('Title:PartialMatch', $query)->limit(30) as $page) {
            $results[] = [
                'id' => (int) $page->ID,
                'title' => (string) ($page->MenuTitle ?: $page->Title),
                'path' => (string) $page->Link(),
            ];
        }

        return HTTPResponse::create(json_encode($results, JSON_THROW_ON_ERROR))
            ->addHeader('Content-Type', 'application/json');
    }

}
