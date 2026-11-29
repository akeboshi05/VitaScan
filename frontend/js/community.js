import {
    $,
    api,
    el,
    handle,
    values,
    notify,
    state
} from './app.js';

import { titleBadge } from './streak.js';

let current = 1;

// ==========================================
// LOAD COMMUNITY POSTS
// ==========================================

export async function loadPosts(page = current) {
    const data = await api(
        '/posts?page=' + page
    );

    current = data.current_page;

    const feed = $('feed');

    feed.replaceChildren();

    if (!data.data.length) {
        feed.append(
            el(
                'p',
                'Chưa có bài viết. Hãy chia sẻ bài đầu tiên!',
                'muted'
            )
        );
    }

    for (const post of data.data) {
        const card = el(
            'article',
            undefined,
            'card'
        );

        // Author name

        const author = el(
            'h2',
            undefined,
            'post-author'
        );

        author.append(
            el('span', post.author)
        );

        // Display selected title

        if (post.author_title) {
            author.append(
                titleBadge(post.author_title)
            );
        }

        // Format post date

        const date = new Date(post.created_at);

        const stamp = Number.isNaN(date.getTime())
            ? post.created_at
            : new Intl.DateTimeFormat('vi-VN', {
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZone: 'Asia/Ho_Chi_Minh'
            }).format(date);

        card.append(
            author,

            el(
                'p',
                stamp,
                'muted'
            ),

            el(
                'p',
                post.body,
                'post-body'
            )
        );

        // ==================================
        // IMAGE AND VIDEO
        // ==================================

        if (post.media_url) {
            const media = el(
                post.media_type === 'video'
                    ? 'video'
                    : 'img',

                undefined,

                'post-media'
            );

            media.src = post.media_url;

            if (post.media_type === 'video') {
                media.controls = true;
                media.preload = 'metadata';

            } else {
                media.alt = 'Ảnh bài viết';
                media.loading = 'lazy';
            }

            card.append(media);
        }

        // ==================================
        // LIKE BUTTON
        // ==================================

        const actions = el(
            'div',
            undefined,
            'actions'
        );

        const like = el(
            'button',

            `${post.liked ? 'Bỏ thích' : 'Thích'} · ${post.likes}`,

            'secondary'
        );

        like.onclick = async () => {
            like.disabled = true;

            try {
                await api(
                    `/posts/${post.id}/like`,
                    {
                        method: post.liked
                            ? 'DELETE'
                            : 'PUT'
                    }
                );

                await loadPosts();

            } catch (error) {
                notify(error.message, true);

            } finally {
                like.disabled = false;
            }
        };

        actions.append(like);

        // ==================================
        // DELETE POST
        // ==================================

        if (
            state.user.id === post.user_id ||
            state.user.role === 'admin'
        ) {
            const del = el(
                'button',
                'Xóa bài',
                'secondary'
            );

            del.onclick = async () => {
                if (!confirm('Xóa bài viết?')) {
                    return;
                }

                try {
                    await api(
                        '/posts/' + post.id,
                        {
                            method: 'DELETE'
                        }
                    );

                    await loadPosts(1);

                } catch (error) {
                    notify(error.message, true);
                }
            };

            actions.append(del);
        }

        card.append(actions);

        // ==================================
        // COMMENTS
        // ==================================

        for (const comment of post.comments) {
            const n = el(
                'div',
                undefined,
                'comment'
            );

            n.append(
                el(
                    'strong',
                    comment.author + ': '
                ),

                document.createTextNode(
                    comment.body
                )
            );

            card.append(n);
        }

        // ==================================
        // COMMENT FORM
        // ==================================

        const form = el(
            'form',
            undefined,
            'comment-form'
        );

        const input = el('input');

        input.name = 'body';
        input.maxLength = 1000;
        input.required = true;
        input.placeholder = 'Viết bình luận...';

        input.setAttribute(
            'aria-label',
            'Bình luận'
        );

        form.append(
            input,
            el('button', 'Gửi')
        );

        handle(form, async f => {
            await api(
                `/posts/${post.id}/comments`,
                {
                    method: 'POST',
                    body: values(f)
                }
            );

            await loadPosts();
        });

        card.append(form);

        feed.append(card);
    }

    // Pagination

    $('postPage').textContent =
        `${current} / ${data.last_page}`;

    $('prevPosts').disabled =
        current <= 1;

    $('nextPosts').disabled =
        current >= data.last_page;
}

// ==========================================
// INITIALIZE COMMUNITY
// ==========================================

export function initCommunity() {

    handle(
        $('postForm'),
        async form => {
            await api('/posts', {
                method: 'POST',
                body: new FormData(form)
            });

            form.reset();

            await loadPosts(1);

            notify('Đã đăng bài.');
        }
    );

    $('prevPosts').onclick = () =>
        loadPosts(current - 1)
            .catch(error =>
                notify(error.message, true)
            );

    $('nextPosts').onclick = () =>
        loadPosts(current + 1)
            .catch(error =>
                notify(error.message, true)
            );
}