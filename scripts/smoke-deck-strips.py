"""Deck strip costs, reserve badges and accessible previews. Run Vite on 5189."""
import copy
import json
import os
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

sys.stdout.reconfigure(encoding='utf-8')
ROOT = Path(__file__).resolve().parents[1]
ORIGIN = os.environ.get('KARDS_TEST_URL', 'http://127.0.0.1:5189')
records = json.loads((ROOT / 'public/data/cards.json').read_text(encoding='utf-8'))['cards']
cards = copy.deepcopy(records[:6])
specs = [
    ('零行动步兵', 'infantry', 0, 'Germany', False),
    ('预备坦克', 'tank', 2, 'Germany', True),
    ('普通指令', 'order', None, 'Germany', False),
    ('预备反制', 'countermeasure', None, 'Germany', True),
    ('澳新步兵', 'infantry', 1, 'Anzac', False),
    ('高费轰炸机', 'bomber', 3, 'Germany', False),
]
for card, (name, kind, operation, nation, reserved) in zip(cards, specs):
    card['reserved'] = reserved
    card['json'] = {
        'title': {'zh-Hans': name}, 'faction': nation, 'type': kind,
        'kredits': 10 if kind == 'bomber' else 1,
        'rarity': 'Standard', 'set': 'Base',
    }
    if operation is not None:
        card['json']['operationCost'] = operation

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(
        channel=os.environ.get('KARDS_BROWSER_CHANNEL', 'msedge'), headless=True)
    try:
        context = browser.new_context(viewport={'width': 1280, 'height': 820}, reduced_motion='reduce')
        context.route('**/*', lambda route: route.continue_()
                      if route.request.url.startswith((ORIGIN, 'data:', 'blob:')) else route.abort())
        context.route_web_socket('**/*', lambda socket: None)
        context.add_init_script("""window.kardsDesktop = {
          readClipboardText: async () => '', setTheme: async () => true,
          fetchCardImage: async () => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII='
        };""")
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(ORIGIN)
        page.wait_for_load_state('networkidle')
        page.evaluate('''async cards => {
          const {default: store} = await import('/node_modules/.vite/deps/localforage.js');
          const {encodeDeckCode} = await import('/src/lib/deckCode.ts');
          const code = encodeDeckCode('Germany', 'Anzac', new Map(cards.map(card => [card.importId, 1])));
          await store.setItem('kards_settings', {showWelcomePage:false, showReserveDecks:true});
          await store.setItem('kards_card_database_v1', {schemaVersion:1, active:{cards, source:'bundled', fetchedAt:null}});
          await store.setItem('kards_decks', [
            {id:'strips', name:'卡条回归', code, mainNation:'Germany', allyNation:'Anzac', totalCards:6, tags:[], warnings:[], isFavorite:false, isArena:false},
            {id:'empty', name:'空卡组回归', code:'%%21|;;;', mainNation:'Britain', allyNation:'Germany', totalCards:0, tags:[], warnings:[], isFavorite:false, isArena:false}
          ]);
        }''', cards)
        page.reload()
        page.wait_for_load_state('networkidle')
        details = page.get_by_role('dialog', name='卡组详情', exact=True)
        page.get_by_role('button', name='选择卡组 卡条回归', exact=True).click()
        expect(details).to_be_visible()

        def row(root, name):
            return root.locator('.deck-card-strip').filter(
                has=page.locator('.deck-card-name').get_by_text(name, exact=True))

        def check_strips(root):
            for name, operation in [('零行动步兵', '0'), ('预备坦克', '2'), ('澳新步兵', '1'), ('高费轰炸机', '3')]:
                target = row(root, name)
                expect(target.locator('.deck-card-operation')).to_have_text(operation)
                expect(target.locator('.deck-card-cost')).to_have_attribute(
                    'aria-label', f'部署花费 {10 if name == "高费轰炸机" else 1}，行动花费 {operation}')
            for name in ['普通指令', '预备反制']:
                expect(row(root, name).locator('.deck-card-operation')).to_have_count(0)
            for name in ['预备坦克', '预备反制']:
                expect(row(root, name).get_by_alt_text('预备卡', exact=True)).to_be_visible()
            expect(row(root, '零行动步兵').get_by_alt_text('预备卡', exact=True)).to_have_count(0)
            headquarters = root.locator('.deck-headquarters-strip')
            expect(headquarters).to_have_count(1)
            expect(headquarters.locator('.deck-card-cost, .deck-card-count')).to_have_count(0)

        def check_preview(target, name):
            page.mouse.move(1, 1)
            target.scroll_into_view_if_needed()
            page.evaluate('''async () => {
              const animations = document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity);
              await Promise.all(animations.map(animation => animation.finished.catch(() => {})));
            }''')
            before = target.bounding_box()
            target.hover()
            tooltip = page.get_by_role('tooltip')
            expect(tooltip).to_have_count(1)
            expect(tooltip).to_have_attribute('aria-label', f'{name}卡牌大图')
            expect(tooltip.locator('img')).to_be_visible()
            assert tooltip.evaluate('el => el.parentElement === document.body')
            bounds = tooltip.bounding_box()
            assert bounds['x'] >= 0 and bounds['x'] + bounds['width'] <= before['x']
            assert bounds['y'] >= 0 and bounds['y'] + bounds['height'] <= page.viewport_size['height']
            assert target.bounding_box() == before, 'A preview must not move its card row'
            page.mouse.move(1, 1)
            expect(tooltip).to_have_count(0)
            target.evaluate('el => el.blur()')
            target.focus()
            expect(tooltip).to_be_visible()
            target.press('Escape')
            expect(tooltip).to_have_count(0)

        check_strips(details)
        for size in [{'width':1280, 'height':820}, {'width':980, 'height':640}]:
            page.set_viewport_size(size)
            check_preview(row(details, '高费轰炸机'), '高费轰炸机')
            expect(details).to_be_visible()
        first = row(details, '零行动步兵')
        second = row(details, '预备坦克')
        page.mouse.move(10, 10)
        first.focus()
        expect(page.get_by_role('tooltip')).to_have_attribute('aria-label', '零行动步兵卡牌大图')
        second.hover()
        expect(page.get_by_role('tooltip')).to_have_count(1)
        expect(page.get_by_role('tooltip')).to_have_attribute('aria-label', '预备坦克卡牌大图')
        page.mouse.wheel(0, 10)
        expect(page.get_by_role('tooltip')).to_have_count(0)

        details.get_by_role('button', name='编辑卡组', exact=True).click()
        builder = page.get_by_label('构筑卡牌列表', exact=True)
        expect(builder).to_be_visible()
        check_strips(builder)
        check_preview(row(builder, '预备坦克'), '预备坦克')
        expect(page.get_by_test_id('builder-grid')).to_be_visible()
        page.mouse.move(1, 1)
        row(builder, '零行动步兵').hover()
        expect(page.get_by_role('tooltip')).to_be_visible()
        builder.dispatch_event('scroll')
        expect(page.get_by_role('tooltip')).to_have_count(0)
        page.get_by_role('button', name='保存并退出', exact=True).click()
        expect(details).to_be_visible()
        page.keyboard.press('Escape')
        expect(details).to_have_count(0)
        page.get_by_role('button', name='选择卡组 空卡组回归', exact=True).click()
        expect(details.locator('.deck-card-strip')).to_have_count(0)
        expect(details.locator('.deck-count-value')).to_have_text('1/40')
        expect(details.locator('.deck-headquarters-strip')).to_be_visible()
        expect(details.locator('.deck-headquarters-strip .deck-card-cost, .deck-headquarters-strip .deck-card-count')).to_have_count(0)
        assert not errors, errors
        print('Deck strips passed: unit/order costs including zero, reserve badges, HQ-only decks, exclusive hover/focus previews, portal bounds and dismissal in details and builder.')
    finally:
        browser.close()
