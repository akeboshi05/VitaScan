import { createServer } from 'node:http';

import {
    randomBytes,
    randomUUID,
    scrypt,
    timingSafeEqual
} from 'node:crypto';

import { promisify } from 'node:util';

import {
    readFile,
    writeFile,
    unlink,
    stat
} from 'node:fs/promises';

import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    all,
    get,
    run,
    transaction,
    runtime
} from './db.js';

import {
    connectUsers,
    userById,
    userByEmail,
    createUser,
    updateUser,
    listUsers,
    mongoClient,
    recordLogin,
    changeTitle,
    authorTitles,
    accountCounts,
    adminAccounts,
    setAccountDisabled
} from './mongo-users.js';

import { scan, chat } from './ai.js';

import {
    dashboardCounts,
    saveFood,
    deleteFood,
    moderationList,
    deleteContent
} from './admin-dashboard.js';

// GLOBAL CONFIGURATION

const frontend = fileURLToPath(
    new URL('../frontend/', import.meta.url)
);

const hash = promisify(scrypt);

const token = () =>
    randomBytes(32).toString('hex');

const day = (date = new Date()) =>
    new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(date);

// RESPONSE AND ERROR HANDLING

const fail = (status, message) => {
    throw Object.assign(
        new Error(message),
        { status }
    );
};

const json = (res, value, status = 200) => {
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
    });

    res.end(JSON.stringify(value));
};

// DATA VALIDATION

const text = (v, max, min = 1, trim = true) => {
    if (typeof v !== 'string') {
        fail(422, 'Dữ liệu văn bản không hợp lệ.');
    }

    const s = trim ? v.trim() : v;

    if (s.length < min || s.length > max) {
        fail(
            422,
            `Độ dài văn bản phải từ ${min} đến ${max} ký tự.`
        );
    }

    return s;
};

const number = (
    v,
    min,
    max,
    integer = false,
    optional = false
) => {
    if (v == null || v === '') {
        if (optional) return null;

        fail(422, 'Thiếu giá trị số.');
    }

    if (
        !['string', 'number'].includes(typeof v) ||
        String(v).trim() === ''
    ) {
        fail(422, 'Giá trị số không hợp lệ.');
    }

    const n = Number(v);

    if (
        !Number.isFinite(n) ||
        n < min ||
        n > max ||
        (integer && !Number.isInteger(n))
    ) {
        fail(422, `Giá trị phải từ ${min} đến ${max}.`);
    }

    return n;
};

const email = v => {
    const s = text(v, 190).toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) {
        fail(422, 'Email không hợp lệ.');
    }

    return s;
};

const validDate = v => {
    if (
        typeof v !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
        !Number.isFinite(Date.parse(v)) ||
        new Date(v).toISOString().slice(0, 10) !== v
    ) {
        fail(422, 'Ngày không hợp lệ.');
    }

    return v;
};

// REQUEST BODY

async function body(req, limit = 64 * 1024) {
    const chunks = [];

    let size = 0;

    for await (const chunk of req) {
        size += chunk.length;

        if (size > limit) {
            fail(413, 'Dữ liệu quá lớn.');
        }

        chunks.push(chunk);
    }

    const b = Buffer.concat(chunks);

    try {
        const type =
            req.headers['content-type'] || '';

        if (type.startsWith('multipart/form-data')) {
            const f = await new Request(
                'http://localhost',
                {
                    method: 'POST',

                    headers: {
                        'content-type': type
                    },

                    body: b
                }
            ).formData();

            return Object.fromEntries(f);
        }

        if (type.startsWith('application/json')) {
            const v = JSON.parse(b.toString() || '{}');

            if (
                !v ||
                Array.isArray(v) ||
                typeof v !== 'object'
            ) {
                throw Error();
            }

            return v;
        }

        if (!b.length) return {};

        fail(415, 'Kiểu nội dung không được hỗ trợ.');

    } catch (e) {
        if (e.status) throw e;

        fail(400, 'Dữ liệu gửi lên không hợp lệ.');
    }
}

// IMAGE AND VIDEO VALIDATION

