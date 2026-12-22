function positionMenu(group) {
    const menu = group.querySelector('.wui-header__group-links');
    menu.style.removeProperty('--wui-header-menu-offset');
    const style = getComputedStyle(menu);
    if (style.position !== 'absolute') return;

    const nav = group.parentElement.getBoundingClientRect();
    const bounds = menu.getBoundingClientRect();
    const left = Math.max(nav.left, Math.min(bounds.left, nav.right - bounds.width));
    const offset = (left - bounds.left) * (style.direction === 'rtl' ? -1 : 1);
    if (offset) menu.style.setProperty('--wui-header-menu-offset', `${offset}px`);
}

export function init(root) {
    const openGroups = '[data-wui-header-group][open]';
    root.addEventListener('toggle', event => {
        if (event.target.matches(openGroups)) positionMenu(event.target);
    }, true);
    (root.ownerDocument || root).defaultView.addEventListener('resize', () => {
        for (const group of root.querySelectorAll(openGroups)) positionMenu(group);
    });
    root.addEventListener('click', event => {
        for (const group of root.querySelectorAll(openGroups)) {
            if (!group.contains(event.target)) group.open = false;
        }
    });
    root.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        const group = event.target.closest(openGroups);
        if (!group) return;
        event.preventDefault();
        group.open = false;
        group.querySelector('summary').focus();
    });
}
