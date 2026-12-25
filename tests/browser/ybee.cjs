const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require('playwright');

const origin = 'http://127.0.0.1:8812';
const widget = readFileSync(join(__dirname, '../../dist/ybee/1.1.0/ybee.js'));
const conversation = '9732d3ee-5bcd-4fcc-a768-2afdb2133d4e';
const olderConversation = 'c232c522-18c0-4224-8e3e-888bd02bf54f';
const path = '/conversations/' + conversation;
const now = () => Math.floor(Date.now() / 1000);
const credential = (token) => ({ token, expires_at: now() + 1800 });
const response = (route, data, more = {}) => route.fulfill({ json: { data, ...more } });

function deferred() {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    return { promise, resolve };
}

async function withWidget(browser, onRequest, check, { quickPoll = true } = {}) {
    const page = await browser.newPage();
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    if (quickPoll) await page.addInitScript(() => {
        const original = window.setTimeout.bind(window);
        window.setTimeout = (fn, delay, ...args) =>
            original(fn, [1000, 12000, 30000].includes(delay) ? 250 : delay, ...args);
    });
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/') {
            return route.fulfill({ contentType: 'text/html', body: '<!doctype html><script defer src="/ybee.js" data-api="/api"></script>' });
        }
        if (url.pathname === '/ybee.js') return route.fulfill({ contentType: 'application/javascript', body: widget });
        if (!url.pathname.startsWith('/api/')) return route.fulfill({ status: 404 });
        const routePath = url.pathname.slice(4);
        const custom = onRequest(route, routePath, url);
        if (custom) return custom;
        if (routePath === '/identity') return response(route, credential('new-guest'));
        if (routePath === '/profile') return response(route, { reply_expectation: 'A person will reply.' });
        if (routePath === '/conversations') {
            return response(route, [{ id: conversation, subject: 'Support request', unread: 0 }]);
        }
        if (routePath === path + '/messages' && route.request().method() === 'GET') return response(route, []);
        if (routePath === path + '/read') return response(route, []);
        return route.fulfill({ status: 404 });
    });

    try {
        await page.goto(origin);
        const open = page.locator('#webilia-ybee .launcher');
        const dialog = page.locator('#webilia-ybee dialog');
        await check({ page, open, dialog });
        assert.deepEqual(errors, []);
    } finally {
        await page.close();
    }
}

async function openThread(open, dialog) {
    await open.click();
    await dialog.getByRole('button', { name: 'Messages', exact: true }).click();
    await dialog.getByRole('button', { name: 'Support request', exact: true }).click();
}

async function replyKeepsControlsSafe(browser) {
    const received = deferred();
    const complete = deferred();
    await withWidget(browser, (route, url) => {
        if (url !== path + '/messages' || route.request().method() !== 'POST') return;
        received.resolve(route.request().postData());
        return complete.promise.then(() => response(route, { id: conversation }));
    }, async ({ open, dialog }) => {
        await openThread(open, dialog);
        const textarea = dialog.getByLabel('Message', { exact: true });
        await textarea.fill('A reply ready to send');
        await dialog.getByRole('button', { name: 'Send', exact: true }).click();
        try {
            assert.match(await received.promise, /A reply ready to send/);
            assert(await textarea.isDisabled());
            assert(await dialog.getByLabel('Attachments (optional)').isDisabled());
        } finally {
            complete.resolve();
        }
        await textarea.fill('My next draft');
        assert.equal(await textarea.inputValue(), 'My next draft');
    });
}

async function rejectedGuestCredentialRecovers(browser) {
    let renewed = 0;
    await withWidget(browser, (route, url) => {
        if (url === '/profile' && route.request().headers().authorization === 'Bearer rejected-guest') {
            return route.fulfill({ status: 401 });
        }
        if (url === '/identity') {
            renewed++;
            return response(route, credential('renewed-guest'));
        }
    }, async ({ page, open, dialog }) => {
        await page.evaluate((data) => localStorage.setItem('webilia-ybee-guest-v1', JSON.stringify(data)), credential('rejected-guest'));
        await open.click();
        await dialog.getByRole('status').filter({ hasText: 'expired' }).waitFor();
        await dialog.getByRole('button', { name: 'Messages', exact: true }).click();
        await dialog.getByRole('button', { name: 'Support request', exact: true }).waitFor();
        assert.equal(renewed, 1);
        const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('webilia-ybee-guest-v1')).token);
        assert.equal(stored, 'renewed-guest');
    });
}

