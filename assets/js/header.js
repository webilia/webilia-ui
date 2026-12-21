export function init(root) {
    root.addEventListener('click', event => {
        for (const group of root.querySelectorAll('[data-wui-header-group][open]')) {
            if (!group.contains(event.target)) group.open = false;
        }
    });
    root.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        const group = event.target.closest('[data-wui-header-group][open]');
        if (!group) return;
        event.preventDefault();
        group.open = false;
        group.querySelector('summary').focus();
    });
}
