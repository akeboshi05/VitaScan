import { MongoClient } from 'mongodb';

import {
    recordStreak,
    equipTitle,
    streakView,
    selectedTitle
} from './streak.js';

import {
    all,
    get,
    run,
    transaction
} from './db.js';

// ==========================================
// MONGODB CONNECTION
// ==========================================

const uri = process.env.MONGODB_URI?.trim();

const dbName =
    process.env.MONGODB_DB?.trim() || 'vitascan';

const marker = '!MONGODB_ACCOUNT!';

if (!uri) {
    throw new Error(
        'Thiếu MONGODB_URI trong backend/.env'
    );
}

if (!/^[a-zA-Z0-9_-]{1,60}$/.test(dbName)) {
    throw new Error('MONGODB_DB không hợp lệ');
}

export const mongoClient = new MongoClient(uri, {
    serverSelectionTimeoutMS: 10000
});

const database = mongoClient.db(dbName);

const users = database.collection('users');
const counters = database.collection('counters');

const publicProjection = {
    password_hash: 0
};

const fields = [
    'name',
    'email',
    'role',
    'age',
    'height_cm',
    'weight_kg',
    'goal_weight_kg',
    'calorie_goal'
];

// ==========================================
// PUBLIC USER
// ==========================================

function publicUser(doc) {
    if (!doc) return null;

    return {
        id: doc._id,

        ...Object.fromEntries(
            fields.map(k => [k, doc[k] ?? null])
        ),

        streak: streakView(doc),

        disabled: doc.disabled === true
    };
}

// ==========================================
// SYNCHRONIZE SQLITE USER ID
// ==========================================

function syncIdentity(doc) {
    const id = doc._id;

    const byId = get(
        'SELECT id,email FROM users WHERE id=?',
        id
    );

    const byEmail = get(
        'SELECT id FROM users WHERE email=?',
        doc.email
    );

    if (
        (byId && byId.email !== doc.email) ||
        (byEmail && byEmail.id !== id)
    ) {
        throw new Error(
            'Xung đột ID/email giữa SQLite và MongoDB.'
        );
    }

    run(`
        INSERT INTO users(
            id,
            name,
            email,
            password_hash
        )

        VALUES(?,?,?,?)

        ON CONFLICT(id) DO UPDATE SET
            name=excluded.name,
            password_hash=excluded.password_hash,
            role='user',
            age=NULL,
            height_cm=NULL,
            weight_kg=NULL,
            goal_weight_kg=NULL,
            calorie_goal=2000

    `, id, doc.name, doc.email, marker);
}

// ==========================================
// CONNECT MONGODB AND MIGRATE USERS
// ==========================================

export async function connectUsers() {
    await mongoClient.connect();

    await database.command({
        ping: 1
    });

    await users.createIndex(
        { email: 1 },
        { unique: true }
    );

    const local = all(
        'SELECT * FROM users ORDER BY id'
    );

    const remote = await users.find({}).toArray();

    const ids = new Map(
        remote.map(u => [u._id, u])
    );

    const emails = new Map(
        remote.map(u => [u.email, u])
    );

    // Validate MongoDB accounts

    for (const u of remote) {
        if (
            !Number.isSafeInteger(u._id) ||
            u._id < 1 ||
            typeof u.email !== 'string' ||
            typeof u.name !== 'string' ||
            !/^[a-f0-9]{64}:[a-f0-9]{128}$/
                .test(u.password_hash ?? '') ||
            !['user', 'admin'].includes(u.role)
        ) {
            throw new Error(
                'Collection users không thuộc schema VitaScan.'
            );
        }
    }

    // Check account conflicts

    for (const row of local) {
        const byId = ids.get(row.id);
        const byEmail = emails.get(row.email);

        if (
            (byId && byId.email !== row.email) ||
            (byEmail && byEmail._id !== row.id)
        ) {
            throw new Error(
                'Xung đột tài khoản SQLite và MongoDB.'
            );
        }

        if (
            row.password_hash === marker &&
            !byId
        ) {
            throw new Error(
                'Tài khoản đã chuyển nhưng không có trong MongoDB này.'
            );
        }

        if (
            row.password_hash !== marker &&
            (
                !/^[a-f0-9]{64}:[a-f0-9]{128}$/
                    .test(row.password_hash) ||
                (
                    byId &&
                    byId.password_hash !== row.password_hash
                )
            )
        ) {
            throw new Error(
                'Xung đột mật khẩu tài khoản cũ.'
            );
        }
    }

    // Migrate existing accounts

    let migrated = 0;

    for (const row of local) {
        if (ids.has(row.id)) continue;

        const doc = {
            _id: row.id,

            password_hash: row.password_hash,

            ...Object.fromEntries(
                fields.map(k => [k, row[k]])
            ),

            disabled: false
        };

        await users.insertOne(doc);

        remote.push(doc);

        migrated++;
    }

    // Synchronize SQLite accounts

    transaction(() => {
        for (const doc of remote) {
            syncIdentity(doc);
        }
    });

    // Update ID counter

    const maxId = remote.reduce(
        (max, u) => Math.max(max, u._id),
        0
    );

    await counters.updateOne(
        {
            _id: 'users'
        },
        {
            $max: {
                value: maxId
            }
        },
        {
            upsert: true
        }
    );

    console.log(
        `MongoDB connected: ${dbName}.users; chuyển ${migrated} tài khoản cũ.`
    );
}

