import { readFileSync } from 'node:fs';

import {
    all,
    get,
    run,
    transaction,
    db
} from './db.js';


// ==========================================
// READ CSV FILE
// ==========================================

const csv = readFileSync(

    new URL(
        './data/vn_food_nutrition.csv',
        import.meta.url
    ),

    'utf8'

);


const [header, ...lines] = csv

    .replace(/^\uFEFF/, '')

    .trim()

    .split(/\r?\n/);


if (header !== 'name,kcal,protein,carbs,fat') {

    throw new Error(
        'CSV header không hợp lệ'
    );
}


// ==========================================
// VALIDATE FOOD DATA
// ==========================================

const rows = lines

    .filter(line => line.trim())

    .map((line, index) => {

        const [name, ...numbers] = line.split(',');

        const values = numbers.map(Number);


        if (

            !name.trim() ||

            numbers.length !== 4 ||

            numbers.some(n => !n.trim()) ||

            values.some(n =>
                !Number.isFinite(n) || n < 0
            )

        ) {

            throw new Error(
                `CSV lỗi ở dòng ${index + 2}`
            );

        }

        return [
            name.trim(),
            ...values
        ];

    });


if (
    new Set(rows.map(r => r[0])).size
    !== rows.length
) {

    throw new Error(
        'Tên món trong CSV bị trùng'
    );

}


// ==========================================
// INSERT FOODS INTO SQLITE
// ==========================================

const before = get(

    'SELECT COUNT(*) AS n FROM foods'

).n;


transaction(() => {

    for (const row of rows) {

        run(`

            INSERT INTO foods (

                name,
                kcal,
                protein,
                carbs,
                fat

            )

            VALUES (?, ?, ?, ?, ?)

            ON CONFLICT(name) DO NOTHING

        `, ...row);

    }

});


// ==========================================
// DISPLAY RESULT
// ==========================================

const after = get(

    'SELECT COUNT(*) AS n FROM foods'

).n;


console.log(

    `Đã thêm ${after - before} món; ` +

    `tổng số món/thực phẩm: ${after}`

);


console.log(

    all(

        'SELECT name,kcal FROM foods WHERE name IN (?,?)',

        'Mì Quảng',

        'Canh khổ qua nhồi thịt'

    )

);


db.close();