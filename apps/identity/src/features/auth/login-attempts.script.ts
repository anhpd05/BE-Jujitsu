// Đếm lần đăng nhập sai và khóa tạm, trong MỘT script Lua để nhiều request sai cùng lúc vẫn đếm đúng.
// KEYS: [1] khóa đếm sai, [2] khóa "đang bị khóa".
// ARGV: [1] 'check'|'success'|'failure', [2] số lần sai tối đa, [3] cửa sổ đếm (giây), [4] thời gian khóa (giây).
// Trả: số ms còn bị khóa (0 = không khóa).
export const LOGIN_ATTEMPTS_SCRIPT = `
local ttl = redis.call('PTTL', KEYS[2])
if ttl >= 0 then return math.max(1, ttl) end -- đang bị khóa: trả ms còn lại
if ttl == -1 then return redis.error_reply('login-lock missing TTL') end
if ARGV[1] == 'check' then return 0 end
if ARGV[1] == 'success' then redis.call('DEL', KEYS[1]); return 0 end
if ARGV[1] ~= 'failure' then return redis.error_reply('invalid login attempt mode') end
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[3]) end
if n >= tonumber(ARGV[2]) then
  redis.call('SET', KEYS[2], '1', 'EX', ARGV[4]); redis.call('DEL', KEYS[1])
  return tonumber(ARGV[4]) * 1000
end
return 0
`;
