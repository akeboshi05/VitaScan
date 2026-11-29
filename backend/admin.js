import {
    connectUsers,
    mongoClient
} from './mongo-users.js';

// ==========================================
// VITASCAN ADMIN MANAGEMENT
// ==========================================

const email = process.argv[2]
    ?.trim()
    .toLowerCase();

const dbName =
    process.env.MONGODB_DB?.trim() || 'vitascan';

try {

    if (!email) {
        throw new Error(
            'Cách dùng: node --env-file=.env admin.js email@example.com'
        );
    }

    // CONNECT MONGODB

    await connectUsers();

    const db = mongoClient.db(dbName);

    const users = db.collection('users');

    // FIND USER

    const user = await users.findOne({
        email
    });

    if (!user) {
        throw new Error(
            'Không tìm thấy tài khoản: ' + email
        );
    }

    // UPDATE ADMIN ROLE AND TITLE

    const result = await users.updateOne(
        {
            _id: user._id
        },
        {
            $set: {
                role: 'admin',
                selected_title: 'administrator'
            }
        }
    );

    if (!result.matchedCount) {
        throw new Error(
            'Không thể cập nhật tài khoản.'
        );
    }

    // SUCCESS

    console.log('');
    console.log('====================================');
    console.log(' VITASCAN ADMIN ACTIVATED');
    console.log('====================================');
    console.log('Name:', user.name);
    console.log('Email:', user.email);
    console.log('Role: Administrator');
    console.log('Titles: All unlocked');
    console.log('Selected title: Administrator');
    console.log('Status: Success');
    console.log('====================================');
    console.log('');

} catch (error) {

    console.error(
        'Admin Error:',
        error.message
    );

    process.exitCode = 1;

} finally {

    await mongoClient.close();

}