async function media(file, max, video = false) {
    if (
        !file ||
        typeof file.arrayBuffer !== 'function' ||
        !file.size ||
        file.size > max
    ) {
        fail(
            422,
            'Tệp không hợp lệ hoặc vượt kích thước cho phép.'
        );
    }

    const b = Buffer.from(
        await file.arrayBuffer()
    );

    let type;

    if (
        b.length > 8 &&
        b.subarray(0, 3).equals(
            Buffer.from([255, 216, 255])
        )
    ) {
        type = 'jpeg';

    } else if (
        b.subarray(0, 8).equals(
            Buffer.from([
                137, 80, 78, 71, 13, 10, 26, 10
            ])
        )
    ) {
        type = 'png';

    } else if (
        b.toString('ascii', 0, 4) === 'RIFF' &&
        b.toString('ascii', 8, 12) === 'WEBP'
    ) {
        type = 'webp';

    } else if (
        video &&
        b.toString('ascii', 4, 8) === 'ftyp'
    ) {
        type = 'mp4';

    } else if (
        video &&
        b.subarray(0, 4).equals(
            Buffer.from([26, 69, 223, 163])
        )
    ) {
        type = 'webm';
    }

    if (!type) {
        fail(
            422,
            'Chỉ hỗ trợ JPG, PNG, WebP' +
            (video ? ', MP4, WebM.' : '.')
        );
    }

    const kind = ['mp4', 'webm'].includes(type)
        ? 'video'
        : 'image';

    return {
        b,
        type,
        kind,
        mime: `${kind}/${type}`
    };
}

// STATIC FILE SERVER

const mime = {
    html: 'text/html; charset=utf-8',
    css: 'text/css; charset=utf-8',
    js: 'text/javascript; charset=utf-8',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    mp4: 'video/mp4',
    webm: 'video/webm'
};

async function serveFile(
    req,
    res,
    path,
    ext,
    range = false
) {
    let info;

    try {
        info = await stat(path);
    } catch {
        fail(404, 'Không tìm thấy tệp.');
    }

    if (!info.isFile()) {
        fail(404, 'Không tìm thấy tệp.');
    }

    const h = {
        'Content-Type': mime[ext],
        'Content-Length': info.size,
        'Cache-Control': 'no-cache'
    };

    let start = 0;
    let end = info.size - 1;
    let status = 200;

    if (range) {
        h['Accept-Ranges'] = 'bytes';

        const m = req.headers.range?.match(
            /^bytes=(\d*)-(\d*)$/
        );

        if (req.headers.range) {
            if (!m || (!m[1] && !m[2])) {
                res.writeHead(416, {
                    'Content-Range': `bytes */${info.size}`
                });

                return res.end();
            }

            start = m[1]
                ? Number(m[1])
                : Math.max(0, info.size - Number(m[2]));

            end = m[1] && m[2]
                ? Math.min(end, Number(m[2]))
                : end;

            if (
                start > end ||
                start < 0 ||
                !Number.isSafeInteger(start) ||
                !Number.isSafeInteger(end)
            ) {
                res.writeHead(416, {
                    'Content-Range': `bytes */${info.size}`
                });

                return res.end();
            }

            status = 206;

            h['Content-Range'] =
                `bytes ${start}-${end}/${info.size}`;

            h['Content-Length'] =
                end - start + 1;
        }
    }

    res.writeHead(status, h);

    if (req.method === 'HEAD' || !info.size) {
        return res.end();
    }

    createReadStream(path, { start, end })
        .on('error', () => res.destroy())
        .pipe(res);
}

// SESSION MANAGEMENT

function newSession(res, uid = null, old = null) {
    if (old) {
        run(
            'DELETE FROM sessions WHERE id=?',
            old.id
        );
    }

    run(
        'DELETE FROM sessions WHERE expires<?',
        Date.now()
    );

    const s = {
        id: token(),
        csrf: token(),
        user_id: uid,
        expires: Date.now() + 86400000 * 7
    };

    run(
        'INSERT INTO sessions VALUES(?,?,?,?)',
        s.id,
        s.csrf,
        s.user_id,
        s.expires
    );

    res.setHeader(
        'Set-Cookie',
        `vs_session=${s.id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`
    );

    return s;
}

// RATE LIMITING

const rates = new Map();