async function lateReadRetriesWithoutNewMessages(browser) {
    const firstFetch = deferred();
    const deliver = deferred();
    const notices = [];
    const acknowledged = deferred();
    await withWidget(browser, (route, url, parsed) => {
        if (url === path + '/messages' && parsed.searchParams.get('after') === '0') {
            firstFetch.resolve();
            return deliver.promise.then(() => response(route, [{ cursor: 14, author: 'agent', body: 'A reply received in the background' }]));
        }
        if (url === path + '/read') {
            notices.push(route.request().postData());
            if (notices.length === 1) return route.fulfill({ status: 503 });
            acknowledged.resolve();
            return response(route, []);
        }
    }, async ({ page, open, dialog }) => {
        await openThread(open, dialog);
        await firstFetch.promise;
        try {
            await page.evaluate(() => {
                Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
                document.dispatchEvent(new Event('visibilitychange'));
            });
        } finally {
            deliver.resolve();
        }
        await dialog.getByText('A reply received in the background', { exact: true }).waitFor();
        assert.equal(notices.length, 0);
        await page.evaluate(() => {
            Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
            document.dispatchEvent(new Event('visibilitychange'));
        });
        await Promise.race([acknowledged.promise, page.getByRole('alert', { name: 'Read was not retried' }).waitFor()]);
        assert.equal(notices.length, 2);
        assert(notices.every((body) => /\r\n14\r\n/.test(body)));
    });
}

async function longThreadCatchesUpOnOpen(browser) {
    const replies = Array.from({ length: 120 }, (_, index) => ({
        cursor: index + 1, author: 'agent', body: 'History message ' + (index + 1),
    }));
    const fetchedAfter = [];
    await withWidget(browser, (route, url, parsed) => {
        if (url !== path + '/messages' || route.request().method() !== 'GET') return;
        const after = Number(parsed.searchParams.get('after'));
        fetchedAfter.push(after);
        const page = replies.slice(after, after + 50);
        const last = page.at(-1)?.cursor;
        return response(route, page, { next_after: last < replies.length ? last : null });
    }, async ({ open, dialog }) => {
        await openThread(open, dialog);
        await dialog.getByText('History message 120', { exact: true }).waitFor();
        assert.equal(await dialog.getByRole('article').count(), 120);
        assert.deepEqual(fetchedAfter, [0, 50, 100]);
    }, { quickPoll: false });
}

async function launcherRefreshesAfterThreadCloses(browser) {
    const receivingRead = deferred();
    const completeRead = deferred();
    let unread = 2;
    await withWidget(browser, (route, url, parsed) => {
        if (url === '/conversations') {
            return response(route, [
                { id: conversation, subject: 'Support request', unread },
                { id: olderConversation, subject: 'Another support case', unread: 1 },
            ]);
        }
        if (url === path + '/messages' && parsed.searchParams.get('after') === '0') {
            return response(route, [{ cursor: 14, author: 'agent', body: 'Visible reply' }], { next_after: null });
        }
        if (url === path + '/read') {
            receivingRead.resolve();
            return completeRead.promise.then(() => {
                unread = 0;
                return response(route, { read_cursor: 14 });
            });
        }
    }, async ({ page, open, dialog }) => {
        await open.click();
        await dialog.getByRole('button', { name: 'Messages', exact: true }).click();
        const unreadCase = dialog.getByRole('button', { name: 'Support request · 2 unread' });
        await unreadCase.waitFor();
        assert.equal(await open.textContent(), 'YBee (3)');
        try {
            await unreadCase.click();
            await dialog.getByText('Visible reply', { exact: true }).waitFor();
            await receivingRead.promise;
            await dialog.getByRole('button', { name: 'Close', exact: true }).click();
        } finally {
            completeRead.resolve();
        }
        const launcher = page.getByRole('button', { name: 'Open YBee, 1 unread', exact: true });
        await launcher.waitFor();
        assert.equal(await launcher.textContent(), 'YBee (1)');
    });
}

async function conversationRefreshKeepsOlderPageAndFocus(browser) {
    const refreshing = deferred();
    const completeRefresh = deferred();
    let firstPage = true;
    await withWidget(browser, (route, url, parsed) => {
        if (url !== '/conversations') return;
        if (parsed.searchParams.has('before')) {
            return response(route, [{ id: olderConversation, subject: 'Older support case', unread: 0 }]);
        }
        const cases = [{ id: conversation, subject: 'Support request', unread: 0 }];
        if (firstPage) {
            firstPage = false;
            return response(route, cases, { next_before: 25 });
        }
        refreshing.resolve();
        return completeRefresh.promise.then(() => response(route, [{ ...cases[0], unread: 1 }], { next_before: 25 }));
    }, async ({ page, open, dialog }) => {
        await open.click();
        await dialog.getByRole('button', { name: 'Messages', exact: true }).click();
        const previous = dialog.getByRole('button', { name: 'Older conversations' });
        await previous.waitFor();
        const oldCase = dialog.getByRole('button', { name: 'Older support case' });
        try {
            await refreshing.promise;
            await previous.click();
            await oldCase.focus();
        } finally {
            completeRefresh.resolve();
        }
        await page.locator('#webilia-ybee .launcher').filter({ hasText: '(1)' }).waitFor({ state: 'attached' });
        assert.equal(await oldCase.count(), 1);
        assert(await oldCase.evaluate((element) => element.getRootNode().activeElement === element));
    });
}

