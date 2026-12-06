"""Keyboard, IME and nested-select regression against an isolated renderer context."""
import copy
import json
import os
import re
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

sys.stdout.reconfigure(encoding='utf-8')
ROOT = Path(__file__).resolve().parents[1]
ORIGIN = os.environ.get('KARDS_TEST_URL', 'http://127.0.0.1:5189')
cards = copy.deepcopy(json.loads((ROOT / 'public/data/cards.json').read_text(encoding='utf-8'))['cards'][:3])
for card, name, nation in zip(cards, ['键盘步兵', '键盘坦克', '键盘指令'], ['Germany', 'Germany', 'Soviet']):
    card['json'] = {'title': {'zh-Hans': name}, 'description': {'zh-Hans': ''}, 'faction': nation,
                    'type': 'infantry', 'rarity': 'Standard', 'set': 'Base', 'kredits': 1}
    card['reserved'] = False


with sync_playwright() as p:
    browser = p.chromium.launch(channel=os.environ.get('KARDS_BROWSER_CHANNEL', 'msedge'), headless=True)
    try:
        context = browser.new_context(viewport={'width': 980, 'height': 640}, reduced_motion='reduce')
        context.route('**/*', lambda route: route.continue_() if route.request.url.startswith((ORIGIN, 'data:', 'blob:')) else route.abort())
        context.route_web_socket('**/*', lambda websocket: None)
        context.add_init_script("window.kardsDesktop = {readClipboardText:async()=>'',setTheme:async()=>true};")
        page = context.new_page()
        page.set_default_timeout(10000)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(ORIGIN)
        page.wait_for_load_state('networkidle')
        import_code = page.evaluate('''async cards => {
          const {default: store} = await import('/node_modules/.vite/deps/localforage.js');
          const {encodeDeckCode} = await import('/src/lib/deckCode.ts');
          await store.setItem('kards_settings',{showWelcomePage:false});
          await store.setItem('kards_card_database_v1',{schemaVersion:1,active:{cards,source:'bundled',fetchedAt:null}});
          const code = encodeDeckCode('Germany','Soviet',new Map([[cards[0].importId,1]]));
          await store.setItem('kards_decks',[{id:'keyboard',name:'输入控件测试',code,mainNation:'Germany',allyNation:'Soviet',totalCards:1,tags:[],isFavorite:false,isArena:false,warnings:[]}]);
          return encodeDeckCode('Germany','Soviet',new Map([[cards[1].importId,2]]));
        }''', cards)
        page.reload()
        page.wait_for_load_state('networkidle')

        def saved_decks():
            return page.evaluate("async () => (await import('/node_modules/.vite/deps/localforage.js')).default.getItem('kards_decks')")

        page.get_by_role('button', name='选择卡组 输入控件测试', exact=True).dblclick()
        builder = page.get_by_label('卡组构筑', exact=True)
        name = page.get_by_label('卡组名称', exact=True)
        expect(name).to_have_value('输入控件测试')
        name.fill('键盘保存测试')
        name.dispatch_event('keydown', {'key':'Enter','ctrlKey':True,'isComposing':True,'bubbles':True})
        expect(builder).to_be_visible()
        assert saved_decks()[0]['name'] == '输入控件测试'

        # Popup keys are consumed before the surrounding builder can save or exit.
        trigger = page.get_by_role('combobox', name='构筑类型筛选', exact=True)
        trigger.focus()
        trigger.press('Enter')
        listing = page.get_by_role('listbox', name='构筑类型筛选选项', exact=True)
        expect(listing).to_be_focused()
        listing.press('Home')
        listing.press('Enter')
        expect(listing.locator('[data-value="infantry"]')).to_have_attribute('aria-selected', 'true')
        listing.press('End')
        listing.press('Space')
        expect(listing.locator('[data-value="countermeasure"]')).to_have_attribute('aria-selected', 'true')
        listing.press('Home')
        listing.press('Space')
        expect(listing.locator('[data-value="infantry"]')).to_have_attribute('aria-selected', 'false')
        listing.press('Control+Enter')
        expect(builder).to_be_visible()
        expect(page.get_by_role('dialog', name='确认保存修改', exact=True)).to_have_count(0)
        assert saved_decks()[0]['name'] == '输入控件测试'
        listing.dispatch_event('keydown', {'key':'Escape','isComposing':True,'bubbles':True})
        expect(listing).to_be_visible()
        listing.press('Escape')
        expect(listing).to_have_count(0)
        expect(trigger).to_be_focused()
        expect(builder).to_be_visible()
        trigger.press('ArrowDown')
        listing.press('Tab')
        expect(listing).to_have_count(0)
        assert page.evaluate('document.activeElement !== document.body')
        trigger.click()
        page.get_by_role('combobox', name='构筑子类筛选', exact=True).click()
        expect(page.get_by_role('listbox')).to_have_count(1)
        expect(page.get_by_role('listbox')).to_have_attribute('aria-label', '构筑子类筛选选项')
        page.get_by_label('构筑搜索卡牌', exact=True).click()
        expect(page.get_by_role('listbox')).to_have_count(0)
        for label in ['主国', '盟国', '构筑子类筛选', '构筑类型筛选']:
            page.get_by_role('combobox', name=label, exact=True).click()
            popup = page.locator('.custom-select-popover')
            expect(popup).to_be_visible()
            assert popup.evaluate('el => el.parentElement === document.body')
            bounds = popup.bounding_box()
            assert bounds['x'] >= 0 and bounds['y'] >= 0
            assert bounds['x'] + bounds['width'] <= 981 and bounds['y'] + bounds['height'] <= 641
            page.get_by_role('listbox').press('Escape')
        builder.press('Control+Enter')
        confirmation = page.get_by_role('dialog', name='确认保存修改', exact=True)
        expect(confirmation).to_be_visible()
        confirmation.press('Control+Enter')
        expect(builder).to_be_hidden()
        assert saved_decks()[0]['name'] == '键盘保存测试'

        details = page.get_by_role('dialog', name='卡组详情', exact=True)
        details.get_by_role('button', name='添加标签', exact=True).click()
        tag = details.get_by_role('textbox', name='添加标签', exact=True)
        tag.fill('键盘标签')
        tag.press('Enter')
        expect(tag).to_have_count(0)
        page.wait_for_function("async () => (await (await import('/node_modules/.vite/deps/localforage.js')).default.getItem('kards_decks'))[0].tags.includes('键盘标签')")

        # A select in the upload modal closes before either enclosing dialog.
        details.get_by_role('button', name='更换卡背', exact=True).click()
        picker = page.get_by_role('dialog', name='更换卡背', exact=True)
        picker.get_by_role('button', name='上传卡背', exact=True).click()
        upload = page.get_by_role('dialog').filter(has=page.get_by_role('heading', name='上传自定义卡背', exact=True))
        category = page.get_by_role('combobox', name='上传卡背分类', exact=True)
        category.click()
        page.get_by_role('listbox').press('Escape')
        expect(category).to_be_focused()
        expect(upload).to_be_visible()
        expect(picker).to_be_visible()
        page.keyboard.press('Escape')
        expect(upload).to_have_count(0)
        expect(picker).to_be_visible()
        page.keyboard.press('Escape')
        expect(picker).to_have_count(0)
        expect(details).to_be_visible()
        details.get_by_role('button', name='关闭卡组详情', exact=True).click()

        # The current import dialog preserves multiline input and uses Ctrl+Enter.
        page.get_by_role('button', name='新卡组', exact=True).click()
        page.get_by_role('dialog', name='新卡组', exact=True).get_by_role('button', name=re.compile('^导入卡组')).click()
        importer = page.get_by_role('dialog').filter(has=page.get_by_role('heading', name='导入卡组', exact=True))
        code = importer.locator('textarea')
        code.fill(import_code)
        code.press('Enter')
        code.press('Shift+Enter')
        assert code.input_value() == import_code + '\n\n'
        code.dispatch_event('keydown', {'key':'Enter','ctrlKey':True,'isComposing':True,'bubbles':True})
        expect(importer).to_be_visible()
        assert len(saved_decks()) == 1
        importer.get_by_placeholder('输入卡组名称，留空则默认以国家命名').fill('键盘导入测试')
        code.press('Control+Enter')
        expect(importer).to_have_count(0)
        expect(details.get_by_label('管理卡组名称', exact=True)).to_have_value('键盘导入测试')
        page.wait_for_function("async () => (await (await import('/node_modules/.vite/deps/localforage.js')).default.getItem('kards_decks')).length === 2")
        details.get_by_role('button', name='关闭卡组详情', exact=True).click()

        nav = page.get_by_role('complementary', name='主导航', exact=True)
        nav.get_by_role('button', name='卡牌', exact=True).click()
        search = page.get_by_label('搜索卡牌', exact=True)
        search.fill('键盘步兵')
        search.press('Enter')
        tile = page.get_by_role('button', name='查看键盘步兵', exact=True)
        expect(tile).to_be_focused()
        tile.press('Enter')
        expect(page.get_by_role('dialog', name=re.compile('^卡牌详情'))).to_be_visible()
        page.keyboard.press('Escape')
        expect(page.locator('[role="dialog"][aria-modal="true"]')).to_have_count(0)
        expect(search).to_have_value('键盘步兵')
        search.focus()
        search.press('Escape')
        expect(search).to_have_value('')
        assert errors == [], errors
        print('Keyboard controls passed: IME guards, builder save, multiselect keys, popup focus and propagation, minimum-window portals, tags, nested dialogs, multiline import and search focus.')
    finally:
        browser.close()