function limit(key, max, ms = 60000) {
    const now = Date.now();

    if (rates.size > 1000) {
        for (const [k, v] of rates) {
            if (v.until < now) {
                rates.delete(k);
            }
        }
    }

    let v = rates.get(key);

    if (!v || v.until < now) {
        v = {
            count: 0,
            until: now + ms
        };

        rates.set(key, v);
    }

    if (++v.count > max) {
        fail(
            429,
            'Thao tác quá nhiều. Hãy thử lại sau.'
        );
    }
}

// NUTRITION CALCULATION

const nutrients = [
    'kcal',
    'protein',
    'carbs',
    'fat'
];

function portion(v) {
    const food = get(
        'SELECT * FROM foods WHERE id=?',
        number(v.food_id, 1, 1e9, true)
    );

    if (!food) {
        fail(422, 'Món ăn không tồn tại.');
    }

    const grams = number(
        v.grams,
        1,
        3000
    );

    return {
        food_id: food.id,
        food_name: food.name,
        grams,

        ...Object.fromEntries(
            nutrients.map(k => [
                k,
                Math.round(food[k] * grams) / 100
            ])
        )
    };
}

function post(id) {
    const p = get(
        'SELECT * FROM posts WHERE id=?',
        id
    );

    if (!p) {
        fail(404, 'Bài viết không tồn tại.');
    }

    return p;
}

// CREATE HTTP SERVER

