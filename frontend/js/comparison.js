import {
    $,
    api,
    el,
    handle,
    state
} from './app.js';

const nutrients = [
    ['kcal', 'Calories', 'kcal'],
    ['protein', 'Protein', 'g'],
    ['carbs', 'Carbohydrate', 'g'],
    ['fat', 'Chất béo', 'g']
];

const fmt = n =>
    Number(n).toLocaleString('vi-VN', {
        maximumFractionDigits: 2
    });

// SEARCH FOOD

const fold = s =>
    s.toLocaleLowerCase('vi')
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .replace(/đ/g, 'd');

// LOAD FOOD OPTIONS

function fill(side) {
    const select = $('compareFood' + side);

    const old = select.value;

    const q = fold(
        $('compareSearch' + side).value.trim()
    );

    const foods = state.foods.filter(
        f => fold(f.name).includes(q)
    );

    select.replaceChildren(
        new Option('Chọn món ăn', '')
    );

    for (const f of foods) {
        select.append(
            new Option(f.name, f.id)
        );
    }

    if (foods.some(f => String(f.id) === old)) {
        select.value = old;
    }
}

// LOAD COMPARISON PAGE

export function loadComparison() {
    fill('A');
    fill('B');
}

// INITIALIZE COMPARISON

export function initComparison() {
    const form = $('compareForm');
    const output = $('compareResult');

    for (const side of ['A', 'B']) {
        $('compareSearch' + side)
            .addEventListener(
                'input',
                () => fill(side)
            );
    }

    let revision = 0;

    form.addEventListener('input', () => {
        revision++;
        output.replaceChildren();
    });

    handle(form, async () => {
        const stamp = ++revision;

        const item = side => ({
            food_id: $('compareFood' + side).value,
            grams: $('compareGrams' + side).value
        });

        const { a, b } = await api('/compare', {
            method: 'POST',

            body: {
                a: item('A'),
                b: item('B')
            }
        });

        if (stamp !== revision) return;

        // CALORIE SUMMARY

        const summary = el(
            'div',
            undefined,
            'compare-summary'
        );

        for (const [i, f] of [a, b].entries()) {
            const card = el(
                'div',
                undefined,
                'compare-total'
            );

            card.append(
                el(
                    'span',
                    `Món ${i === 0 ? 'A' : 'B'} · ${f.food_name}`
                ),

                el(
                    'strong',
                    fmt(f.kcal) + ' kcal'
                ),

                el(
                    'small',
                    fmt(f.grams) + ' g'
                )
            );

            summary.append(card);
        }

        // CALORIE DIFFERENCE

        const diff = b.kcal - a.kcal;

        const desc = diff === 0
            ? 'Hai khẩu phần có cùng lượng năng lượng.'
            : `${diff > 0 ? a.food_name : b.food_name} ít hơn ${fmt(Math.abs(diff))} kcal so với khẩu phần còn lại.`;

        // COMPARISON TABLE

        const table = el(
            'table',
            undefined,
            'compare-table'
        );

        const thead = el('thead');
        const head = el('tr');

        for (const t of [
            'Dinh dưỡng',
            'Món A',
            'Món B',
            'Chênh lệch B − A'
        ]) {
            head.append(el('th', t));
        }

        thead.append(head);
        table.append(thead);

        const tbody = el('tbody');

        const chart = el(
            'div',
            undefined,
            'compare-chart'
        );

        // NUTRITION DATA

        for (const [key, label, unit] of nutrients) {
            const row = el('tr');

            for (const v of [
                label,
                fmt(a[key]) + ' ' + unit,
                fmt(b[key]) + ' ' + unit,
                fmt(b[key] - a[key]) + ' ' + unit
            ]) {
                row.append(el('td', v));
            }

            tbody.append(row);

            const block = el(
                'div',
                undefined,
                'compare-nutrient'
            );

            block.append(el('h3', label));

            // BAR CHART

            for (const [i, f] of [a, b].entries()) {
                const line = el(
                    'div',
                    undefined,
                    'compare-bar-row'
                );

                const track = el(
                    'div',
                    undefined,
                    'compare-track'
                );

                const bar = el(
                    'div',
                    undefined,
                    'compare-bar ' +
                    (i ? 'compare-b' : 'compare-a')
                );

                bar.style.width = (
                    100 * f[key] /
                    Math.max(0.0001, a[key], b[key])
                ) + '%';

                track.append(bar);

                line.append(
                    el('span', i ? 'B' : 'A'),

                    track,

                    el(
                        'span',
                        fmt(f[key]) + ' ' + unit
                    )
                );

                block.append(line);
            }

            chart.append(block);
        }

        table.append(tbody);

        const wrap = el(
            'div',
            undefined,
            'table-scroll'
        );

        wrap.append(table);

        // DISPLAY RESULT

        output.replaceChildren(
            summary,

            el(
                'p',
                desc,
                'compare-note'
            ),

            wrap,

            chart,

            el(
                'p',
                'Giá trị dinh dưỡng ước tính theo dữ liệu trên 100 g.',
                'muted'
            )
        );
    });
}