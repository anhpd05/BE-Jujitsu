# HANDOFF: Quyết định thu gọn business và đồng bộ UI ViJJ theo phạm vi Jujitsu

> **ĐÃ LƯU TRỮ (21/11/2026), chỉ để tra cứu.** Không dùng tài liệu này làm căn cứ để bác bỏ hay giới hạn ý tưởng, quyết định mới của nhóm. Quyết định của người dùng luôn được ưu tiên; nội dung dưới đây có thể đã lỗi thời.

Ngày chốt: 2026-10-19. Trạng thái: người dùng đã đồng ý hướng điều chỉnh; chưa triển khai thay đổi sản phẩm. Tài liệu dành cho nhóm phát triển và agent tiếp nối.

> Ghi chú 12/11/2026: đây là bản ghi lịch sử. Từ báo cáo giữa kì v7 (08/11/2026), cổng thanh toán là
> **SePay** thay cho VNPay (quyết định D16 trong `kien-truc/08`); mọi chỗ ghi VNPay dưới đây hiểu là SePay.
> Phạm vi bỏ tài khoản CLB và nhánh PRO vẫn giữ nguyên.

## Mission and current status

Mục tiêu: đưa frontend về đúng bài toán Jujitsu đã chốt, tránh để những màn kế thừa từ MMA kéo theo nghiệp vụ PRO, tài khoản CLB và thương mại ngoài yêu cầu. Người dùng đặt mục tiêu có bản demo chỉn chu trong khoảng **1,5 tháng**; đây là ràng buộc định hướng phạm vi, không phải cam kết tiến độ đã được kiểm chứng.

**Done:**
- Đã đối chiếu source UI `BaseWeb-Jujitsu` với bộ kiến trúc trong `Docs/kien-truc` bằng ba scout độc lập và kiểm tra bổ sung routing/menu/sitemap.
- Đã xác định ba vấn đề chính: portal CLB thừa so với phạm vi; nhánh PRO thừa; commerce/VNPay còn thiếu so với yêu cầu, dù đã có UI quản trị shop trên mock.
- Người dùng đã đồng ý hướng sửa được ghi tại mục Decisions and rationale và yêu cầu lưu quyết định vào thư mục này.

**Remaining:** chưa chuyển luồng CLB sang BTC, chưa bỏ nhánh PRO, chưa đồng bộ route/menu/model/API, chưa bổ sung commerce/VNPay và chưa cập nhật các tài liệu liên quan. Lệnh hiện tại chỉ cho phép tạo tài liệu này, không phải lệnh triển khai code.

## Scope and guardrails

- **Workspace:** `D:/Ki1Nam4/BTL-JuJitsu`.
- **Repository UI:** `BaseWeb-Jujitsu/`; **tài liệu hệ thống:** `Docs/`, là thư mục bên cạnh repo UI.
- **In scope của lần ghi nhận này:** một file Markdown tại đường dẫn người dùng chỉ định; lưu quyết định, lý do, giới hạn và trạng thái bàn giao.
- **Out of scope của lần ghi nhận này:** sửa code, schema, cấu hình, tài liệu khác; commit/push; khởi chạy agent/runtime tiếp nối.
- **Constraints:** bám business đã chốt, ưu tiên demo trong khoảng 1,5 tháng; chưa đi sâu luật chấm điểm, thiết kế API hoặc schema đầy đủ.
- **Safety boundaries:** không xóa dữ liệu CLB/VĐV hoặc nghiệp vụ đăng ký khi bỏ tài khoản CLB; không bỏ shop/VNPay một cách ngầm định; không coi mock là tích hợp thật; không tự mở rộng nghiệp vụ để giữ màn legacy.
- Tài liệu này ghi nhận quyết định đã được người dùng chấp thuận, không khẳng định code đã phản ánh quyết định. Các tài liệu cũ chưa được chỉnh trong lượt này.
- Khi tiếp nối: đọc/đối chiếu được phép; sửa sản phẩm hoặc tài liệu ngoài file này cần lệnh thực thi rõ ràng của người dùng. Việc người dùng chấp thuận hướng business không tự cấp quyền triển khai.

## Current state

Ảnh chụp Git được lấy ngay trước khi viết tài liệu, không suy từ kết quả scout trước đó:

