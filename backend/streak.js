// ==========================================
// VITASCAN - LOGIN STREAK & ADMIN TITLES
// ==========================================

export const TITLES = Object.freeze([
    {
        id: 'newcomer',
        name: 'Newcomer',
        days: 3
    },
    {
        id: 'healthy-starter',
        name: 'Healthy Starter',
        days: 7
    },
    {
        id: 'nutrition-explorer',
        name: 'Nutrition Explorer',
        days: 14
    },
    {
        id: 'habit-builder',
        name: 'Habit Builder',
        days: 30
    },
    {
        id: 'wellness-warrior',
        name: 'Wellness Warrior',
        days: 60
    },
    {
        id: 'vita-master',
        name: 'Vita Master',
        days: 100
    },
    {
        id: 'vita-champion',
        name: 'Vita Champion',
        days: 180
    },
    {
        id: 'vita-legend',
        name: 'Vita Legend',
        days: 365
    },
    {
        id: 'administrator',
        name: 'Administrator',
        days: 0,
        adminOnly: true
    }
]);

// ==========================================
// VIETNAM TIMEZONE
// ==========================================

export function vietnamDay(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(date);

    const value = Object.fromEntries(
        parts.map(p => [p.type, p.value])
    );

    return `${value.year}-${value.month}-${value.day}`;
}

// ==========================================
// DATE DIFFERENCE
// ==========================================

function gap(a, b) {
    return (
        Date.parse(b) - Date.parse(a)
    ) / 86400000;
}

// ==========================================
// UPDATE LOGIN STREAK
// ==========================================

export function advanceStreak(old, today) {

    if (old?.last_day && old.last_day >= today) {
        return old;
    }

    const current =
        old?.last_day &&
        gap(old.last_day, today) === 1
            ? old.current + 1
            : 1;

    return {
        current,
        best: Math.max(old?.best ?? 0, current),
        last_day: today
    };
}

// ==========================================
// CHECK TITLE PERMISSION
// ==========================================

function canUseTitle(doc, title) {

    if (!doc || !title) {
        return false;
    }

    // Admin unlocks all titles

    if (doc.role === 'admin') {
        return true;
    }

    // Exclusive administrator title

    if (title.adminOnly) {
        return false;
    }

    // Normal user unlocks by login streak

    return (
        (doc.login_streak?.best ?? 0)
        >= title.days
    );
}

// ==========================================
// GET SELECTED TITLE
// ==========================================

export function selectedTitle(doc) {

    return TITLES.find(title =>

        title.id === doc?.selected_title &&

        canUseTitle(doc, title)

    ) ?? null;

}

// ==========================================
// GET STREAK INFORMATION
// ==========================================

export function streakView(
    doc,
    today = vietnamDay()
) {

    const s = doc?.login_streak;

    const best = s?.best ?? 0;

    // Normal users cannot see admin-only title

    const availableTitles = TITLES.filter(title =>

        !title.adminOnly ||
        doc?.role === 'admin'

    );

    return {
        current:
            s?.last_day &&
            gap(s.last_day, today) <= 1
                ? s.current
                : 0,

        best,

        last_day: s?.last_day ?? null,

        selected_title: selectedTitle(doc),

        titles: availableTitles.map(title => ({
            ...title,

            unlocked: canUseTitle(doc, title)
        }))
    };
}

// ==========================================
// SAVE LOGIN STREAK TO MONGODB
// ==========================================

export async function recordStreak(
    collection,
    id,
    today = vietnamDay()
) {

    for (let i = 0; i < 12; i++) {

        const doc = await collection.findOne(
            { _id: id },
            {
                projection: {
                    password_hash: 0
                }
            }
        );

        if (!doc) {
            throw Object.assign(
                new Error('Tài khoản không tồn tại.'),
                { status: 401 }
            );
        }

        const old = doc.login_streak;

        const next = advanceStreak(old, today);

        // Already logged in today

        if (next === old) {
            return doc;
        }

        const result = await collection.updateOne(
            {
                _id: id,

                'login_streak.last_day':
                    old?.last_day ?? null
            },
            {
                $set: {
                    login_streak: next
                }
            }
        );

        if (result.matchedCount) {
            return {
                ...doc,
                login_streak: next
            };
        }
    }

    throw Object.assign(
        new Error('Không cập nhật được streak.'),
        { status: 503 }
    );
}

// ==========================================
// EQUIP TITLE
// ==========================================

export async function equipTitle(
    collection,
    id,
    titleId
) {

    const title = TITLES.find(
        t => t.id === titleId
    );

    // Validate title

    if (titleId !== null && !title) {
        throw Object.assign(
            new Error('Danh hiệu không hợp lệ.'),
            { status: 422 }
        );
    }

    const filter = {
        _id: id
    };

    if (title) {

        // Only admin can use Administrator

        if (title.adminOnly) {

            filter.role = 'admin';

        } else {

            // Admin or user with required streak

            filter.$or = [
                {
                    role: 'admin'
                },
                {
                    'login_streak.best': {
                        $gte: title.days
                    }
                }
            ];

        }
    }

    const doc = await collection.findOneAndUpdate(
        filter,
        {
            $set: {
                selected_title: titleId
            }
        },
        {
            returnDocument: 'after',

            projection: {
                password_hash: 0
            }
        }
    );

    if (!doc) {
        throw Object.assign(
            new Error(
                'Bạn không có quyền sử dụng danh hiệu này.'
            ),
            { status: 403 }
        );
    }

    return doc;
}