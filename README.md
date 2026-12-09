# Website thiệp cưới

## Mời khách theo tên

Thêm `?` rồi tên khách được mã hóa vào link thiệp, ví dụ:

```text
https://duc-huyen-wedding.vercel.app/?Anh%20%C4%90%E1%BA%A1i
```

Thiệp hiện **Anh Đại** ở màn mở thiệp và lời mời bên trong. Không có tên,
hoặc tên chỉ gồm khoảng trắng, sẽ hiện **Quý khách**. Tên giữ nguyên cách xưng hô
bạn nhập, tối đa 100 ký tự; không cần chạy SQL hoặc lưu khách trong Supabase.
Để tạo link với tên bất kỳ bằng JavaScript, dùng
`'https://duc-huyen-wedding.vercel.app/?' + encodeURIComponent('Anh Đại')`.
Không đặt tên trong dấu ngoặc kép. Link cũ dạng `?guest=Anh%20Đại` vẫn hoạt động.
Tên có ký tự `&`, `=`, `+`, `#` cần được mã hóa bằng `encodeURIComponent`.

Vercel định tuyến `/` và `/index.html` sang `api/invitation.js` **trước khi
kiểm tra file tĩnh** bằng `routes`. Không thay bằng `rewrites`: file
`dist/index.html` có thể được ưu tiên, khiến bản xem trước vẫn ghi “Quý khách”.
Các đường dẫn còn lại dùng `filesystem` để phục vụ tài nguyên và API lời chúc.
Function đọc
`dist/index.html` và trả tên, tiêu đề, mô tả, canonical và Open Graph URL riêng
ngay trong HTML để bot chia sẻ đọc được. Ảnh xem trước giữ nguyên.
Phản hồi dùng `private, no-store` để tránh cache dùng chung tên khách.
Cần redeploy Vercel để áp dụng; nền tảng nhắn tin có thể giữ bản xem trước cũ
và cách hiển thị cuối cùng do nền tảng quyết định.

Chạy `npm run dev` rồi mở `http://127.0.0.1:3000/?Anh%20%C4%90%E1%BA%A1i` để thử local.
Với Live Server, dùng `http://127.0.0.1:5501/index.html?Anh%20%C4%90%E1%BA%A1i`.
Live Server hoặc hosting static vẫn hiển thị tên bằng JavaScript, nhưng bản xem
trước có tên cần Function trên Vercel. Triển khai repository với `api/` và
`vercel.json`, không chỉ tải riêng thư mục `dist/`.

## Nén JavaScript trước khi triển khai

Yêu cầu Node.js và npm. Cài công cụ lần đầu bằng:

```sh
npm ci
```

Chỉnh sửa `script.js` ở thư mục gốc, sau đó chạy:

```sh
npm run build:js
```

Lệnh này nén JavaScript, rút gọn tên biến/hàm và ghi vào `dist/script.js`,
không tạo source map. Mã nguồn gốc được giữ nguyên để chỉnh sửa.
Lệnh đồng thời chép `index.html` và `styles.css` từ gốc sang `dist/` để bản
triển khai và template của Function luôn khớp mã nguồn. Ảnh trong `dist/` được giữ nguyên.

Triển khai thư mục `dist/`, không triển khai toàn bộ repository, để tránh công khai
`script.js` gốc. `dist/index.html` đã sử dụng bản `script.js` cùng thư mục.

Minify giúp code khó đọc hơn nhưng không ngăn người dùng tải hoặc sao chép code.

## Hạn chế xem mã nguồn

Trang chặn menu chuột phải (trừ vùng nhập liệu), F12, các tổ hợp phím mở
DevTools phổ biến trên Windows/macOS, xem nguồn và lưu trang. Đây chỉ là
biện pháp hạn chế thao tác; người dùng vẫn có thể mở DevTools từ menu trình
duyệt, tắt JavaScript hoặc tải tài nguyên bằng công cụ HTTP.

`vercel.json` cấu hình Vercel nén JavaScript và chỉ xuất bản thư mục `dist/`,
tránh đưa file nguồn, công cụ build và repository ra đường dẫn công khai.
Không đưa khóa bí mật vào HTML/JS hoặc `dist/`.

Không thể chặn API/công cụ HTTP lấy
HTML/CSS/JS từ link mà vẫn cho khách truy cập công khai cùng nội dung đó.
Nếu bổ sung dữ liệu hoặc logic riêng tư, cần xử lý ở backend và kiểm tra quyền
truy cập trên từng API; chặn phím tắt hoặc CORS không thay thế xác thực.

## API lời chúc qua Cloudflare Worker + D1

Khi Vercel có biến `WISHES_API_URL`, trình duyệt gọi trực tiếp Worker cho cả form gửi lời chúc và các dải lời chúc nổi. Worker lưu dữ liệu qua binding `DB` của D1. Nếu chưa cấu hình biến này, thiệp tiếp tục gọi API Vercel + Supabase.