export const server = createServer(
    async (req, res) => {

    res.setHeader(
        'X-Content-Type-Options',
        'nosniff'
    );

    res.setHeader(
        'Referrer-Policy',
        'no-referrer'
    );

    res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; img-src 'self' blob: data:; media-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'"
    );

    try {
        const url = new URL(
            req.url,
            'http://localhost'
        );

        const p = url.pathname;
        const m = req.method;

        let match;

        // FRONTEND FILES

        if (['GET', 'HEAD'].includes(m)) {
            if (p === '/') {
                return await serveFile(
                    req,
                    res,
                    join(frontend, 'index.html'),
                    'html'
                );
            }

            if (
                (match = p.match(
                    /^\/assets\/(css|js)\/([a-z-]+\.(css|js))$/
                )) &&
                match[1] === match[3]
            ) {
                return await serveFile(
                    req,
                    res,
                    join(frontend, match[1], match[2]),
                    match[3]
                );
            }

            if (
                (match = p.match(
                    /^\/media\/([a-f0-9-]{36}\.(jpeg|png|webp|mp4|webm))$/
                ))
            ) {
                return await serveFile(
                    req,
                    res,
                    join(runtime, 'media', match[1]),
                    match[2],
                    true
                );
            }
        }

        if (!p.startsWith('/api/')) {
            fail(404, 'Không tìm thấy trang.');
        }

        // USER SESSION

        const sid = req.headers.cookie?.match(
            /(?:^|;\s*)vs_session=([a-f0-9]{64})(?:;|$)/
        )?.[1];

        let s = sid
            ? get(
                'SELECT * FROM sessions WHERE id=? AND expires>?',
                sid,
                Date.now()
            )
            : null;

        let u = await userById(s?.user_id);

        if (u?.disabled) {
            s = newSession(res, null, s);
            u = null;
        }

        if (p === '/api/session' && m === 'GET') {
            if (!s) {
                s = newSession(res);
            }

            if (u) {
                u = await recordLogin(u.id);
            }

            return json(res, {
                user: u,
                csrf: s.csrf,
                today: day()
            });
        }

        // FOOD DATABASE

        if (p === '/api/foods' && m === 'GET') {
            return json(
                res,
                all('SELECT * FROM foods ORDER BY name')
            );
        }

        // CSRF SECURITY

        if (
            !['GET', 'HEAD'].includes(m) &&
            (
                !s ||
                req.headers['x-csrf-token'] !== s.csrf
            )
        ) {
            fail(419, 'Phiên đã hết hạn.');
        }

        // REGISTER

        if (p === '/api/register' && m === 'POST') {
            limit(
                'register:' + req.socket.remoteAddress,
                6
            );

            const v = await body(req);

            const name = text(v.name, 80);
            const e = email(v.email);
            const pw = text(v.password, 72, 8, false);

            if (await userByEmail(e)) {
                fail(422, 'Email đã tồn tại.');
            }

            const salt = token();

            const key = (
                await hash(pw, salt, 64)
            ).toString('hex');

            let user;

            try {
                user = await createUser(
                    name,
                    e,
                    salt + ':' + key
                );

            } catch (err) {
                if (err.code === 11000) {
                    fail(422, 'Email đã tồn tại.');
                }

                throw err;
            }

            user = await recordLogin(user.id);

            s = newSession(res, user.id, s);

            return json(
                res,
                {
                    user,
                    csrf: s.csrf
                },
                201
            );
        }

        // LOGIN

        if (p === '/api/login' && m === 'POST') {
            limit(
                'login:' + req.socket.remoteAddress,
                8
            );

            const v = await body(req);
            const e = email(v.email);
            const pw = text(v.password, 72, 1, false);

            const row = await userByEmail(e);

            const [salt, key] = (
                row?.password_hash ||
                (
                    '0'.repeat(64) +
                    ':' +
                    '0'.repeat(128)
                )
            ).split(':');

            const candidate = await hash(
                pw,
                salt,
                64
            );

            const saved = Buffer.from(
                key || '',
                'hex'
            );

            if (
                !row ||
                saved.length !== candidate.length ||
                !timingSafeEqual(candidate, saved)
            ) {
                fail(
                    422,
                    'Email hoặc mật khẩu không chính xác.'
                );
            }

            let user = await userById(row._id);

            if (!user) {
                fail(401, 'Tài khoản không tồn tại.');
            }

            if (user.disabled) {
                fail(403, 'Tài khoản đã bị khóa.');
            }

            user = await recordLogin(user.id);

            s = newSession(res, user.id, s);

            return json(res, {
                user,
                csrf: s.csrf
            });
        }

        // CALORIE CALCULATOR

        if (p === '/api/calculate' && m === 'POST') {
            limit(
                'calc:' + req.socket.remoteAddress,
                60
            );

            return json(
                res,
                portion(await body(req))
            );
        }

        // FOOD COMPARISON

        if (p === '/api/compare' && m === 'POST') {
            limit(
                'compare:' + req.socket.remoteAddress,
                60
            );

            const v = await body(req);

            if (!v.a || !v.b) {
                fail(422, 'Chọn hai món ăn.');
            }

            return json(res, {
                a: portion(v.a),
                b: portion(v.b)
            });
        }

        // AUTHENTICATION REQUIRED

        if (!u) {
            fail(401, 'Vui lòng đăng nhập.');
        }

        const uid = u.id;

        // ==================================
        // ADMIN DASHBOARD API
        // ==================================

        if (p.startsWith('/api/admin/')) {

            if (u.role !== 'admin') {
                fail(403, 'Bạn không có quyền quản trị.');
            }

            // Statistics

            if (
                p === '/api/admin/overview' &&
                m === 'GET'
            ) {
                return json(res, {
                    ...dashboardCounts(),
                    ...await accountCounts()
                });
            }

            // Search accounts

            if (
                p === '/api/admin/accounts' &&
                m === 'GET'
            ) {
                return json(
                    res,
                    await adminAccounts(
                        (url.searchParams.get('q') || '')
                            .slice(0, 120),

                        number(
                            url.searchParams.get('page') || 1,
                            1,
                            100000,
                            true
                        )
                    )
                );
            }

            // Lock and unlock accounts

            if (
                (match = p.match(
                    /^\/api\/admin\/accounts\/(\d+)$/
                )) &&
                m === 'PUT'
            ) {
                const v = await body(req);

                if (typeof v.disabled !== 'boolean') {
                    fail(422, 'Trạng thái không hợp lệ.');
                }

                const id = number(
                    match[1],
                    1,
                    Number.MAX_SAFE_INTEGER,
                    true
                );

                if (id === uid) {
                    fail(403, 'Không thể tự khóa tài khoản.');
                }

                return json(
                    res,
                    await setAccountDisabled(
                        id,
                        v.disabled
                    )
                );
            }

            // Add food

            if (
                p === '/api/admin/foods' &&
                m === 'POST'
            ) {
                return json(
                    res,
                    saveFood(await body(req)),
                    201
                );
            }

            // Edit and delete food

            if (
                (match = p.match(
                    /^\/api\/admin\/foods\/(\d+)$/
                ))
            ) {
                const id = number(
                    match[1],
                    1,
                    Number.MAX_SAFE_INTEGER,
                    true
                );

                if (m === 'PUT') {
                    return json(
                        res,
                        saveFood(await body(req), id)
                    );
                }

                if (m === 'DELETE') {
                    return json(
                        res,
                        deleteFood(id)
                    );
                }
            }

            // List posts and comments

            if (
                (match = p.match(
                    /^\/api\/admin\/(posts|comments)$/
                )) &&
                m === 'GET'
            ) {
                return json(
                    res,
                    moderationList(
                        match[1],

                        number(
                            url.searchParams.get('page') || 1,
                            1,
                            100000,
                            true
                        )
                    )
                );
            }

            // Delete posts and comments

            if (
                (match = p.match(
                    /^\/api\/admin\/(posts|comments)\/(\d+)$/
                )) &&
                m === 'DELETE'
            ) {
                return json(
                    res,
                    await deleteContent(
                        match[1],

                        number(
                            match[2],
                            1,
                            Number.MAX_SAFE_INTEGER,
                            true
                        )
                    )
                );
            }
        }

        // CHANGE TITLE

        if (p === '/api/title' && m === 'PUT') {
            limit('title:' + uid, 30);

            const v = await body(req);

            return json(res, {
                user: await changeTitle(
                    uid,
                    v.title_id
                )
            });
        }

        // LOGOUT

        if (p === '/api/logout' && m === 'POST') {
            s = newSession(res, null, s);

            return json(res, {
                csrf: s.csrf
            });
        }

        // UPDATE PROFILE

        if (p === '/api/profile' && m === 'PUT') {
            const v = await body(req);

            const name = text(v.name, 80);
            const age = number(v.age, 18, 120, true, true);

            const h = number(
                v.height_cm, 80, 250, false, true
            );

            const w = number(
                v.weight_kg, 25, 350, false, true
            );

            const g = number(
                v.goal_weight_kg, 25, 350, false, true
            );

            const c = number(
                v.calorie_goal, 1200, 6000, true
            );

            const user = await updateUser(uid, {
                name,
                age,
                height_cm: h,
                weight_kg: w,
                goal_weight_kg: g,
                calorie_goal: c
            });

            if (w !== null) {
                run(`
                    INSERT INTO weight_logs
                    VALUES(?,?,?)

                    ON CONFLICT(user_id,measured_on)
                    DO UPDATE SET
                    weight_kg=excluded.weight_kg

                `, uid, day(), w);
            }

            return json(res, { user });
        }

        // AI FOOD SCANNER

        if (p === '/api/scan' && m === 'POST') {
            limit('scan:' + uid, 8);

            const v = await body(
                req,
                6 * 1024 * 1024
            );

            const f = await media(
                v.image,
                5 * 1024 * 1024
            );

            return json(
                res,
                await scan(f.b, f.mime)
            );
        }

        // ADD FOOD LOG

        if (p === '/api/logs' && m === 'POST') {
            const v = await body(req);
            const f = portion(v);
            const d = validDate(v.eaten_on);

            if (
                d > day() ||
                ![
                    'breakfast',
                    'lunch',
                    'dinner',
                    'snack'
                ].includes(v.meal)
            ) {
                fail(
                    422,
                    'Ngày hoặc loại bữa ăn không hợp lệ.'
                );
            }

            const id = run(`
                INSERT INTO food_logs(
                    user_id,
                    food_id,
                    food_name,
                    grams,
                    kcal,
                    protein,
                    carbs,
                    fat,
                    meal,
                    eaten_on
                )
                VALUES(?,?,?,?,?,?,?,?,?,?)
            `,
                uid,
                f.food_id,
                f.food_name,
                f.grams,
                ...nutrients.map(k => f[k]),
                v.meal,
                d

            ).lastInsertRowid;

            return json(
                res,
                { id: Number(id) },
                201
            );
        }

        // GET FOOD LOGS

        if (p === '/api/logs' && m === 'GET') {
            return json(
                res,
                all(`
                    SELECT * FROM food_logs
                    WHERE user_id=?
                    AND eaten_on=?
                    ORDER BY id DESC
                `,
                    uid,

                    validDate(
                        url.searchParams.get('date') ||
                        day()
                    )
                )
            );
        }

        // DELETE FOOD LOG

        if (
            (match = p.match(
                /^\/api\/logs\/(\d+)$/
            )) &&
            m === 'DELETE'
        ) {
            if (!run(
                'DELETE FROM food_logs WHERE id=? AND user_id=?',
                Number(match[1]),
                uid
            ).changes) {
                fail(404, 'Không tìm thấy bữa ăn.');
            }

            return json(res, { ok: true });
        }

        // NUTRITION DASHBOARD

        if (p === '/api/dashboard' && m === 'GET') {
            const today = get(`
                SELECT
                    COALESCE(SUM(kcal),0) kcal,
                    COALESCE(SUM(protein),0) protein,
                    COALESCE(SUM(carbs),0) carbs,
                    COALESCE(SUM(fat),0) fat

                FROM food_logs
                WHERE user_id=?
                AND eaten_on=?

            `, uid, day());

            const days = Array.from(
                { length: 7 },
                (_, i) => {
                    const date = day(
                        new Date(
                            Date.now() -
                            (6 - i) * 86400000
                        )
                    );

                    return {
                        date,

                        kcal: get(`
                            SELECT COALESCE(SUM(kcal),0) kcal
                            FROM food_logs
                            WHERE user_id=?
                            AND eaten_on=?
                        `, uid, date).kcal
                    };
                }
            );

            return json(res, {
                today,
                days,

                weights: all(`
                    SELECT measured_on,weight_kg
                    FROM weight_logs
                    WHERE user_id=?
                    ORDER BY measured_on DESC
                    LIMIT 30
                `, uid).reverse(),

                goal: u.calorie_goal
            });
        }

        // CHATBOT HISTORY

        if (p === '/api/chat' && m === 'GET') {
            return json(
                res,
                all(`
                    SELECT role,content
                    FROM chat_messages
                    WHERE user_id=?
                    ORDER BY id DESC
                    LIMIT 50
                `, uid).reverse()
            );
        }

        // AI CHATBOT

        if (p === '/api/chat' && m === 'POST') {
            limit('chat:' + uid, 10);

            const q = text(
                (await body(req)).message,
                2000
            );

            const history = all(`
                SELECT role,content
                FROM chat_messages
                WHERE user_id=?
                ORDER BY id DESC
                LIMIT 8
            `, uid).reverse();

            const reply = await chat(q, history);

            transaction(() => {
                run(`
                    INSERT INTO chat_messages(
                        user_id,role,content
                    )
                    VALUES(?,?,?)
                `, uid, 'user', q);

                run(`
                    INSERT INTO chat_messages(
                        user_id,role,content
                    )
                    VALUES(?,?,?)
                `, uid, 'assistant', reply.answer);
            });

            return json(res, reply);
        }

        // GET COMMUNITY POSTS

        if (p === '/api/posts' && m === 'GET') {
            const last_page = Math.max(
                1,
                Math.ceil(
                    get('SELECT COUNT(*) n FROM posts').n / 10
                )
            );

            const current_page = Math.min(
                last_page,

                number(
                    url.searchParams.get('page') || 1,
                    1,
                    100000,
                    true
                )
            );

            const data = all(`
                SELECT posts.*,users.name author
                FROM posts
                JOIN users ON users.id=posts.user_id
                ORDER BY posts.id DESC
                LIMIT 10 OFFSET ?

            `, (current_page - 1) * 10)

            .map(({ media_path, ...p }) => ({
                ...p,

                media_url: media_path
                    ? '/media/' + media_path
                    : null,

                likes: get(
                    'SELECT COUNT(*) n FROM likes WHERE post_id=?',
                    p.id
                ).n,

                liked: !!get(
                    'SELECT 1 FROM likes WHERE post_id=? AND user_id=?',
                    p.id,
                    uid
                ),

                comments: all(`
                    SELECT
                        comments.id,
                        comments.body,
                        users.name author
                    FROM comments
                    JOIN users
                    ON users.id=comments.user_id
                    WHERE post_id=?
                    ORDER BY comments.id DESC
                    LIMIT 30
                `, p.id).reverse()
            }));

            const titles = await authorTitles(
                data.map(p => p.user_id)
            );

            for (const p of data) {
                p.author_title =
                    titles.get(p.user_id) ?? null;
            }

            return json(res, {
                data,
                current_page,
                last_page
            });
        }

        // CREATE COMMUNITY POST

        if (p === '/api/posts' && m === 'POST') {
            limit('post:' + uid, 10);

            const v = await body(
                req,
                21 * 1024 * 1024
            );

            const content = text(v.body, 3000);

            let filename = null;
            let kind = null;

            if (v.media?.size) {
                const f = await media(
                    v.media,
                    20 * 1024 * 1024,
                    true
                );

                filename =
                    randomUUID() + '.' + f.type;

                kind = f.kind;

                await writeFile(
                    join(runtime, 'media', filename),
                    f.b,
                    { flag: 'wx' }
                );
            }

            try {
                const id = run(`
                    INSERT INTO posts(
                        user_id,
                        body,
                        media_path,
                        media_type,
                        created_at
                    )
                    VALUES(?,?,?,?,?)
                `,
                    uid,
                    content,
                    filename,
                    kind,
                    new Date().toISOString()

                ).lastInsertRowid;

                return json(
                    res,
                    { id: Number(id) },
                    201
                );

            } catch (e) {
                if (filename) {
                    await unlink(
                        join(runtime, 'media', filename)
                    ).catch(() => {});
                }

                throw e;
            }
        }

        // LIKE, COMMENT AND DELETE POST

        if (
            (match = p.match(
                /^\/api\/posts\/(\d+)(?:\/(like|comments))?$/
            ))
        ) {
            const id = Number(match[1]);

            const target = post(id);

            if (
                match[2] === 'like' &&
                ['PUT', 'DELETE'].includes(m)
            ) {
                if (m === 'PUT') {
                    run(
                        'INSERT OR IGNORE INTO likes VALUES(?,?)',
                        id,
                        uid
                    );
                } else {
                    run(
                        'DELETE FROM likes WHERE post_id=? AND user_id=?',
                        id,
                        uid
                    );
                }

                return json(res, { ok: true });
            }

            if (
                match[2] === 'comments' &&
                m === 'POST'
            ) {
                limit('comment:' + uid, 30);

                run(`
                    INSERT INTO comments(
                        post_id,user_id,body
                    )
                    VALUES(?,?,?)
                `,
                    id,
                    uid,
                    text((await body(req)).body, 1000)
                );

                return json(
                    res,
                    { ok: true },
                    201
                );
            }

            if (!match[2] && m === 'DELETE') {
                if (
                    target.user_id !== uid &&
                    u.role !== 'admin'
                ) {
                    fail(
                        403,
                        'Bạn không có quyền xóa bài.'
                    );
                }

                run(
                    'DELETE FROM posts WHERE id=?',
                    id
                );

                if (target.media_path) {
                    await unlink(
                        join(
                            runtime,
                            'media',
                            target.media_path
                        )
                    ).catch(() => {});
                }

                return json(res, { ok: true });
            }
        }

        // LEGACY ADMIN USERS API

        if (p === '/api/admin/users' && m === 'GET') {
            if (u.role !== 'admin') {
                fail(403, 'Bạn không có quyền quản trị.');
            }

            return json(
                res,
                await listUsers()
            );
        }

        fail(404, 'Không tìm thấy API.');

    } catch (e) {
        if (res.headersSent) {
            res.destroy();
            return;
        }

        if (!e.status) {
            console.error(
                '[VitaScan server]',
                e.name,
                e.code || ''
            );
        }

        json(
            res,
            {
                message: e.status
                    ? e.message
                    : 'Lỗi máy chủ.'
            },
            e.status || 500
        );
    }
});

// CONNECT MONGODB

try {
    await connectUsers();

} catch (e) {
    console.error(
        '[MongoDB startup]',
        e.name,
        e.code || '',

        e.message?.startsWith('Xung đột') ||
        e.message?.startsWith('Tài khoản đã chuyển') ||
        e.message?.startsWith('Collection users')

            ? e.message

            : 'Kiểm tra URI, quyền database và IP access list.'
    );

    await mongoClient.close();

    process.exit(1);
}

// START SERVER

const port = Number(
    process.env.PORT || 3000
);

server.listen(
    port,
    '127.0.0.1',
    () => {
        console.log(
            `VitaScan: http://127.0.0.1:${server.address().port}`
        );
    }
);