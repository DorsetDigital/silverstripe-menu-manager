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
use SilverStripe\Forms\HiddenField;
use SilverStripe\Forms\LiteralField;
use SilverStripe\LinkField\Form\LinkField;
use DorsetDigital\MenuManager\Model\MenuItem;
use SilverStripe\Security\Permission;
use SilverStripe\Security\SecurityToken;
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
    private static array $allowed_actions = ['linkTargetField', 'saveMenuState', 'publishLinkTarget'];

    public function getEditForm($id = null, $fields = null)
    {
        // Load the active CMS locale and English fallback before the editor.
        Requirements::add_i18n_javascript('dorsetdigital/silverstripe-menu-manager:client/lang');
        Requirements::css('dorsetdigital/silverstripe-menu-manager: client/dist/editor.css');
        Requirements::javascript('dorsetdigital/silverstripe-menu-manager: client/dist/editor.js');

        $state = Injector::inst()->get(MenuStateService::class)->snapshot();
        $fields = FieldList::create(
            HiddenField::create('MenuState', '', json_encode($state, JSON_THROW_ON_ERROR))->addExtraClass('no-change-track'),
            LiteralField::create('MenuManagerRoot',
                '<div class="dd-menu-manager" data-menu-manager data-link-target-url="'
                . htmlspecialchars($this->Link('linkTargetField'), ENT_QUOTES, 'UTF-8') . '"'
                . ' data-menu-save-url="' . htmlspecialchars($this->Link('saveMenuState'), ENT_QUOTES, 'UTF-8') . '"'
                . ' data-publish-link-url="' . htmlspecialchars($this->Link('publishLinkTarget'), ENT_QUOTES, 'UTF-8') . '">'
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
        $actions = FieldList::create();

        $form = Form::create($this, 'EditForm', $fields, $actions);
        $form->addExtraClass('cms-edit-form dd-mm-form');
        $form->setTemplate($this->getTemplatesWithSuffix('_EditForm'));
        return $form;
    }

    /** Save the queued hierarchy snapshot using the CMS security token. */
    public function saveMenuState(HTTPRequest $request): HTTPResponse
    {
        if (!Permission::check('ADMIN')) {
            return $this->jsonResponse(['ok' => false, 'error' => _t('DDMenuManager.PERMISSION_DENIED', 'Permission denied.')], 403);
        }

        if (!SecurityToken::inst()->checkRequest($request)) {
            return $this->jsonResponse(['ok' => false, 'error' => _t('DDMenuManager.INVALID_TOKEN', 'Invalid security token.')], 400);
        }

        try {
            $state = json_decode((string) ($request->postVar('MenuState') ?? ''), true, 512, JSON_THROW_ON_ERROR);
            if (!is_array($state)) {
                throw new DomainException(_t('DDMenuManager.INVALID_MENU_DATA', 'Invalid menu data.'));
            }
            $service = Injector::inst()->get(MenuStateService::class);
            $idMap = $service->save($state);

            return $this->jsonResponse(['ok' => true, 'state' => $service->snapshot(), 'idMap' => $idMap]);
        } catch (\JsonException $e) {
            return $this->jsonResponse(['ok' => false, 'error' => _t('DDMenuManager.INVALID_MENU_JSON', 'Invalid menu JSON.')], 422);
        } catch (DomainException $e) {
            $status = $e->getMessage() === _t('DDMenuManager.CONFLICT', 'The menus have changed since you opened the editor. Reload before saving.') ? 409 : 422;
            return $this->jsonResponse(['ok' => false, 'error' => $e->getMessage()], $status);
        }
    }

    /** Publish a LinkField modal edit immediately, including an unchanged link ID. */
    public function publishLinkTarget(HTTPRequest $request): HTTPResponse
    {
        if (!Permission::check('ADMIN')) {
            return $this->jsonResponse(['ok' => false, 'error' => _t('DDMenuManager.PERMISSION_DENIED', 'Permission denied.')], 403);
        }
        if (!SecurityToken::inst()->checkRequest($request)) {
            return $this->jsonResponse(['ok' => false, 'error' => _t('DDMenuManager.INVALID_TOKEN', 'Invalid security token.')], 400);
        }
        $id = filter_var($request->postVar('id'), FILTER_VALIDATE_INT);
        $item = $id && $id > 0 ? MenuItem::get()->byID($id) : null;
        if (!$item || !$item->canEdit()) {
            return $this->jsonResponse(['ok' => false, 'error' => _t('DDMenuManager.ITEM_NOT_FOUND', 'Menu item not found.')], 404);
        }
        // LinkField itself owns the LinkTarget relation and its modal save.
        // publishRecursive follows $owns, making that saved draft live.
        $item->publishRecursive();
        $item = MenuItem::get()->byID($id);
        return $this->jsonResponse([
            'ok' => true,
            'linkTargetId' => $item->LinkType === 'link' ? (int) $item->LinkTargetID : 0,
            'linkTitle' => $item->LinkType === 'link' && $item->LinkTarget()->exists()
                ? (string) $item->LinkTarget()->getTitle()
                : '',
        ]);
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
            return HTTPResponse::create(_t('DDMenuManager.FORBIDDEN', 'Forbidden'), 403);
        }

        $id = filter_var($request->getVar('id'), FILTER_VALIDATE_INT);
        if (!$id || $id < 1) {
            return HTTPResponse::create(_t('DDMenuManager.INVALID_ITEM_ID', 'Invalid menu item ID'), 422);
        }

        $item = MenuItem::get()->byID($id);
        if (!$item || !$item->canEdit()) {
            return HTTPResponse::create(_t('DDMenuManager.ITEM_NOT_FOUND_SHORT', 'Menu item not found'), 404);
        }

        $linkField = LinkField::create('LinkTarget', _t('DDMenuManager.LINK_TARGET', 'Link target'))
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
