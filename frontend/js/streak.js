import {
    $,
    api,
    el,
    handle,
    notify,
    state
} from './app.js';

// ==========================================
// CREATE TITLE BADGE
// ==========================================

export function titleBadge(title) {
    const badge = el(
        'span',
        title.name,
        'title-badge'
    );

    badge.dataset.title = title.id;

    return badge;
}

// ==========================================
// TITLE PREVIEW
// ==========================================

function preview(user) {
    const box = $('titlePreview');

    box.replaceChildren(
        el('span', user.name)
    );

    const title = user.streak.titles.find(
        t =>
            t.id === $('titleSelect').value &&
            t.unlocked
    );

    if (title) {
        box.append(titleBadge(title));
    }
}

// ==========================================
// RENDER LOGIN STREAK
// ==========================================

export function renderStreak(user) {
    $('streakLink').hidden = !user;
    $('streakPanel').hidden = !user;

    $('streakStats').replaceChildren();
    $('titleList').replaceChildren();
    $('titleSelect').replaceChildren();
    $('titlePreview').replaceChildren();

    $('streakCount').textContent = '0';

    if (!user?.streak) return;

    const s = user.streak;

    // Show streak on navigation bar

    $('streakCount').textContent = s.current;

    // Show statistics

    const stats = [
        ['Chuỗi hiện tại', s.current],
        ['Kỷ lục', s.best],
        [
            'Đã mở khóa',
            `${s.titles.filter(t => t.unlocked).length}/${s.titles.length}`
        ]
    ];

    for (const [label, value] of stats) {
        const item = el('div');

        item.append(
            el('small', label),
            el('strong', value)
        );

        $('streakStats').append(item);
    }

    // Next title

    const next = s.titles.find(
        t => !t.unlocked
    );

    $('streakNext').textContent = next
        ? `Mốc tiếp theo: ${next.name} — còn ${Math.max(0, next.days - s.current)} ngày liên tiếp.`
        : 'Bạn đã mở khóa tất cả danh hiệu.';

    // Progress bar

    const progress = next
        ? Math.min(100, s.current / next.days * 100)
        : 100;

    $('streakProgress').style.width =
        progress + '%';

    // Default option

    const none = el(
        'option',
        'Không hiển thị danh hiệu'
    );

    none.value = '';

    $('titleSelect').append(none);

    // Display all titles

    for (const title of s.titles) {

        const option = el(
            'option',
            `${title.name} · ${title.days} ngày${title.unlocked ? '' : ' (chưa mở khóa)'}`
        );

        option.value = title.id;
        option.disabled = !title.unlocked;

        $('titleSelect').append(option);

        const row = el(
            'div',
            undefined,
            'title-list-row'
        );

        row.append(
            titleBadge(title),

            el(
                'span',
                `${title.days} ngày`,
                'muted'
            ),

            el(
                'span',
                title.unlocked
                    ? 'Đã mở khóa'
                    : 'Chưa mở khóa',

                title.unlocked
                    ? 'title-unlocked'
                    : 'muted'
            )
        );

        $('titleList').append(row);
    }

    // Current selected title

    $('titleSelect').value =
        s.selected_title?.id ?? '';

    preview(user);
}

// ==========================================
// INITIALIZE STREAK
// ==========================================

export function initStreak() {
    $('titleSelect').addEventListener(
        'change',
        () => {
            if (state.user?.streak) {
                preview(state.user);
            }
        }
    );

    handle(
        $('titleForm'),
        async () => {
            const data = await api('/title', {
                method: 'PUT',

                body: {
                    title_id:
                        $('titleSelect').value || null
                }
            });

            state.user = data.user;

            renderStreak(state.user);

            notify('Đã lưu danh hiệu.');
        }
    );
}