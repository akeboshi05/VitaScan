import {
    $,
    api,
    el,
    handle,
    values,
    notify,
    state
} from './app.js';

import { loadFoods } from './scanner.js';

// ADMIN STATE

let active = 'users';

let page = 1;

let generation = 0;

const fmt = n =>
    Number(n).toLocaleString('vi-VN');

// CREATE ACTION BUTTON

function button(
    label,
    fn,
    cls = 'secondary'
) {
    const b = el(
        'button',
        label,
        cls
    );

    b.type = 'button';

    b.onclick = async () => {
        b.disabled = true;

        try {
            await fn();

        } catch (e) {
            notify(e.message, true);

        } finally {
            b.disabled = false;
        }
    };

    return b;
}

// CREATE DATA TABLE

function table(headers, rows) {
    const t = el('table');

    const thead = el('thead');

    const head = el('tr');

    const body = el('tbody');

    for (const h of headers) {
        head.append(el('th', h));
    }

    thead.append(head);

    t.append(thead);

    for (const row of rows) {
        const tr = el('tr');

        for (const v of row) {
            const td = el('td');

            if (v instanceof Node) {
                td.append(v);

            } else {
                td.textContent =
                    String(v ?? '—');
            }

            tr.append(td);
        }

        body.append(tr);
    }

    t.append(body);

    const wrap = el(
        'div',
        undefined,
        'table-scroll'
    );

    wrap.append(t);

    return wrap;
}

// PAGINATION

function pagination(data) {
    const box = $('adminPager');

    box.replaceChildren();

    const prev = button(
        'Trang trước',
        () => show(
            active,
            data.current_page - 1
        )
    );

    prev.disabled =
        data.current_page <= 1;

    const next = button(
        'Trang sau',
        () => show(
            active,
            data.current_page + 1
        )
    );

    next.disabled =
        data.current_page >= data.last_page;

    box.append(
        prev,

        el(
            'span',
            `${data.current_page} / ${data.last_page} · ${data.total} kết quả`,
            'muted'
        ),

        next
    );
}

// ==========================================
// ADMIN DASHBOARD OVERVIEW
// ==========================================

async function overview() {
    const data = await api(
        '/admin/overview'
    );

    if (state.user?.role !== 'admin') {
        return;
    }

    const cards = $('adminStats');

    cards.replaceChildren();

    const statistics = [
        ['users', 'Tài khoản'],
        ['admins', 'Quản trị viên'],
        ['locked', 'Tài khoản bị khóa'],
        ['foods', 'Món ăn'],
        ['posts', 'Bài viết'],
        ['comments', 'Bình luận'],
        ['logs', 'Lượt ghi món']
    ];

    for (const [k, label] of statistics) {
        const c = el(
            'div',
            undefined,
            'admin-stat'
        );

        c.append(
            el('small', label),

            el(
                'strong',
                fmt(data[k])
            )
        );

        cards.append(c);
    }
}

// ==========================================
// FOOD FORM
// ==========================================

function resetFood() {
    $('adminFoodForm').reset();

    $('adminFoodId').value = '';

    $('adminFoodHeading').textContent =
        'Thêm món ăn';
}

function editFood(f) {
    const form = $('adminFoodForm');

    $('adminFoodId').value = f.id;

    for (const k of [
        'name',
        'kcal',
        'protein',
        'carbs',
        'fat'
    ]) {
        form.elements[k].value = f[k];
    }

    $('adminFoodHeading').textContent =
        'Chỉnh sửa món ăn';

    form.elements.name.focus();
}

// ==========================================
// LOAD ADMIN TAB
// ==========================================

