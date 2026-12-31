# Phân tích: đưa Stellar Price Guard lên stellar.longtokit.xyz

> Ngày 29/12/2026. Tài liệu nội bộ, tiếng Việt.

## Kết luận

1. Dùng tên miền con `stellar.longtokit.xyz` là hợp lý: cùng thương hiệu, tách riêng code và lịch deploy với LongToKit gốc.
2. Trước Agent Arena, nên giới thiệu dự án như **công cụ đối tác, không xếp hạng**. Arena chỉ tính điểm lượt gọi LongToKit trả phí trên Solana hoặc Base.
3. Câu chuyện chung cho giám khảo: **LongToKit kiểm tra token, Stellar Price Guard kiểm tra giá. Cả hai đều biết nói "không".**
4. Chỉ công bố link sau khi các kiểm tra ở mục 3 đều đạt.

## 1. Bộ tài liệu gồm gì

| Tệp | Dùng khi nào |
|---|---|
| `guide/*.md` | Nguồn của trang `/document`, 10 trang tiếng Anh, deploy cùng code |
| `marketing/judges-brief.md` | Gửi giám khảo: mỗi điều khẳng định đi kèm bằng chứng |
| `marketing/messaging.md` | Câu chữ chuẩn, và những điều không được nói |
| `marketing/launch-posts.md` | Bài X, LinkedIn, Discord, tin nhắn cho người vận hành pool |
| `marketing/demo-script.md` | Kịch bản video 2 phút 30 |
| `marketing/agent-arena.md` | Cách đưa vào Arena, câu hỏi giám khảo có thể hỏi |
| `marketing/share-card.png` | Ảnh chia sẻ 1200×630, cũng tự hiện khi dán link trang |

Sửa một trang hướng dẫn thì sửa tệp `.md` rồi deploy lại. Thêm trang mới thì khai báo thêm trong `lib/guide.ts`.

## 2. Đã đổi trong code để deploy được

| Vấn đề trên Vercel | Cách xử lý |
|---|---|
| SQLite mất dữ liệu | Thêm kho Upstash Redis, dùng cùng tên biến với LongToKit. Chạy trên máy vẫn dùng SQLite |
| Không có tiến trình nền để gửi cảnh báo | Thêm `/api/stellar/cron/watch`, gọi mỗi phút |
| Ai cũng bấm được nút demo và gọi đăng nhập | Giới hạn theo IP. Trên Vercel mỗi máy đếm riêng, nên chỉ làm chậm chứ không chặn hẳn |
| SDK và đặc tả trỏ về localhost | Mặc định trỏ về `https://stellar.longtokit.xyz` |

Nên dùng database Redis riêng, không chung với LongToKit. Khóa đã có tiền tố `lpg:stellar:` nên không trùng tên, nhưng tách riêng sẽ an toàn hơn khi một bên lộ token.

## 3. Các bước deploy

1. `npm install` (có thêm thư viện `marked`).
2. `npm run finish:testnet`, rồi commit thư mục `deployments` và các tài liệu vừa được điền.
3. Đưa code lên repo public. Kiểm tra không có `.env.local`.
4. Tạo project mới trên Vercel, đặt các biến trong `guide/self-host.md`.
5. Thêm tên miền `stellar.longtokit.xyz` vào project mới, tạo bản ghi DNS mà Vercel hiển thị.
6. Chạy ba lệnh kiểm tra ở cuối `guide/self-host.md`. Cả ba phải trả 200.
7. Mở trang chủ, bấm **Healthy**, rồi thử **Open position**.

**Hôm nay là hạn nộp Full Orbit.** Nếu thiếu thời gian, ưu tiên bước 2 và 3 rồi nộp. Đề thi chấp nhận hướng dẫn chạy trên máy, không bắt buộc link live.

## 4. Rủi ro khi giám khảo mở link

| Rủi ro | Chuẩn bị |
|---|---|
| Phần sandbox báo **Blocked** vì oracle giả đã cũ hơn 15 phút | Đây là hành vi đúng, feed thật phía trên không bị ảnh hưởng. Bấm **Healthy** ngay trước giờ demo |
| Hai người cùng bấm nút, kết quả nhảy qua lại | Trạng thái demo dùng chung. Khi trình bày trực tiếp, nên chạy trên máy với contract riêng |
| Tài khoản demo hết XLM testnet | Nạp lại bằng Friendbot trước buổi chấm |
| Bị hỏi về xung đột lợi ích | LongToKit tổ chức Arena, nên đừng tự chấm hoặc nhận giải cho dự án của mình |

## 5. Điểm yếu nên nói trước

- Feed thật chỉ có hai nguồn (Chainlink, Reflector FX) và một cặp tiền. Trước đây app trỏ nhầm sang oracle crypto của Reflector nên chỉ có một nguồn.
- Chưa có người dùng và chưa audit.
- Chưa có agent nào dùng cả LongToKit và Price Guard. Bản nháp đội thi trong `agent-arena.md` chỉ dùng được sau khi có agent chạy thật.

## 6. Việc tiếp theo, theo thứ tự

1. Nộp Full Orbit hôm nay.
2. Deploy, kiểm tra, rồi mới đăng bài.
3. Thêm feed BTC/USD và adapter cho RedStone.
4. Phỏng vấn 10 đội chạy bot, agent hoặc quản trị rủi ro trên Stellar.
5. Viết agent mẫu nếu muốn dự Arena trước khi mùa 1 kết thúc ngày 25/01/2027.
