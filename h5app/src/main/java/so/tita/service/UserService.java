package so.tita.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import so.tita.entity.User;
import so.tita.mapper.UserMapper;

import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

@Service
public class UserService {

    private static final Logger log = LoggerFactory.getLogger(UserService.class);
    private static final long TOKEN_EXPIRY_HOURS = 720; // 30 days

    private final UserMapper userMapper;
    private final ConcurrentHashMap<String, TokenCache> tokenCache = new ConcurrentHashMap<>();

    public UserService(UserMapper userMapper) {
        this.userMapper = userMapper;
    }

    public User register(String username, String password) {
        if (username == null || username.trim().length() < 2) {
            throw new RuntimeException("用户名至少2个字符");
        }
        if (!username.matches("^[a-zA-Z0-9_\\u4e00-\\u9fff]+$")) {
            throw new RuntimeException("用户名只能包含字母、数字、下划线或中文");
        }
        if (password == null || password.length() < 5) {
            throw new RuntimeException("密码至少5个字符");
        }
        LambdaQueryWrapper<User> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(User::getUsername, username.trim());
        if (userMapper.selectCount(wrapper) > 0) {
            throw new RuntimeException("用户名已存在");
        }
        String salt = generateSalt();
        String hash = hashPassword(password, salt);
        User user = new User();
        user.setUsername(username.trim());
        user.setPasswordHash(hash);
        user.setSalt(salt);
        user.setRole("user");
        user.setToken(UUID.randomUUID().toString());
        user.setCreatedAt(LocalDateTime.now());
        userMapper.insert(user);
        log.info("User registered: {}", username);
        return user;
    }

    public User login(String username, String password) {
        if (username == null || username.isEmpty() || password == null || password.isEmpty()) {
            throw new RuntimeException("用户名和密码不能为空");
        }
        LambdaQueryWrapper<User> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(User::getUsername, username);
        User user = userMapper.selectOne(wrapper);
        if (user == null) {
            throw new RuntimeException("用户名或密码错误");
        }
        String hash = hashPassword(password, user.getSalt());
        if (!hash.equals(user.getPasswordHash())) {
            throw new RuntimeException("用户名或密码错误");
        }
        String newToken = UUID.randomUUID().toString();
        user.setToken(newToken);
        user.setTokenExpiresAt(LocalDateTime.now().plusHours(TOKEN_EXPIRY_HOURS));
        userMapper.updateById(user);
        tokenCache.put(newToken, new TokenCache(user.getId(), user.getRole(), user.getTokenExpiresAt()));
        log.info("User logged in: {}", username);
        return user;
    }

    public User validateToken(String token) {
        if (token == null || token.isEmpty()) return null;
        TokenCache cached = tokenCache.get(token);
        if (cached != null) {
            if (cached.expiresAt.isAfter(LocalDateTime.now())) {
                return userMapper.selectById(cached.userId);
            }
            tokenCache.remove(token);
            return null;
        }
        LambdaQueryWrapper<User> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(User::getToken, token);
        User user = userMapper.selectOne(wrapper);
        if (user != null) {
            if (user.getTokenExpiresAt() != null && user.getTokenExpiresAt().isBefore(LocalDateTime.now())) {
                user.setToken(null);
                user.setTokenExpiresAt(null);
                userMapper.updateById(user);
                return null;
            }
            tokenCache.put(token, new TokenCache(user.getId(), user.getRole(),
                user.getTokenExpiresAt() != null ? user.getTokenExpiresAt() : LocalDateTime.now().plusHours(TOKEN_EXPIRY_HOURS)));
        }
        return user;
    }

    public void logout(String token) {
        if (token == null || token.isEmpty()) return;
        tokenCache.remove(token);
        LambdaQueryWrapper<User> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(User::getToken, token);
        User user = userMapper.selectOne(wrapper);
        if (user != null) {
            user.setToken(null);
            user.setTokenExpiresAt(null);
            userMapper.updateById(user);
        }
    }

    public User getUserById(Long id) {
        return userMapper.selectById(id);
    }

    public List<Map<String, Object>> getAllUsers() {
        var users = userMapper.selectList(new LambdaQueryWrapper<User>().orderByAsc(User::getId));
        var result = new java.util.ArrayList<Map<String, Object>>();
        for (User u : users) {
            result.add(Map.of(
                "id", u.getId(), "username", u.getUsername(),
                "role", u.getRole(), "createdAt",
                u.getCreatedAt() != null ? u.getCreatedAt().toString() : ""));
        }
        return result;
    }

    private String hashPassword(String password, String salt) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            md.update(salt.getBytes());
            byte[] digest = md.digest(password.getBytes());
            return Base64.getEncoder().encodeToString(digest);
        } catch (Exception e) {
            throw new RuntimeException("Password hashing failed", e);
        }
    }

    private String generateSalt() {
        byte[] salt = new byte[16];
        new SecureRandom().nextBytes(salt);
        return Base64.getEncoder().encodeToString(salt);
    }

    private record TokenCache(Long userId, String role, LocalDateTime expiresAt) {}
}