- **Branch:** `master`.
- **HEAD:** `0114c94e09ab56468dcbd6929c232f1806a9b43b`.
- **Working tree:** `D:/Ki1Nam4/BTL-JuJitsu/BaseWeb-Jujitsu`; `git status --short` không có đầu ra tại thời điểm chụp.
- **Changed files:** không có trong repo UI tại thời điểm chụp.
- **Untracked files:** không có trong repo UI tại thời điểm chụp.
- **Intentional local modifications:** không có trong repo UI tại thời điểm chụp; thay đổi có chủ đích của lượt này chỉ là tạo file bàn giao này bên ngoài repo UI.
- Thư mục workspace cha không phải Git repository. Không suy rằng tài liệu trong `Docs/` được version-control bởi repo `BaseWeb-Jujitsu`.
- Git fields của riêng `Docs/`: Not captured in this session.
- Đích lưu đã được kiểm tra nằm trong workspace, không qua symlink/junction và không trùng file có sẵn.

**Tình trạng cần biết khi tiếp nối:** UI đang dùng mock; các màn hiện có không chứng minh backend đã hoàn thành. Khi chụp handoff phát hiện thêm `Docs/be-data-spec.md` và `Docs/schema.sql`, chưa nằm trong lượt scout ban đầu. Đã đọc định vị các giả định và mục phạm vi của hai file này; chưa audit đầy đủ schema. Xung đột liên quan được ghi ở Open risks and blockers.

## Decisions and rationale

### D1. Business đã chốt dẫn dắt FE, không làm ngược lại

**Quyết định:** lấy bộ kiến trúc đã chốt trong `Docs/kien-truc` và các quyết định được người dùng xác nhận tại đây làm căn cứ điều chỉnh FE. Màn legacy chỉ là nguồn tái sử dụng, không tự sinh requirement.

**Lý do:** giữ một màn có thể kéo theo tài khoản, model, API, quyền và các luồng xử lý không thuộc bài toán; làm tăng phạm vi mà không phục vụ demo cốt lõi.

**Không chọn:** mở rộng business để hợp thức hóa mọi màn có sẵn; viết lại toàn bộ UI chỉ vì khác phạm vi.

Nguồn: [README tài liệu](../README.md), [quyết định và giới hạn](../08-quyet-dinh-va-gioi-han.md).

### D2. Bỏ tài khoản và portal tự phục vụ CLB, giữ CLB/HLV/VĐV trong competition

**Quyết định:** không có tài khoản đăng nhập riêng cho CLB, HLV, VĐV. BTC/nhân viên nhập và quản lý hồ sơ, đăng ký thi đấu thay CLB.

| Phần hiện có | Hướng điều chỉnh đã thống nhất |
|---|---|
| Vai đăng nhập CLB, cấp tài khoản/mật khẩu CLB | Bỏ khỏi cấu trúc đích |
| Portal/dashboard/menu riêng của CLB | Bỏ sau khi chuyển các chức năng cần thiết |
| Danh mục CLB, HLV, VĐV | Giữ trong competition |
| Hồ sơ ở màn “VĐV của tôi” | Chuyển sang quản lý VĐV của BTC, có lọc theo CLB |
| CLB tự đăng ký VĐV | Chuyển sang BTC chọn CLB, chọn/thêm VĐV và đăng ký nội dung |
| Lịch, bảng đấu, kết quả cho CLB | Dùng bề mặt công khai; không đòi tài khoản CLB |

**Lý do:** bỏ một hành trình tự phục vụ và lớp tài khoản không thuộc phạm vi, nhưng không làm mất dữ liệu tổ chức giải.

**Không chọn:** chỉ ẩn menu CLB trong khi vẫn duy trì API/quyền/tài khoản CLB; xóa cả nghiệp vụ CLB/VĐV.

Chi tiết chưa chốt: khi BTC vừa nhập vừa xác nhận đăng ký, cần xác định ai có quyền chuyển từng trạng thái; không tự bê nguyên vòng “CLB gửi → BTC duyệt”. Việc này không đồng nghĩa đã quyết định bỏ mọi trạng thái đăng ký.

Nguồn: [xác thực và phân quyền — Ba loại danh tính](../05-xac-thuc-phan-quyen.md), [dữ liệu competition](../02-du-lieu-tung-service.md).

### D3. Chỉ một mô hình giải Jujitsu; bỏ nhánh PRO ở cả CMS và scoring