// ==========================================
// FIND USER BY ID
// ==========================================

export async function userById(id) {
    if (id == null) return null;

    const doc = await users.findOne(
        {
            _id: id
        },
        {
            projection: publicProjection
        }
    );

    if (doc) {
        syncIdentity(doc);
    }

    return publicUser(doc);
}

// ==========================================
// FIND USER BY EMAIL
// ==========================================

export const userByEmail = email =>
    users.findOne({ email });

// ==========================================
// CREATE USER
// ==========================================

export async function createUser(
    name,
    email,
    password_hash
) {
    const seq = await counters.findOneAndUpdate(
        {
            _id: 'users'
        },
        {
            $inc: {
                value: 1
            }
        },
        {
            returnDocument: 'after'
        }
    );

    if (!Number.isSafeInteger(seq?.value)) {
        throw new Error(
            'Không tạo được ID tài khoản.'
        );
    }

    const doc = {
        _id: seq.value,

        name,

        email,

        password_hash,

        role: 'user',

        disabled: false,

        age: null,

        height_cm: null,

        weight_kg: null,

        goal_weight_kg: null,

        calorie_goal: 2000,

        selected_title: null
    };

    await users.insertOne(doc);

    syncIdentity(doc);

    return publicUser(doc);
}

// ==========================================
// UPDATE USER PROFILE
// ==========================================

export async function updateUser(id, profile) {
    // Only allow normal profile fields

    const allowed = [
        'name',
        'age',
        'height_cm',
        'weight_kg',
        'goal_weight_kg',
        'calorie_goal'
    ];

    const safeProfile = Object.fromEntries(
        Object.entries(profile).filter(
            ([key]) => allowed.includes(key)
        )
    );

    const doc = await users.findOneAndUpdate(
        {
            _id: id,
            disabled: { $ne: true }
        },
        {
            $set: safeProfile
        },
        {
            returnDocument: 'after',
            projection: publicProjection
        }
    );

    if (!doc) {
        throw Object.assign(
            new Error(
                'Tài khoản không tồn tại hoặc đã bị khóa.'
            ),
            {
                status: 401
            }
        );
    }

    syncIdentity(doc);

    return publicUser(doc);
}

// ==========================================
// LIST USERS
// ==========================================

export async function listUsers() {
    const result = await users.find(
        {},
        {
            projection: {
                name: 1,
                email: 1,
                role: 1,
                disabled: 1
            }
        }
    )
        .sort({ _id: -1 })
        .limit(100)
        .toArray();

    return result.map(u => ({
        id: u._id,

        name: u.name,

        email: u.email,

        role: u.role,

        disabled: u.disabled === true
    }));
}

// ==========================================
// GRANT ADMIN PERMISSION
// ==========================================

