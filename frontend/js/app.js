import {
    initComparison,
    loadComparison
} from './comparison.js';

import {
    initAdmin,
    loadAdmin,
    clearAdmin
} from './admin-dashboard.js';

import {
    initScanner,
    loadFoods
} from './scanner.js';

import {
    loadDashboard
} from './charts.js';

import {
    initChat,
    loadChat
} from './chatbot.js';

import {
    initCommunity,
    loadPosts
} from './community.js';

import {
    initStreak,
    renderStreak
} from './streak.js';

// GLOBAL STATE

export const $ = id =>
    document.getElementById(id);

export const state = {
    user: null,
    csrf: '',
    today: '',
    foods: []
};

// CREATE HTML ELEMENT

export function el(tag, text, cls) {
    const n = document.createElement(tag);

    if (text !== undefined) {
        n.textContent = String(text);
    }

    if (cls) {
        n.className = cls;
    }

    return n;
}

// NOTIFICATION

export function notify(
    message,
    error = false
) {
    const n = $('notice');

    n.textContent = message;

    n.className = error
        ? 'error'
        : '';

    n.hidden = false;

    window.scrollTo({
        top: 0,
        behavior: 'smooth'
    });
}

// BACKEND API

export async function api(
    path,
    {
        method = 'GET',
        body
    } = {}
) {
    const headers = {
        Accept: 'application/json'
    };

    if (!['GET', 'HEAD'].includes(method)) {
        headers['X-CSRF-TOKEN'] =
            state.csrf;
    }

    if (
        body !== undefined &&
        !(body instanceof FormData)
    ) {
        headers['Content-Type'] =
            'application/json';

        body = JSON.stringify(body);
    }

    const res = await fetch(
        '/api' + path,
        {
            method,
            headers,
            body,

            credentials: 'same-origin'
        }
    );

    const data = await res.json()
        .catch(() => ({}));

    if (!res.ok) {

        // SESSION EXPIRED

        if (res.status === 419) {
            const s = await fetch(
                '/api/session',
                {
                    headers: {
                        Accept: 'application/json'
                    }
                }
            ).then(r => r.json());

            state.csrf = s.csrf;

            throw Error(
                'Phiên đã đổi. Hãy thử lại thao tác.'
            );
        }

        // USER NOT AUTHENTICATED

        if (res.status === 401) {
            state.user = null;

            renderAccount();

            location.hash = 'profile';
        }

        throw Error(
            Object.values(
                data.errors || {}
            )
                .flat()
                .join('\n')

            || data.message

            || `Lỗi HTTP ${res.status}`
        );
    }

    if (data.csrf) {
        state.csrf = data.csrf;
    }

    return data;
}

// AUTHENTICATION CHECK

export function requireUser() {
    if (state.user) {
        return true;
    }

    location.hash = 'profile';

    notify(
        'Vui lòng đăng nhập trước.'
    );

    return false;
}

// FORM HANDLER

export function handle(form, fn) {
    form.addEventListener(
        'submit',
        async e => {
            e.preventDefault();

            const b = form.querySelector(
                'button[type=submit],button:not([type])'
            );

            if (b) {
                b.disabled = true;
            }

            try {
                await fn(form);

            } catch (err) {
                notify(
                    err.message,
                    true
                );

            } finally {
                if (b) {
                    b.disabled = false;
                }
            }
        }
    );
}

export const values = form =>
    Object.fromEntries(
        new FormData(form)
    );

// NUTRITION METRIC

export function metric(
    label,
    value,
    unit = ''
) {
    const n = el(
        'div',
        undefined,
        'metric'
    );

    n.append(
        el('small', label),

        el(
            'strong',
            `${value}${unit ? ' ' + unit : ''}`
        )
    );

    return n;
}

// ==========================================
// RENDER USER ACCOUNT
// ==========================================

function renderAccount() {
    const u = state.user;

    renderStreak(u);

    $('userBadge').textContent =
        u ? u.name : 'Khách';

    $('authArea').hidden = !!u;

    $('profileArea').hidden = !u;

    $('adminLink').hidden =
        u?.role !== 'admin';

    // CLEAR PRIVATE DATA AFTER LOGOUT

    if (!u) {
        $('chatMessages').replaceChildren();

        $('feed').replaceChildren();

        $('logList').replaceChildren();

        $('dailyMetrics').replaceChildren();

        $('energySummary').replaceChildren();

        $('calorieChart').replaceChildren();

        $('weightChart').replaceChildren();

        clearAdmin();

        $('profileForm').reset();

        $('bmi').replaceChildren();

        $('portionResult').replaceChildren();

        return;
    }

    // USER PROFILE

    const f = $('profileForm');

    for (const key of [
        'name',
        'age',
        'height_cm',
        'weight_kg',
        'goal_weight_kg',
        'calorie_goal'
    ]) {
        f.elements[key].value =
            u[key] ?? '';
    }

    $('bmi').replaceChildren();

    if (
        u.height_cm &&
        u.weight_kg
    ) {
        $('bmi').append(
            metric(
                'BMI (tham khảo)',

                (
                    u.weight_kg /
                    (u.height_cm / 100) ** 2
                ).toFixed(1)
            )
        );
    }
}