async function show(
    tab = active,
    n = 1
) {
    if (state.user?.role !== 'admin') {
        return;
    }

    active = tab;
    page = n;

    const stamp = ++generation;

    // ACTIVE TAB

    document.querySelectorAll(
        '[data-admin-tab]'
    ).forEach(b => {
        b.classList.toggle(
            'active',
            b.dataset.adminTab === tab
        );

        b.setAttribute(
            'aria-pressed',

            String(
                b.dataset.adminTab === tab
            )
        );
    });

    // SEARCH INPUT

    $('adminSearch').placeholder =
        tab === 'foods'
            ? 'Tìm tên món ăn…'
            : 'Tìm kiếm tên hoặc email…';

    $('adminSearchForm').hidden =
        !['users', 'foods'].includes(tab);

    $('adminFoodEditor').hidden =
        tab !== 'foods';

    $('adminPager').replaceChildren();

    $('adminUsers').replaceChildren(
        el(
            'p',
            'Đang tải dữ liệu…',
            'muted'
        )
    );

    const q = $('adminSearch')
        .value
        .trim();

    let data;

    let rows;

    let headers;

    // ======================================
    // USER MANAGEMENT
    // ======================================

    if (tab === 'users') {
        data = await api(
            `/admin/accounts?page=${n}&q=${encodeURIComponent(q)}`
        );

        headers = [
            'ID',
            'Tên',
            'Email',
            'Quyền',
            'Kỷ lục',
            'Trạng thái',
            'Thao tác'
        ];

        rows = data.data.map(u => [
            u.id,

            u.name,

            u.email,

            u.role,

            u.best + ' ngày',

            u.disabled
                ? 'Đã khóa'
                : 'Hoạt động',

            u.role === 'admin'
                ? '—'
                : button(
                    u.disabled
                        ? 'Mở khóa'
                        : 'Khóa',

                    async () => {
                        if (!confirm(
                            `${u.disabled ? 'Mở khóa' : 'Khóa'} tài khoản ${u.name}?`
                        )) {
                            return;
                        }

                        await api(
                            '/admin/accounts/' + u.id,
                            {
                                method: 'PUT',

                                body: {
                                    disabled: !u.disabled
                                }
                            }
                        );

                        await overview();

                        await show('users', page);

                        notify(
                            'Đã cập nhật tài khoản.'
                        );
                    }
                )
        ]);

    // ======================================
    // FOOD MANAGEMENT
    // ======================================

    } else if (tab === 'foods') {
        const foods = await api('/foods');

        const matched = foods.filter(
            f => f.name
                .toLocaleLowerCase('vi')
                .includes(
                    q.toLocaleLowerCase('vi')
                )
        );

        const last_page = Math.max(
            1,
            Math.ceil(matched.length / 20)
        );

        const current_page = Math.min(
            n,
            last_page
        );

        data = {
            last_page,
            current_page,
            total: matched.length
        };

        headers = [
            'Món ăn / 100 g',
            'kcal',
            'Protein',
            'Carb',
            'Fat',
            'Thao tác'
        ];

        rows = matched
            .slice(
                (current_page - 1) * 20,
                current_page * 20
            )
            .map(f => {
                const actions = el(
                    'div',
                    undefined,
                    'admin-row-actions'
                );

                // EDIT FOOD

                actions.append(
                    button(
                        'Sửa',
                        () => editFood(f)
                    ),

                    // DELETE FOOD

                    button(
                        'Xóa',

                        async () => {
                            if (!confirm(
                                'Xóa món ' + f.name + '?'
                            )) {
                                return;
                            }

                            await api(
                                '/admin/foods/' + f.id,
                                {
                                    method: 'DELETE'
                                }
                            );

                            resetFood();

                            await loadFoods();

                            await overview();

                            await show(
                                'foods',
                                page
                            );

                            notify('Đã xóa món.');
                        },

                        'secondary danger-button'
                    )
                );

                return [
                    f.name,
                    f.kcal,
                    f.protein,
                    f.carbs,
                    f.fat,
                    actions
                ];
            });

    // ======================================
    // POSTS AND COMMENTS MANAGEMENT
    // ======================================

    } else {
        data = await api(
            `/admin/${tab}?page=${n}`
        );

        headers = [
            'ID',
            'Tác giả',
            'Nội dung',

            tab === 'posts'
                ? 'Tệp'
                : 'Bài viết',

            'Thao tác'
        ];

        rows = data.data.map(p => {
            const content = el(
                'div',
                p.body,
                'admin-content'
            );

            return [
                p.id,

                p.author,

                content,

                tab === 'posts'
                    ? (p.media_type || '—')
                    : p.post_id,

                button(
                    'Xóa',

                    async () => {
                        if (!confirm(
                            'Xóa nội dung này? Thao tác không thể hoàn tác.'
                        )) {
                            return;
                        }

                        await api(
                            `/admin/${tab}/${p.id}`,
                            {
                                method: 'DELETE'
                            }
                        );

                        await overview();

                        await show(
                            tab,
                            page
                        );

                        notify(
                            'Đã xóa nội dung.'
                        );
                    },

                    'secondary danger-button'
                )
            ];
        });
    }

    if (
        stamp !== generation ||
        state.user?.role !== 'admin'
    ) {
        return;
    }

    page = data.current_page;

    $('adminUsers').replaceChildren(
        rows.length
            ? table(headers, rows)
            : el(
                'p',
                'Không có kết quả.',
                'muted'
            )
    );

    pagination(data);
}

// ==========================================
// CLEAR ADMIN DATA
// ==========================================

export function clearAdmin() {
    generation++;

    for (const id of [
        'adminStats',
        'adminUsers',
        'adminPager'
    ]) {
        $(id).replaceChildren();
    }

    $('adminSearch').value = '';

    resetFood();

    active = 'users';

    page = 1;
}

// LOAD ADMIN DASHBOARD

export async function loadAdmin() {
    await overview();

    await show(
        active,
        page
    );
}

// ==========================================
// INITIALIZE ADMIN DASHBOARD
// ==========================================

export function initAdmin() {

    // TAB NAVIGATION

    document.querySelectorAll(
        '[data-admin-tab]'
    ).forEach(b => {
        b.addEventListener('click', () => {
            $('adminSearch').value = '';

            resetFood();

            show(
                b.dataset.adminTab,
                1
            ).catch(e =>
                notify(e.message, true)
            );
        });
    });

    // SEARCH

    handle(
        $('adminSearchForm'),

        () => show(active, 1)
    );

    // REFRESH

    $('adminRefresh').onclick = () =>
        loadAdmin().catch(e =>
            notify(e.message, true)
        );

    // RESET FOOD FORM

    $('adminFoodCancel').onclick =
        resetFood;

    // CREATE OR UPDATE FOOD

    handle(
        $('adminFoodForm'),

        async f => {
            const id =
                $('adminFoodId').value;

            const data = values(f);

            delete data.id;

            await api(
                '/admin/foods' +
                (id ? '/' + id : ''),

                {
                    method: id
                        ? 'PUT'
                        : 'POST',

                    body: data
                }
            );

            resetFood();

            await loadFoods();

            await overview();

            await show('foods', 1);

            notify('Đã lưu món ăn.');
        }
    );
}