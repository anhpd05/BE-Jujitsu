// Mỗi thao tác ghi phiên là MỘT script Lua: Redis chạy trọn script rồi mới nhận lệnh khác,
// nên 2 request cùng lúc không chen vào giữa (không cần khóa). Script dựng tên khóa phiên bên trong:
// chỉ đúng với Redis standalone, chuyển sang Redis Cluster phải sửa.

// Tạo phiên mới khi đăng nhập; quá số phiên tối đa thì xóa phiên cũ nhất.
// KEYS: [1] danh sách phiên của tài khoản, [2] phiên mới.
// ARGV: [1] sid, [2] accountId, [3] type, [4] nonce, [5] số phiên tối đa, [6] thời hạn ms, [7] tiền tố khóa phiên.
// Trả: thời điểm hết hạn (ms).
export const CREATE_SESSION_SCRIPT = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local exp = now + tonumber(ARGV[6])
-- Điểm tăng dần thật sự: trùng mili giây với phiên mới nhất thì +1, để "cũ nhất" luôn là phần tử đầu.
local score = now
local last = redis.call('ZRANGE', KEYS[1], -1, -1, 'WITHSCORES')
if last[2] and tonumber(last[2]) >= score then score = tonumber(last[2]) + 1 end
local live = {}
for _, m in ipairs(redis.call('ZRANGE', KEYS[1], 0, -1)) do
  if redis.call('EXISTS', ARGV[7] .. m) == 1 then live[#live + 1] = m
  else redis.call('ZREM', KEYS[1], m) end           -- phiên đã hết hạn/bị xóa: dọn khỏi danh sách
end
local evict = #live - (tonumber(ARGV[5]) - 1)
for i = 1, evict do                                   -- phần tử đầu là cũ nhất
  redis.call('DEL', ARGV[7] .. live[i]); redis.call('ZREM', KEYS[1], live[i])
end
redis.call('HSET', KEYS[2], 'accountId', ARGV[2], 'type', ARGV[3], 'rtGen', 0, 'rtNonce', ARGV[4],
  'prevNonce', '', 'prevValidUntil', 0, 'createdAt', now, 'expiresAt', exp)
redis.call('PEXPIREAT', KEYS[2], exp)
redis.call('ZADD', KEYS[1], score, ARGV[1])
redis.call('PEXPIREAT', KEYS[1], exp)                 -- phiên mới nhất hết hạn muộn nhất
return exp
`;

// Đổi refresh token cũ lấy token đời mới.
// KEYS: [1] phiên, [2] danh sách phiên của tài khoản.
// ARGV: [1] sid, [2] type của endpoint, [3] đời trong token, [4] nonce trong token, [5] 'OK'|'DENY',
//       [6] nonce mới, [7] accountId Node đã dùng kiểm chữ ký, [8] expiresAt Node đã dùng kiểm chữ ký, [9] thời gian ân hạn ms.
// Trả: {'ROTATED'|'GRACE', đời, nonce, expiresAt} hoặc {'REUSE'} | {'DENIED'} | {'INVALID'}.
export const ROTATE_SESSION_SCRIPT = `
local s = redis.call('HMGET', KEYS[1], 'type', 'rtGen', 'rtNonce', 'prevNonce', 'prevValidUntil', 'expiresAt', 'accountId')
-- Phiên phải còn, đúng loại, đúng chủ, đúng hạn mà Node vừa kiểm chữ ký; lệch bất kỳ → INVALID, không ghi/xóa gì
if not s[1] or s[1] ~= ARGV[2] or s[7] ~= ARGV[7] or s[6] ~= ARGV[8]
  or not redis.call('ZSCORE', KEYS[2], ARGV[1]) then return {'INVALID'} end
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local gen, g, exp = tonumber(s[2]), tonumber(ARGV[3]), tonumber(s[6])
if exp <= now then return {'INVALID'} end
local current = (g == gen and s[3] == ARGV[4])
local grace = (g == gen - 1 and s[4] == ARGV[4] and now < tonumber(s[5]))
if g < gen and not grace then                        -- token cũ ngoài ân hạn: bị lộ → hủy cả phiên
  redis.call('DEL', KEYS[1]); redis.call('ZREM', KEYS[2], ARGV[1]); return {'REUSE'}
end
if ARGV[5] == 'DENY' and (current or grace) then      -- tài khoản bị khóa/xóa (Q1)
  redis.call('DEL', KEYS[1]); redis.call('ZREM', KEYS[2], ARGV[1]); return {'DENIED'}
end
if grace then return {'GRACE', tostring(gen), s[3], s[6]} end
if not current then return {'INVALID'} end
redis.call('HSET', KEYS[1], 'rtGen', gen + 1, 'rtNonce', ARGV[6], 'prevNonce', s[3],
  'prevValidUntil', math.min(now + tonumber(ARGV[9]), exp))  -- HSET giữ nguyên TTL: không kéo dài phiên
return {'ROTATED', tostring(gen + 1), ARGV[6], s[6]}   -- trả luôn expiresAt: không đọc lại bằng lệnh riêng
`;

// Xóa phiên khi đăng xuất. KEYS: [1] phiên, [2] danh sách phiên của tài khoản. ARGV: [1] sid.
export const END_SESSION_SCRIPT = `
redis.call('DEL', KEYS[1]); redis.call('ZREM', KEYS[2], ARGV[1]); return 1
`;

// Xóa mọi phiên của tài khoản trừ phiên đang dùng (sau khi đổi mật khẩu).
// KEYS: [1] danh sách phiên của tài khoản. ARGV: [1] sid giữ lại, [2] tiền tố khóa phiên. Trả: số phiên đã xóa.
export const END_OTHER_SESSIONS_SCRIPT = `
local n = 0
for _, m in ipairs(redis.call('ZRANGE', KEYS[1], 0, -1)) do
  if m ~= ARGV[1] then
    redis.call('DEL', ARGV[2] .. m); redis.call('ZREM', KEYS[1], m); n = n + 1
  end
end
return n
`;