**Quyết định:** bỏ catalog VĐV PRO, league/event/trận PRO riêng và lựa chọn TTTC/PRO. Các màn tổ chức và vận hành dùng chung giải/VĐV/trận do competition quản lý.

Luồng chọn để vận hành: **giải → ngày thi đấu → thảm → trận theo lịch công bố**. Nội dung video nếu giữ liên kết với giải/VĐV/trận chung; không dựa vào catalog PRO. Kết quả và xếp hạng giải Jujitsu vẫn thuộc phạm vi.

**Lý do:** tránh hai hệ giải, hai nguồn dữ liệu và hai nhánh vận hành cho một bài toán chỉ có một loại giải.

**Không chọn:** chỉ đổi chữ PRO thành Jujitsu; giữ nhánh PRO ẩn để dùng sau; xóa nhầm kết quả/xếp hạng của giải Jujitsu khi bỏ ranking PRO.

Engine chấm điểm MMA không trở thành engine Jujitsu nhờ đổi tên. Luật và mô hình giám định còn phải chốt riêng, không mở rộng trong lần ghi nhận này.

Nguồn: [tổng quan kiến trúc — Bối cảnh](../01-tong-quan-kien-truc.md), [ngoài phạm vi](../08-quyet-dinh-va-gioi-han.md).

### D4. Giữ commerce theo Docs; VNPay không phụ thuộc PRO

**Quyết định:** bỏ PRO không kéo theo bỏ bán vé, shop hoặc thanh toán. Giữ hai hành trình đã có trong Docs:

- Vé: chọn ngày/loại vé → tạo đơn → thanh toán VNPay → nhận vé QR → check-in.
- Shop: chọn sản phẩm/số lượng → tạo đơn → thanh toán VNPay → xác nhận đơn.

CMS quản lý vé, sản phẩm, đơn và tình trạng thanh toán/hoàn tiền theo business. Tái sử dụng UI quản trị phù hợp; không phát triển thêm logistics/tích hợp vận chuyển hay quy trình hoàn hàng chỉ vì bản legacy có sẵn, nếu chưa có requirement được duyệt.

**Lý do:** phần commerce hiện là khoảng trống so với Docs, không phải toàn bộ đều là phạm vi thừa. Nhãn VNPAY trên đơn mock không chứng minh đã thanh toán thật.

**Không chọn:** loại VNPay vì bỏ PRO; coi chuyển trạng thái đơn mẫu là hoàn tất tích hợp; suy rằng giữ shop bắt buộc giữ toàn bộ workflow shop MMA.

**Chưa quyết định bỏ shop.** Phương án chỉ giữ vé + VNPay từng được nêu như lựa chọn giảm phạm vi thêm, không phải lựa chọn đã được chấp thuận. Nếu muốn chọn phải có xác nhận riêng và sửa tài liệu business/kiến trúc liên quan trước khi triển khai.

Nguồn: [dữ liệu commerce](../02-du-lieu-tung-service.md), [Saga mua vé và shop](../04-saga-va-hoan-tac.md).

### D5. FE không sở hữu quyết định đã thanh toán/đã hoàn tiền

**Quyết định:** FE yêu cầu tạo đơn, nhận URL chuyển sang VNPay, sau đó lấy trạng thái đơn từ backend để hiển thị. Commerce sở hữu giữ chỗ/tồn kho, IPN/chữ ký, ghi nhận giao dịch, cấp vé và hoàn tiền; gateway chỉ chuyển tiếp webhook.

**Lý do:** URL trả về trình duyệt và thao tác đổi nhãn trên UI không phải bằng chứng tiền đã được xử lý.

**Không chọn:** FE tự xác nhận thanh toán thành công từ query trên return URL; tự đánh dấu hoàn tiền thành công mà không có kết quả backend.

Nguồn: [giao tiếp giữa service](../03-giao-tiep-giua-service.md), [Saga và hoàn tác](../04-saga-va-hoan-tac.md).

### D6. Giữ một CMS, tổ chức theo nghiệp vụ và quyền

**Quyết định:** không tạo nhiều ứng dụng quản trị theo từng service/vai trò; không ép cây thư mục FE sao chép backend. Cấu trúc app cho route/layout, features cho nghiệp vụ và components/ui dùng chung vẫn có thể giữ.

