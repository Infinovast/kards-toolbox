"""Compare-page radar regression. Run a renderer on port 5189 first."""
import json
import math
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'test-results' / 'compare-radar'
OUT.mkdir(parents=True, exist_ok=True)
ORIGIN = os.environ.get('KARDS_TEST_URL', 'http://127.0.0.1:5189')
AXES = json.loads((ROOT / 'src/data/deckAnalysis.json').read_text(encoding='utf-8'))['reference']['axes']
CODES = [
    '%%3a|5H676B6H6Y797d7eE7E8tGtKy8;7ax0;6x7l;5ZqCxXy9',
    '%%25|0moo;0ybqbupWtV;ohpMsDw0wb;pUsUvS',
    '%%17|2Q34iau0vgvh;2Z3XjMlKlUuD;fUq8tq;3f5is5',
    '%%39|5H5t5w676B6C79ng;5Q5u7qinn8nbncnm;626L6Y757j;',
]


def points(element):
    return [tuple(map(float, value.split(','))) for value in element.get_attribute('points').split()]


with sync_playwright() as p:
    browser = p.chromium.launch(channel=os.environ.get('KARDS_BROWSER_CHANNEL', 'msedge'), headless=True)
    context = browser.new_context(viewport={'width': 1360, 'height': 820}, reduced_motion='reduce')
    context.route('**/*', lambda route: route.continue_() if route.request.url.startswith((ORIGIN, 'data:', 'blob:')) else route.abort())
    context.add_init_script("window.kardsDesktop = {readClipboardText: async () => '', setTheme: async () => {}, getAppInfo: async () => null};")
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    try:
        page.goto(ORIGIN)
        page.wait_for_load_state('networkidle')
        page.get_by_role('complementary', name='主导航', exact=True).get_by_role('button', name='卡组对比', exact=True).click()
        inputs = page.locator('.deck-compare-column')
        expect(inputs).to_have_count(2)
        expect(page.locator('.deck-compare-radar')).to_have_count(0)

        def analyze(index, code):
            inputs.nth(index).locator('textarea').fill(code)
            inputs.nth(index).get_by_role('button', name='仅分析', exact=True).click()

        analyze(0, CODES[0])
        radar = page.locator('.deck-compare-radar')
        expect(radar.locator('.deck-compare-radar-shape.is-left')).to_have_count(1)
        expect(radar.locator('.deck-compare-radar-shape.is-right')).to_have_count(0)
        analyze(1, CODES[1])
        ability = page.locator('.deck-compare-ability-summary')

        def check_chart():
            expect(ability.locator('.deck-compare-ability-row')).to_have_count(5)
            expect(radar.locator('text')).to_have_text([axis['name'] for axis in AXES])
            expect(radar.locator('.deck-compare-radar-ring')).to_have_count(4)
            expect(radar.locator('.deck-compare-radar-shape')).to_have_count(2)
            expect(radar.locator('circle, rect, title, [role="tooltip"]')).to_have_count(0)
            expect(radar).to_have_css('background-color', 'rgba(0, 0, 0, 0)')
            outer = points(radar.locator('.deck-compare-radar-ring').last)
            center = tuple(sum(point[i] for point in outer) / 5 for i in range(2))
            for level, ring in zip([25, 50, 75, 100], radar.locator('.deck-compare-radar-ring').all()):
                for actual, end in zip(points(ring), outer):
                    assert abs(100 * math.dist(actual, center) / math.dist(end, center) - level) < .002
            for side in ['left', 'right']:
                shape = radar.locator('.deck-compare-radar-shape.is-' + side)
                assert shape.evaluate('(e) => getComputedStyle(e).fill') == ability.locator('.deck-compare-marker.is-' + side).first.evaluate('(e) => getComputedStyle(e).backgroundColor')
                expect(shape).to_have_css('fill-opacity', '0.2')
                for i, (actual, axis) in enumerate(zip(points(shape), AXES)):
                    score = float(ability.locator('.deck-compare-ability-row').nth(i).locator('.deck-compare-ability-point.is-' + side + ' > span').inner_text())
                    expected = 50 + 50 * math.tanh(2 * math.atanh(.3) * (score - (axis['low'] + axis['high']) / 2) / (axis['high'] - axis['low']))
                    assert abs(100 * math.dist(actual, center) / math.dist(outer[i], center) - expected) < .002
            for grid_line in radar.locator('.deck-compare-radar-grid > *').all():
                expect(grid_line).to_have_css('fill', 'none')
                expect(grid_line).to_have_css('stroke-dasharray', 'none')
            assert radar.evaluate('''svg => [...svg.querySelectorAll('text')].every(text => {
                const b = text.getBBox(), v = svg.viewBox.baseVal;
                return b.x >= v.x && b.y >= v.y && b.x + b.width <= v.width && b.y + b.height <= v.height;
            })'''), 'All five labels fit inside the transparent SVG'

        check_chart()
        analyze(0, CODES[2])
        analyze(1, CODES[3])
        check_chart()
        analyze(0, CODES[0])
        analyze(1, CODES[1])
        for theme in ['dark', 'light']:
            if theme == 'light':
                page.get_by_role('button', name='切换到浅色模式', exact=True).click()
            for width, height in [(1360, 820), (980, 640)]:
                page.set_viewport_size({'width': width, 'height': height})
                radar.scroll_into_view_if_needed()
                check_chart()
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                assert radar.bounding_box()['width'] <= ability.bounding_box()['width']
                if width == 1360:
                    summary = page.locator('.deck-compare-summary')
                    assert abs(summary.bounding_box()['height'] - ability.bounding_box()['height']) <= 1, 'Default comparison panels have matching heights'
                    page.locator('.deck-compare-metrics-layout').screenshot(path=str(OUT / f'panels-{theme}-default.png'))
                radar.screenshot(path=str(OUT / f'radar-{theme}-{width}.png'))
            page.set_viewport_size({'width': 1360, 'height': 820})
            ability.screenshot(path=str(OUT / f'ability-{theme}.png'))
        analyze(1, '%%25|0m;;;')
        expect(radar.locator('.deck-compare-radar-shape.is-left')).to_have_count(1)
        expect(radar.locator('.deck-compare-radar-shape.is-right')).to_have_count(0)
        expect(ability.locator('.deck-compare-ability-unavailable')).to_contain_text('构筑满39张')
        analyze(0, '%%25|0m;;;')
        expect(radar).to_have_count(0)
        analyze(0, CODES[0])
        analyze(1, CODES[0])
        expect(radar.locator('.deck-compare-radar-shape')).to_have_count(2)
        assert points(radar.locator('.deck-compare-radar-shape.is-left')) == points(radar.locator('.deck-compare-radar-shape.is-right'))
        assert not errors, errors
        print('Compare radar passed: scheme-one scores, five labels, four solid rings, transparent red/blue fills, both themes, minimum window, single/incomplete/identical decks.')
    finally:
        context.close()
        browser.close()