export async function grantAdmin(email) {
    const result = await users.updateOne(
        {
            email
        },
        {
            $set: {
                role: 'admin',

                selected_title: 'administrator',

                disabled: false
            }
        }
    );

    return result.matchedCount;
}

// ==========================================
// RECORD LOGIN STREAK
// ==========================================

export async function recordLogin(id) {
    const doc = await recordStreak(
        users,
        id
    );

    return publicUser(doc);
}

// ==========================================
// CHANGE USER TITLE
// ==========================================

export async function changeTitle(
    id,
    titleId
) {
    const doc = await equipTitle(
        users,
        id,
        titleId
    );

    return publicUser(doc);
}

// ==========================================
// GET COMMUNITY AUTHOR TITLES
// ==========================================

export async function authorTitles(ids) {
    const docs = await users.find(
        {
            _id: {
                $in: [...new Set(ids)]
            }
        },
        {
            projection: {
                role: 1,

                login_streak: 1,

                selected_title: 1
            }
        }
    ).toArray();

    return new Map(
        docs.map(doc => [
            doc._id,
            selectedTitle(doc)
        ])
    );
}

// ==========================================
// ADMIN DASHBOARD - ACCOUNT STATISTICS
// ==========================================

export async function accountCounts() {

    const [
        usersTotal,
        admins,
        locked
    ] = await Promise.all([

        users.countDocuments({}),

        users.countDocuments({
            role: 'admin'
        }),

        users.countDocuments({
            disabled: true
        })

    ]);

    return {
        users: usersTotal,

        admins,

        locked
    };
}

// ==========================================
// ADMIN DASHBOARD - SEARCH ACCOUNTS
// ==========================================

export async function adminAccounts(
    q = '',
    page = 1
) {

    q = String(q).trim().slice(0, 120);

    page = Math.max(
        1,
        Math.floor(Number(page) || 1)
    );

    const escaped = q.replace(
        /[.*+?^${}()|[\]\\]/g,
        '\\$&'
    );

    const filter = q
        ? {
            $or: [
                {
                    name: {
                        $regex: escaped,
                        $options: 'i'
                    }
                },
                {
                    email: {
                        $regex: escaped,
                        $options: 'i'
                    }
                }
            ]
        }
        : {};

    const total = await users.countDocuments(
        filter
    );

    const last_page = Math.max(
        1,
        Math.ceil(total / 20)
    );

    const current_page = Math.min(
        page,
        last_page
    );

    const docs = await users.find(
        filter,
        {
            projection: {
                name: 1,

                email: 1,

                role: 1,

                disabled: 1,

                login_streak: 1
            }
        }
    )
        .sort({
            _id: -1
        })
        .skip(
            (current_page - 1) * 20
        )
        .limit(20)
        .toArray();

    return {

        data: docs.map(doc => ({

            id: doc._id,

            name: doc.name,

            email: doc.email,

            role: doc.role,

            disabled: doc.disabled === true,

            best: doc.login_streak?.best ?? 0

        })),

        current_page,

        last_page,

        total
    };
}

// ==========================================
// ADMIN DASHBOARD - LOCK / UNLOCK ACCOUNT
// ==========================================

export async function setAccountDisabled(
    id,
    disabled
) {

    if (
        !Number.isSafeInteger(id) ||
        id < 1 ||
        typeof disabled !== 'boolean'
    ) {
        throw Object.assign(
            new Error('Dữ liệu không hợp lệ.'),
            {
                status: 422
            }
        );
    }

    // Only normal users can be locked

    const result = await users.updateOne(
        {
            _id: id,

            role: 'user'
        },
        {
            $set: {
                disabled
            }
        }
    );

    if (!result.matchedCount) {
        throw Object.assign(
            new Error(
                'Không tìm thấy tài khoản hoặc không được phép khóa Admin.'
            ),
            {
                status: 403
            }
        );
    }

    // Remove all active sessions when locked

    if (disabled) {
        run(
            'DELETE FROM sessions WHERE user_id=?',
            id
        );
    }

    return {
        ok: true
    };
}