Các nhóm menu đích: tổ chức giải; vận hành thi đấu; thương mại; nội dung; hệ thống. Việc gộp điều hướng không có nghĩa bỏ phân ranh dữ liệu/API của identity, competition, scoring, commerce.

Giữ tài khoản nội bộ và fan theo Docs; giám định dùng PIN/session riêng. Không thêm portal/tài khoản riêng cho từng vai nếu quyền trên CMS đã giải quyết được nhu cầu.

**Lý do:** giảm số hành trình UI phải bảo trì mà vẫn đúng ranh giới nghiệp vụ. Bỏ tài khoản CLB không có nghĩa bỏ toàn bộ identity hay tài khoản fan cần cho đơn hàng.

**Không chọn:** viết lại FE thành nhiều app/service UI; xem mọi actor nghiệp vụ đều cần một loại tài khoản mới.

Nguồn: [client và bốn service](../01-tong-quan-kien-truc.md), [xác thực và phân quyền](../05-xac-thuc-phan-quyen.md).

### D7. Mốc demo là ràng buộc ưu tiên, không cấp phép cắt business ngầm

**Quyết định:** ưu tiên chuyển luồng cần thiết và loại nhánh thừa trước, rồi nối hành trình còn thiếu. Không làm màn ngoài phạm vi để đạt “đủ màn legacy”; không âm thầm bỏ yêu cầu đã chốt để vừa mốc 1,5 tháng.

Các chức năng ngoài phạm vi như nhiệm vụ, ví Xu, minigame, dự đoán không được tự nhập trở lại chỉ vì có thiết kế/schema tham khảo. Phân công cụ thể CMS/Fan App và hình thức demo vẫn cần được chốt; không mặc định mọi màn fan phải xây trong repo web hiện tại.

**Lý do:** kiểm soát độ phình bằng việc bỏ business thừa, không bằng giao diện giả hoặc luồng demo không khép kín.

Nguồn: xác nhận của người dùng trong phiên này; [ngoài phạm vi và phần còn để chi tiết](../08-quyet-dinh-va-gioi-han.md).

## Work performed

- Đọc source UI và Docs ở mức tổ chức module; ba scout đã hoàn thành phạm vi Docs, competition/scoring và commerce/content. Không coi kết luận scout là kiểm thử runtime.
- Kiểm tra trực tiếp menu/route, session demo, HTTP wrapper, sitemap, nhánh chọn TTTC/PRO, nhãn VNPay trong mock và hàm chuyển trạng thái đơn mẫu.
- Chạy các lệnh Git trong repo UI: `git rev-parse --is-inside-work-tree`, `git rev-parse --show-toplevel`, `git rev-parse --abbrev-ref HEAD`, `git rev-parse HEAD`, `git status --short`; kết quả được ghi tại Current state.
- Chạy `git rev-parse --is-inside-work-tree` tại workspace cha: trả lỗi không phải Git repository; đã xác định đúng repo con thay vì coi dự án không có Git.
- Kiểm tra thư mục đích, đường dẫn thật và chống ghi đè trước khi tạo file này.
- Tạo duy nhất `Docs/thay-doi-quan-trong/quyet-dinh-thu-gon-business-va-dong-bo-ui-2026-10-19.md`. Không sửa code, README, bộ kiến trúc, schema hay cấu hình; không commit/push/dispatch.
- Nội dung được rà soát trước khi ghi để không đưa credential hoặc dữ liệu cá nhân phát sinh vào bàn giao.

0 redactions applied.

## Verification

| Check | Command / phương pháp | Outcome | When |
|---|---|---|---|
| Đúng repo và trạng thái Git | Các lệnh Git tại Work performed | Repo UI có Git, master, HEAD đã ghi, status không có đầu ra | Trước khi ghi handoff |
| Đích lưu hợp lệ | realpath/lstat, kiểm tra file tồn tại | Nằm trong workspace, không symlink/junction, chưa có file trùng | Trước khi ghi handoff |
| Căn cứ quyết định | Đọc Docs và source UI, đối chiếu ba kết quả scout | Xác định được CLB/PRO lệch phạm vi và commerce còn thiếu trong source UI được kiểm tra | Phiên này |

