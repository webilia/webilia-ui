<?php

namespace Webilia\UI;

final class Header
{
    /** @param array<string, mixed> $props */
    public static function render(array $props): string
    {
        $title = Html::escape($props['title'] ?? '');
        $home = Html::url($props['home_url'] ?? '');
        $mark = (string) ($props['mark_html'] ?? ''); // Trusted HTML supplied by the product.
        $brand = $mark . '<span class="wui-header__title">' . ($props['title_html'] ?? $title) . '</span>';
        if (isset($props['version']) && (string) $props['version'] !== '') {
            $brand .= '<span class="wui-header__version">' . Html::escape($props['version']) . '</span>';
        }
        $brand = $home !== '' ? '<a class="wui-header__brand" href="' . $home . '">' . $brand . '</a>'
            : '<div class="wui-header__brand">' . $brand . '</div>';

        $actions = (string) ($props['before_actions_html'] ?? '');
        foreach ((array) ($props['actions'] ?? []) as $action) {
            if (!is_array($action)) {
                continue;
            }
            if (($action['type'] ?? '') === 'button') {
                $target = Html::escape($action['target'] ?? '');
                $count = isset($action['count']) ? max(0, (int) $action['count']) : null;
                $label = (string) ($action['label'] ?? '');
                $countLabel = (string) ($action['count_label'] ?? ($label . ' ({count})'));
                $accessibleLabel = $count !== null ? str_replace('{count}', (string) $count, $countLabel) : $label;
                $markUrl = Html::url($action['icon_url'] ?? '');
                $icon = $markUrl !== '' ? '<img src="' . $markUrl . '" alt="">' : self::buttonIcon($action);
                $class = self::actionClass($action, 'wui-header__icon-action', 'secondary', ' wui-button--icon');
                $actions .= '<button type="button" class="' . $class . '"'
                    . ' aria-label="' . Html::escape($accessibleLabel) . '" data-wui-count-label="' . Html::escape($countLabel) . '" aria-controls="' . $target
                    . '" aria-expanded="false" data-wui-modal-open="' . $target . '"><span class="wui-header__action-mark">'
                    . $icon
                    . ($count !== null ? '<span class="wui-badge" data-wui-announcement-count' . ($count === 0 ? ' hidden' : '') . '>' . $count . '</span>' : '')
                    . '</span></button>';
                continue;
            }
            $url = Html::url($action['url'] ?? '');
            if ($url === '') {
                continue;
            }
            $external = !empty($action['new_tab']) ? ' target="_blank" rel="noopener noreferrer"' : '';
            $actions .= '<a class="' . self::actionClass($action) . '" href="' . $url . '"' . $external . '>'
                . self::icon($action) . Html::escape($action['label'] ?? '') . '</a>';
        }

        $actions .= (string) ($props['after_actions_html'] ?? '');
        $nav = self::navigation((array) ($props['nav'] ?? []));

        $class = Html::className('wui-header ' . ($props['class'] ?? ''));
        if (!empty($props['brand_actions_html'])) {
            $brand = '<div class="wui-header__identity">' . $brand . $props['brand_actions_html'] . '</div>';
        }
        $output = '<header class="' . Html::escape($class) . '"><div class="wui-header__top">' . $brand;
        if ($actions !== '') {
            $output .= '<div class="wui-header__actions">' . $actions . '</div>';
        }
        $output .= '</div>';
        if (!empty($props['page_title'])) {
            $output .= '<div class="wui-header__page"><h1 class="wui-header__page-title">' . Html::escape($props['page_title']) . '</h1>';
            foreach ((array) ($props['title_actions'] ?? []) as $action) {
                if (!is_array($action)) continue;
                $url = Html::url($action['url'] ?? '');
                if ($url === '') continue;
                $output .= '<a class="wui-button wui-button--secondary" href="' . $url . '">' . Html::escape($action['label'] ?? '') . '</a>';
            }
            $output .= '</div>';
        }
        if ($nav !== '') {
            $label = Html::escape($props['nav_label'] ?? 'Section navigation');
            $scroll = !empty($props['nav_scroll']) ? ' wui-header__nav--scroll' : '';
            $output .= '<nav class="wui-header__nav' . $scroll . '" aria-label="' . $label . '">' . $nav . '</nav>';
        }

        return $output . '</header>';
    }

    private static function navigation(array $items, bool $groups = true): string
    {
        $nav = '';
        foreach ($items as $item) {
            if (!is_array($item) || !isset($item['label'])) continue;
            $active = !empty($item['active']);
            $class = 'wui-header__nav-link' . ($active ? ' is-active' : '');
            $label = self::icon($item) . Html::escape($item['label']);
            if (!empty($item['badge'])) {
                $badgeClass = Html::className('wui-badge wui-header__nav-badge ' . ($item['badge_class'] ?? ''));
                $badgeLabel = Html::escape($item['badge_label'] ?? '');
                $tooltip = !empty($item['badge_tooltip']) ? ' data-wui-header-badge-label="' . $badgeLabel . '"'
                    : ' title="' . $badgeLabel . '"';
                $accessibleLabel = !empty($item['badge_tooltip']) && $badgeLabel !== ''
                    ? '<span class="wui-header__badge-label">' . $badgeLabel . '</span>' : '';
                $countHidden = $accessibleLabel !== '' ? ' aria-hidden="true"' : '';
                $label .= '<span class="' . Html::escape($badgeClass) . '" data-wui-header-badge' . $tooltip
                    . '><span data-wui-header-count' . $countHidden . '>' . (int) $item['badge'] . '</span>' . $accessibleLabel . '</span>';
            }

            $children = $groups && !empty($item['items']) ? self::navigation($item['items'], false) : '';
            if ($children !== '') {
                $nav .= '<details class="wui-header__group" data-wui-header-group><summary class="' . $class . '">'
                    . $label . '<span class="wui-header__chevron" aria-hidden="true"></span></summary>'
                    . '<div class="wui-header__group-links">' . $children . '</div></details>';
                continue;
            }

            $url = Html::url($item['url'] ?? '');
            if ($url === '') continue;
            $nav .= '<a class="' . $class . '" href="' . $url . '"' . ($active ? ' aria-current="page"' : '') . '>' . $label . '</a>';
        }

        return $nav;
    }

    private static function actionClass(array $action, string $class = '', string $default = 'secondary', string $extra = ''): string
    {
        $variant = $action['variant'] ?? $default;
        if ($variant !== 'unstyled') {
            if (!in_array($variant, ['primary', 'secondary', 'tertiary', 'danger'], true)) $variant = $default;
            $class .= ' wui-button wui-button--' . $variant . $extra;
        }

        return Html::escape(Html::className($class . ' ' . ($action['class'] ?? '')));
    }

    private static function buttonIcon(array $action): string
    {
        if (($action['icon'] ?? '') === 'bell') {
            return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z"/><path d="M9 20h6"/></svg>';
        }

        return self::icon($action + ['icon' => 'inbox']);
    }

    private static function icon(array $item): string
    {
        if (empty($item['icon'])) return '';

        return '<i class="' . Html::escape(Html::className('wui-icon wui-icon--' . $item['icon'])) . '" aria-hidden="true"></i>';
    }
}
