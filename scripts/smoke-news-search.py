"""Exercise news search and the slash shortcut with a local, delayed news fixture.

Run the renderer on port 5189 first. Uses Edge and an isolated browser context.
"""
import asyncio
import json
import os
import re

from playwright.async_api import async_playwright, expect

ORIGIN = os.environ.get('KARDS_TEST_URL', 'http://127.0.0.1:5189')
ENTRIES = [
    {'link': {'href': f'/zh/news/news-{number}'}, 'date': [None, None, None, {'date': f'2026-10-{number:02d}T09:00:00Z'}],
     'title': f'新闻 {number:02d}', 'summary': '公开摘要'}
    for number in range(25, 0, -1)
]
KEYWORD = '补给'


def page_data(*rows):
    stream = ''.join(f'{index:x}:{json.dumps(row, ensure_ascii=False)}\n' for index, row in enumerate(rows))
    return f'<script>self.__next_f.push([1,{json.dumps(stream, ensure_ascii=False)}])</script>'


def article_data(number):
    title = f'新闻 {number:02d}'
    text = '正文内容与其他消息。'
    if number in (25, 24):
        title = f'{KEYWORD}消息 {number:02d}'
        text = '前文。' * 50 + f'前线{KEYWORD}与训练公告。'
    return page_data([
        {'className': 'ArticleHero_hero__title__fixture', 'children': title},
        {'className': 'ArticleHero_hero__date__fixture', 'children': ENTRIES[25 - number]['date']},
        {'className': 'ArticleHero_hero__image__fixture', 'children': ['$', 'img', None, {'src': 'https://images.invalid/cover.jpg'}]},
        {'className': 'RenderCopy_copy__fixture', 'children': [
            ['$', 'p', None, {'children': text}],
            ['$', 'img', None, {'src': 'https://images.invalid/body.jpg', 'alt': '图片字样'}],
        ]},
    ])


async def main():
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(channel=os.environ.get('KARDS_BROWSER_CHANNEL', 'msedge'), headless=True)
        page = await browser.new_page(viewport={'width': 980, 'height': 640})
        await page.add_init_script("window.kardsDesktop = {readClipboardText: async () => '', setTheme: async () => {}, getAppInfo: async () => null};")
        requests, image_requests, errors = [], [], []
        active = peak = 0
        ready_for_search = False
        release = asyncio.Event()
        pause_article = asyncio.Event()
        fail_once = {23}
        page.on('pageerror', lambda error: errors.append(str(error)))

        async def mock(route):
            nonlocal active, peak
            url = route.request.url
            if url == f'{ORIGIN}/api/news':
                await route.fulfill(body=page_data(ENTRIES), content_type='text/plain; charset=utf-8')
            elif url.startswith(f'{ORIGIN}/api/news/news-'):
                if not ready_for_search:
                    await route.abort()
                    return
                number = int(url.rsplit('-', 1)[-1])
                requests.append(number)
                active += 1
                peak = max(peak, active)
                try:
                    if pause_article.is_set():
                        await release.wait()
                    if number in fail_once:
                        fail_once.remove(number)
                        await route.fulfill(status=502)
                    else:
                        await route.fulfill(body=article_data(number), content_type='text/plain; charset=utf-8')
                finally:
                    active -= 1
            elif url.startswith('https://images.invalid/'):
                image_requests.append(url)
                await route.abort()
            elif url.startswith((ORIGIN, 'data:', 'blob:')):
                await route.continue_()
            else:
                await route.abort()

        await page.route('**/*', mock)
        await page.goto(ORIGIN, wait_until='networkidle')
        nav = page.get_by_role('complementary', name='主导航', exact=True)

        async def check_shortcut(label, elsewhere):
            field = page.get_by_role('textbox', name=label, exact=True)
            await field.fill('已有查询')
            await field.press('/')
            await expect(field).to_have_value('已有查询/')
            await elsewhere.focus()
            await page.keyboard.press('/')
            await expect(field).to_be_focused()
            await expect(field).to_have_value('')

        await nav.get_by_role('button', name='卡组', exact=True).click()
        await check_shortcut('搜索卡组', nav.get_by_role('button', name='卡组', exact=True))
        await nav.get_by_role('button', name='卡牌', exact=True).click()
        cost_filter = page.get_by_role('button', name='费用 1K', exact=True)
        await cost_filter.click()
        await check_shortcut('搜索卡牌', cost_filter)
        await expect(cost_filter).to_have_attribute('aria-pressed', 'true')

        await nav.get_by_role('button', name='新闻', exact=True).click()
        saver = page.get_by_role('button', name='省流模式', exact=True)
        await saver.click()
        await expect(page.locator('.news-list').get_by_role('button', name=re.compile('新闻 25'))).to_be_visible()
        ready_for_search = True
        await check_shortcut('搜索新闻', saver)
        search = page.get_by_role('textbox', name='搜索新闻', exact=True)
        panel = page.get_by_role('region', name='新闻搜索结果', exact=True)
        search_all = panel.get_by_role('button', name='搜索全部', exact=True)
        loading = panel.get_by_role('status', name='正在搜索全部新闻')
        results = panel.locator('.news-search-result')
        assert (await search.bounding_box())['x'] < (await saver.bounding_box())['x']

        await search.fill('公开摘要')
        await expect(results.first).to_be_visible()
        await expect(results.filter(has_text='新闻 01')).to_have_count(0)
        await search.fill(KEYWORD)
        await expect(results).to_have_count(0)
        assert not requests, requests
        pause_article.set()
        await search_all.click()
        await expect(loading).to_be_visible()
        await expect(search_all).to_have_attribute('aria-disabled', 'true')
        pause_article.clear()
        release.set()
        await expect(results.first).to_be_visible()
        await expect(loading).to_be_visible()
        await expect(results.first.locator('mark')).to_have_text([KEYWORD, KEYWORD])
        assert peak == 1, requests
        assert not image_requests, image_requests
        await expect(panel.get_by_text('1 篇正文加载失败，可再次搜索全部。')).to_be_visible(timeout=12000)
        await expect(results).to_have_count(2)
        await search_all.click()
        await expect(search_all).to_have_attribute('aria-disabled', 'true')
        await expect(loading).to_have_count(0, timeout=5000)
        assert requests == [*range(25, 0, -1), 23], requests
        assert peak == 1 and not image_requests, (peak, image_requests)

        await search.fill('图片字样')
        await expect(results).to_have_count(0)
        await search.fill(KEYWORD)
        await search.press('Enter')
        await expect(results.first).to_be_focused()
        await expect(page.get_by_role('heading', name=f'{KEYWORD}消息 25', exact=True)).to_have_count(0)
        await page.keyboard.press('Enter')
        await expect(page.get_by_role('heading', name=f'{KEYWORD}消息 25', exact=True)).to_be_visible()
        await expect(panel).to_have_count(0)
        await page.keyboard.press('/')
        await expect(search).to_be_focused()
        await expect(search).to_have_value('')
        await search.fill(f'{KEYWORD}消息 24')
        await expect(results).to_have_count(1)
        await search.press('Enter')
        await expect(page.get_by_role('heading', name=f'{KEYWORD}消息 24', exact=True)).to_be_visible()
        await expect(panel).to_have_count(0)
        assert not errors, errors
        await browser.close()


asyncio.run(main())
print('News search, incremental text-only loading, retry, highlights and slash shortcut passed.')