**Not run:**
- Build/typecheck/unit/E2E: không chạy vì đây là đọc source và ghi quyết định, chưa thay đổi sản phẩm.
- Runtime/UI visual: không xác minh trực quan các màn; không có kết luận giao diện đã chạy đúng hoặc khớp thiết kế.
- VNPay sandbox/IPN/hoàn tiền: chưa chạy; không có bằng chứng tích hợp thực tế trong phạm vi đã đọc.
- Audit backend: không thực hiện. Không suy từ repo UI sang trạng thái backend hay repo khác.

Các tiêu chí để nghiệm thu lần triển khai sau, chưa phải kết quả đạt trong phiên này:
- Không còn luồng phụ thuộc tài khoản CLB; BTC vẫn quản lý được hồ sơ và đăng ký cần thiết.
- Không còn nhánh PRO trong CMS/scoring, nhưng vẫn có giải, kết quả và xếp hạng Jujitsu.
- Route, menu, sitemap và nguồn dữ liệu thống nhất với luồng mới.
- Hành trình commerce nằm trong phạm vi được chốt, trạng thái thanh toán/hoàn tiền lấy từ backend; không dùng mock để chứng minh xử lý tiền thật.

## Open risks and blockers

- **Type: risk. Owner: nhóm phát triển. Impact:** mock và UI legacy có thể bị hiểu nhầm là requirement hoặc chức năng đã hoàn thành; phân biệt rõ thiết kế đích, source hiện tại và bằng chứng chạy thật.
- **Type: question. Owner: người dùng/nhóm phụ trách sản phẩm. Impact:** cần chốt quy trình nhập/xác nhận đăng ký khi BTC thay CLB thao tác; chưa có quyết định trạng thái/quyền chi tiết.
- **Type: question. Owner: người dùng/nhóm phát triển. Impact:** phạm vi và phân công CMS/Fan App, hình thức demo, nhân lực và lịch cụ thể chưa chốt. Không khẳng định khả năng hoàn thành toàn bộ trong 1,5 tháng khi chưa lập kế hoạch.
- **Type: risk. Owner: nhóm chấm điểm. Impact:** engine hiện còn mô hình MMA; luật Jujitsu, mô hình giám định và số ghế cần thống nhất trước khi hoàn thiện scoring. Không giải quyết bằng đổi nhãn.
- **Type: risk. Owner: nhóm tài liệu/business. Impact:** `Docs/be-data-spec.md` tự ghi là đề xuất Phase 1 sáu tuần, giả định không realtime và tái dùng app MMA; còn có nhiệm vụ/Xu. `Docs/schema.sql` đi kèm chứa phần nhiệm vụ/coin. Các giả định này khác bộ kiến trúc đã chốt và hướng hiện tại. Chưa được người dùng xác nhận thay thế kiến trúc; không tự sử dụng chúng để bỏ scoring hoặc thêm nhiệm vụ/Xu. Cần đối chiếu và đánh dấu phạm vi trước khi dùng làm contract.
- **Type: risk. Owner: nhóm tài liệu. Impact:** README/sitemap/ghi chú phạm vi UI chưa đồng bộ; bộ Docs cũ chưa được sửa ở lượt này. File này không tự làm các tài liệu khác trở nên nhất quán.
- **Type: blocker đối với việc triển khai trong lượt này. Owner: người dùng. Impact:** chỉ có lệnh ghi nhận tài liệu; chưa có lệnh sửa code. Agent tiếp nối không tự chuyển từ bàn giao sang thực thi.
- **Type: risk. Owner: nhóm phát triển. Impact:** tài liệu nằm ngoài repo UI; cần xác định cách lưu/version-control Docs trước khi giao việc để tránh mất quyết định khi clone riêng FE.

## Exact next actions

