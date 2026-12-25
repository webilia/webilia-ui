import styles from './ybee.css';

const storageKey = 'webilia-ybee-guest-v1';
const idPattern = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

export function mount(script) {
    if (!script || window.WebiliaYBee) return;
    const { api, identity, support, help, greeting, color } = script.dataset;
    const portal = 'https://my.webilia.com';
    const supportUrl = support || portal + '/support';
    const helpUrl = help || 'https://docs.webilia.com/';
    const apiUrl = new URL(api || 'https://api.webilia.com/support/widget', location.href);
    const identityUrl = identity && new URL(identity, location.href);
    if (identityUrl && identityUrl.origin !== location.origin) return;

    const host = document.createElement('div');
    host.id = 'webilia-ybee';
    const root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = styles;
    root.append(style);

    function element(tag, text, attributes = {}) {
        const item = document.createElement(tag);
        if (text) item.textContent = text;
        for (const [name, value] of Object.entries(attributes)) item.setAttribute(name, value);
        return item;
    }

    const button = (text) => element('button', text, { type: 'button' });
    const anchor = (text, href) => element('a', text, { href, target: '_blank', rel: 'noopener noreferrer' });
    const launcher = button('YBee');
    launcher.className = 'launcher';
    launcher.setAttribute('aria-haspopup', 'dialog');
    const dialog = element('dialog', '', { 'aria-labelledby': 'ybee-title' });
    if (typeof dialog.showModal !== 'function') return;
    const header = element('header');
    const close = button('Close');
    const heading = element('h2', 'YBee', { id: 'ybee-title' });
    header.append(heading, close);
    const nav = element('nav', '', { 'aria-label': 'Support' });
    const status = element('p', '', { role: 'status', class: 'status' });
    const content = element('section', '', { class: 'content', 'aria-label': 'YBee content' });
    const footer = element('footer');
    footer.append(anchor('Open support directly', supportUrl));
    dialog.append(header, nav, status, content, footer);
    if (/^#[a-f\d]{6}$/i.test(color || '')) host.style.setProperty('--ybee-brand', color);
    root.append(launcher, dialog);
    document.body.append(host);

    let token;
    let tokenPending;
    let session = 0;
    let timer;
    let screen = 'Home';
    let selected = null;
    let cursor = 0;
    let acknowledgedCursor = 0;
    let generation = 0;
    let syncing;
    let catchingUp = false;
    let unreadRefresh = 0;
    let unreadDirty = false;
    let sending = false;
    let replyExpectation = '';
    let lastLauncher;
    const navButtons = new Map();

    function getGuest() {
        try {
            return JSON.parse(window.localStorage.getItem(storageKey) || 'null');
        } catch {
            return null;
        }
    }

    function keepGuest(credential) {
        try {
            window.localStorage.setItem(storageKey, JSON.stringify(credential));
        } catch {
            // Restricted storage still allows chat until the page is closed.
        }
    }

    async function fetchBounded(url, options) {
        const abort = new AbortController();
        const timeout = setTimeout(() => abort.abort(), 15000);
        try {
            return await fetch(url, { ...options, signal: abort.signal, redirect: 'error' });
        } finally {
            clearTimeout(timeout);
        }
    }

    async function credential() {
        if (token?.expires_at > Math.floor(Date.now() / 1000) + 20) return token.token;
        if (!tokenPending) {
            const epoch = session;
            tokenPending = (async () => {
                const stored = !identityUrl && getGuest();
                if (typeof stored?.token === 'string' && stored.expires_at > Math.floor(Date.now() / 1000) + 20) {
                    token = stored;
                    return stored.token;
                }

                const url = identityUrl || new URL(apiUrl.href.replace(/\/$/, '') + '/identity');
                const headers = { Accept: 'application/json' };
                if (identityUrl) headers['X-CSRF-TOKEN'] = document.querySelector('meta[name="csrf-token"]')?.content || '';
                const response = await fetchBounded(url, { method: 'POST', credentials: identityUrl ? 'same-origin' : 'omit', headers });
                if (!response.ok || epoch !== session) throw Error('Support session is unavailable. Open support directly.');
                const body = (await response.json()).data;
                if (typeof body?.token !== 'string' || typeof body.expires_at !== 'number' || epoch !== session) {
                    throw Error('Support session is unavailable. Open support directly.');
                }
                token = body;
                if (!identityUrl) keepGuest(body);
                return body.token;
            })().finally(() => { tokenPending = null; });
        }
        return tokenPending;
    }

    async function request(path, options = {}) {
        const sentToken = await credential();
        const headers = { Accept: 'application/json', Authorization: 'Bearer ' + sentToken };
        const response = await fetchBounded(apiUrl.href.replace(/\/$/, '') + path, { ...options, headers, credentials: 'omit' });
        if (!response.ok) {
            if (response.status === 401) {
                if (token?.token === sentToken) token = null;
                try {
                    if (!identityUrl && getGuest()?.token === sentToken) window.localStorage.removeItem(storageKey);
                } catch {
                    // Browser storage may be restricted.
                }
            }
            const result = await response.json().catch(() => ({}));
            const message = {
                401: 'Your support session expired. Try again or open support directly.',
                404: 'This conversation is unavailable in this browser. Open Messages or reply to the support email.',
                429: 'You’re sending requests quickly. Please try again shortly.',
            }[response.status] || (response.status === 422 && result.message) || 'Support is temporarily unavailable. Open support directly.';
            const error = Error(message);
            error.status = response.status;
            throw error;
        }
        return response;
    }

    async function json(path, options) {
        return (await request(path, options)).json();
    }

    function say(message) {
        status.textContent = message;
    }

    function active() {
        return dialog.open && document.visibilityState !== 'hidden';
    }

    function setUnread(cases) {
        const count = cases.reduce((sum, item) => sum + (Number(item.unread) || 0), 0);
        launcher.textContent = count ? 'YBee (' + count + ')' : 'YBee';
        launcher.setAttribute('aria-label', count ? 'Open YBee, ' + count + ' unread' : 'Open YBee');
    }

    function schedule(delay = catchingUp ? 5000 : 12000) {
        clearTimeout(timer);
        if (!active() || !['Messages', 'Thread'].includes(screen)) return;
        timer = setTimeout(async () => {
            const version = generation;
            let nextDelay;
            try {
                if (syncing !== version && !sending) {
                    if (screen === 'Thread') await syncMessages(version);
                    else if (screen === 'Messages') await listCases(version);
                }
            } catch {
                if (version === generation) say('Reconnecting to support…');
                nextDelay = 30000;
            }
            if (version === generation) schedule(nextDelay);
        }, delay);
    }

    function composer(initial) {
        const form = element('form');
        form.append(element('h3', initial ? 'Message the support team' : 'Reply'));
        function field(label, input) {
            const wrapper = element('label', label);
            wrapper.append(input);
            form.append(wrapper);
        }
        if (initial && !identityUrl) {
            field('Email for replies', element('input', '', { type: 'email', name: 'guest_email', autocomplete: 'email', required: '', maxlength: '254' }));
        }
        field('Message', element('textarea', '', { name: 'body', rows: '3', maxlength: '16000', required: '' }));
        const files = element('input', '', { type: 'file', name: 'attachments[]', multiple: '', accept: 'image/png,image/jpeg,application/pdf,text/plain' });
        field('Attachments (optional)', files);
        const submit = element('button', 'Send', { type: 'submit' });
        form.append(submit);
        let key = crypto.randomUUID();
        form.addEventListener('input', () => { key = crypto.randomUUID(); });
        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            if (sending) return;
            if (files.files.length > 3 || [...files.files].some((file) => file.size > 5 * 1024 * 1024)) {
                say('Attach up to three files, up to 5 MB each.');
                return;
            }
            const thread = selected;
            const version = generation;
            const body = new FormData(form);
            if (!files.files.length) body.delete('attachments[]');
            body.set('idempotency_key', key);
            const controls = Array.from(form.elements);
            sending = true;
            for (const control of controls) control.disabled = true;
            say('Sending…');
            try {
                const endpoint = initial ? '/chat' : '/conversations/' + thread + '/messages';
                const result = await json(endpoint, { method: 'POST', body });
                if (version !== generation || !dialog.open) return;
                if (initial) {
                    selected = result.data.id;
                    await show('Thread');
                } else {
                    form.reset();
                    key = crypto.randomUUID();
                    await syncMessages(version);
                }
            } catch (error) {
                if (version === generation) say(error.message);
            } finally {
                sending = false;
                for (const control of controls) control.disabled = false;
            }
        });
        return form;
    }

    function renderMessage(message) {
        const item = element('article');
        item.append(element('strong', message.author === 'customer' ? 'You' : 'Webilia Support'));
        if (message.body) item.append(element('p', message.body, { class: 'message' }));
        for (const file of message.attachments || []) {
            if (!idPattern.test(file.id)) continue;
            const download = button(file.filename);
            download.addEventListener('click', async () => {
                try {
                    const response = await request('/conversations/' + selected + '/attachments/' + file.id);
                    const blob = URL.createObjectURL(await response.blob());
                    element('a', '', { href: blob, download: file.filename }).click();
                    setTimeout(() => URL.revokeObjectURL(blob), 1000);
                } catch (error) {
                    say(error.message);
                }
            });
            item.append(download);
        }
        return item;
    }

    async function syncMessages(version) {
        if (!selected || !idPattern.test(selected) || syncing === version) return;
        const thread = '/conversations/' + selected;
        const epoch = session;
        const messages = content.querySelector('.messages');
        const previousCursor = cursor;
        syncing = version;
        try {
            // Catch up in batches to stay within the API's per-minute limit.
            for (let page = 0; page < 3; page++) {
                const after = cursor;
                const result = await json(thread + '/messages?limit=50&after=' + after);
                if (version !== generation || !dialog.open) return;
                for (const message of result.data) {
                    if (message.cursor > cursor) {
                        messages.append(renderMessage(message));
                        cursor = message.cursor;
                    }
                }
                catchingUp = cursor > after && result.next_after === cursor;
                if (!catchingUp || !active()) break;
            }
            if (active()) {
                if (cursor > previousCursor) messages.lastElementChild?.scrollIntoView({ block: 'nearest' });
                if (cursor > acknowledgedCursor) {
                    const read = cursor;
                    const body = new FormData();
                    body.set('message_cursor', String(read));
                    await json(thread + '/read', { method: 'POST', body });
                    if (epoch !== session) return;
                    if (version === generation) acknowledgedCursor = read;
                    unreadDirty = true;
                }
                await refreshUnread();
            }
            if (version === generation) say('');
        } finally {
            if (syncing === version) syncing = undefined;
        }
    }

    async function loadCases(before = null) {
        if (before) return json('/conversations?limit=25&before=' + before);
        const epoch = session;
        const sequence = ++unreadRefresh;
        const result = await json('/conversations?limit=25');
        if (epoch === session && sequence === unreadRefresh) {
            setUnread(result.data);
            unreadDirty = false;
        }
        return result;
    }

    async function refreshUnread() {
        if (!unreadDirty) return;
        try {
            await loadCases();
        } catch {
            // Retry alongside the next thread poll or when returning to Home.
        }
    }

    async function listCases(version, list = content.querySelector('.case-list'), before = null) {
        const result = await loadCases(before);
        if (version !== generation || !dialog.open) return;
        if (!before) {
            // Leave older pages and keyboard focus in place during background refresh.
            if (list.dataset.browsingOlder || list.contains(root.activeElement)) return;
            list.replaceChildren();
        }
        if (!result.data.length && !before) list.append(element('p', 'No conversations yet.'));
        for (const item of result.data) {
            if (!idPattern.test(item.id)) continue;
            const unread = Number(item.unread) || 0;
            const open = button(item.subject + (unread ? ' · ' + unread + ' unread' : '') + (item.status === 'closed' ? ' · Closed' : ''));
            open.addEventListener('click', () => {
                selected = item.id;
                show('Thread');
            });
            list.append(open);
        }
        if (result.next_before) {
            const more = button('Older conversations');
            more.addEventListener('click', async () => {
                list.dataset.browsingOlder = 'true';
                more.remove();
                try {
                    await listCases(version, list, result.next_before);
                } catch (error) {
                    say(error.message);
                    if (version === generation) list.append(more);
                }
            });
            list.append(more);
        }
        say('');
    }

    async function show(name) {
        const version = ++generation;
        clearTimeout(timer);
        screen = name;
        catchingUp = false;
        for (const [tab, navButton] of navButtons) {
            navButton.setAttribute('aria-pressed', String(tab === name || (tab === 'Messages' && name === 'Thread')));
        }
        say('');
        content.replaceChildren();
        try {
            if (name === 'Home') {
                refreshUnread();
                content.append(element('h3', greeting || 'How can we help?'));
                const expectation = element('p', replyExpectation);
                content.append(expectation);
                const contact = button('Message a person');
                contact.addEventListener('click', () => show('New'));
                content.append(contact);
                const profile = await json('/profile');
                if (generation === version) {
                    replyExpectation = profile.data.reply_expectation;
                    expectation.textContent = replyExpectation;
                }
            } else if (name === 'New') {
                content.append(composer(true));
                if (replyExpectation) content.prepend(element('p', replyExpectation));
            } else if (name === 'Messages') {
                content.append(element('div', '', { class: 'case-list' }));
                await listCases(version);
            } else if (name === 'Thread') {
                cursor = 0;
                acknowledgedCursor = 0;
                const messages = element('div', '', { class: 'messages', 'aria-label': 'Conversation' });
                content.append(messages, composer(false));
                await syncMessages(version);
            } else if (name === 'Tickets') {
                const [forms, tickets] = await Promise.all([json('/forms'), json('/conversations?limit=10&ticket_only=1')]);
                if (version !== generation) return;
                if (tickets.data.length) {
                    content.append(element('h3', 'Your tickets'));
                    for (const ticket of tickets.data) {
                        if (!idPattern.test(ticket.id)) continue;
                        const view = button(ticket.subject + ' · ' + ticket.ticket.status.replaceAll('_', ' '));
                        view.addEventListener('click', () => {
                            selected = ticket.id;
                            show('Thread');
                        });
                        content.append(view);
                    }
                }
                content.append(element('h3', 'Open a request'));
                for (const form of forms.data) {
                    content.append(anchor(form.title, portal + '/support/forms/' + encodeURIComponent(form.code)));
                    if (form.external_support) content.append(anchor('Free Listdom support forum', form.external_support));
                }
                content.append(anchor('View ticket history', portal + '/support/requests?tickets=1'));
            } else if (name === 'Help') {
                const form = element('form');
                const label = element('label', 'Search Webilia Docs');
                const query = element('input', '', { type: 'search', maxlength: '120', required: '' });
                const results = element('div', '', { class: 'case-list' });
                label.append(query);
                form.append(label, element('button', 'Search', { type: 'submit' }));
                let searchSequence = 0;
                form.addEventListener('submit', async (event) => {
                    event.preventDefault();
                    const sequence = ++searchSequence;
                    say('Searching…');
                    try {
                        const helpResults = await json('/help?q=' + encodeURIComponent(query.value));
                        if (version !== generation || sequence !== searchSequence) return;
                        results.replaceChildren();
                        for (const row of helpResults.data) {
                            const url = new URL(row.url);
                            if (url.origin === 'https://docs.webilia.com') results.append(anchor(row.title, url.href));
                        }
                        say(helpResults.data.length ? '' : 'No matching articles found.');
                    } catch (error) {
                        if (version === generation && sequence === searchSequence) say(error.message);
                    }
                });
                content.append(form, results, anchor('Browse documentation', helpUrl));
            }
        } catch (error) {
            if (version === generation) {
                say(error.message);
                if (name === 'Thread' && [401, 403, 404].includes(error.status)) {
                    screen = 'Unavailable';
                    selected = null;
                    content.replaceChildren();
                }
            }
        } finally {
            if (version === generation) schedule();
        }
    }

    for (const name of ['Home', 'Messages', 'Tickets', 'Help']) {
        const tab = button(name);
        tab.addEventListener('click', () => show(name));
        navButtons.set(name, tab);
        nav.append(tab);
    }

    function open(view = 'Home', trigger = launcher) {
        if (!dialog.open) {
            lastLauncher = trigger;
            dialog.showModal();
        }
        show(view === 'tickets' ? 'Tickets' : view === 'chat' ? 'New' : 'Home');
    }
    function clearIdentity() {
        session++;
        generation++;
        token = null;
        unreadDirty = false;
        setUnread([]);
        selected = null;
        content.replaceChildren();
        clearTimeout(timer);
        if (dialog.open) dialog.close();
    }

    launcher.addEventListener('click', () => open());
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
        generation++;
        clearTimeout(timer);
        lastLauncher?.focus();
        selected = null;
        content.replaceChildren();
    });
    document.addEventListener('visibilitychange', () => {
        clearTimeout(timer);
        if (active()) schedule(1000);
    });
    document.addEventListener('click', (event) => {
        const target = event.target.closest?.('[data-ybee-open]');
        if (!target || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        open(target.dataset.ybeeOpen, target);
    });
    document.addEventListener('click', (event) => {
        if (event.target.closest?.('[data-ybee-logout]')) clearIdentity();
    }, true);
    if (identityUrl) window.addEventListener('pagehide', clearIdentity);
    window.WebiliaYBee = { open, clearIdentity };
    const current = new URL(location.href);
    const resume = current.searchParams.get('ybee_conversation');
    if (idPattern.test(resume || '')) {
        current.searchParams.delete('ybee_conversation');
        history.replaceState(history.state, '', current);
        selected = resume;
        dialog.showModal();
        show('Thread');
    }
}

const script = document.currentScript;
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(script), { once: true });
else mount(script);