// ==========================================
// PAGE ROUTING
// ==========================================

async function route() {
    const pages = [
        'home',
        'scanner',
        'comparison',
        'dashboard',
        'chat',
        'community',
        'profile',
        'admin'
    ];

    let page =
        location.hash.slice(1) ||
        'home';

    if (!pages.includes(page)) {
        page = 'home';
    }

    if (
        page === 'home' &&
        state.user
    ) {
        location.hash = 'dashboard';

        page = 'dashboard';
    }

    // PROTECTED PAGES

    if (
        [
            'dashboard',
            'chat',
            'community',
            'admin'
        ].includes(page) &&
        !state.user
    ) {
        page = 'profile';

        location.hash = 'profile';

        notify(
            'Vui lòng đăng nhập trước.'
        );
    }

    // ADMIN PERMISSION

    if (
        page === 'admin' &&
        state.user?.role !== 'admin'
    ) {
        page = 'home';

        location.hash = 'home';
    }

    // SHOW ACTIVE PAGE

    for (const id of pages) {
        $(id).hidden =
            id !== page;
    }

    // NAVIGATION

    document.querySelectorAll(
        'nav a'
    ).forEach(a => {
        const active =
            a.hash === '#' + page;

        a.classList.toggle(
            'active',
            active
        );

        if (active) {
            a.setAttribute(
                'aria-current',
                'page'
            );

        } else {
            a.removeAttribute(
                'aria-current'
            );
        }
    });

    window.scrollTo({
        top: 0,
        behavior: 'instant'
    });

    // LOAD PAGE DATA

    try {
        if (page === 'dashboard') {
            await loadDashboard();
        }

        if (page === 'chat') {
            await loadChat();
        }

        if (page === 'community') {
            await loadPosts(1);
        }

        // FOOD COMPARISON

        if (page === 'comparison') {
            state.foods = await api(
                '/foods'
            );

            loadComparison();
        }

        // ADMIN DASHBOARD

        if (page === 'admin') {
            await loadAdmin();
        }

    } catch (e) {
        notify(
            e.message,
            true
        );
    }
}

// ==========================================
// LOGIN AND REGISTER
// ==========================================

for (const [id, path] of [
    ['loginForm', '/login'],

    ['registerForm', '/register']
]) {
    handle(
        $(id),

        async f => {
            const d = await api(
                path,
                {
                    method: 'POST',

                    body: values(f)
                }
            );

            state.user = d.user;

            f.reset();

            renderAccount();

            notify(
                'Đăng nhập thành công.'
            );

            location.hash =
                'dashboard';
        }
    );
}

// ==========================================
// UPDATE PROFILE
// ==========================================

handle(
    $('profileForm'),

    async f => {
        const d = await api(
            '/profile',
            {
                method: 'PUT',

                body: values(f)
            }
        );

        state.user = d.user;

        renderAccount();

        notify(
            'Đã lưu hồ sơ và cân nặng nếu có.'
        );
    }
);

// ==========================================
// LOGOUT
// ==========================================

$('logout').addEventListener(
    'click',
    async () => {
        try {
            await api(
                '/logout',
                {
                    method: 'POST'
                }
            );

            state.user = null;

            renderAccount();

            notify(
                'Đã đăng xuất.'
            );

            location.hash = 'home';

        } catch (e) {
            notify(
                e.message,
                true
            );
        }
    }
);

// ==========================================
// START APPLICATION
// ==========================================

async function start() {
    try {
        const s = await api(
            '/session'
        );

        Object.assign(
            state,
            s
        );

        renderAccount();

        $('mealDate').value =
            $('logDate').value =
                s.today;

        $('mealDate').max =
            s.today;

        $('logDate').max =
            s.today;

        // EXISTING FEATURES

        initScanner();

        initChat();

        initCommunity();

        initStreak();

        // NEW FEATURES

        initComparison();

        initAdmin();

        // LOAD DATABASE

        await loadFoods();

        window.addEventListener(
            'hashchange',
            route
        );

        await route();

    } catch (e) {
        notify(
            'Không kết nối được Backend: ' +
            e.message,

            true
        );
    }
}

start();