async function assistantPresentsCitationsAndHandsOff(browser) {
    const source = { title: 'Filters guide', url: 'https://docs.webilia.com/listdom/filters/#setup' };
    const handedOff = { state: 'human', pending: false, feedback_message: null };
    const answered = { state: 'active', pending: false, feedback_message: olderConversation };
    let state = answered;
    let submitted;
    let handoff;
    await withWidget(browser, (route, url, params) => {
        if (url === '/profile') return response(route, { assistant_available: true });
        if (url === '/chat') {
            submitted = route.request().postData();
            return response(route, { id: conversation });
        }
        if (url === path + '/messages') {
            const messages = params.searchParams.get('after') === '0'
                ? [{ cursor: 10, author: 'ai', body: 'Open the filters tab.', sources: [source, { title: 'Unsafe', url: 'javascript:alert(1)' }] }]
                : [];
            return response(route, messages, { assistant: state });
        }
        if (url === path + '/handoff') {
            handoff = true;
            state = handedOff;
            return response(route, state);
        }
    }, async ({ open, dialog }) => {
        await open.click();
        await dialog.getByRole('button', { name: 'Ask YBee', exact: true }).click();
        await dialog.getByLabel('Email for replies').fill('guest@example.test');
        await dialog.getByLabel('Message', { exact: true }).fill('How do I add filters?');
        await dialog.getByRole('button', { name: 'Send', exact: true }).click();
        const citation = dialog.getByRole('link', { name: source.title, exact: true });
        await citation.waitFor();
        assert.equal(await citation.getAttribute('href'), source.url);
        assert.equal(await dialog.getByRole('link', { name: 'Unsafe' }).count(), 0);
        assert.match(submitted, /name="assist"\r\n\r\n1\r\n/);
        await dialog.getByRole('button', { name: 'Talk to a human', exact: true }).click();
        await dialog.getByText('Webilia Support will help with this conversation.', { exact: true }).waitFor();
        assert.equal(handoff, true);
        assert.equal(await dialog.getByRole('button', { name: 'Helpful', exact: true }).count(), 0);
        assert(await citation.isVisible());
    });
}

async function newestHelpSearchWins(browser) {
    const started = deferred();
    const completeFirst = deferred();
    await withWidget(browser, (route, url, parsed) => {
        if (url !== '/help') return;
        if (parsed.searchParams.get('q') === 'Old query') {
            started.resolve();
            return completeFirst.promise.then(() => response(route, [{ title: 'Obsolete result', url: 'https://docs.webilia.com/old/' }]));
        }
        return response(route, [{ title: 'Current result', url: 'https://docs.webilia.com/current/' }]);
    }, async ({ page, open, dialog }) => {
        await open.click();
        await dialog.getByRole('button', { name: 'Help', exact: true }).click();
        const input = dialog.getByRole('searchbox');
        const search = dialog.getByRole('button', { name: 'Search', exact: true });
        await input.fill('Old query');
        await search.click();
        const latest = dialog.getByRole('link', { name: 'Current result' });
        const previous = page.waitForResponse((result) => new URL(result.url()).searchParams.get('q') === 'Old query');
        try {
            await started.promise;
            await input.fill('New query');
            await search.click();
            await latest.waitFor();
        } finally {
            completeFirst.resolve();
        }
        await (await previous).finished();
        await page.evaluate(() => new Promise((finish) => requestAnimationFrame(() => requestAnimationFrame(finish))));
        assert(await latest.isVisible());
        assert.equal(await dialog.getByRole('link', { name: 'Obsolete result' }).count(), 0);
    });
}

(async () => {
    const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
    try {
        const checks = [
            replyKeepsControlsSafe, rejectedGuestCredentialRecovers, lateReadRetriesWithoutNewMessages,
            longThreadCatchesUpOnOpen, launcherRefreshesAfterThreadCloses,
            conversationRefreshKeepsOlderPageAndFocus, newestHelpSearchWins, assistantPresentsCitationsAndHandsOff,
        ];
        const results = await Promise.allSettled(checks.map((check) => check(browser)));
        for (const [index, result] of results.entries()) {
            if (result.status === 'rejected') {
                console.error(checks[index].name, result.reason);
                process.exitCode = 1;
            } else {
                console.log('Passed:', checks[index].name);
            }
        }
    } finally {
        await browser.close();
    }
})().catch((error) => { console.error(error); process.exitCode = 1; });