1. **First safe step** — đọc tài liệu này, xác minh lại Current state bằng các lệnh Git tại repo UI, đọc `Docs/README.md`, mục ngoài phạm vi của `Docs/kien-truc/08-quyet-dinh-va-gioi-han.md` và phần giả định/phạm vi trong `Docs/be-data-spec.md`. Chưa sửa file; không dùng đề xuất mới phát hiện để tự thay đổi quyết định đã chốt.
2. Đối chiếu route/menu/feature đang có với D2–D6 để lập danh sách giữ/chuyển/bỏ; chỉ ra hồ sơ và đăng ký CLB cần chuyển sang BTC trước khi bỏ portal. Không mở rộng sang rà soát toàn bộ chi tiết nghiệp vụ.
3. Nêu đúng các điểm còn cần chốt: quy trình xác nhận đăng ký, luật/mô hình chấm, phân công CMS/Fan App và xung đột của các tài liệu đề xuất. Giữ shop theo Docs nếu chưa có quyết định thay thế.
4. Khi có lệnh thực thi phù hợp, đồng bộ các tài liệu sở hữu phạm vi với quyết định này và đối chiếu đặc tả/schema liên quan trước khi triển khai phần phụ thuộc. Không tự sửa chúng trong thao tác handoff.
5. Khi được phép sửa sản phẩm: chuyển luồng CLB cần thiết sang BTC; bỏ các phụ thuộc tài khoản/portal CLB và nhánh PRO; thống nhất nguồn giải/trận; đồng bộ route/menu/sitemap/model/API liên quan, không để nhánh cũ hoạt động ngầm.
6. Theo phân công frontend được chốt, hoàn thiện các bề mặt commerce còn thiếu và nối backend thực; chứng minh thanh toán, cấp vé/check-in và xử lý lỗi/hoàn tiền theo phạm vi, không chỉ chứng minh đổi nhãn trên mock.
7. Chỉ công bố hoàn thành sau khi đã chạy các hành trình bị thay đổi và quan sát kết quả, cập nhật tài liệu bị ảnh hưởng; báo rõ các giới hạn chưa kiểm chứng.

## Source pointers

Đường dẫn dưới đây tính từ workspace `D:/Ki1Nam4/BTL-JuJitsu`, không phải từ repo UI:

- `Docs/README.md`: trạng thái bộ kiến trúc và nguồn bài toán DOCX.
- `Docs/kien-truc/01-tong-quan-kien-truc.md`: một loại giải Jujitsu, các client và bốn service.
- `Docs/kien-truc/02-du-lieu-tung-service.md`: ownership của identity/competition/scoring/commerce; role và dữ liệu vé/shop/thanh toán.
- `Docs/kien-truc/03-giao-tiep-giua-service.md`: gateway, giao tiếp service và VNPay.
- `Docs/kien-truc/04-saga-va-hoan-tac.md`: mua vé, shop, hủy/đổi lịch và hoàn tiền.
- `Docs/kien-truc/05-xac-thuc-phan-quyen.md`: không tài khoản CLB/HLV/VĐV; PIN giám định.
- `Docs/kien-truc/06-cau-truc-ma-nguon.md`: nhóm module backend, không phải cây thư mục bắt buộc cho FE.
- `Docs/kien-truc/08-quyet-dinh-va-gioi-han.md`: ngoài phạm vi và phần còn cần chốt.
- `Docs/be-data-spec.md`, `Docs/schema.sql`: đề xuất mới phát hiện cần hòa giải phạm vi; không coi là kiến trúc thay thế đã được duyệt.
- `BaseWeb-Jujitsu/AGENTS.md`, `BaseWeb-Jujitsu/README.md`: hướng dẫn repo, cấu trúc FE và trạng thái mock.
- `BaseWeb-Jujitsu/src/lib/navigation.ts`, `BaseWeb-Jujitsu/src/lib/session.ts`, `BaseWeb-Jujitsu/src/app/`: menu/vai trò, session demo và route thật.
- `BaseWeb-Jujitsu/src/features/club-portal/`, `BaseWeb-Jujitsu/src/features/athletes/`, `BaseWeb-Jujitsu/src/features/registration/`, `BaseWeb-Jujitsu/src/features/clubs/`: điểm chuyển luồng CLB sang BTC.
- `BaseWeb-Jujitsu/src/features/live-scoring/components/TournamentsView.tsx`, `BaseWeb-Jujitsu/src/features/live-scoring/api.ts`, `BaseWeb-Jujitsu/src/features/live-scoring/model.ts`: nhánh TTTC/PRO và mô hình scoring cần đối chiếu.
- `BaseWeb-Jujitsu/src/features/cms/`, `BaseWeb-Jujitsu/src/mocks/cms.ts`: CMS legacy, shop/đơn trên mock và nhãn VNPay mẫu.
- `BaseWeb-Jujitsu/src/features/public-site/`: lịch/kết quả công khai hiện có.
- `BaseWeb-Jujitsu/src/features/docs/sitemap-data.ts`: bản đồ màn/ghi chú phạm vi cũ cần đồng bộ.
