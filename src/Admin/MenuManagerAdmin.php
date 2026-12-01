<?php

declare(strict_types=1);

namespace DorsetDigital\MenuManager\Admin;

use DorsetDigital\MenuManager\Service\MenuStateService;
use DomainException;
use SilverStripe\Admin\LeftAndMain;
use SilverStripe\Control\HTTPRequest;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\Forms\FieldList;
use SilverStripe\Forms\Form;
use SilverStripe\Forms\FormAction;
use SilverStripe\Forms\HiddenField;
use SilverStripe\Forms\LiteralField;
use SilverStripe\LinkField\Form\LinkField;
use DorsetDigital\MenuManager\Model\MenuItem;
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
    private static array $allowed_actions = ['linkTargetField'];

    public function getEditForm($id = null, $fields = null)
    {
        Requirements::css('dorsetdigital/silverstripe-menu-manager: client/dist/editor.css');
        Requirements::javascript('dorsetdigital/silverstripe-menu-manager: client/dist/editor.js');

        $state = Injector::inst()->get(MenuStateService::class)->snapshot();
        $fields = FieldList::create(
            HiddenField::create('MenuState', '', json_encode($state, JSON_THROW_ON_ERROR)),
            LiteralField::create('MenuManagerRoot',
                '<div class="dd-menu-manager" data-menu-manager data-link-target-url="'
                . htmlspecialchars($this->Link('linkTargetField'), ENT_QUOTES, 'UTF-8') . '">'
                . '<div class="dd-mm-layout">'
                . '<aside class="dd-mm-sidebar"></aside>'
                . '<section class="dd-mm-content">'
                . '<div data-mm-menu-header></div>'
                . '<div class="dd-mm-workspace">'
                . '<div class="dd-mm-tree-panel"></div>'
                . '<div class="dd-mm-details-panel">'
                . '<div data-mm-item-controls></div>'
                . '<div data-mm-link-target></div>'
                . '</div></div></section></div></div>')
        );
        $actions = FieldList::create(
            FormAction::create('saveMenuState', 'Save all')->addExtraClass('btn btn-primary')
        );

        $form = Form::create($this, 'EditForm', $fields, $actions);
        $form->addExtraClass('cms-edit-form dd-mm-form');
        $form->setTemplate($this->getTemplatesWithSuffix('_EditForm'));
        return $form;
    }

    /**
     * This is still a protected Silverstripe FormAction. The editor submits
     * its SecurityID and MenuState via fetch and receives a canonical snapshot.
     * On failure the browser keeps the unsaved edits untouched.
     */
    public function saveMenuState(array $data, Form $form): HTTPResponse
    {
        if (!Permission::check('ADMIN')) {
            return $this->jsonResponse(['ok' => false, 'error' => 'Permission denied.'], 403);
        }

        try {
            $state = json_decode((string) ($data['MenuState'] ?? ''), true, 512, JSON_THROW_ON_ERROR);
            if (!is_array($state)) {
                throw new DomainException('Invalid menu data.');
            }
            $service = Injector::inst()->get(MenuStateService::class);
            $service->save($state);

            // This includes real persisted IDs and the new concurrency revision.
            return $this->jsonResponse(['ok' => true, 'state' => $service->snapshot()]);
        } catch (\JsonException $e) {
            return $this->jsonResponse(['ok' => false, 'error' => 'Invalid menu JSON.'], 422);
        } catch (DomainException $e) {
            $status = str_contains($e->getMessage(), 'changed since you opened') ? 409 : 422;
            return $this->jsonResponse(['ok' => false, 'error' => $e->getMessage()], $status);
        }
    }

    private function jsonResponse(array $payload, int $status = 200): HTTPResponse
    {
        return HTTPResponse::create(json_encode($payload, JSON_THROW_ON_ERROR), $status)
            ->addHeader('Content-Type', 'application/json; charset=utf-8')
            ->addHeader('Cache-Control', 'no-store');
    }

    /**
     * Return the genuine LinkField's HTML, bound to a persisted MenuItem owner.
     * We render only the field: the menu editor already lives inside a form,
     * and nesting a second form would be invalid HTML.
     */
    public function linkTargetField(HTTPRequest $request): HTTPResponse
    {
        if (!Permission::check('ADMIN')) {
            return HTTPResponse::create('Forbidden', 403);
        }

        $id = filter_var($request->getVar('id'), FILTER_VALIDATE_INT);
        if (!$id || $id < 1) {
            return HTTPResponse::create('Invalid menu item ID', 422);
        }

        $item = MenuItem::get()->byID($id);
        if (!$item || !$item->canEdit()) {
            return HTTPResponse::create('Menu item not found', 404);
        }

        $linkField = LinkField::create('LinkTarget', 'Link target')
            ->addExtraClass('no-change-track dd-mm-native-link');

        // loadDataFrom gives LinkField the required real owner record,
        // relation name and current LinkTargetID in its schema and attributes.
        $form = Form::create(
            $this,
            'LinkTargetForm',
            FieldList::create($linkField),
            FieldList::create()
        );
        $form->loadDataFrom($item);

        return HTTPResponse::create((string) $linkField->FieldHolder(), 200)
            ->addHeader('Content-Type', 'text/html; charset=utf-8')
            ->addHeader('Cache-Control', 'no-store');
    }
}
