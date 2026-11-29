import { all, get, run, runtime } from './db.js';
import { unlink } from 'node:fs/promises';
import { join } from 'node:path';

const fail = (status, message) => {
    throw Object.assign(new Error(message), { status });
};

const count = table =>
    get(`SELECT COUNT(*) n FROM ${table}`).n;

// DASHBOARD STATISTICS

export function dashboardCounts() {
    return {
        foods: count('foods'),
        posts: count('posts'),
        comments: count('comments'),
        logs: count('food_logs')
    };
}

// VALIDATE FOOD DATA

export function foodValues(v) {
    const name = typeof v.name === 'string'
        ? v.name.trim()
        : '';

    if (!name || name.length > 120) {
        fail(422, 'Tên món phải từ 1 đến 120 ký tự.');
    }

    const nums = ['kcal', 'protein', 'carbs', 'fat'].map(k => {
        const n = Number(v[k]);

        if (
            !['string', 'number'].includes(typeof v[k]) ||
            String(v[k]).trim() === '' ||
            !Number.isFinite(n) ||
            n < 0 ||
            n > (k === 'kcal' ? 1000 : 100)
        ) {
            fail(422, 'Thông số dinh dưỡng trên 100 g không hợp lệ.');
        }

        return Math.round(n * 100) / 100;
    });

    if (nums.slice(1).reduce((a, b) => a + b, 0) > 100.01) {
        fail(422, 'Tổng protein, carb và fat không thể vượt quá 100 g.');
    }

    return [name, ...nums];
}

// CREATE AND UPDATE FOOD

export function saveFood(v, id = null) {
    const [name, ...nums] = foodValues(v);

    if (get(
        'SELECT id FROM foods WHERE name=? COLLATE NOCASE AND id<>?',
        name,
        id ?? -1
    )) {
        fail(409, 'Tên món đã tồn tại.');
    }

    if (id === null) {
        return {
            id: Number(run(
                'INSERT INTO foods(name,kcal,protein,carbs,fat) VALUES(?,?,?,?,?)',
                name,
                ...nums
            ).lastInsertRowid)
        };
    }

    if (!run(
        'UPDATE foods SET name=?,kcal=?,protein=?,carbs=?,fat=? WHERE id=?',
        name,
        ...nums,
        id
    ).changes) {
        fail(404, 'Không tìm thấy món ăn.');
    }

    return { id };
}

// DELETE FOOD

export function deleteFood(id) {
    if (get(
        'SELECT id FROM food_logs WHERE food_id=? LIMIT 1',
        id
    )) {
        fail(409, 'Món đã có trong nhật ký; chỉ có thể chỉnh sửa.');
    }

    if (!run(
        'DELETE FROM foods WHERE id=?',
        id
    ).changes) {
        fail(404, 'Không tìm thấy món ăn.');
    }

    return { ok: true };
}

// MANAGE POSTS AND COMMENTS

export function moderationList(kind, page) {
    const isPost = kind === 'posts';

    const total = count(
        isPost ? 'posts' : 'comments'
    );

    const last_page = Math.max(
        1,
        Math.ceil(total / 20)
    );

    const current_page = Math.min(
        page,
        last_page
    );

    const sql = isPost
        ? `
            SELECT
                p.id,
                p.body,
                p.created_at,
                p.media_type,
                u.name author
            FROM posts p
            JOIN users u ON u.id=p.user_id
            ORDER BY p.id DESC
            LIMIT 20 OFFSET ?
        `
        : `
            SELECT
                c.id,
                c.post_id,
                c.body,
                u.name author
            FROM comments c
            JOIN users u ON u.id=c.user_id
            ORDER BY c.id DESC
            LIMIT 20 OFFSET ?
        `;

    return {
        data: all(sql, (current_page - 1) * 20),
        current_page,
        last_page,
        total
    };
}

// DELETE COMMUNITY CONTENT

export async function deleteContent(kind, id) {
    if (kind === 'comments') {
        if (!run(
            'DELETE FROM comments WHERE id=?',
            id
        ).changes) {
            fail(404, 'Không tìm thấy bình luận.');
        }
    } else {
        const post = get(
            'SELECT media_path FROM posts WHERE id=?',
            id
        );

        if (!post) {
            fail(404, 'Không tìm thấy bài viết.');
        }

        run('DELETE FROM posts WHERE id=?', id);

        if (
            post.media_path &&
            /^[a-f0-9-]{36}\.(jpeg|png|webp|mp4|webm)$/.test(post.media_path)
        ) {
            await unlink(
                join(runtime, 'media', post.media_path)
            ).catch(() => {});
        }
    }

    return { ok: true };
}