| Yêu cầu | Kết quả |
| --- | --- |
| `GET /api/wishes?offset=0` | `200` với `{ "wishes": [...] }`, tối đa 100 dòng mỗi trang. Mỗi dòng có `id`, `name`, `message`, `created_at`. |
| `POST /api/wishes` với JSON `{ "id": "<uuid-v4>", "name": "…", "message": "…" }` | `200` với `{ "saved": true, "id": "<uuid-v4>" }` sau khi xác nhận lưu. Gửi lại cùng ID, nội dung và IP trả cùng kết quả. |
| `OPTIONS /api/wishes` | `204` cho preflight CORS từ origin của thiệp. |

Tên dài 1–80 ký tự, lời chúc dài 1–1.000 ký tự. Worker giới hạn một lượt gửi mới mỗi 30 giây theo IP (`429`), dùng HMAC để lưu mã băm IP trong D1. Dùng lại ID với thông tin khác trả `409`.

### Triển khai và kết nối Vercel

1. Chạy `npx wrangler login` và `npx wrangler d1 create wedding-wishes`, hoặc chọn database đã có. Điền `database_id` vào `wrangler.toml` và kiểm tra `WISHES_ALLOWED_ORIGINS`. Nếu thiệp dùng nhiều tên miền, liệt kê các origin đầy đủ, phân cách bằng dấu phẩy.
2. Tạo bảng và triển khai Worker từ thư mục gốc.

   ```sh
   npx wrangler d1 migrations apply wedding-wishes --remote
   npx wrangler deploy
   openssl rand -hex 32 | npx wrangler secret put WISHES_IP_SECRET
   ```

