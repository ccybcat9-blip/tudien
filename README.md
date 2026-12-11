# Từ điển Lào - Việt / Việt - Lào (bản iPhone)

Web app chạy offline. Mở bằng Safari trên iPhone, bấm nút Chia sẻ → "Thêm vào MH chính".

- `data/lv.json`, `data/vl.json`: dữ liệu từ điển, mỗi dòng `[từ, nghĩa HTML, từ liên quan cách nhau bằng |]`.
- Tạo lại dữ liệu: `python3 tools/build_db.py dict_lv.csv dict_vl.csv td.db` rồi `python3 tools/export.py td.db data`.
- Các từ người dùng thêm/sửa/xoá lưu trong IndexedDB trên máy.
- Khi sửa giao diện, tăng số `APP` trong `sw.js`; khi đổi dữ liệu gốc, tăng `DATA`.
