# VitaScan — Node.js Edition


```powershell
cd VitaScan_Node\backend
node --env-file-if-exists=.env server.js
```



Tạo `.env`:

```powershell
Copy-Item .env.example .env
```

Mở `backend/.env`, điền:

```dotenv
PORT=3000
OPENAI_API_KEY=your_actual_key
OPENAI_MODEL=gpt-4o-mini
TZ=Asia/Ho_Chi_Minh
```

## Tài khoản quản trị

Đăng ký tài khoản bình thường. Mở Terminal thứ hai trong backend rồi chạy:

```powershell
node admin.js your-email@example.com
```



## Kiểm thử

Trong backend:

```powershell
node --test tests/api.test.js
```

## Xử lý lỗi

- `node is not recognized`: cài Node.js LTS, khởi động lại VS Code; kiểm tra `node -v`.
- `Cannot find module ...server.js`: kiểm tra đang ở thư mục backend (`Get-Location`, `dir`).
- `ERR_UNKNOWN_BUILTIN_MODULE node:sqlite`: cập nhật Node.js LTS.
- `EADDRINUSE`: port 3000 đang dùng. Dừng server cũ hoặc đổi PORT=3001 trong .env rồi truy cập port mới.
- HTTP 404 hoặc CSS MIME type: không dùng Live Server (5500); mở đúng http://127.0.0.1:3000 . HTML dùng `/assets/css/style.css` và `/assets/js/app.js`.
- API kiểm tra: http://127.0.0.1:3000/api/session và http://127.0.0.1:3000/api/foods.

## Kiến trúc

- `backend/server.js`: HTTP server, REST API, xác thực session/cookie, CSRF, quản lý dữ liệu, phục vụ HTML/CSS/JS và media.
- `backend/db.js`: SQLite schema, dữ liệu seed, truy vấn tham số hóa.
- `backend/ai.js`: gọi AI phía server, fallback tra cứu.
- `backend/admin.js`: cấp quyền admin bằng terminal.
- `frontend/`: giao diện HTML/CSS/JS đã giữ từ bản cũ.
- `backend/tests/`: kiểm thử tích hợp.