3. Nếu Supabase đã có lời chúc, xuất bảng `wedding_wishes` và nhập vào D1 trước khi chuyển URL. Giữ `id`, `name`, `message`, `sender_hash`, `created_at`; chuyển thời gian về UTC theo dạng `YYYY-MM-DDTHH:mm:ss.SSSZ` để D1 sắp xếp đúng. Chuẩn bị file chứa các lệnh `INSERT` tương thích SQLite rồi nhập bằng `npx wrangler d1 execute wedding-wishes --remote --file=/duong-dan/wishes-import.sql`. Kiểm tra số dòng và nhập bổ sung các lời chúc phát sinh trong lúc chuyển. [Nhập dữ liệu vào D1](https://developers.cloudflare.com/d1/best-practices/import-export-data/)
4. Đặt `WISHES_API_URL=https://<worker>.<subdomain>.workers.dev/api/wishes` trong biến môi trường Production trên Vercel rồi redeploy. Gửi thử từ trang thiệp và xem bản ghi trong Cloudflare → D1 → `wedding-wishes`. Khi hoàn tất chuyển đổi, có thể gỡ biến Supabase khỏi Vercel để dừng ghi vào cơ sở dữ liệu cũ.

### Kiểm tra local với D1

Dùng Node.js 22 trở lên. Chạy các lệnh sau ở thư mục gốc.

```sh
npm ci
npm run dev
```

Mở `http://127.0.0.1:3000`. `npm run dev` tự áp dụng migration, khởi động Worker và chuyển `/api/wishes` đến Worker. Dữ liệu thử được lưu trong `.wrangler/state` trên máy. Có thể dùng `WEDDING_DEV_PORT` để đổi cổng hoặc đặt `WISHES_API_URL` nếu muốn trình duyệt gọi thẳng một Worker đã chạy. Sau khi đổi biến môi trường, khởi động lại preview.

Có thể gọi API từ terminal để thử đọc và gửi lời chúc.

```sh
curl 'http://127.0.0.1:3000/api/wishes?offset=0'
curl 'http://127.0.0.1:3000/api/wishes' \
  -H 'Content-Type: application/json' \
  --data "{\"id\":\"$(uuidgen)\",\"name\":\"Khách mời\",\"message\":\"Chúc mừng hai bạn!\"}"
```

[D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/) · [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/)

## API lời chúc hiện có trên Vercel + Supabase

Nút **Gửi lời chúc** ở thanh menu dưới mở modal nhập tên và nội dung.
Trang gửi `POST /api/wishes`; Vercel Function lưu vào Supabase bằng khóa
server. `GET /api/wishes` trả tối đa 100 lời chúc mới nhất để hiển thị công khai
trong các dải lời chúc nổi bên trái khi mở thiệp (tải lần lượt từng trang). Chỉ trả `id`, `name`,
`message`, `created_at`; không trả `sender_hash` hoặc khóa server.
Không dùng localStorage hoặc filesystem của Function để lưu lời chúc.

### Kết nối lần đầu

1. Tạo hoặc chọn project Supabase của bạn. Mở **SQL Editor**, chạy toàn bộ
   file `supabase/wishes.sql` để tạo bảng, hàm lưu và quyền truy cập.
   Bật Data API và để schema `public` trong danh sách exposed schemas.
2. Trong **Vercel → Project Settings → Environment Variables**, thêm:
   - `SUPABASE_URL`: URL project, dạng `https://<project>.supabase.co`.
   - `SUPABASE_SECRET_KEY`: secret key của project (`sb_secret_…`).
   Chọn môi trường Production; chỉ thêm Preview khi muốn preview có thể ghi
   vào database đó. Nên dùng project riêng cho thử nghiệm.
3. Triển khai repository lên Vercel, giữ Root Directory ở thư mục gốc có
   `api/` và `vercel.json`. Cấu hình hiện tại build JavaScript và phục vụ
   `dist/`; Vercel tự triển khai `api/wishes.js` thành Function.
   Sau khi đổi biến môi trường, cần redeploy.
4. Gửi thử một lời chúc qua trang đã triển khai. Chỉ khi database xác nhận
   lưu thành công, modal mới báo **Đã gửi lời chúc**.

Không dán secret key vào chat, HTML, JS frontend hoặc file được commit.
`.env.example` chỉ chứa mẫu; `.env*` chứa giá trị thật đã được gitignore.

### Hiển thị lời chúc nổi bên trái

Lời chúc xuất hiện thành dải kính xuyên thấu nổi bên trái màn hình, phía trên menu dưới,
ngay khi khách mở thiệp. Không còn mục lời chúc riêng dưới ảnh lớn.
Mỗi lời chúc chạy từ trên xuống dưới và mờ dần; toàn bộ danh sách chỉ chạy một lượt,
sau đó khung tự ẩn. Tải lại trang tạo lượt phát mới, không dùng localStorage.
Không tự tải lại dữ liệu hay phát lại sau khi gửi lời chúc trong cùng trang.

Dữ liệu được tải theo từng trang 100 dòng bằng `GET /api/wishes?offset=…`
để đưa toàn bộ lời chúc vào hàng đợi. Nội dung trùng ID chỉ được đưa vào một lần.
Lời chúc hiển thị đầy đủ, giữ cả xuống dòng, không giới hạn hai dòng hay thêm dấu ba chấm.
Mỗi lượt xuất hiện kéo dài ít nhất 16 giây, tăng theo độ dài nội dung để dễ đọc; nhịp xuất hiện tính theo chiều cao thật của dải phía trước để giữ khoảng hở 6px.
Dải rộng 76% khung điện thoại (tối đa 334px), cách cạnh trái 16px.
Nền hồng nhạt xuyên thấu, chữ trắng, blur nhẹ theo hai thanh menu.
Dải lời chúc dùng padding dọc 4px, không ép chiều cao tối thiểu hai dòng.
Chuyển tab hoặc mở modal sẽ tạm dừng; chế độ giảm chuyển động dùng hiệu ứng
mờ thay cho trượt, giãn nhịp xuất hiện. Nội dung được gán bằng `textContent`.
API lỗi hoặc chưa có lời chúc thì không hiện lớp nổi. Không cần chạy thêm SQL.

### Cô dâu chú rể xem lời chúc

Đăng nhập Supabase, mở **Table Editor → wedding_wishes**, xem các cột
`name`, `message`, `created_at`, sắp xếp theo `created_at` mới nhất.
Có thể xuất CSV từ giao diện quản trị. Chỉ chia sẻ quyền project với người
được phép quản lý dữ liệu; khách không cần tài khoản Supabase.

API kiểm tra nội dung và giới hạn 1 lời chúc/30 giây cho mỗi IP bằng database,
kể cả khi có nhiều Function chạy đồng thời. Khách dùng chung Wi-Fi có thể
phải chờ 30 giây. Chỉ lưu mã HMAC của IP, không lưu IP gốc. Retry cùng mã gửi
và cùng nội dung không tạo bản ghi trùng; lỗi mạng giữ nguyên nội dung trong
modal để khách gửi lại. Đây là hạn chế spam cơ bản, không thay thế CAPTCHA
hay rate limit của hosting nếu website bị bot gửi hàng loạt.

Chạy `npm test` để kiểm tra API và luồng gửi frontend với database mô phỏng.
Kiểm tra SQL tích hợp cần PostgreSQL/Supabase thật.

Để kiểm tra riêng API Vercel + Supabase, có thể dùng `vercel dev` với môi trường thử nghiệm Supabase. Live Server và mở HTML trực tiếp chỉ phục vụ giao diện. Dùng `npm run dev` để thử luồng Cloudflare Worker + D1 trên máy.

Tham khảo: [Vercel Node.js Functions](https://vercel.com/docs/functions/runtimes/node-js),
[Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys),
[Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security).

## Hiệu ứng bổ sung

Cánh hoa hồng–vàng và hoa bung khi mở thiệp tham khảo mẫu Maison;
thanh tiến trình đọc và ảnh chuyển động nhẹ theo cuộn được giữ trong khung 440px.
Cánh hoa tự chạy khi mở thiệp, theo thiết lập giảm chuyển động của thiết bị.
Cánh hoa dừng khi đóng thiệp, mở album/QR hoặc chuyển tab.
Chế độ giảm chuyển động tắt cánh hoa và parallax, đồng thời hiển thị nội dung
ngay cả khi khách đổi thiết lập trong lúc xem. Điều hướng bàn phím cũng hiển thị
ngay các khối đang nhận focus.

Sau khi sửa CSS, đồng bộ `styles.css` sang `dist/styles.css`; chạy
`npm run build:js` để cập nhật JavaScript triển khai.
