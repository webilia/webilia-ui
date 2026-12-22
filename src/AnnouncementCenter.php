<?php

namespace Webilia\UI;

final class AnnouncementCenter
{
    /** Description HTML must already be sanitized by the caller. @param array<string, mixed> $props */
    public static function render(array $props): string
    {
        $id = (string) ($props['id'] ?? '');
        $labels = $props['labels'] ?? [];
        $groupHeading = !empty($props['group_heading']);
        $items = [];
        foreach (['active', 'dismissed'] as $state) {
            foreach (($props[$state] ?? []) as $item) {
                $item['url'] = html_entity_decode(Html::url($item['url'] ?? ''), ENT_QUOTES, 'UTF-8');
                $items[] = array_merge($item, ['state' => $state]);
            }
        }
        $initialItems = Html::escape(json_encode($items, JSON_INVALID_UTF8_SUBSTITUTE));
        $body = '<div data-wui-announcement-center data-wui-announcement-items="' . $initialItems . '"'
            . ($groupHeading ? ' data-wui-announcement-group-heading' : '') . '><div role="tablist" aria-label="'
            . Html::escape($labels['tabs'] ?? 'Announcement status') . '">';
        foreach (['active' => 'Active', 'dismissed' => 'Dismissed'] as $tab => $label) {
            $body .= '<button type="button" class="wui-button wui-button--tertiary" role="tab" id="'
                . Html::escape($id . '-' . $tab . '-tab') . '" aria-controls="' . Html::escape($id . '-' . $tab)
                . '" aria-selected="' . ($tab === 'active' ? 'true' : 'false') . '" tabindex="'
                . ($tab === 'active' ? '0' : '-1') . '" data-wui-announcement-tab="' . $tab . '">'
                . Html::escape($labels[$tab] ?? $label) . '</button>';
        }
        $body .= '</div><p role="status" data-wui-announcement-status></p>';
        foreach (['active', 'dismissed'] as $tab) {
            $body .= '<div role="tabpanel" tabindex="0" id="' . Html::escape($id . '-' . $tab)
                . '" aria-labelledby="' . Html::escape($id . '-' . $tab . '-tab') . '" data-wui-announcement-list="'
                . $tab . '"' . ($tab === 'dismissed' ? ' hidden' : '') . '>';
            $items = $props[$tab] ?? [];
            foreach ($items as $item) {
                $body .= self::card($item, $tab === 'active', $labels, $groupHeading);
            }
            $body .= '<p data-wui-announcement-empty' . ($items ? ' hidden' : '') . '>'
                . Html::escape($labels['empty_' . $tab] ?? 'No announcements.') . '</p></div>';
        }
        $count = isset($props['active_count']) ? max(0, (int) $props['active_count']) : null;
        return Modal::render([
            'id' => $id, 'title' => $props['title'] ?? 'Announcements',
            'close_label' => $labels['close'] ?? 'Close announcements',
            'close_icon_url' => $props['close_icon_url'] ?? '',
            'title_suffix_html' => $count === null ? '' : '<span class="wui-badge" data-wui-announcement-total aria-hidden="true">' . $count . '</span>',
            'class' => 'wui-announcements ' . ($props['class'] ?? ''), 'body_html' => $body . '</div>',
        ]);
    }

    /** @param array<string, mixed> $item @param array<string, string> $labels */
    private static function card(array $item, bool $active, array $labels, bool $groupHeading): string
    {
        $severity = $item['severity'] ?? 'info';
        $icons = ['info' => 'inbox', 'success' => 'checkmark-circle', 'warning' => 'alert', 'danger' => 'alert', 'error' => 'alert'];
        if (!isset($icons[$severity])) $severity = 'info';
        $title = '<span class="wui-icon wui-icon--' . $icons[$severity] . '" aria-hidden="true"></span><h3>'
            . Html::escape($item['title'] ?? '') . '</h3>';
        $description = '<div class="wui-announcement__description">' . ($item['description_html'] ?? '') . '</div>';
        $date = '<time datetime="' . Html::escape($item['date'] ?? '') . '" data-wui-announcement-date>'
            . Html::escape($item['date_label'] ?? '') . '</time>';
        $actions = '';
        $url = Html::url($item['url'] ?? '');
        if ($url !== '' && !empty($item['cta_label'])) {
            $external = !empty($item['new_tab']) ? ' target="_blank" rel="noopener noreferrer"' : '';
            $actions .= '<a class="wui-button wui-button--secondary" data-wui-announcement-cta href="' . $url . '"' . $external . '>'
                . Html::escape($item['cta_label']) . '</a>';
        }
        if ($active) {
            $actions .= '<button type="button" class="wui-button wui-button--tertiary" data-wui-announcement-dismiss>'
                . Html::escape($labels['dismiss'] ?? 'Dismiss') . '</button>';
        }
        if ($actions !== '') $actions = '<div class="wui-announcement__actions">' . $actions . '</div>';

        $content = $groupHeading
            ? '<div class="wui-announcement__content"><div class="wui-announcement__heading">'
                . '<div class="wui-announcement__heading-title">' . $title . '</div>' . $date . '</div>' . $description . $actions . '</div>'
            : $title . $description . $date . $actions;

        return '<article class="wui-announcement wui-announcement--' . $severity . '" data-wui-announcement-id="'
            . Html::escape($item['id'] ?? '') . '">' . $content . '</article>';
    }
}
